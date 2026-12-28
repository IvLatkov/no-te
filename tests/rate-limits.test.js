import test from 'node:test'
import assert from 'node:assert/strict'
import { meteredFetch } from '../src/lib/meteredFetch.js'
import { createReadGateway } from '../supabase/functions/data-read/handler.ts'
import { describeSupabaseError } from '../src/lib/supabaseErrors.js'
import { checkDatabase } from '../connector/errors.js'
import { connectorLogin } from '../connector/browserLogin.js'

const origin = 'https://dmwgnjxdppkgusxefxov.supabase.co'
const resource = origin + '/rest/v1/projects?select=id'

const config = { url: origin, publicKey: 'sb_publishable_test', gatewayKey: 'fixture'.repeat(8) }
const endpoint = origin + '/functions/v1/data-read/projects?select=id'
const auth = { authorization: 'Bearer test.payload.signature' }

test('Data API routes reads to the gateway with the original identity and abort signal', async () => {
  const calls = []
  const send = meteredFetch(origin, async (url, init) => {
    calls.push({ url, init })
    return new Response(null, { status: 204 })
  })
  for (const method of ['GET', 'HEAD']) {
    const signal = new AbortController().signal
    const headers = { ...auth, apikey: 'test', Range: '0-5', Prefer: 'count=exact' }
    await send(resource, { method, signal, headers })
    const call = calls.at(-1)
    assert.equal(call.url, endpoint)
    assert.equal(call.init.method, method)
    assert.equal(call.init.signal, signal)
    assert.deepEqual(call.init.headers, headers)
  }
  assert.equal(calls.length, 2)
  await send(resource, { method: 'PATCH' })
  await send(origin + '/auth/v1/user')
  await send('https://other.invalid/rest/v1/projects')
  assert.deepEqual(calls.slice(2).map(c => c.url), [resource, origin + '/auth/v1/user', 'https://other.invalid/rest/v1/projects'])
})

test('quota rejection, malformed success and outage prevent the application read', async () => {
  for (const status of [429, 503, 200]) {
    const calls = []
    const gateway = createReadGateway(config, async url => {
      calls.push(url)
      return Response.json({ message: 'private' }, { status })
    })
    const result = await gateway(new Request(endpoint, { headers: auth }))
    assert.equal(result.status, status === 429 ? 429 : 503)
    assert.deepEqual(calls, [origin + '/rest/v1/rpc/note_read_quota'])
    if (status === 429) assert.equal(result.headers.get('retry-after'), '1')
    assert.doesNotMatch(await result.text(), /private/)
  }
})

test('gateway enforces a fixed upstream, user JWT, private header and response allowlist', async () => {
  for (const method of ['GET', 'HEAD']) {
    const calls = []
    const gateway = createReadGateway(config, async (url, init) => {
      calls.push([url, init.method, new Headers(init.headers), init.redirect])
      return init.method === 'POST' ? new Response(null, { status: 204 })
        : Response.json([], { headers: { 'content-range': '0-1/5', 'x-note-gateway': 'private' } })
    })
    const res = await gateway(new Request(endpoint, { method, headers: {
      ...auth, 'x-note-gateway': 'ignored', apikey: 'ignored', prefer: 'count=exact', range: '0-1', 'accept-profile': 'private',
    } }))
    assert.equal(res.status, 200)
    assert.equal(calls.length, 2)
    assert.equal(calls[0][1], 'POST')
    assert.equal(calls[0][2].has('x-note-gateway'), false)
    assert.equal(calls[1][0], resource)
    assert.equal(calls[1][1], method)
    for (const [, , headers, redirect] of calls) {
      assert.equal(headers.get('authorization'), auth.authorization)
      assert.equal(headers.get('apikey'), config.publicKey)
      assert.equal(headers.has('accept-profile'), false)
      assert.equal(redirect, 'error')
    }
    assert.equal(calls[1][2].get('x-note-gateway'), config.gatewayKey)
    assert.equal(calls[1][2].get('range'), '0-1')
    assert.equal(calls[1][2].get('prefer'), 'count=exact')
    assert.equal(res.headers.get('content-range'), '0-1/5')
    assert.equal(res.headers.has('x-note-gateway'), false)
    assert.equal(await res.text(), method === 'HEAD' ? '' : '[]')
  }
})

test('gateway handles CORS and rejects missing identity, RPCs and mutations before fetching', async () => {
  const gateway = createReadGateway(config, assert.fail)
  for (const [url, method, status] of [[endpoint, 'OPTIONS', 204], [endpoint, 'GET', 401],
    [endpoint, 'PATCH', 405], [endpoint.replace('projects', 'rpc/note_read_quota'), 'GET', 404]]) {
    const res = await gateway(new Request(url, { method }))
    assert.equal(res.status, status)
    assert.match(res.headers.get('access-control-allow-origin'), /\*/)
  }
})

test('auth and connector throttling stay distinct from expired sessions and hide server errors', async () => {
  for (const code of ['RATE_LIMITED', 'over_email_send_rate_limit', 'over_request_rate_limit']) {
    const result = describeSupabaseError({ code, message: 'PRIVATE' })
    assert.equal(result.kind, 'request')
    assert.match(result.message, /Too many/)
    assert.doesNotMatch(result.message, /PRIVATE/)
  }
  assert.throws(() => checkDatabase({ code: 'RATE_LIMITED' }), { code: 'RATE_LIMITED' })
  const auth = { signInWithPassword: async () => ({ error: { status: 429, message: 'PRIVATE' } }) }
  await assert.rejects(connectorLogin({ auth }, { url: origin }, async () => 'dummy'), { code: 'RATE_LIMITED' })
})
