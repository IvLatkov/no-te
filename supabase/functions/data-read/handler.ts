import { readPayload, validQuery } from './policy.ts'

const operations = new Set([
  'rpc/no_te_sessions', 'rpc/no_te_security_history',
  'rpc/no_te_create_task', 'rpc/no_te_create_documentation', 'rpc/no_te_update_documentation',
  'rpc/no_te_complete_task', 'rpc/no_te_complete_task_with_documents',
])
const messages = new Set([
  'REVISION_CONFLICT', 'IDEMPOTENCY_CONFLICT', 'TASK_NOT_TODO', 'INVALID_REPORT', 'INVALID_TASK_INPUT',
  'INVALID_DOCUMENTATION_INPUT', 'DOCUMENTATION_REVISION_CONFLICT', 'DOCUMENTATION_EDIT_RANGE',
  'DOCUMENTATION_FORMAT_UNSUPPORTED', 'DOCUMENTATION_NOT_FOUND', 'CREATED_DOCUMENTATION_UNAVAILABLE',
  'CREATED_TASK_UNAVAILABLE', 'NOT_AUTHORIZED',
])

const resources = new Set([
  'projects', 'tasks', 'task_workflow', 'notes', 'folders',
  'tags', 'task_tags', 'task_notes', 'note_tags',
])

interface Config {
  url: string
  publicKey: string
  gatewayKey: string
}

export function createReadGateway(config: Config, transport: typeof fetch = fetch) {
  const origin = new URL(config.url).origin
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(origin) || config.gatewayKey.length < 48 ||
    !config.publicKey || config.publicKey.startsWith('sb_secret_')) throw new Error('Invalid gateway configuration')

  return async (request: Request): Promise<Response> => {
    const { method, headers } = request
    const responseHeaders = new Headers({
      'Cache-Control': 'private, no-store', 'Content-Type': 'application/json',
      'X-Content-Type-Options': 'nosniff', 'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'Content-Range, Range-Unit, Retry-After, Preference-Applied',
    })
    const reject = (status: number, code: string, message = 'Data request rejected.') => {
      if (status === 429) responseHeaders.set('Retry-After', '1')
      return new Response(method === 'HEAD' ? null : JSON.stringify({ code, message }),
        { status, headers: responseHeaders })
    }
    const url = new URL(request.url)
    const resource = /^\/(?:functions\/v1\/)?data-read\/((?:rpc\/)?[a-z_]+)$/.exec(url.pathname)?.[1]
    if (!resource || (!resources.has(resource) && !operations.has(resource))) return reject(404, 'NOT_FOUND')
    if (method === 'OPTIONS') {
      responseHeaders.set('Access-Control-Allow-Methods', 'GET, HEAD, POST, PATCH, DELETE, OPTIONS')
      responseHeaders.set('Access-Control-Allow-Headers',
        'authorization, apikey, x-client-info, content-type, accept, accept-profile, content-profile, range, range-unit, prefer, x-supabase-api-version')
      return new Response(null, { status: 204, headers: responseHeaders })
    }
    const read = method === 'GET' || method === 'HEAD'
    if (operations.has(resource) ? method !== 'POST' :
      !read && (resource === 'task_workflow' || !['POST', 'PATCH', 'DELETE'].includes(method)))
      return reject(405, 'METHOD_NOT_ALLOWED')
    if (url.href.length > 8192) return reject(414, 'URI_TOO_LONG')
    const authorization = headers.get('authorization') ?? ''
    if (authorization.length > 16384 || !/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/i.test(authorization)) return reject(401, 'UNAUTHENTICATED')
    if (!validQuery(resource, method, url.searchParams, headers)) return reject(400, 'INVALID_QUERY')
    if (read && !headers.has('range') && !url.searchParams.has('limit')) url.searchParams.set('limit', '500')
    const source = headers.get('cf-connecting-ip')
    if (!source || !/^[0-9a-f:.]{2,45}$/i.test(source)) return reject(503, 'SOURCE_UNAVAILABLE')
    const auth = { apikey: config.publicKey, authorization }
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(15000)])
    try {
      // Commit the reservation independently so a rejected mutation still counts.
      // Only platform-supplied CF-Connecting-IP is used, never a forwarded list.
      const quota = await transport(origin + '/rest/v1/rpc/note_read_quota', {
        method: 'POST', headers: { ...auth, 'Content-Type': 'application/json',
          'x-note-gateway': config.gatewayKey, 'x-note-source': source, 'x-note-lane': read ? 'read' : 'write' },
        body: '{}', redirect: 'error', signal,
      })
      if (quota.status !== 204) {
        await quota.body?.cancel()
        if (quota.status === 429) return reject(429, 'RATE_LIMITED')
        if ([401, 403].includes(quota.status)) return reject(401, 'UNAUTHENTICATED')
        return reject(503, 'QUOTA_UNAVAILABLE')
      }

      const body = await readPayload(request, signal)
      if (signal.aborted) return reject(408, 'TIMEOUT')
      if (typeof body === 'number') return reject(body, body === 413 ? 'PAYLOAD_TOO_LARGE' : 'INVALID_BODY')
      const upstream = new Headers({ ...auth, 'x-note-gateway': config.gatewayKey })
      if (body !== undefined) upstream.set('content-type', 'application/json')
      for (const key of ['range', 'range-unit', 'prefer']) {
        const value = headers.get(key)
        if (value) upstream.set(key, value)
      }
      upstream.set('accept', headers.get('accept') === 'application/vnd.pgrst.object+json'
        ? 'application/vnd.pgrst.object+json' : 'application/json')
      const data = await transport(origin + '/rest/v1/' + resource + url.search,
        { method, body, headers: upstream, signal, redirect: 'error' })
      for (const key of ['content-range', 'range-unit', 'preference-applied']) {
        const value = data.headers.get(key)
        if (value) responseHeaders.set(key, value)
      }
      if (!data.ok) {
        if (data.status === 429) return reject(429, 'RATE_LIMITED')
        const error = await data.json().catch(() => null)
        const code = error?.code
        return reject(data.status, typeof code === 'string' && /^(?:[A-Z0-9]{5}|PGRST\d{3})$/.test(code) ? code : 'DATA_FAILED',
          messages.has(error?.message) ? error.message : undefined)
      }
      return new Response(method === 'HEAD' || data.status === 204 ? null : data.body, { status: data.status, headers: responseHeaders })
    } catch {
      return signal.aborted ? reject(504, 'TIMEOUT') : reject(503, 'SERVICE_UNAVAILABLE')
    }
  }
}
