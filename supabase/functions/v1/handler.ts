import { authenticate } from './auth.ts'
import { readPage } from './queries.ts'
import { ApiError, backendError, json } from './responses.ts'
import { validate } from './validation.ts'
import type { Configuration, Resource } from './types.ts'

export function createHandler(config: Configuration, fetcher: typeof fetch = fetch) {
  // Accept only publishable configuration; never fall back to privileged keys.
  const url = new URL(config.url)
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/' ||
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) ||
    !config.publishableKey.startsWith('sb_publishable_') || !config.gatewayKey || config.gatewayKey.length < 48)
    throw new Error('Invalid public Supabase configuration.')
  const timeoutMs = config.timeoutMs ?? 10000
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000)
    throw new Error('Invalid timeout configuration.')
  const origins = new Set(config.allowedOrigins ?? [])
  return async (req: Request): Promise<Response> => {
    const headers = new Headers({
      'Cache-Control': 'no-store', 'Vary': 'Origin',
      'X-Content-Type-Options': 'nosniff', 'X-Request-Id': crypto.randomUUID(),
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
      'X-Frame-Options': 'DENY',
    })
    const controller = new AbortController()
    const cancel = () => controller.abort()
    req.signal.addEventListener('abort', cancel, { once: true })
    if (req.signal.aborted) cancel()
    const timer = setTimeout(cancel, timeoutMs)
    try {
      if (req.url.length > 4096)
        throw new ApiError(414, 'URI_TOO_LONG', 'The request URL is too long.')
      const requestUrl = new URL(req.url)
      // Hosted, CLI-local and direct Deno paths. No arbitrary prefix matching.
      const path = requestUrl.pathname.replace(/^\/functions\/v1(?=\/)/, '')
      const match = /^\/v1\/(projects|tasks|notes|search)$/.exec(path)
      if (!match) throw new ApiError(404, 'NOT_FOUND', 'Endpoint not found.')
      const origin = req.headers.get('Origin')
      if (origin && !origins.has(origin)) throw new ApiError(403, 'FORBIDDEN', 'Origin is not allowed.')
      if (origin) {
        headers.set('Access-Control-Allow-Origin', origin)
        headers.set('Access-Control-Expose-Headers', 'X-Request-Id, Retry-After')
      }
      headers.set('Allow', 'GET, OPTIONS')
      if (req.method === 'OPTIONS') {
        const requestedHeaders = (req.headers.get('Access-Control-Request-Headers') ?? '').toLowerCase().split(',').map(h => h.trim()).filter(Boolean)
        if (!origin || req.headers.get('Access-Control-Request-Method') !== 'GET' ||
          requestedHeaders.some(h => !['authorization', 'apikey', 'content-type', 'x-client-info'].includes(h)))
          throw new ApiError(400, 'INVALID_PREFLIGHT', 'Invalid preflight request.')
        headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS')
        headers.set('Access-Control-Allow-Headers', 'authorization, apikey, content-type, x-client-info')
        return new Response(null, { status: 204, headers })
      }
      if (req.method !== 'GET') throw new ApiError(405, 'METHOD_NOT_ALLOWED', 'Only GET is supported.')
      const route = match[1] as Resource | 'search'
      const params = validate(requestUrl.searchParams, route)
      const { client, userId, token } = await authenticate(req, config, controller.signal, fetcher)
      // One shared database reservation before any reads, including search fan-out.
      const quota = await client.rpc('note_v1_quota').setHeader('Authorization', `Bearer ${token}`).abortSignal(controller.signal)
      if (quota.error) throw backendError(quota.status, quota.error.code)
      if (route === 'search') {
        const resources: Resource[] = ['projects', 'tasks', 'notes']
        const pages = await Promise.all(resources.map(resource => readPage(client, userId, token, resource, params, controller.signal)))
        return json({
          data: Object.fromEntries(resources.map((resource, i) => [resource, pages[i].data])),
          meta: Object.fromEntries(resources.map((resource, i) => [resource, pages[i].meta])),
        }, 200, headers)
      }
      return json(await readPage(client, userId, token, route, params, controller.signal), 200, headers)
    } catch (failure) {
      const error = controller.signal.aborted ? new ApiError(504, 'TIMEOUT', 'The request timed out.')
        : failure instanceof ApiError ? failure : new ApiError(503, 'SERVICE_UNAVAILABLE', 'The service is unavailable.')
      if (error.status === 401) headers.set('WWW-Authenticate', 'Bearer')
      if (error.status === 429) headers.set('Retry-After', '5')
      // Deliberately do not log requests, tokens, query strings or backend errors.
      return json({ error: { code: error.code, message: error.message } }, error.status, headers)
    } finally {
      clearTimeout(timer)
      req.signal.removeEventListener('abort', cancel)
      controller.abort()
    }
  }
}
