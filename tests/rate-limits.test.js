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
const auth = { 'cf-connecting-ip': '192.0.2.1', authorization: 'Bearer test.payload.signature' }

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
  assert.deepEqual(calls.slice(2).map(c => c.url), [endpoint, origin + '/auth/v1/user', 'https://other.invalid/rest/v1/projects'])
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
    assert.equal(calls[0][2].get('x-note-gateway'), config.gatewayKey)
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

test('gateway handles CORS and rejects missing identity, quota RPCs and unsupported methods before fetching', async () => {
  const gateway = createReadGateway(config, assert.fail)
  for (const [url, method, status] of [[endpoint, 'OPTIONS', 204], [endpoint, 'GET', 401],
    [endpoint, 'PUT', 405], [endpoint.replace('projects', 'rpc/note_read_quota'), 'GET', 404]]) {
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

const id = '11111111-2222-4333-8444-555555555555'
const json = { ...auth, 'Content-Type': 'application/json' }
const root = origin + '/functions/v1/data-read/'

test('write gateway meters before forwarding, preserves the SDK payload and filters proxy headers', async () => {
  for (const [method, path] of [['POST','projects'], ['PATCH','tasks?id=eq.' + id],
    ['DELETE','notes?id=eq.' + id], ['POST','rpc/no_te_create_task'],
    ['POST','rpc/no_te_sessions'], ['POST','rpc/no_te_security_history']]) {
    const calls = []
    const gateway = createReadGateway(config, async (url, init) => {
      calls.push({url, headers:new Headers(init.headers), method:init.method, body:init.body})
      return new Response(null, {status:204})
    })
    const body = method === 'DELETE' ? undefined : JSON.stringify(path.startsWith('rpc/') ? {} : {title:'No-Te'})
    const response = await gateway(new Request(root + path, { method, body, headers:{
      ...json, 'x-note-source':'wrong', 'x-note-lane':'read', 'x-forwarded-for':'ignored',
      'content-profile':'private', prefer:'return=representation',
    } }))
    assert.equal(response.status,204)
    assert.equal(calls.length,2)
    assert.equal(calls[0].headers.get('x-note-lane'),'write')
    assert.equal(calls[0].headers.get('x-note-source'),auth['cf-connecting-ip'])
    assert.equal(calls[1].url,origin+'/rest/v1/'+path)
    assert.equal(calls[1].method,method)
    assert.equal(calls[1].body,body)
    for (const {headers} of calls) {
      assert.equal(headers.get('x-note-gateway'),config.gatewayKey)
      assert.equal(headers.get('authorization'),auth.authorization)
      assert.equal(headers.has('x-forwarded-for'),false)
      assert.equal(headers.has('content-profile'),false)
    }
  }
})

test('gateway rejects unsupported operations and costly queries before quota or data access', async () => {
  const gateway = createReadGateway(config, assert.fail)
  for (const [path,method,status] of [
    ['projects','DELETE',400],['projects','PATCH',400],['rpc/no_te_create_task','GET',405],
    ['rpc/no_te_sessions','GET',405],['rpc/no_te_security_history?account=other','POST',400],
    ['rpc/send_login_alert','POST',404],
    ['task_workflow','POST',405],['rpc/note_v1_quota','POST',404],
    ['projects?select=id,id','GET',400],['notes?select=tasks(*)','GET',400],
    ['tasks?limit=501','GET',400],['tasks?offset=100001','GET',400],
    ['tasks?limit=1&limit=2','GET',400],['tasks?or=(a,b)','GET',400],
    ['tasks?project_id=in.('+Array(101).fill(id).join(',')+')','GET',400],
    ['notes?title=ilike.'+'a'.repeat(8200),'GET',414],
  ]) assert.equal((await gateway(new Request(root+path,{method,headers:json}))).status,status,path)
  for (const headers of [{...auth,range:'0-500'},{...auth,prefer:'tx=rollback'}])
    assert.equal((await gateway(new Request(endpoint,{headers}))).status,400)
  assert.equal((await gateway(new Request(endpoint,{headers:{authorization:auth.authorization,'x-forwarded-for':'192.0.2.1'}}))).status,503)
})

test('limits actual body bytes and structure, rejects wrong media types and malformed JSON', async () => {
  let count = 0
  const gateway = createReadGateway(config, async () => { count++; return new Response(null,{status:204}) })
  for (const [body,status,headers] of [
    ['{',400,json],['[]',400,json],['{}',415,auth],
    [JSON.stringify({title:'é'.repeat(1024*1024)}),413,json],
    [JSON.stringify({a:Array(100001).fill(1)}),413,json],
    ['{"a":'+'['.repeat(50)+']'.repeat(50)+'}',413,json],
  ]) {
    const before = count
    assert.equal((await gateway(new Request(endpoint,{method:'POST',body,headers}))).status,status)
    assert.equal(count,before+1)
  }
})

test('rejected quota stops writes and private errors stay hidden except known connector outcomes', async () => {
  for (const status of [429,503,204]) {
    let count = 0
    const gateway = createReadGateway(config,async () => ++count === 1 ? new Response(null,{status})
      : Response.json({code:'P0001',message:'REVISION_CONFLICT',details:'private'},{status:400}))
    const result = await gateway(new Request(root+'rpc/no_te_create_task',{method:'POST',body:'{}',headers:json}))
    assert.equal(count,status === 204 ? 2 : 1)
    assert.equal(result.status,status === 204 ? 400 : status)
    const data = await result.json()
    if (status === 204) assert.equal(data.message,'REVISION_CONFLICT')
    assert.equal(data.details,undefined)
  }
})

test('gateway permits dashboard pagination, link upserts and the bounded connector note join', async () => {
  const gateway = createReadGateway(config,async () => new Response(null,{status:204}))
  for (const path of ['task_workflow?select=id,title&project_id=in.('+Array(100).fill(id).join(',')+')&order=created_at.asc,id.asc&limit=500&offset=0',
    'task_notes?select=note_id,notes(id,title,content,updated_at)&task_id=eq.'+id]) {
    assert.equal((await gateway(new Request(root+path,{headers:auth}))).status,204)
  }
  const link = new Request(root+'note_tags?on_conflict=note_id,tag_id&select=note_id,tag_id',{
    method:'POST',headers:{...json,prefer:'resolution=ignore-duplicates,return=representation'},body:'{}',
  })
  assert.equal((await gateway(link)).status,204)
  const preflight = await gateway(new Request(link.url,{method:'OPTIONS'}))
  assert.match(preflight.headers.get('access-control-allow-headers'),/content-profile/)
  assert.match(preflight.headers.get('access-control-allow-methods'),/PATCH/)
})

test('DELETE accepts empty runtime streams and rejects nonempty payloads', async () => {
  const gateway = createReadGateway(config, async () => new Response(null,{status:204}))
  for (const body of ['', '{}']) {
    const result = await gateway(new Request(root+'projects?id=eq.'+id,{method:'DELETE',body,headers:json}))
    assert.equal(result.status,body ? 400 : 204)
  }
})
