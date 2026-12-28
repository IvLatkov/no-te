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
    const reject = (status: number, code: string) => {
      if (status === 429) responseHeaders.set('Retry-After', '1')
      return new Response(method === 'HEAD' ? null : JSON.stringify({ code, message: 'Read request rejected.' }),
        { status, headers: responseHeaders })
    }
    const url = new URL(request.url)
    const resource = /^\/(?:functions\/v1\/)?data-read\/([a-z_]+)$/.exec(url.pathname)?.[1]
    if (!resource || !resources.has(resource)) return reject(404, 'NOT_FOUND')
    if (method === 'OPTIONS') {
      responseHeaders.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
      responseHeaders.set('Access-Control-Allow-Headers',
        'authorization, apikey, x-client-info, content-type, accept, accept-profile, range, range-unit, prefer, x-supabase-api-version')
      return new Response(null, { status: 204, headers: responseHeaders })
    }
    if (method !== 'GET' && method !== 'HEAD') return reject(405, 'METHOD_NOT_ALLOWED')
    const authorization = headers.get('authorization') ?? ''
    if (!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/i.test(authorization)) return reject(401, 'UNAUTHENTICATED')
    const auth = { apikey: config.publicKey, authorization }
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(15000)])
    try {
      // PostgREST validates the JWT and charges auth.uid(). Only a successful
      // void RPC authorizes one read, and the same JWT remains subject to RLS.
      const quota = await transport(origin + '/rest/v1/rpc/note_read_quota', {
        method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' },
        body: '{}', redirect: 'error', signal,
      })
      if (quota.status !== 204) {
        await quota.body?.cancel()
        if (quota.status === 429) return reject(429, 'RATE_LIMITED')
        if ([401, 403].includes(quota.status)) return reject(401, 'UNAUTHENTICATED')
        return reject(503, 'QUOTA_UNAVAILABLE')
      }

      const upstream = new Headers({ ...auth, 'x-note-gateway': config.gatewayKey })
      for (const key of ['range', 'range-unit', 'prefer']) {
        const value = headers.get(key)
        if (value) upstream.set(key, value)
      }
      upstream.set('accept', headers.get('accept') === 'application/vnd.pgrst.object+json'
        ? 'application/vnd.pgrst.object+json' : 'application/json')
      const data = await transport(origin + '/rest/v1/' + resource + url.search,
        { method, headers: upstream, signal, redirect: 'error' })
      for (const key of ['content-range', 'range-unit', 'preference-applied']) {
        const value = data.headers.get(key)
        if (value) responseHeaders.set(key, value)
      }
      if (!data.ok) {
        if (data.status === 429) return reject(429, 'RATE_LIMITED')
        const error = await data.json().catch(() => null)
        const code = error?.code
        return reject(data.status, typeof code === 'string' && /^(?:[A-Z0-9]{5}|PGRST\d{3})$/.test(code) ? code : 'READ_FAILED')
      }
      return new Response(method === 'HEAD' ? null : data.body, { status: data.status, headers: responseHeaders })
    } catch {
      return signal.aborted ? reject(504, 'TIMEOUT') : reject(503, 'SERVICE_UNAVAILABLE')
    }
  }
}
