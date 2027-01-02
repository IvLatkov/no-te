import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { CLOUD_BACKUP_FIELDS, validateCloudBackup } from '../src/data/cloudBackup.js'
import { cloudRestoreFixture, restoreOwner, restoreOther } from './helpers/cloudRestoreFixture.js'

const workflow = await readFile(new URL('../database-local/task-workflow.sql', import.meta.url), 'utf8').catch(() => null)
const migration = await readFile(new URL('../database-local/cloud-backup-restore.sql', import.meta.url), 'utf8').catch(() => null)
const isolated = { skip: (!workflow || !migration) && 'Supply reviewed private workflow and cloud-backup-restore SQL for isolated transactional tests.' }

async function database() {
  const db = new PGlite()
  try {
    await db.exec(`
      create schema auth;
      create role authenticated; create role anon;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema public,auth to authenticated,anon;
      create table public.projects(id uuid primary key default gen_random_uuid(),user_id uuid not null default auth.uid(),name text not null,description text not null default '',created_at timestamptz not null default now(),updated_at timestamptz not null default now());
      create table public.tasks(id uuid primary key default gen_random_uuid(),project_id uuid not null references public.projects on delete cascade,title text not null,description text not null default '',status text not null default 'todo',implementation_notes text not null default '',created_at timestamptz not null default now(),updated_at timestamptz not null default now());
      create table public.folders(id uuid primary key default gen_random_uuid(),user_id uuid not null default auth.uid(),project_id uuid references public.projects,parent_folder_id uuid references public.folders,name text not null,created_at timestamptz not null default now(),updated_at timestamptz not null default now());
      create table public.notes(id uuid primary key default gen_random_uuid(),user_id uuid not null default auth.uid(),project_id uuid references public.projects,folder_id uuid references public.folders,title text not null,content jsonb not null,created_at timestamptz not null default now(),updated_at timestamptz not null default now());
      create table public.tags(id uuid primary key default gen_random_uuid(),user_id uuid not null default auth.uid(),name text not null,color text not null,created_at timestamptz not null default now(),updated_at timestamptz not null default now());
      create unique index tags_user_name_unique on public.tags(user_id,lower(name));
      create table public.task_notes(task_id uuid references public.tasks on delete cascade,note_id uuid references public.notes,created_at timestamptz not null default now(),primary key(task_id,note_id));
      create table public.task_tags(task_id uuid references public.tasks on delete cascade,tag_id uuid references public.tags,created_at timestamptz not null default now(),primary key(task_id,tag_id));
      create table public.note_tags(note_id uuid references public.notes,tag_id uuid references public.tags,created_at timestamptz not null default now(),primary key(note_id,tag_id));
      do $$ declare t text; begin
        foreach t in array array['projects','tasks','folders','notes','tags','task_notes','task_tags','note_tags'] loop
          execute format('alter table public.%I enable row level security',t);
          execute format('grant select,insert,update,delete on public.%I to authenticated',t);
        end loop;
        foreach t in array array['projects','folders','notes','tags'] loop
          execute format('create policy own on public.%I to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid())',t);
        end loop;
      end $$;
      create policy own on public.tasks to authenticated using(exists(select 1 from public.projects p where p.id=project_id and p.user_id=auth.uid())) with check(exists(select 1 from public.projects p where p.id=project_id and p.user_id=auth.uid()));
      create policy own on public.task_notes to authenticated using(exists(select 1 from public.tasks t where t.id=task_id) and exists(select 1 from public.notes n where n.id=note_id)) with check(exists(select 1 from public.tasks t where t.id=task_id) and exists(select 1 from public.notes n where n.id=note_id));
      create policy own on public.task_tags to authenticated using(exists(select 1 from public.tasks t where t.id=task_id) and exists(select 1 from public.tags x where x.id=tag_id)) with check(exists(select 1 from public.tasks t where t.id=task_id) and exists(select 1 from public.tags x where x.id=tag_id));
      create policy own on public.note_tags to authenticated using(exists(select 1 from public.notes n where n.id=note_id) and exists(select 1 from public.tags x where x.id=tag_id)) with check(exists(select 1 from public.notes n where n.id=note_id) and exists(select 1 from public.tags x where x.id=tag_id));
      insert into public.projects(user_id,name) values('${restoreOwner}','Existing owner project'),('${restoreOther}','Foreign project');
      insert into public.tags(user_id,name,color) values('${restoreOther}','Keep tag','#000000');
    `)
    await db.exec(workflow)
    await db.exec(migration)
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [restoreOwner])
    await db.exec('set role authenticated')
    return db
  } catch (error) { await db.close(); throw error }
}
const restore = async (db, backup, key = crypto.randomUUID()) => (await db.query('select public.no_te_restore_cloud_backup($1::jsonb,$2::uuid) as result', [JSON.stringify(backup), key])).rows[0].result
async function snapshot(db) {
  const data = {}
  for (const [table, fields] of Object.entries(CLOUD_BACKUP_FIELDS)) data[table] = (await db.query(`select ${fields} from public.${table} order by ${fields.split(',')[0]}`)).rows
  // Match a downloaded file rather than the driver's Date objects.
  return JSON.parse(JSON.stringify(data))
}

test('isolated cloud restore round-trip remaps IDs, preserves rich JSON and relationships, and never overwrites existing records', isolated, async () => {
  const db = await database()
  try {
    const backup = cloudRestoreFixture()
    const existing = await snapshot(db)
    const expected = validateCloudBackup(backup).counts
    const result = await restore(db, backup)
    assert.deepEqual(result.counts, expected)
    assert.equal(result.replayed, false)
    const after = await snapshot(db)
    assert.deepEqual(after.projects.find(row => row.name === 'Existing owner project'), existing.projects[0])
    assert.equal(after.projects.length, 2)
    assert.equal(after.notes.length, 2)
    const note = after.notes.find(row => row.title === 'Rich note')
    assert.deepEqual(note.content, backup.data.notes[0].content)
    assert.notEqual(note.id, 'n')
    assert.equal(note.user_id, restoreOwner)
    const project = after.projects.find(row => row.name === 'Restored project')
    assert.equal(note.project_id, project.id)
    const child = after.folders.find(row => row.name === 'Child')
    const root = after.folders.find(row => row.name === 'Root')
    assert.equal(note.folder_id, child.id)
    assert.equal(child.parent_folder_id, root.id)
    const todo = after.tasks.find(row => row.title === 'Todo')
    const done = after.tasks.find(row => row.title === 'Done')
    assert.equal(todo.completed_at, null)
    assert.equal(todo.implementation_notes, 'Keep decisions')
    assert.equal(done.status, 'done')
    assert.notEqual(done.completed_at, backup.data.tasks[1].completed_at)
    assert.equal(Date.parse(done.archives_at) - Date.parse(done.completed_at), 168 * 3600000)
    assert.ok(after.task_notes.some(row => row.task_id === todo.id && row.note_id === note.id))
    assert.equal(after.note_tags[0].tag_id, after.tags[0].id)
    assert.equal(after.task_tags[0].tag_id, after.tags[0].id)
    const exported = { ...backup, data: after }
    validateCloudBackup(exported, restoreOwner)
    await restore(db, exported)
    const twice = await snapshot(db)
    assert.equal(twice.notes.filter(row => row.title === note.title).length, 2)
    assert.equal(twice.tags.length, 1, 'matching owner tag is reused without an update')
  } finally { await db.close() }
})

test('isolated cloud restore rejects hostile input and rolls back all rows, including late link failures', isolated, async () => {
  const db = await database()
  try {
    const before = await snapshot(db)
    const mutations = [
      b => { b.ownerId = restoreOther },
      b => { b.data.notes[0].user_id = restoreOther },
      b => { b.data.notes[0].content.content.push({}) },
      b => { b.data.notes[0].folder_id = 'missing' },
      b => { b.data.task_tags[0].tag_id = 'missing' },
      b => { b.data.task_notes.push(b.data.task_notes[0]) },
      b => { b.data.folders[1].parent_folder_id = 'child' },
      b => { b.data.tasks[0].status = 'deleted' },
      b => { b.data.projects.push(b.data.projects[0]) },
      b => { b.data.tasks[0].completed_at = 'not-a-date' },
      b => { b.data.tasks[0].project_id = before.projects[0].id },
      b => {
        b.data.projects.push({ ...b.data.projects[0], id: 'other' })
        b.data.folders[0].project_id = 'other'
      },
      b => {
        b.data.folders.push({ ...b.data.folders[0], id: 'third', parent_folder_id: 'child' }, { ...b.data.folders[0], id: 'fourth', parent_folder_id: 'third' })
      },
      b => { b.data.projects = Array.from({ length: 10001 }, (_, i) => ({ ...b.data.projects[0], id: `p-${i}` })) },
      b => { b.data.projects[0].access_token = 'not allowed' },
      b => { b.data.notes[0].created_at = 123 },
      b => { b.data.notes[0].content.content[0].content[0].marks = [{}] },
    ]
    for (const mutate of mutations) {
      const backup = cloudRestoreFixture()
      mutate(backup)
      await assert.rejects(restore(db, backup))
      assert.deepEqual(await snapshot(db), before)
      assert.equal((await db.query('select count(*)::int as n from no_te_backup.restores')).rows[0].n, 0)
    }
  } finally { await db.close() }
})

test('isolated restore retries reconcile a lost response, reject conflicting content and never recreate deleted copies', isolated, async () => {
  const db = await database()
  try {
    const backup = cloudRestoreFixture()
    const key = crypto.randomUUID()
    const original = await restore(db, backup, key)
    const before = await snapshot(db)
    assert.deepEqual(await restore(db, backup, key), { ...original, replayed: true })
    assert.deepEqual(await snapshot(db), before)
    backup.data.projects[0].name = 'Different content'
    await assert.rejects(restore(db, backup, key), error => error.code === 'NT409')
    backup.data.projects[0].name = 'Restored project'
    await db.exec('delete from public.note_tags; delete from public.task_notes; delete from public.task_tags; delete from public.notes; delete from public.folders where parent_folder_id is not null; delete from public.folders; delete from public.projects where name=\'Restored project\';')
    assert.equal((await restore(db, backup, key)).replayed, true)
    assert.equal((await snapshot(db)).notes.length, 0)
  } finally { await db.close() }
})

test('isolated late ledger failure rolls back restore; tag conflicts and cross-account requests cannot modify existing records', isolated, async () => {
  const db = await database()
  try {
    const backup = cloudRestoreFixture()
    await db.exec(`reset role; create function no_te_backup.reject_ledger() returns trigger language plpgsql as $$ begin raise exception 'late failure'; end $$; create trigger reject_ledger before insert on no_te_backup.restores for each row execute function no_te_backup.reject_ledger(); set role authenticated;`)
    const before = await snapshot(db)
    const key = crypto.randomUUID()
    await assert.rejects(restore(db, backup, key), /late failure/)
    assert.deepEqual(await snapshot(db), before)
    await db.exec('reset role; drop trigger reject_ledger on no_te_backup.restores; set role authenticated;')
    assert.equal((await restore(db, backup, key)).replayed, false)
    const after = await snapshot(db)
    backup.data.tags[0].color = '#000000'
    await assert.rejects(restore(db, backup), error => error.code === 'NT422')
    assert.deepEqual(await snapshot(db), after)
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [restoreOther])
    await assert.rejects(restore(db, cloudRestoreFixture()))
    assert.equal((await snapshot(db)).projects.length, 1)
    await db.exec('reset role; set role anon;')
    await assert.rejects(restore(db, cloudRestoreFixture()), /permission denied/)
  } finally { await db.close() }
})
