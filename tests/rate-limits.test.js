import test from 'node:test'
import assert from 'node:assert/strict'
import { meteredFetch } from '../src/lib/meteredFetch.js'
import { describeSupabaseError } from '../src/lib/supabaseErrors.js'
import { checkDatabase } from '../connector/errors.js'
import { connectorLogin } from '../connector/browserLogin.js'

const origin = 'https://dmwgnjxdppkgusxefxov.supabase.co'
const resource = origin + '/rest/v1/projects?select=id'

test('Data API charges reads once, scoped to the current identity and abort signal', async () => {
  const calls = []
  const send = meteredFetch(origin, async (url, init) => {
    calls.push({ url, init })
    return new Response(null, { status: 204 })
  })
  for (const method of ['GET', 'HEAD']) {
    const signal = new AbortController().signal
    const headers = { Authorization: 'Bearer fixture', apikey: 'test', Range: '0-5', Prefer: 'count=exact' }
    await send(resource, { method, signal, headers })
    const charge = calls.at(-2)
    assert.equal(charge.url, origin + '/rest/v1/rpc/note_read_quota')
    assert.equal(charge.init.method, 'POST')
    assert.equal(charge.init.signal, signal)
    assert.equal(charge.init.headers.get('authorization'), headers.Authorization)
    assert.equal(charge.init.headers.get('apikey'), 'test')
    assert.equal(charge.init.headers.has('prefer'), false)
    assert.equal(charge.init.headers.has('range'), false)
    assert.equal(calls.at(-1).url, resource)
  }
  assert.equal(calls.length, 4)
  await send(resource, { method: 'PATCH' })
  await send(origin + '/auth/v1/user')
  await send('https://other.invalid/rest/v1/projects')
  assert.equal(calls.length, 7)
})

test('quota rejection and outage prevent the application read', async () => {
  for (const status of [429, 503]) {
    const send = meteredFetch(origin, async url => {
      assert.equal(url, origin + '/rest/v1/rpc/note_read_quota')
      return Response.json({ code: 'RATE_LIMITED' }, { status })
    })
    assert.equal((await send(resource)).status, status)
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
