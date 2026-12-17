import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createAccountService } from '../connector/account.js'
import { createServer } from '../connector/server.js'
import { validateConfig } from '../connector/config.js'

const first = 'aaaaaaaa-0000-4000-8000-000000000001'
const second = 'bbbbbbbb-0000-4000-8000-000000000002'
const outside = 'cccccccc-0000-4000-8000-000000000003'
const category = 'dddddddd-0000-4000-8000-000000000004'
const owner = 'verified-owner'

function fixture() {
  const calls = []
  const projects = [{ id: first, name: 'Game' }, { id: second, name: 'No-Te' }]
  const auth = {
    async ensure() { return { id: owner } },
    client: {
      from(table) {
        const call = { table, filters: [] }
        calls.push(call)
        const query = {
          select(columns) { call.columns = columns; return query },
          eq(key, value) { call.filters.push([key, value]); return query },
          ilike(key, value) { call.search = [key, value]; return query },
          order() { return query },
          async range(from, to) {
            call.range = [from, to]
            return { data: table === 'projects' ? projects : [] }
          },
          async maybeSingle() {
            const id = call.filters.find(([key]) => key === 'id')?.[1]
            return { data: projects.find(project => project.id === id) || null }
          },
        }
        return query
      },
      async rpc(name, args) {
        calls.push({ rpc: name, args })
        return { error: { code: 'PGRST202' } }
      },
    },
  }
  return { auth, calls, projects }
}

test('account discovery lists owned projects with literal name search and bounded pagination', async () => {
  const { auth, calls, projects } = fixture()
  const service = createAccountService(auth)
  const result = await service.listProjects({ query: 'No%_Te', offset: 50 })
  assert.equal(result.scope, 'account')
  assert.deepEqual(result.projects.map(project => project.id), [first, second])
  assert.deepEqual(calls[0].filters, [['user_id', owner]])
  assert.deepEqual(calls[0].search, ['name', '%No\\%\\_Te%'])
  assert.deepEqual(calls[0].range, [50, 99])
  assert.equal(result.nextOffset, null)
  projects.push(...Array.from({ length: 48 }, () => ({ id: randomUUID(), name: 'Project' })))
  assert.equal((await service.listProjects()).nextOffset, 50)
})

test('account calls select either owned project and verify ownership on every operation', async () => {
  const { auth, calls } = fixture()
  const service = createAccountService(auth)
  await service.listTasks({ projectId: first })
  await service.listTasks({ projectId: second.toUpperCase() })
  const lookups = calls.filter(call => call.table === 'projects')
  assert.deepEqual(lookups.map(call => call.filters), [
    [['id', first], ['user_id', owner]],
    [['id', second], ['user_id', owner]],
  ])
  assert.deepEqual(calls.filter(call => call.table === 'task_workflow').map(call => call.filters), [
    [['project_id', first]], [['project_id', second]],
  ])
  const start = calls.length
  await assert.rejects(service.listTasks({ projectId: outside }), error => error.code === 'NOT_AUTHORIZED')
  assert.equal(calls.length, start + 1)
  await assert.rejects(service.listTasks({}), error => error.code === 'PROJECT_REQUIRED')
  assert.equal(calls.length, start + 1)
})

test('account access preserves category restrictions even when project UUID casing changes', async () => {
  const { auth, calls } = fixture()
  const policy = { mode: 'existing', noteIds: [category] }
  const service = createAccountService(auth, { mappings: [{ projectId: first, documentationPolicy: policy }] })
  const listed = await service.listProjects()
  assert.deepEqual(listed.projects[0].documentationPolicy, policy)
  assert.equal(listed.projects[1].documentationPolicy, null)
  const create = { projectId: first.toUpperCase(), title: 'Blocked', blocks: [{ type: 'paragraph', text: 'Not permitted' }], operationKey: randomUUID() }
  await assert.rejects(service.createDocumentation(create), error => error.code === 'EXISTING_DOCUMENTS_REQUIRED')
  await assert.rejects(service.updateDocumentation({ projectId: first.toUpperCase(), noteId: outside, expectedRevision: '2026-12-17T10:00:00Z', title: 'Blocked', operationKey: randomUUID() }), error => error.code === 'DOCUMENTATION_NOT_PERMITTED')
  const completion = {
    projectId: first, taskId: first, expectedRevision: '2026-12-17T10:00:00Z', operationKey: randomUUID(),
    report: { implementationComplete: true, verificationComplete: true, changes: ['Fixture only'], decisions: [], files: [], checks: [{ name: 'fixture', result: 'passed', details: 'Testing rejection before write' }], limitations: [], commitSha: null },
  }
  await assert.rejects(service.completeTask(completion), error => error.code === 'EXISTING_DOCUMENTS_REQUIRED')
  await assert.rejects(service.completeTask({ ...completion, documentationUpdates: [
    { noteId: category, expectedRevision: completion.expectedRevision, edits: [] },
    { noteId: outside, expectedRevision: completion.expectedRevision, edits: [] },
  ] }), error => error.code === 'DOCUMENTATION_NOT_PERMITTED')
  assert.equal(calls.filter(call => call.rpc).length, 0)
  await assert.rejects(service.createDocumentation({ ...create, projectId: second }), error => error.code === 'MIGRATION_REQUIRED')
  assert.equal(calls.filter(call => call.rpc).length, 1, 'Unrestricted owned project reaches the existing creation RPC')
})

test('multiple repository policies cannot widen account-wide documentation permissions', async () => {
  const { auth, calls } = fixture()
  const service = createAccountService(auth, { mappings: [
    { projectId: first, documentationPolicy: { mode: 'existing', noteIds: [category, second] } },
    { projectId: first.toUpperCase(), documentationPolicy: { mode: 'existing', noteIds: [category] } },
  ] })
  assert.deepEqual((await service.listProjects()).projects[0].documentationPolicy.noteIds, [category])
  await assert.rejects(service.updateDocumentation({ projectId: first, noteId: second, expectedRevision: '2026-12-17T10:00:00Z', title: 'Blocked', operationKey: randomUUID() }), error => error.code === 'DOCUMENTATION_NOT_PERMITTED')
  assert.equal(calls.filter(call => call.rpc).length, 0)
})

test('account MCP exposes searchable discovery and preserves explicit project selection', async () => {
  const { auth } = fixture()
  const server = createServer(createAccountService(auth), { scope: 'account' })
  const client = new Client({ name: 'account-test', version: '1.0.0' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  try {
    await server.connect(a)
    await client.connect(b)
    const tools = (await client.listTools()).tools
    assert.equal(tools.length, 9)
    const result = await client.callTool({ name: 'list_projects', arguments: { query: 'No-Te', offset: 0 } })
    assert.equal(JSON.parse(result.content[0].text).scope, 'account')
    const missing = await client.callTool({ name: 'list_tasks', arguments: {} })
    assert.equal(missing.isError, true)
  } finally { await client.close(); await server.close() }
})

test('account-only private configuration requires no repository mappings and still rejects privileged keys', () => {
  const config = { url: 'https://fixture.supabase.co', publishableKey: 'sb_publishable_fixture_only' }
  assert.deepEqual(validateConfig(config).mappings, [])
  assert.throws(() => validateConfig({ ...config, publishableKey: 'sb_secret_forbidden' }))
})

test('real account-mode stdio starts from an unmapped directory with no repository mappings', async () => {
  const temp = await mkdtemp(path.join(tmpdir(), 'no-te-account-stdio-'))
  const directory = path.join(temp, 'NoTe', 'mcp')
  await mkdir(directory, { recursive: true })
  await writeFile(path.join(directory, 'config.json'), JSON.stringify({
    url: 'https://fixture.supabase.co', publishableKey: 'sb_publishable_test_fixture', mappings: [],
  }))
  const transport = new StdioClientTransport({
    command: process.execPath, args: [path.resolve('connector/cli.js'), 'serve', '--account'], cwd: temp,
    env: { ...process.env, LOCALAPPDATA: temp, NO_TE_MCP_SESSION: JSON.stringify({ access_token: 'fixture', refresh_token: 'fixture' }) },
    stderr: 'pipe',
  })
  const client = new Client({ name: 'account-stdio-test', version: '1.0.0' })
  try {
    await client.connect(transport)
    const tools = (await client.listTools()).tools
    assert.equal(tools.length, 9)
    assert.ok(tools.find(tool => tool.name === 'list_projects').inputSchema.properties.query)
    const rejected = await client.callTool({ name: 'list_tasks', arguments: {} })
    assert.equal(rejected.isError, true)
  } finally {
    await client.close()
    assert.ok(path.resolve(temp).startsWith(path.resolve(tmpdir()) + path.sep))
    await rm(temp, { recursive: true, force: true })
  }
})
