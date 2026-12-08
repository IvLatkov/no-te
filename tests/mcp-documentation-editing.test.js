import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { createService } from '../connector/service.js'
import { createServer } from '../connector/server.js'
import { updateDocumentationSchema } from '../connector/documentation.js'
import { validateConfig } from '../connector/config.js'

const project = '10000000-0000-4000-8000-000000000001'
const foreign = '10000000-0000-4000-8000-000000000002'
const owner = '00000000-0000-4000-8000-000000000001'
const otherOwner = '00000000-0000-4000-8000-000000000002'
const task = '20000000-0000-4000-8000-000000000001'
const otherTask = '20000000-0000-4000-8000-000000000002'
const noteIds = [1, 2, 3, 4].map(n => `30000000-0000-4000-8000-00000000000${n}`)
const policy = { mode: 'existing', noteIds }
const paragraph = text => ({ type: 'paragraph', content: [{ type: 'text', text }] })
const source = { type: 'doc', content: [
  { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Mechanics' }] },
  paragraph('Original implementation'),
  { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Untouched section' }] },
  { type: 'paragraph', content: [{ type: 'text', text: 'Keep this rich formatting', marks: [{ type: 'bold' }, { type: 'link', attrs: { href: 'https://example.com/reference' } }] }] },
] }
const report = { implementationComplete: true, verificationComplete: true, changes: ['Implemented the fixture scope.'],
  decisions: ['Updated the existing guides.'], files: ['src/example.js'],
  checks: [{ name: 'isolated check', result: 'passed', details: 'Observed fixture result only.' }], limitations: [], commitSha: null }
const migrations = await Promise.all(['task-workflow.sql', 'mcp-completion.sql', 'mcp-documentation-editing.sql'].map(name =>
  readFile(new URL(`../database-local/${name}`, import.meta.url), 'utf8').catch(() => null)))
const integration = { skip: migrations.some(value => !value) && 'Supply the reviewed private database-local editing/completion/workflow SQL for isolated integration tests.' }

async function database() {
  const db = new PGlite()
  try {
    await db.exec(`
      create schema auth; create role authenticated; create role anon;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema public,auth to authenticated,anon;
      create table projects(id uuid primary key,user_id uuid not null,name text default 'Fixture',description text default '');
      create table tasks(id uuid primary key default gen_random_uuid(),project_id uuid not null references projects,title text not null,
        description text default '',status text not null default 'todo',implementation_notes text default '',created_at timestamptz default now(),updated_at timestamptz not null default now());
      create table notes(id uuid primary key default gen_random_uuid(),user_id uuid not null,project_id uuid references projects,folder_id uuid,title text not null,
        content jsonb not null,created_at timestamptz default now(),updated_at timestamptz not null default now());
      create table task_notes(task_id uuid references tasks on delete cascade,note_id uuid references notes on delete cascade,primary key(task_id,note_id));
      create table note_tags(note_id uuid references notes,tag_id uuid);
      create function no_te_set_updated_at_641() returns trigger language plpgsql as $$ begin new.updated_at=statement_timestamp();return new;end $$;
      create trigger no_te_updated_at_641 before insert or update on notes for each row execute function no_te_set_updated_at_641();
      create trigger no_te_updated_at_641 before insert or update on tasks for each row execute function no_te_set_updated_at_641();
      alter table projects enable row level security; alter table tasks enable row level security;
      alter table notes enable row level security; alter table task_notes enable row level security;
      create policy own_projects on projects to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
      create policy own_tasks on tasks to authenticated using(exists(select 1 from projects p where p.id=project_id and p.user_id=auth.uid()))
        with check(exists(select 1 from projects p where p.id=project_id and p.user_id=auth.uid()));
      create policy own_notes on notes to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid() and exists(select 1 from projects p where p.id=project_id and p.user_id=auth.uid()));
      create policy own_links on task_notes to authenticated using(exists(select 1 from tasks t where t.id=task_id) and exists(select 1 from notes n where n.id=note_id))
        with check(exists(select 1 from tasks t where t.id=task_id) and exists(select 1 from notes n where n.id=note_id));
      grant select,insert,update,delete on projects,tasks,notes,task_notes,note_tags to authenticated;
      insert into projects(id,user_id) values('${project}','${owner}'),('${foreign}','${otherOwner}');
      insert into tasks(id,project_id,title,implementation_notes) values('${task}','${project}','Current task','Original evidence'),('${otherTask}','${project}','Other task','');
    `)
    for (let i = 0; i < noteIds.length; i++) await db.query('insert into notes(id,user_id,project_id,folder_id,title,content) values($1,$2,$3,$4,$5,$6::jsonb)',
      [noteIds[i], owner, project, '40000000-0000-4000-8000-000000000001', ['Mechanics', 'Optimization', 'Animation and Design Choices', 'Bugs'][i], JSON.stringify(source)])
    await db.query('insert into task_notes values($1,$2)', [otherTask, noteIds[0]])
    await db.query('insert into note_tags values($1,$2)', [noteIds[0], randomUUID()])
    for (const sql of migrations) await db.exec(sql)
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner])
    await db.exec('set role authenticated')
    return db
  } catch (error) { await db.close(); throw error }
}

function transport(db) {
  return {
    async rpc(name, args) {
      try {
        let result
        if (name === 'no_te_update_documentation') result = await db.query('select public.no_te_update_documentation($1,$2::jsonb,$3) as result', [args.p_project_id, JSON.stringify(args.p_patch), args.p_operation_key])
        else if (name === 'no_te_complete_task_with_documents') result = await db.query('select public.no_te_complete_task_with_documents($1,$2,$3,$4,$5::jsonb,$6::jsonb) as result',
          [args.p_project_id, args.p_task_id, args.p_expected_revision, args.p_operation_key, JSON.stringify(args.p_report), JSON.stringify(args.p_updates)])
        else {
          assert.equal(name, 'no_te_complete_task')
          result = await db.query('select public.no_te_complete_task($1,$2,$3,$4,$5::jsonb) as result',
            [args.p_project_id, args.p_task_id, args.p_expected_revision, args.p_operation_key, JSON.stringify(args.p_report)])
        }
        return { data: result.rows[0].result }
      } catch (error) { return { data: null, error: { code: error.code, message: error.message } } }
    },
    from(table) {
      assert.ok(['projects', 'notes', 'tasks', 'task_workflow', 'task_notes'].includes(table))
      const filters = []; const values = []; let order; let range; let single = false
      const request = {
        select() { return request },
        eq(field, value) { assert.ok(['id', 'project_id', 'user_id', 'note_id', 'task_id'].includes(field)); values.push(value); filters.push(`${field}=$${values.length}`); return request },
        order(field) { assert.ok(['id', 'task_id', 'note_id'].includes(field)); order = field; return request },
        range(from, to) { range = [from, to]; return request },
        maybeSingle() { single = true; return request },
        async then(resolve, reject) {
          try {
            const query = `select to_jsonb(x) as item from (select * from public.${table}${filters.length ? ' where ' + filters.join(' and ') : ''}${order ? ' order by ' + order : ''}${range ? ` limit ${range[1] - range[0] + 1} offset ${range[0]}` : ''}) x`
            const rows = (await db.query(query, values)).rows.map(row => row.item)
            return resolve({ data: single ? rows[0] ?? null : rows })
          } catch (error) { return reject(error) }
        },
      }
      return request
    },
  }
}
const one = async (db, sql, args = []) => (await db.query(sql, args)).rows[0]
async function patch(db, id = noteIds[0]) {
  const revision = (await one(db, "select to_jsonb(updated_at)#>>'{}' as revision from notes where id=$1", [id])).revision
  return { noteId: id, expectedRevision: revision, edits: [{ fromBlock: 1, deleteCount: 1, blocks: [{ type: 'paragraph', text: 'Updated implementation' }] }] }
}

test('editing schema rejects owners, metadata, arbitrary rich JSON, stale-shaped revisions and overlapping block ranges', () => {
  const valid = { projectId: project, noteId: noteIds[0], expectedRevision: '2026-11-17T12:00:00.123456Z', operationKey: randomUUID(), edits: [{ fromBlock: 1, deleteCount: 1, blocks: [{ type: 'paragraph', text: 'Rewritten' }] }] }
  assert.ok(updateDocumentationSchema.safeParse(valid).success)
  for (const extra of [{ user_id: owner }, { folderId: randomUUID() }, { project_id: foreign }, { taskId: task }, { updated_at: '2026-01-01' }, { content: source }, { operationKey: 'fake' }, { expectedRevision: 'yesterday' }, { edits: [] },
    { edits: [{ fromBlock: 0, deleteCount: 2, blocks: [] }, { fromBlock: 1, deleteCount: 1, blocks: [] }] }]) assert.equal(updateDocumentationSchema.safeParse({ ...valid, ...extra }).success, false)
})

test('category policy blocks new guides, legacy completion and edits outside the allowlist without a write', async () => {
  const chain = { select() { return chain }, eq() { return chain }, async maybeSingle() { return { data: { id: project } } } }
  let writes = 0
  const service = createService({ client: { from: () => chain, rpc() { writes++; throw new Error('Must not write') } }, ensure: async () => ({ id: owner }) }, project, { documentationPolicy: policy })
  assert.deepEqual((await service.listProjects()).documentationPolicy, policy)
  await assert.rejects(service.createDocumentation({ projectId: project, title: 'Duplicate', blocks: [{ type: 'paragraph', text: 'No duplicate' }], operationKey: randomUUID() }), e => e.code === 'EXISTING_DOCUMENTS_REQUIRED')
  await assert.rejects(service.completeTask({ projectId: project, taskId: task, expectedRevision: '2026-11-17T12:00:00Z', report, operationKey: randomUUID() }), e => e.code === 'EXISTING_DOCUMENTS_REQUIRED')
  await assert.rejects(service.updateDocumentation({ projectId: project, noteId: randomUUID(), title: 'No', expectedRevision: '2026-11-17T12:00:00Z', operationKey: randomUUID() }), e => e.code === 'DOCUMENTATION_NOT_PERMITTED')
  await assert.rejects(service.completeTask({ projectId: project, taskId: task, expectedRevision: '2026-11-17T12:00:00Z', report, operationKey: randomUUID(), documentationUpdates: [
    { noteId: noteIds[0], expectedRevision: '2026-11-17T12:00:00Z', edits: [] },
    { noteId: randomUUID(), expectedRevision: '2026-11-17T12:00:00Z', edits: [] },
  ] }), e => e.code === 'DOCUMENTATION_NOT_PERMITTED')
  assert.equal(writes, 0, 'No rejected category request may reach an RPC')
  const config = { url: 'https://fixture.supabase.co', publishableKey: 'sb_publishable_fixture_only', mappings: [{ repository: 'C:/fixture', projectId: project, documentationPolicy: policy }] }
  assert.deepEqual(validateConfig(config).mappings[0].documentationPolicy, policy)
  for (const invalidIds of [[], [noteIds[0], noteIds[0]], ['not-a-uuid']]) {
    assert.throws(() => validateConfig({ ...config, mappings: [{ ...config.mappings[0], documentationPolicy: { mode: 'existing', noteIds: invalidIds } }] }))
  }
})

test('isolated existing-document edit preserves rich sections, metadata, task links, IDs and tags across retries/conflicts', integration, async () => {
  const db = await database()
  const service = createService({ client: transport(db), ensure: async () => ({ id: owner }) }, project)
  try {
    const before = await one(db, 'select to_jsonb(n) as note from notes n where id=$1', [noteIds[0]])
    const edit = { projectId: project, ...await patch(db), operationKey: randomUUID() }
    const saved = await service.updateDocumentation(edit)
    assert.equal(saved.note_id, noteIds[0])
    assert.equal(saved.content.content[1].content[0].text, 'Updated implementation')
    assert.deepEqual(saved.content.content[3], source.content[3])
    assert.equal(saved.folder_id, before.note.folder_id)
    assert.equal(saved.created_at, before.note.created_at)
    assert.equal(saved.task_linked, true)
    assert.equal((await one(db, 'select count(*)::int as n from note_tags')).n, 1)
    const current = await service.readDocumentation({ projectId: project, noteId: saved.note_id })
    assert.deepEqual(current.blockIndex.map(block => block.index), [0, 1, 2, 3])
    await db.query("update notes set title='Later human edit' where id=$1", [noteIds[0]])
    const replay = await service.updateDocumentation(edit)
    assert.equal(replay.replayed, true)
    assert.equal(replay.title, 'Later human edit')
    await assert.rejects(service.updateDocumentation({ ...edit, operationKey: randomUUID() }), e => e.code === 'DOCUMENTATION_REVISION_CONFLICT')
    await assert.rejects(service.updateDocumentation({ ...edit, title: 'Changed retry' }), e => e.code === 'IDEMPOTENCY_CONFLICT')
    assert.equal((await one(db, 'select count(*)::int as n from notes')).n, 4)
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [otherOwner])
    await assert.rejects(db.query('select public.no_te_update_documentation($1,$2::jsonb,$3)', [project, JSON.stringify(edit), randomUUID()]), /NOT_AUTHORIZED/)
    await db.exec('reset role; set role anon')
    await assert.rejects(db.query('select public.no_te_update_documentation($1,$2::jsonb,$3)', [project, '{}', randomUUID()]), /permission denied/)
  } finally { await db.close() }
})

test('isolated completion updates several categories atomically, records evidence on task and never creates notes', integration, async () => {
  const db = await database()
  const service = createService({ client: transport(db), ensure: async () => ({ id: owner }) }, project, { documentationPolicy: policy })
  try {
    const revision = (await one(db, "select to_jsonb(updated_at)#>>'{}' as revision from tasks where id=$1", [task])).revision
    const updates = await Promise.all(noteIds.map(id => patch(db, id)))
    const args = { projectId: project, taskId: task, expectedRevision: revision, operationKey: randomUUID(), report, documentationUpdates: updates }
    // A concurrent edit to one category must roll back all other category edits.
    await db.query("update notes set title='Concurrent category edit' where id=$1", [noteIds[3]])
    await assert.rejects(service.completeTask(args), e => e.code === 'DOCUMENTATION_REVISION_CONFLICT')
    assert.deepEqual((await one(db, 'select content from notes where id=$1', [noteIds[0]])).content, source)
    assert.equal((await one(db, 'select status from tasks where id=$1', [task])).status, 'todo')
    assert.equal((await one(db, 'select count(*)::int as n from task_notes')).n, 1)
    // Reconciliation is explicit in this fixture: inspect current note, retain
    // its changed title, then rebuild the reviewed edit plan.
    args.documentationUpdates[3] = await patch(db, noteIds[3])
    const done = await service.completeTask(args)
    assert.equal(done.completionConfirmed, true)
    assert.deepEqual([...done.note_ids].sort(), [...noteIds].sort())
    assert.equal((await one(db, 'select count(*)::int as n from notes')).n, 4)
    assert.equal((await one(db, 'select count(*)::int as n from task_notes')).n, 5)
    const saved = await one(db, 'select * from tasks where id=$1', [task])
    assert.match(saved.implementation_notes, /Original evidence[\s\S]*Implementation evidence[\s\S]*isolated check[\s\S]*uncommitted/)
    assert.equal(new Date(done.archives_at) - new Date(done.completed_at), 168 * 3600000)
    const replay = await service.completeTask(args)
    assert.equal(replay.replayed, true)
    assert.equal(replay.completed_at, done.completed_at)
    assert.equal((await one(db, 'select implementation_notes from tasks where id=$1', [task])).implementation_notes, saved.implementation_notes)
    await assert.rejects(transport(db).rpc('no_te_complete_task', { p_project_id: project, p_task_id: task, p_expected_revision: revision, p_operation_key: args.operationKey, p_report: report }).then(result => { if (result.error) throw new Error(result.error.message) }), /IDEMPOTENCY_CONFLICT/)
    await db.query("update tasks set status='todo' where id=$1", [task])
    assert.equal((await service.completeTask(args)).completionConfirmed, false)
    assert.equal((await one(db, 'select count(*)::int as n from notes')).n, 4)
  } finally { await db.close() }
})

test('MCP edit retry reconciles a lost response without duplicating notes or discarding later content', integration, async () => {
  const db = await database()
  const api = transport(db)
  const service = createService({ client: api, ensure: async () => ({ id: owner }) }, project)
  const server = createServer(service)
  const client = new Client({ name: 'editing-test', version: '1.0.0' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  try {
    await server.connect(a); await client.connect(b)
    const args = { projectId: project, ...await patch(db), operationKey: randomUUID() }
    const realRpc = api.rpc; let lose = true
    api.rpc = async (...params) => { const result = await realRpc(...params); if (lose) { lose = false; throw new Error('Lost response AFTER commit') } return result }
    const call = async input => { const r = await client.callTool({ name: 'update_documentation', arguments: input }); return { ...JSON.parse(r.content[0].text), isError: r.isError } }
    assert.equal((await call(args)).code, 'DOCUMENTATION_EDIT_UNCONFIRMED')
    const saved = await call(args)
    assert.equal(saved.isError, undefined)
    assert.equal(saved.replayed, true)
    assert.equal(saved.note_id, noteIds[0])
    assert.equal((await one(db, 'select count(*)::int as n from notes')).n, 4)
  } finally { await client.close(); await server.close(); await db.close() }
})

test('completion write failure rolls back edited documents, links, evidence and status', integration, async () => {
  const db = await database()
  const service = createService({ client: transport(db), ensure: async () => ({ id: owner }) }, project)
  try {
    const revision = (await one(db, "select to_jsonb(updated_at)#>>'{}' as revision from tasks where id=$1", [task])).revision
    const args = { projectId: project, taskId: task, expectedRevision: revision, operationKey: randomUUID(), report, documentationUpdates: [await patch(db)] }
    await db.exec(`reset role; create function reject_fixture_completion() returns trigger language plpgsql as $$ begin raise exception 'fixture late ledger failure'; end $$;
      create trigger reject_fixture_completion before insert on no_te_connector.completions for each row execute function reject_fixture_completion(); set role authenticated;`)
    await assert.rejects(service.completeTask(args))
    assert.deepEqual((await one(db, 'select content from notes where id=$1', [noteIds[0]])).content, source)
    const saved = await one(db, 'select status,implementation_notes from tasks where id=$1', [task])
    assert.deepEqual(saved, { status: 'todo', implementation_notes: 'Original evidence' })
    assert.equal((await one(db, 'select count(*)::int as n from task_notes')).n, 1)
    await db.exec('reset role; drop trigger reject_fixture_completion on no_te_connector.completions; set role authenticated')
    assert.equal((await service.completeTask(args)).completionConfirmed, true)
  } finally { await db.close() }
})

test('simultaneous edit retries agree, invalid ranges fail and deleted notes are never recreated', integration, async () => {
  const db = await database()
  const service = createService({ client: transport(db), ensure: async () => ({ id: owner }) }, project)
  try {
    const args = { projectId: project, ...await patch(db), operationKey: randomUUID() }
    const results = await Promise.all([service.updateDocumentation(args), service.updateDocumentation(args)])
    assert.deepEqual(results.map(result => result.replayed).sort(), [false, true])
    assert.equal(results[0].updated_at, results[1].updated_at)
    const invalid = { projectId: project, ...await patch(db), operationKey: randomUUID(), edits: [{ fromBlock: 99, deleteCount: 1, blocks: [] }] }
    await assert.rejects(service.updateDocumentation(invalid), e => e.code === 'DOCUMENTATION_EDIT_RANGE')
    // Use an unlinked category to test deletion without unrelated fixture tags.
    const deleted = { projectId: project, ...await patch(db, noteIds[3]), operationKey: randomUUID() }
    await service.updateDocumentation(deleted)
    await db.query('delete from notes where id=$1', [noteIds[3]])
    await assert.rejects(service.updateDocumentation(deleted), e => e.code === 'DOCUMENTATION_NOT_FOUND')
    assert.equal((await one(db, 'select count(*)::int as n from notes')).n, 3)
  } finally { await db.close() }
})

test('RPC independently rejects protected fields, foreign notes and cross-project completion', integration, async () => {
  const db = await database()
  try {
    const valid = await patch(db)
    for (const extra of [{ user_id: owner }, { folder_id: randomUUID() }, { content: source }, { project_id: foreign }]) {
      const result = await transport(db).rpc('no_te_update_documentation', { p_project_id: project, p_patch: { ...valid, ...extra }, p_operation_key: randomUUID() })
      assert.ok(result.error)
    }
    await db.exec('reset role')
    const foreignNote = randomUUID()
    await db.query('insert into notes(id,user_id,project_id,title,content) values($1,$2,$3,$4,$5::jsonb)', [foreignNote, otherOwner, foreign, 'Foreign', JSON.stringify(source)])
    await db.exec('set role authenticated')
    await assert.rejects(db.query('select public.no_te_update_documentation($1,$2::jsonb,$3)', [project, JSON.stringify({ ...valid, noteId: foreignNote }), randomUUID()]), /DOCUMENTATION_NOT_FOUND/)
    const result = await transport(db).rpc('no_te_complete_task_with_documents', { p_project_id: foreign, p_task_id: task, p_expected_revision: valid.expectedRevision, p_operation_key: randomUUID(), p_report: report, p_updates: [valid] })
    assert.match(result.error.message, /NOT_AUTHORIZED/)
    assert.equal((await one(db, 'select status from tasks where id=$1', [task])).status, 'todo')
  } finally { await db.close() }
})

test('missing editing setup and malformed saved confirmations produce useful errors', async () => {
  const chain = { select() { return chain }, eq() { return chain }, async maybeSingle() { return { data: { id: project } } } }
  const api = { from: () => chain, rpc: async () => ({ error: { code: 'PGRST202', message: 'Missing RPC' } }) }
  const service = createService({ client: api, ensure: async () => ({ id: owner }) }, project)
  const args = { projectId: project, noteId: noteIds[0], expectedRevision: '2026-11-17T12:00:00Z', title: 'Reviewed edit', operationKey: randomUUID() }
  await assert.rejects(service.updateDocumentation(args), e => e.code === 'MIGRATION_REQUIRED')
  api.rpc = async () => ({ data: { note_id: noteIds[0], title: 'False confirmation' } })
  await assert.rejects(service.updateDocumentation(args), e => e.code === 'DOCUMENTATION_EDIT_UNCONFIRMED')
})
