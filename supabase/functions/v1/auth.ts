import { createClient } from '@supabase/supabase-js'
import { ApiError } from './responses.ts'
import type { Configuration } from './types.ts'

export async function authenticate(req: Request, config: Configuration, signal: AbortSignal, fetcher: typeof fetch) {
  const match = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i.exec(req.headers.get('Authorization') ?? '')
  if (!match || match[1].length > 16384)
    throw new ApiError(401, 'UNAUTHENTICATED', 'A valid user access token is required.')
  const token = match[1]
  // Never reuse a client between requests or restore a stored/refresh session.
  const client = createClient(config.url, config.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      headers: { Authorization: `Bearer ${token}` },
      fetch: (input, init) => {
        const target = new URL(input instanceof Request ? input.url : input)
        const headers = new Headers(init?.headers)
        if (target.origin === new URL(config.url).origin && target.pathname.startsWith('/rest/v1/')) {
          headers.set('x-note-gateway', config.gatewayKey)
          if (target.pathname === '/rest/v1/rpc/note_v1_quota') {
            headers.set('x-note-source', req.headers.get('cf-connecting-ip') ?? '')
            headers.set('x-note-lane', 'v1')
          }
        }
        return fetcher(input, { ...init, headers, signal, redirect: 'error' })
      },
    },
  })
  const { data, error } = await client.auth.getUser(token)
  if (error) {
    if (error.status === 429) throw new ApiError(429, 'RATE_LIMITED', 'Too many requests. Please retry later.')
    if (!error.status || error.status >= 500)
      throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'The authentication service is unavailable.')
    throw new ApiError(401, 'UNAUTHENTICATED', 'A valid user access token is required.')
  }
  if (!data.user || data.user.is_anonymous)
    throw new ApiError(401, 'UNAUTHENTICATED', 'A valid user access token is required.')
  return { client, userId: data.user.id, token }
}
