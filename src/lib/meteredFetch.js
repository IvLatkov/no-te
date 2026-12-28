// Only the hosted read gateway can spend quota and forward a read.
// Auth and write transactions keep their existing Supabase paths.
export function meteredFetch(url, transport = fetch) {
  const origin = new URL(url).origin
  if (!['https://eevvvhusgpkeynnduzlp.supabase.co', 'https://dmwgnjxdppkgusxefxov.supabase.co'].includes(origin))
    return transport
  return async (input, init) => {
    const target = new URL(input instanceof Request ? input.url : input)
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
    if (target.origin === origin && target.pathname.startsWith('/rest/v1/') && ['GET', 'HEAD'].includes(method)) {
      const request = input instanceof Request ? input : undefined
      target.pathname = target.pathname.replace('/rest/v1/', '/functions/v1/data-read/')
      return transport(target.href, {
        ...init, method, redirect: 'error', cache: 'no-store',
        headers: init?.headers ?? request?.headers,
        signal: init?.signal ?? request?.signal,
      })
    }
    return transport(input, init)
  }
}
