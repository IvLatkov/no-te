import test from 'node:test'
import assert from 'node:assert/strict'

const enabled = process.env.API_V1_INTEGRATION === '1'
const missingSetup = 'Not executed: set API_V1_INTEGRATION=1 and the non-production two-account fixture variables documented in docs/api-v1.md.'

test('API v1 real gateway/Auth/PostgREST/RLS integration', { skip: !enabled && missingSetup }, async t => {
  function required(name) {
    const value = process.env[name]
    assert.ok(value, `Missing integration configuration: ${name}`)
    return value
  }
  const supabaseUrl = new URL(required('API_V1_TEST_SUPABASE_URL'))
  const baseUrl = new URL(required('API_V1_TEST_BASE_URL'))
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(supabaseUrl.hostname)
  assert.ok(local || process.env.API_V1_TEST_NONPRODUCTION === 'true', 'Explicit non-production acknowledgement required for a hosted test environment.')
  assert.ok(![supabaseUrl.hostname, baseUrl.hostname].some(host => host.includes('eevvvhusgpkeynnduzlp')), 'This suite must not target the linked production project.')
  assert.ok(local || supabaseUrl.protocol === 'https:')
  assert.equal(baseUrl.origin, supabaseUrl.origin, 'Use the native Edge Functions URL on the test project.')
  assert.equal(baseUrl.pathname.replace(/\/$/, ''), '/functions/v1/v1')
  assert.ok(!baseUrl.username && !baseUrl.password && !supabaseUrl.username && !supabaseUrl.password)
  const key = required('API_V1_TEST_PUBLISHABLE_KEY')
  assert.ok(key.startsWith('sb_publishable_'), 'Only publishable keys are allowed.')
  const accounts = ['A', 'B'].map(label => ({
    token: required(`API_V1_TEST_${label}_TOKEN`),
    project: required(`API_V1_TEST_${label}_PROJECT_ID`),
    task: required(`API_V1_TEST_${label}_TASK_ID`),
    note: required(`API_V1_TEST_${label}_NOTE_ID`),
    marker: required(`API_V1_TEST_${label}_MARKER`),
  }))
  const expired = required('API_V1_TEST_EXPIRED_TOKEN')
  const suffix = ' %_*(),."\\[x]+?^$|{2}'
  assert.notEqual(accounts[0].marker, accounts[1].marker)
  for (const account of accounts) assert.ok(account.marker.endsWith(suffix), 'Fixture marker must end with the documented literal-search suffix.')

  async function get(path, token, method = 'GET') {
    const response = await fetch(`${baseUrl.href.replace(/\/$/, '')}/${path}`, {
      method, headers: { apikey: key, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      signal: AbortSignal.timeout(15000),
    })
    let body
    try { body = await response.json() } catch { assert.fail('API returned a non-JSON response.') }
    return { status: response.status, headers: response.headers, body }
  }
  for (const account of accounts) {
    const response = await fetch(new URL('/auth/v1/user', supabaseUrl), {
      headers: { apikey: key, Authorization: `Bearer ${account.token}` }, signal: AbortSignal.timeout(15000),
    })
    assert.equal(response.status, 200, 'Test access token must authenticate against the test project.')
    account.userId = (await response.json()).id
  }
  assert.notEqual(accounts[0].userId, accounts[1].userId, 'Two distinct real Auth accounts are required.')
  await t.test('protected reads require the gateway and retain account isolation', async () => {
    for (const account of accounts) {
      const headers = { apikey: key, Authorization: `Bearer ${account.token}` }
      const query = '/projects?select=id&limit=100'
      for (const method of ['GET', 'HEAD']) {
        const request = { method, headers, redirect: 'error', signal: AbortSignal.timeout(15000) }
        const direct = await fetch(new URL('/rest/v1' + query, supabaseUrl), request)
        assert.equal(direct.status, 403)
        await direct.body?.cancel()
        const allowed = await fetch(new URL('/functions/v1/data-read' + query, supabaseUrl), request)
        assert.equal(allowed.status, 200)
        assert.equal(allowed.headers.has('x-note-gateway'), false)
        if (method === 'GET') {
          const projects = await allowed.json()
          assert.ok(projects.some(row => row.id === account.project))
          assert.ok(!projects.some(row => row.id === accounts.find(other => other !== account).project))
        }
      }
    }
  })
  await t.test('protected writes, safe no-op operations, query and payload limits', async () => {
    const headers = { apikey: key, Authorization: `Bearer ${accounts[0].token}`, 'content-type': 'application/json', prefer: 'return=representation' }
    const target = '/projects?id=eq.' + crypto.randomUUID()
    const send = async (path, method, body, status) => {
      const response = await fetch(new URL(path, supabaseUrl), {
        method, headers, body, redirect: 'error', signal: AbortSignal.timeout(15000),
      })
      assert.equal(response.status, status, method + ' expected ' + status)
      assert.equal(response.headers.has('x-note-gateway'), false)
      if (status === 200) assert.deepEqual(await response.json(), [])
      else await response.body?.cancel()
    }
    const gateway = '/functions/v1/data-read'
    for (const method of ['PATCH', 'DELETE']) {
      const body = method === 'PATCH' ? JSON.stringify({ name: 'No-op' }) : undefined
      await send('/rest/v1' + target, method, body, 403)
      await send(gateway + target, method, body, 200)
    }
    await send('/rest/v1/rpc/note_read_quota', 'POST', '{}', 403)
    await send(gateway + '/projects?select=id&limit=501', 'GET', undefined, 400)
    await send(gateway + target, 'PATCH', JSON.stringify({ name: 'a'.repeat(2 * 1024 * 1024) }), 413)
  })
  const expiredParts = expired.split('.')
  assert.equal(expiredParts.length, 3, 'Supply a genuine expired test-project JWT.')
  let expiredClaims
  try { expiredClaims = JSON.parse(Buffer.from(expiredParts[1], 'base64url').toString('utf8')) }
  catch { assert.fail('Expired-token fixture must have valid JWT claims.') }
  assert.ok(Number.isInteger(expiredClaims.exp) && expiredClaims.exp * 1000 < Date.now(), 'Expired-token fixture must have an elapsed expiry.')
  assert.ok(accounts.some(account => account.userId === expiredClaims.sub), 'Expired-token fixture must belong to one of the two test accounts.')

  await t.test('authenticated lists and project/status filters return known fixtures', async () => {
    for (const account of accounts) {
      for (const resource of ['projects', 'tasks', 'notes']) {
        const path = resource === 'projects' ? 'projects?limit=100'
          : `${resource}?project_id=${account.project}&limit=100`
        const result = await get(path, account.token)
        assert.equal(result.status, 200)
        const expected = resource === 'projects' ? account.project : resource === 'tasks' ? account.task : account.note
        assert.ok(result.body.data.some(row => row.id === expected), 'Known fixture must be present; empty results are insufficient evidence.')
        assert.equal(result.headers.get('cache-control'), 'no-store')
        assert.ok(result.body.data.every(row => !Object.hasOwn(row, 'user_id')))
      }
      for (const status of ['todo', 'done']) {
        const result = await get(`tasks?project_id=${account.project}&status=${status}`, account.token)
        assert.equal(result.status, 200)
        assert.ok(result.body.data.every(row => row.status === status))
      }
    }
  })

  await t.test('gateway rejects missing, malformed, tampered and real expired tokens', async () => {
    const token = accounts[0].token
    const parts = token.split('.')
    assert.equal(parts.length, 3)
    parts[2] = `${parts[2][0] === 'a' ? 'b' : 'a'}${parts[2].slice(1)}`
    for (const invalid of [null, 'invalid', parts.join('.'), expired]) {
      for (const path of ['projects', 'tasks', 'notes', 'search?q=literal'])
        assert.equal((await get(path, invalid)).status, 401)
    }
  })

  await t.test('cross-user filters and search respect real RLS in both directions', async () => {
    for (let i = 0; i < accounts.length; i++) {
      const owner = accounts[i], other = accounts[1 - i]
      for (const resource of ['tasks', 'notes']) {
        const result = await get(`${resource}?project_id=${other.project}`, owner.token)
        assert.equal(result.status, 200)
        assert.deepEqual(result.body.data, [])
      }
      const result = await get(`search?q=${encodeURIComponent(other.marker)}`, owner.token)
      assert.equal(result.status, 200)
      assert.ok(Object.values(result.body.data).every(rows => rows.length === 0))
    }
  })

  await t.test('literal special-character and case-insensitive search through PostgREST', async () => {
    for (const account of accounts) {
      for (const term of [account.marker, account.marker.toUpperCase(), '%_', '_*', '()', '."', '\\[x]', '+?', '^$', '|{2}']) {
        const result = await get(`search?q=${encodeURIComponent(term)}&limit=100`, account.token)
        assert.equal(result.status, 200)
        for (const [resource, id] of [['projects', account.project], ['tasks', account.task], ['notes', account.note]]) {
          assert.ok(result.body.data[resource].some(row => row.id === id), 'Literal search must find the known fixture.')
          const other = accounts.find(item => item !== account)
          assert.ok(!result.body.data[resource].some(row => [other.project, other.task, other.note].includes(row.id)))
          assert.equal(result.body.meta[resource].limit, 100)
        }
        assert.ok(result.body.data.notes.every(row => !Object.hasOwn(row, 'content')))
      }
    }
  })

  await t.test('concurrent real requests remain isolated across both account tokens', async () => {
    await Promise.all(Array.from({ length: 20 }, async (_, i) => {
      const owner = accounts[i % 2], other = accounts[1 - i % 2]
      const result = await get(`search?q=${encodeURIComponent(owner.marker)}`, owner.token)
      assert.equal(result.status, 200)
      for (const [resource, id] of [['projects', owner.project], ['tasks', owner.task], ['notes', owner.note]]) {
        assert.ok(result.body.data[resource].some(row => row.id === id))
        assert.ok(!result.body.data[resource].some(row => [other.project, other.task, other.note].includes(row.id)))
      }
    }))
  })

  await t.test('invalid inputs, pagination, empty results and unsupported methods', async () => {
    const token = accounts[0].token
    for (const path of ['projects?limit=0', 'tasks?offset=-1', 'notes?project_id=bad',
      'tasks?status=archived', 'search?q=x', 'projects?limit=1&limit=2', 'projects?user_id=other'])
      assert.equal((await get(path, token)).status, 400)
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'])
      assert.equal((await get('projects', token, method)).status, 405)
    const first = await get('projects?limit=1&offset=0', token)
    const second = await get('projects?limit=1&offset=1', token)
    assert.equal(first.status, 200)
    assert.equal(second.status, 200)
    if (second.body.data.length) assert.notEqual(first.body.data[0].id, second.body.data[0].id)
    const empty = await get(`search?q=${crypto.randomUUID()}`, token)
    assert.equal(empty.status, 200)
    assert.ok(Object.values(empty.body.data).every(rows => rows.length === 0))
  })
})
