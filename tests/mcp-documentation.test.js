import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { createService } from '../connector/service.js'
import { createServer } from '../connector/server.js'
import { createDocumentationSchema, documentationContent } from '../connector/documentation.js'
import { isSupportedDocument } from '../src/components/documentation/editorExtensions.js'

const sql = await readFile(new URL('../database-local/mcp-documentation.sql', import.meta.url), 'utf8').catch(() => null)
const owner = '00000000-0000-4000-8000-000000000001'
const otherOwner = '00000000-0000-4000-8000-000000000002'
const project = '10000000-0000-4000-8000-000000000001'
const otherProject = '10000000-0000-4000-8000-000000000002'
const task = '20000000-0000-4000-8000-000000000001'
const blocks = [
  { type: 'heading', level: 2, text: 'XP progression' },
  { type: 'paragraph', text: 'Reference documentation without a task. <script>alert(1)</script>' },
  { type: 'bulletList', items: ['Collect pickups.', 'Choose an upgrade.'] },
  { type: 'codeBlock', text: '  func add_xp():\n    pass\n' },
]
const input = () => ({ projectId: project, title: 'XP guide', blocks: structuredClone(blocks), operationKey: randomUUID() })
const integration = { skip: !sql && 'Private SQL is intentionally Git-ignored. Supply reviewed database-local/mcp-documentation.sql.' }

async function database(beforeSetup) {
  const db = new PGlite()
  try {
    await db.exec(`
      create schema auth; create role anon; create role authenticated;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema public,auth to authenticated,anon;
      create table projects(id uuid primary key,user_id uuid not null,name text not null,description text default '');
      create table tasks(id uuid primary key,project_id uuid references projects,title text,status text default 'todo');
      create table notes(id uuid primary key default gen_random_uuid(),user_id uuid not null default auth.uid(),
        project_id uuid references projects,folder_id uuid,title text not null,content jsonb not null,
        created_at timestamptz not null default now(),updated_at timestamptz not null default now());
      create table task_notes(task_id uuid references tasks,note_id uuid references notes on delete cascade,primary key(task_id,note_id));
      create function no_te_set_updated_at_641() returns trigger language plpgsql as $$ begin new.updated_at=statement_timestamp(); return new; end $$;
      create trigger no_te_updated_at_641 before insert or update on notes for each row execute function no_te_set_updated_at_641();
      alter table projects enable row level security; alter table tasks enable row level security;
      alter table notes enable row level security; alter table task_notes enable row level security;
      create policy own_projects on projects to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
      create policy own_tasks on tasks to authenticated using(exists(select 1 from projects where id=project_id and user_id=auth.uid()));
      create policy own_notes on notes to authenticated using(user_id=auth.uid())
        with check(user_id=auth.uid() and exists(select 1 from projects where id=project_id and user_id=auth.uid()));
      create policy own_links on task_notes to authenticated
        using(exists(select 1 from tasks where id=task_id) and exists(select 1 from notes where id=note_id))
        with check(exists(select 1 from tasks where id=task_id) and exists(select 1 from notes where id=note_id));
      grant select,insert,update,delete on projects,tasks,notes,task_notes to authenticated;
      insert into projects values('${project}','${owner}','Game',''),('${otherProject}','${otherOwner}','Other','');
      insert into tasks(id,project_id,title) values('${task}','${project}','Existing task');
      insert into notes(user_id,project_id,title,content) values('${owner}','${project}','Existing guide','{"type":"doc","content":[]}');
    `)
    if (beforeSetup) await beforeSetup(db)
    await db.exec(sql)
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner])
    await db.exec('set role authenticated')
    return db
  } catch (error) { await db.close(); throw error }
}
const create = (db, args = input()) => db.query('select public.no_te_create_documentation($1,$2,$3::jsonb,$4) as result',
  [args.projectId, args.title, JSON.stringify(args.blocks), args.operationKey]).then(r => r.rows[0].result)

// Fixed allowlist transport to exercise the real service against isolated SQL.
function transport(db) {
  return {
    async rpc(name, args) {
      assert.equal(name, 'no_te_create_documentation')
      try { return { data: await create(db, { projectId: args.p_project_id, title: args.p_title, blocks: args.p_blocks, operationKey: args.p_operation_key }) } }
      catch (error) { return { data: null, error: { code: error.code, message: error.message } } }
    },
    from(table) {
      assert.ok(['projects', 'notes', 'task_notes'].includes(table))
      const filters = []; const values = []; let single = false; let bounds
      const query = {
        select() { return query },
        eq(field, value) { assert.ok(['id', 'project_id', 'user_id', 'note_id'].includes(field)); values.push(value); filters.push(`${field}=$${values.length}`); return query },
        ilike(field, value) { assert.equal(field, 'title'); values.push(value); filters.push(`title ilike $${values.length}`); return query },
        order(field) { assert.ok(['id','task_id'].includes(field)); query.sort = field; return query },
        range(a, b) { bounds = [a,b]; return query },
        maybeSingle() { single = true; return query },
        async then(resolve, reject) {
          try {
            const fields = table === 'notes' ? "*,to_jsonb(updated_at)#>>'{}' as updated_at,to_jsonb(created_at)#>>'{}' as created_at" : '*'
            let statement = `select ${fields} from public.${table}${filters.length ? ' where '+filters.join(' and ') : ''}`
            if (query.sort) statement += ` order by ${query.sort}`
            if (bounds) statement += ` limit ${bounds[1]-bounds[0]+1} offset ${bounds[0]}`
            const rows = (await db.query(statement,values)).rows
            return resolve({ data: single ? rows[0] ?? null : rows, error: null })
          } catch (error) { return reject(error) }
        },
      }
      return query
    },
  }
}

test('independent documentation input rejects arbitrary HTML/JSON, protected fields, bad keys and oversized content', async () => {
  for (const fields of [{ user_id: owner }, { id: randomUUID() }, { taskId: task }, { folderId: randomUUID() },
    { created_at: '2000-01-01' }, { content: { type: 'doc' } }, { blocks: [] }, { title: ' ' },
    { operationKey: 'made-up-key' }, { blocks: [{ type: 'html', text: 'raw' }] },
    { blocks: [{ type: 'heading', level: 4, text: 'bad' }] }, { blocks: [{ type: 'paragraph', text: ' ', attrs: {} }] },
    { blocks: [{ type: 'paragraph', text: '\0' }] }, { blocks: Array.from({length:20},()=>({type:'codeBlock',text:'x'.repeat(15000)})) }]) {
    const args = { ...input(), ...fields }
    assert.equal(createDocumentationSchema.safeParse(args).success, false)
    await assert.rejects(createService({client:{},ensure(){throw new Error('Must not authenticate')}},project).createDocumentation(args), e=>e.code==='INVALID_DOCUMENTATION_INPUT')
  }
  assert.equal(createDocumentationSchema.safeParse(input()).success, true)
  const content = documentationContent(blocks)
  assert.equal(isSupportedDocument(content), true)
  assert.equal(content.content[3].content[0].text, blocks[3].text)
  assert.equal(content.content[1].content[0].text, blocks[1].text)
})

test('documentation tools reject unmapped projects and non-owners before reading notes or calling RPCs', async () => {
  const service = createService({ client: {}, ensure() { throw new Error('Must reject mapping first') } }, project)
  await assert.rejects(service.createDocumentation({...input(),projectId:otherProject}),e=>e.code==='PROJECT_NOT_PERMITTED')
  await assert.rejects(service.listDocumentation({projectId:otherProject}),e=>e.code==='PROJECT_NOT_PERMITTED')
  await assert.rejects(service.readDocumentation({projectId:otherProject,noteId:randomUUID()}),e=>e.code==='PROJECT_NOT_PERMITTED')
  const chain = { select(){return chain},eq(){return chain},async maybeSingle(){return{data:null}} }
  const nonOwner=createService({client:{from:()=>chain},ensure:async()=>({id:otherOwner})},project)
  await assert.rejects(nonOwner.createDocumentation(input()),e=>e.code==='NOT_AUTHORIZED')
})

test('documentation creation validates server confirmation and safely reports missing setup or uncertain writes', async () => {
  const args=input()
  const original={note_id:randomUUID(),project_id:project,folder_id:null,title:args.title,
    content:documentationContent(args.blocks),created_at:'2026-11-16T12:00:00.123456+00:00',
    updated_at:'2026-11-16T12:00:00.123456+00:00',replayed:false,task_linked:false}
  let response={data:original}
  const chain={select(){return chain},eq(){return chain},async maybeSingle(){return{data:{id:project}}}}
  const api={from:()=>chain,async rpc(){return response}}
  const service=createService({client:api,ensure:async()=>({id:owner})},project)
  assert.equal((await service.createDocumentation(args)).note_id,original.note_id)
  for(const patch of [{project_id:otherProject},{note_id:'invalid'},{updated_at:null},{task_linked:true},{title:'Wrong title'},
    {content:{type:'doc',content:[]}}]) {
    response={data:{...original,...patch}}
    await assert.rejects(service.createDocumentation(args),error=>error.code==='DOCUMENTATION_UNCONFIRMED')
  }
  response={error:{code:'PGRST202'}}
  await assert.rejects(service.createDocumentation(args),error=>error.code==='MIGRATION_REQUIRED' && /documentation/.test(error.message))
  response={error:{code:'08006',message:'PRIVATE DATABASE DETAIL'}}
  await assert.rejects(service.createDocumentation(args),error=>error.code==='DATABASE_FAILED' && !error.message.includes('PRIVATE'))
  api.rpc=async()=>{throw new Error('PRIVATE ACCESS TOKEN')}
  await assert.rejects(service.createDocumentation(args),error=>error.code==='DOCUMENTATION_UNCONFIRMED' && !error.message.includes('PRIVATE'))
})

test('documentation search is paginated, treats wildcard characters literally and cannot read another project', integration, async () => {
  const db=await database()
  try {
    const special=await create(db,{...input(),title:'Literal_% title'})
    for(let i=0;i<50;i++) await create(db,{...input(),title:`Guide ${i}`})
    const service=createService({client:transport(db),ensure:async()=>({id:owner})},project)
    const listed=await service.listDocumentation({projectId:project,query:'_%'})
    assert.deepEqual(listed.candidates.map(row=>row.id),[special.note_id])
    const first=await service.listDocumentation({projectId:project})
    assert.equal(first.candidates.length,50)
    assert.equal(first.nextOffset,50)
    const second=await service.listDocumentation({projectId:project,offset:50})
    assert.equal(second.candidates.length,2)
    assert.equal(second.nextOffset,null)
    assert.equal(new Set([...first.candidates,...second.candidates].map(row=>row.id)).size,52)
    await db.exec('reset role')
    const foreign=(await db.query("insert into notes(user_id,project_id,title,content) values($1,$2,'Other owner','{\"type\":\"doc\",\"content\":[]}') returning id",[otherOwner,otherProject])).rows[0].id
    await db.exec('set role authenticated')
    await assert.rejects(service.readDocumentation({projectId:project,noteId:foreign}),error=>error.code==='DOCUMENTATION_NOT_FOUND')
  } finally {await db.close()}
})

test('isolated documentation SQL creates valid independent notes, scopes ownership and refuses conflicting/replayed deleted operations', integration, async () => {
  const db = await database()
  try {
    const args=input()
    const results=await Promise.all(Array.from({length:8},()=>create(db,args)))
    assert.equal(new Set(results.map(r=>r.note_id)).size,1)
    assert.equal(results.filter(r=>!r.replayed).length,1)
    const saved=results[0]
    assert.deepEqual(saved.content,documentationContent(blocks))
    assert.equal(isSupportedDocument(saved.content),true)
    assert.equal(saved.task_linked,false)
    assert.equal(saved.folder_id,null)
    assert.ok(saved.created_at && saved.updated_at)
    assert.equal((await db.query('select count(*)::int as n from notes')).rows[0].n,2)
    assert.equal((await db.query('select count(*)::int as n from tasks')).rows[0].n,1)
    await assert.rejects(create(db,{...args,title:'Different request'}),/IDEMPOTENCY_CONFLICT/)
    for(const invalid of [
      [{type:'html',text:'Unsafe type'}], [{type:'heading',level:4,text:'Bad level'}],
      [{type:'paragraph',text:'Text',attrs:{html:'unsupported'}}],
      [{type:'bulletList',items:[null]}], [{type:'codeBlock',text:'   '}],
    ]) await assert.rejects(create(db,{...input(),blocks:invalid}),/INVALID_DOCUMENTATION_INPUT/)
    await assert.rejects(create(db,{...input(),operationKey:'00000000-0000-0000-0000-000000000000'}),/INVALID_DOCUMENTATION_INPUT/)
    // A later UI edit/link must survive replay of the original creation request.
    await db.query("update notes set title='Edited guide' where id=$1",[saved.note_id])
    await db.query('insert into task_notes values($1,$2)',[task,saved.note_id])
    const edited=await create(db,args)
    assert.equal(edited.note_id,saved.note_id)
    assert.equal(edited.title,'Edited guide')
    assert.equal(edited.task_linked,true)
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[otherOwner])
    await assert.rejects(create(db,args),/NOT_AUTHORIZED/)
    assert.equal((await db.query('select * from no_te_connector.documentation_creations')).rows.length,0)
    await db.exec('reset role;set role anon')
    await assert.rejects(create(db,args),/permission denied/)
    await db.exec('reset role;set role authenticated')
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner])
    await db.query('delete from notes where id=$1',[saved.note_id])
    await assert.rejects(create(db,args),/CREATED_DOCUMENTATION_UNAVAILABLE/)
    assert.equal((await db.query('select count(*)::int as n from notes')).rows[0].n,1)
    assert.equal((await db.query('select count(*)::int as n from task_notes')).rows[0].n,0)
    await db.exec('reset role')
    const signature=(await db.query("select prosecdef,proconfig from pg_proc where oid='public.no_te_create_documentation(uuid,text,jsonb,uuid)'::regprocedure")).rows[0]
    assert.equal(signature.prosecdef,false)
    assert.ok(signature.proconfig.some(value=>value.startsWith('search_path=')))
    assert.equal((await db.query('select count(*)::int as n from no_te_connector.documentation_creations')).rows[0].n,1)
  } finally { await db.close() }
})

test('independent documentation MCP roundtrip reconciles a lost response and reads/searches the saved note', integration, async () => {
  const db=await database(); const api=transport(db)
  const service=createService({client:api,ensure:async()=>({id:owner})},project)
  const server=createServer(service); const client=new Client({name:'documentation-test',version:'1.0.0'})
  const [a,b]=InMemoryTransport.createLinkedPair()
  const call=async(name,args)=>{const r=await client.callTool({name,arguments:args});return{...JSON.parse(r.content[0].text),isError:r.isError}}
  try {
    await server.connect(a);await client.connect(b)
    const args=input(),realRpc=api.rpc;let lose=true
    api.rpc=async(...params)=>{const saved=await realRpc(...params);if(lose){lose=false;throw new Error('Disconnected after commit')}return saved}
    assert.equal((await call('create_documentation',args)).code,'DOCUMENTATION_UNCONFIRMED')
    const saved=await call('create_documentation',args)
    assert.equal(saved.replayed,true)
    assert.equal(saved.isError,undefined)
    const listed=await call('list_documentation',{projectId:project,query:'XP'})
    assert.equal(listed.candidates.length,1)
    assert.equal(listed.candidates[0].id,saved.note_id)
    const read=await call('read_documentation',{projectId:project,noteId:saved.note_id})
    assert.equal(read.independent,true)
    assert.deepEqual(read.linkedTaskIds,[])
    assert.deepEqual(read.note.content,documentationContent(blocks))
    assert.equal(read.note.updated_at,saved.updated_at)
    assert.equal((await call('read_documentation',{projectId:project,noteId:randomUUID()})).code,'DOCUMENTATION_NOT_FOUND')
    const invalid=await client.callTool({name:'create_documentation',arguments:{...args,taskId:task}})
    assert.equal(invalid.isError,true)
  } finally {await client.close();await server.close();await db.close()}
})

test('documentation setup fails closed for replica-only timestamps, missing RLS and an existing ledger', integration, async () => {
  for(const prepare of [
    db=>db.exec('alter table notes enable replica trigger no_te_updated_at_641'),
    db=>db.exec('alter table notes disable row level security'),
  ]) await assert.rejects(database(prepare),/Review notes RLS and server timestamp setup first/)
  await assert.rejects(database(db=>db.exec('create schema no_te_connector;create table no_te_connector.documentation_creations(marker text)')),
    /DOCUMENTATION_LEDGER_EXISTS/)
})

test('late documentation ledger failure rolls back the note and setup reruns preserve saved data', integration, async () => {
  const db=await database()
  try {
    const args=input(),saved=await create(db,args)
    await db.exec('reset role')
    await assert.rejects(db.exec(sql),/DOCUMENTATION_LEDGER_EXISTS/)
    await db.exec(`rollback;
      create function fixture_fail_ledger() returns trigger language plpgsql as $$ begin raise exception 'Injected ledger failure'; end $$;
      create trigger fixture_fail_ledger before insert on no_te_connector.documentation_creations for each row execute function fixture_fail_ledger();
      set role authenticated;`)
    await assert.rejects(create(db,input()),/Injected ledger failure/)
    assert.equal((await db.query('select count(*)::int as n from notes')).rows[0].n,2)
    assert.equal((await create(db,args)).note_id,saved.note_id)
  } finally {await db.close()}
})
