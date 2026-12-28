export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function backendError(status?: number, code?: string): ApiError {
  if (status === 401 || code === 'PGRST301' || code === 'PGRST303')
    return new ApiError(401, 'UNAUTHENTICATED', 'A valid user access token is required.')
  if (status === 403 || code === '42501')
    return new ApiError(403, 'FORBIDDEN', 'Access denied.')
  if (code === '57014') return new ApiError(504, 'TIMEOUT', 'The request timed out.')
  if (status === 429 || code === 'RATE_LIMITED')
    return new ApiError(429, 'RATE_LIMITED', 'Too many requests. Please retry later.')
  if (!status || status >= 500)
    return new ApiError(503, 'SERVICE_UNAVAILABLE', 'The data service is unavailable.')
  return new ApiError(500, 'INTERNAL_ERROR', 'The request could not be completed.')
}

export function json(body: unknown, status: number, headers: Headers): Response {
  headers.set('Content-Type', 'application/json; charset=utf-8')
  return new Response(JSON.stringify(body), { status, headers })
}
