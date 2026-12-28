// Keep the deployed route name for compatibility with existing read clients.
// All hosted PostgREST requests go through the gateway. Auth stays separate.
export function meteredFetch(url, transport = fetch) {
  const origin = new URL(url).origin
  if (!['https://eevvvhusgpkeynnduzlp.supabase.co', 'https://dmwgnjxdppkgusxefxov.supabase.co'].includes(origin))
    return transport
  return async (input, init) => {
    const target = new URL(input instanceof Request ? input.url : input)
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
    if (target.origin === origin && target.pathname.startsWith('/rest/v1/')) {
      const request = input instanceof Request ? input : undefined
      target.pathname = target.pathname.replace('/rest/v1/', '/functions/v1/data-read/')
      return transport(target.href, {
        ...(request?.body && init?.body === undefined ? { body: request.body, duplex: 'half' } : {}),
        ...init, method, redirect: 'error', cache: 'no-store',
        headers: init?.headers ?? request?.headers,
        signal: init?.signal ?? request?.signal,
      })
    }
    return transport(input, init)
  }
}
