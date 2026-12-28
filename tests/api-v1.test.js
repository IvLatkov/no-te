import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { createHandler } from '../supabase/functions/v1/handler.ts'
import { literalPattern } from '../supabase/functions/v1/validation.ts'

const config = { url: 'https://api-v1-test.supabase.co', publishableKey: 'sb_publishable_test', gatewayKey: 'fixture'.repeat(8) }
const tokens = { alice: 'alice.payload.signature', bob: 'bob.payload.signature' }
const project = '10000000-0000-4000-8000-000000000001'
const row = (owner, suffix = '1') => ({ id: `${owner}-${suffix}`, user_id: owner, name: owner,
  title: owner, description: 'description', content: { type: 'doc', content: [] },
  project_id: project, folder_id: null, status: 'todo', implementation_notes: 'implementation',
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', private_field: 'PRIVATE' })

// Transport simulation uses the real supabase-js client. It is not a real
// Supabase Auth/PostgREST/RLS integration test; that has a separate opt-in suite.
function fixture({ authStatus = 200, quotaStatus = 204, dbStatus = 200, dbCode = '', delay = 0, rows = 2, dbData } = {}) {
  const calls = []
  const fetcher = async (input, init = {}) => {
    const url = new URL(String(input))
    const headers = new Headers(init.headers)
    const token = headers.get('authorization')?.replace(/^Bearer /, '')
    const owner = Object.keys(tokens).find(name => tokens[name] === token)
    calls.push({ url, headers, token, owner, method: init.method ?? 'GET', signal: init.signal })
    if (delay) await new Promise(resolve => setTimeout(resolve, delay))
    init.signal?.throwIfAborted()
    if (url.pathname === '/auth/v1/user') {
      const status = owner ? authStatus : 401
      return Response.json(status === 200 ? { id: owner, aud: 'authenticated', role: 'authenticated', is_anonymous: false }
        : { message: 'PRIVATE token failure', code: 'bad_jwt' }, { status })
    }
    assert.ok(url.pathname.startsWith('/rest/v1/'))
    if (url.pathname === '/rest/v1/rpc/note_v1_quota')
      return new Response(quotaStatus === 204 ? null : '{"message":"PRIVATE quota"}', { status: quotaStatus })
    if (dbStatus !== 200) return Response.json({ code: dbCode, message: 'PRIVATE note and token details' }, { status: dbStatus })
    return Response.json(dbData === undefined ? Array.from({ length: rows }, (_, i) => row(owner, String(i))) : dbData, { headers: { 'content-range': `0-${rows - 1}/*` } })
  }
  return { calls, handler: createHandler(config, fetcher), fetcher }
}

function request(path, token = tokens.alice, options = {}) {
  return new Request(`https://edge.example/functions/v1/v1/${path}`, {
    ...options, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers },
  })
}

test('API v1: throttling and quota outages stop the search before any data access', async () => {
  for (const quotaStatus of [429, 503]) {
    const { handler, calls } = fixture({ quotaStatus })
    const response = await handler(request('search?q=letters'))
    assert.equal(response.status, quotaStatus)
    assert.equal(calls.length, 2)
    assert.equal(calls[1].url.pathname, '/rest/v1/rpc/note_v1_quota')
    assert.equal(calls[1].token, tokens.alice)
    if (quotaStatus === 429) assert.equal(response.headers.get('retry-after'), '5')
    assert.doesNotMatch(await response.text(), /PRIVATE/)
  }
})

test('API v1: authenticated lists use explicit columns, JWT, ownership filters and bounded stable pages', async () => {
  const { handler, calls } = fixture()
  for (const resource of ['projects', 'tasks', 'notes']) {
    const response = await handler(request(`${resource}?limit=1&offset=2`))
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.ok(response.headers.get('x-request-id'))
    const result = await response.json()
    assert.deepEqual(result.meta, { limit: 1, offset: 2, has_more: true })
    assert.equal(result.data.length, 1)
    assert.equal(result.data[0].user_id, undefined)
    assert.equal(result.data[0].private_field, undefined)
    assert.equal(resource === 'notes' ? result.data[0].content.type : 'doc', 'doc')
    const call = calls.at(-1)
    assert.equal(call.url.pathname, `/rest/v1/${resource === 'tasks' ? 'task_workflow' : resource}`)
    assert.equal(call.url.searchParams.get('order'), 'created_at.asc,id.asc')
    assert.equal(call.url.searchParams.get('offset'), '2')
    assert.equal(call.url.searchParams.get('limit'), '2')
    assert.ok(!call.url.searchParams.get('select').includes('*'))
    assert.equal(call.url.searchParams.get('user_id'), resource === 'tasks' ? null : 'eq.alice')
  }
  assert.equal(calls.length, 9)
  for (const call of calls) {
    assert.equal(call.token, tokens.alice)
    assert.equal(call.headers.get('apikey'), config.publishableKey)
    assert.equal(call.headers.get('x-note-gateway'), call.url.pathname.startsWith('/rest/') && call.method === 'GET' ? config.gatewayKey : null)
    assert.equal(call.method, call.url.pathname === '/rest/v1/rpc/note_v1_quota' ? 'POST' : 'GET')
    assert.ok(call.signal)
  }
})

test('API v1: malformed successful backend payloads fail closed without leaking row values', async () => {
  for (const dbData of [null, {}, [null], [[]], ['PRIVATE backend value'], [123], [true]]) {
    const { handler } = fixture({ dbData })
    const response = await handler(request('projects'))
    assert.equal(response.status, 503)
    const body = await response.text()
    assert.ok(!body.includes('PRIVATE') && !body.includes(tokens.alice))
    assert.equal(JSON.parse(body).error.code, 'SERVICE_UNAVAILABLE')
  }
})

test('API v1: filters, defaults, empty results and last pages', async () => {
  const { handler, calls } = fixture({ rows: 0 })
  let response = await handler(request(`tasks?project_id=${project}&status=done`))
  assert.deepEqual(await response.json(), { data: [], meta: { limit: 20, offset: 0, has_more: false } })
  assert.equal(calls.at(-1).url.searchParams.get('project_id'), `eq.${project}`)
  assert.equal(calls.at(-1).url.searchParams.get('status'), 'eq.done')
  response = await handler(request('notes?project_id=null'))
  assert.equal(response.status, 200)
  assert.equal(calls.at(-1).url.searchParams.get('project_id'), 'is.null')
  const last = fixture({ rows: 1 })
  assert.equal((await (await last.handler(request('projects?limit=1'))).json()).meta.has_more, false)
})

test('API v1: missing, malformed, invalid and expired tokens never query the database', async () => {
  for (const token of [null, '', 'not-a-token', 'sb_publishable_test', 'invalid.payload.signature', 'expired.payload.signature']) {
    const { handler, calls } = fixture()
    const response = await handler(request('projects', token))
    assert.equal(response.status, 401)
    assert.equal(response.headers.get('www-authenticate'), 'Bearer')
    assert.ok(!(await response.text()).includes('PRIVATE'))
    assert.ok(calls.every(call => call.url.pathname === '/auth/v1/user'))
  }
  for (const authStatus of [401, 403, 429, 500]) {
    const { handler, calls } = fixture({ authStatus })
    assert.equal((await handler(request('notes'))).status, authStatus < 429 ? 401 : authStatus === 429 ? 429 : 503)
    assert.equal(calls.length, 1)
  }
})

test('API v1: rejects invalid, duplicate, unsupported and injection-shaped parameters', async () => {
  const paths = ['projects?limit=0', 'projects?limit=101', 'projects?limit=-1', 'projects?limit=1.5',
    'projects?limit=1e2', 'projects?limit=', 'projects?limit=01', 'projects?offset=-1',
    'projects?offset=10001', 'projects?offset=999999999999999999999', 'projects?limit=2&limit=3',
    'projects?user_id=bob', 'projects?select=*', 'projects?project_id=' + project,
    'tasks?project_id=null', 'tasks?project_id=eq.' + project, 'tasks?status=archived',
    'tasks?status=todo&status=done', 'notes?status=todo', 'notes?project_id=',
    'search', 'search?q=a', 'search?q=%20%20', 'search?q=ab%00cd', 'search?q=ab%0Acd', 'search?q=%0Ahello',
    'search?q=' + 'x'.repeat(201), 'search?q=hello&q=world', 'search?q=hello&status=done']
  const { handler, calls } = fixture()
  for (const path of paths) {
    assert.equal((await handler(request(path))).status, 400, path)
  }
  assert.ok(calls.every(call => call.url.pathname === '/auth/v1/user'))
  assert.equal((await handler(request('projects?limit=100&offset=10000'))).status, 200)
})

test('API v1: malformed and oversized requests are rejected before upstream work', async () => {
  const { handler, calls } = fixture()
  assert.equal((await handler(request('search?q=' + 'x'.repeat(5000)))).status, 414)
  assert.equal((await handler(request('projects?limit=invalid'))).status, 400)
  assert.equal((await handler(request('projects?select=*'))).status, 400)
  assert.equal(calls.length, 0, 'Invalid requests must not consume Auth or database requests')
  const response = await handler(request('projects'))
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('x-frame-options'), 'DENY')
  assert.equal(response.headers.get('content-security-policy'), "default-src 'none'; frame-ancestors 'none'")
})

test('API v1: search groups bounded pages, omits note bodies and safely quotes filter syntax', async () => {
  const { handler, calls } = fixture()
  const term = 'a%_*(),."\\[x]+?^$|{2}'
  const response = await handler(request(`search?q=${encodeURIComponent(term)}&limit=1&offset=4`))
  assert.equal(response.status, 200)
  const result = await response.json()
  assert.deepEqual(Object.keys(result.data), ['projects', 'tasks', 'notes'])
  for (const resource of ['projects', 'tasks', 'notes']) {
    assert.equal(result.data[resource].length, 1)
    assert.deepEqual(result.meta[resource], { limit: 1, offset: 4, has_more: true })
  }
  assert.equal(result.data.notes[0].content, undefined)
  assert.equal(calls.filter(call => call.url.pathname.endsWith('/note_v1_quota')).length, 1)
  const dbCalls = calls.filter(call => call.url.pathname.startsWith('/rest/') && call.method === 'GET')
  assert.equal(dbCalls.length, 3)
  const notes = dbCalls.find(call => call.url.pathname.endsWith('/notes'))
  assert.equal(notes.url.searchParams.get('title'), 'imatch.a%_\\*\\(\\),\\."\\\\\\[x\\]\\+\\?\\^\\$\\|\\{2\\}')
  assert.equal(notes.url.searchParams.get('or'), null)
  assert.ok(!notes.url.searchParams.get('select').split(',').includes('content'))
  // PostgREST quoted values use JSON-compatible quote/backslash escaping.
  // Decode each operand independently and verify no user syntax became a filter.
  for (const call of dbCalls.filter(call => call !== notes)) {
    const expression = call.url.searchParams.get('or')
    const operands = [...expression.matchAll(/([a-z_]+)\.imatch\.("(?:\\.|[^"\\])*")/g)]
    assert.equal(operands.length, call.url.pathname.endsWith('/projects') ? 2 : 3)
    assert.equal(expression, `(${operands.map(item => item[0]).join(',')})`)
    for (const operand of operands) assert.equal(JSON.parse(operand[2]), notes.url.searchParams.get('title').slice(7))
  }
})

test('API v1: actual PostgreSQL literal search semantics for wildcard, regex and filter characters', async () => {
  const db = new PGlite()
  try {
    const terms = ['100%', 'a_b', 'a*b', '**', '.*', 'a\\b', 'a"b', 'a,b', '(x)',
      '[x]', '{2}', 'a+b', 'a?b', '^a$', 'a|b', 'a.b', 'a:b', 'a&b', "a'b", 'Čakovec',
      'x),user_id.eq.other', 'a%_*(),."\\[x]+?^$|{2}', 'a/b', '\\d', '\\m', 'x-y', '=!', '😀hi']
    for (const term of terms) {
      const pattern = literalPattern(term)
      const { rows } = await db.query('select $1::text ~* $2::text as matches, $3::text ~* $2::text as unrelated',
        [`prefix ${term.toUpperCase()} suffix`, pattern, 'UNRELATED VALUE'])
      assert.equal(rows[0].matches, true, term)
      assert.equal(rows[0].unrelated, false, term)
    }
    for (const [term, decoy] of [['a_b', 'acb'], ['a*b', 'ab'], ['100%', '1000'], ['.*', 'anything'], ['a|b', 'a']]) {
      assert.equal((await db.query('select $1::text ~* $2::text as matches', [decoy, literalPattern(term)])).rows[0].matches, false)
    }
  } finally { await db.close() }
})

test('API v1: concurrent simulated users never share auth clients, credentials or response data', async () => {
  const { handler, calls } = fixture({ delay: 3 })
  await Promise.all(Array.from({ length: 30 }, async (_, i) => {
    const owner = i % 2 ? 'alice' : 'bob'
    const route = i % 3 ? 'tasks' : 'search?q=literal'
    const response = await handler(request(route, tokens[owner]))
    assert.equal(response.status, 200)
    const body = await response.json()
    const rows = Array.isArray(body.data) ? body.data : Object.values(body.data).flat()
    assert.ok(rows.every(item => item.id.startsWith(owner)))
  }))
  assert.equal(calls.filter(call => call.url.pathname === '/auth/v1/user').length, 30)
  for (const call of calls) {
    assert.ok(call.owner)
    assert.equal(call.token, tokens[call.owner])
    if (call.url.pathname.endsWith('/projects') || call.url.pathname.endsWith('/notes'))
      assert.equal(call.url.searchParams.get('user_id'), `eq.${call.owner}`)
  }
  assert.equal(new Set(calls.filter(call => call.url.pathname === '/auth/v1/user').map(call => call.signal)).size, 30)
})

test('API v1: read-only routes, CORS allowlist and preflight do not issue database writes', async () => {
  const { fetcher, calls } = fixture()
  const handler = createHandler({ ...config, allowedOrigins: ['https://allowed.example'] }, fetcher)
  for (const method of ['POST', 'PATCH', 'PUT', 'DELETE', 'HEAD', 'OPTIONS']) {
    const response = await handler(request('projects', tokens.alice, { method }))
    assert.equal(response.status, method === 'OPTIONS' ? 400 : 405)
    assert.equal(response.headers.get('allow'), 'GET, OPTIONS')
  }
  assert.equal((await handler(request('other'))).status, 404)
  assert.equal((await handler(request('../v2/projects'))).status, 404)
  assert.equal((await handler(request('projects', tokens.alice, { headers: { Origin: 'https://denied.example' } }))).status, 403)
  const preflight = await handler(request('projects', null, { method: 'OPTIONS', headers: {
    Origin: 'https://allowed.example', 'Access-Control-Request-Method': 'GET',
    'Access-Control-Request-Headers': 'authorization, apikey',
  } }))
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://allowed.example')
  assert.equal(calls.length, 0)
})

test('API v1: errors are sanitized and timeout cancels auth/data fetches', async () => {
  for (const [dbStatus, dbCode, expected] of [[401, '', 401], [403, '42501', 403], [400, '57014', 504],
    [400, '42703', 500], [429, '', 429], [500, '', 503]]) {
    const { handler } = fixture({ dbStatus, dbCode })
    const response = await handler(request('projects'))
    assert.equal(response.status, expected)
    const text = await response.text()
    assert.ok(!text.includes('PRIVATE') && !text.includes(tokens.alice))
  }
  const { fetcher, calls } = fixture({ delay: 20 })
  const handler = createHandler({ ...config, timeoutMs: 1 }, fetcher)
  assert.equal((await handler(request('projects'))).status, 504)
  assert.equal(calls.length, 1)
  assert.ok(calls[0].signal.aborted)
  const offline = createHandler(config, async () => { throw new Error('PRIVATE token network') })
  assert.equal((await offline(request('projects'))).status, 503)
})

test('API v1: reject privileged configuration and retain gateway verification', async () => {
  for (const publishableKey of ['sb_secret_private', 'service-role', 'eyJhbGci.secret.signature', ''])
    assert.throws(() => createHandler({ ...config, publishableKey }), /Invalid public/)
  for (const url of ['http://remote.example', 'https://user:password@example.com', 'https://example.com/path'])
    assert.throws(() => createHandler({ ...config, url }), /Invalid public/)
  const toml = await readFile(new URL('../supabase/config.toml', import.meta.url), 'utf8')
  assert.match(toml, /\[functions\.v1\][\s\S]*verify_jwt\s*=\s*true/)
  for (const file of ['auth.ts', 'queries.ts', 'handler.ts', 'index.ts']) {
    const source = await readFile(new URL(`../supabase/functions/v1/${file}`, import.meta.url), 'utf8')
    assert.doesNotMatch(source, /console\.(?:log|error|warn)|SUPABASE_SERVICE_ROLE_KEY|\.rpc\((?!'note_v1_quota'\))|\.insert\(|\.update\(|\.delete\(/)
  }
})
