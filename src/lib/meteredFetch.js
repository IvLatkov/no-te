// PostgREST runs GET and HEAD in read-only transactions. Reserve one read
// using the same caller JWT first. Mutations are charged inside PostgREST.
export function meteredFetch(url, transport = fetch) {
  const origin = new URL(url).origin
  if (!['https://eevvvhusgpkeynnduzlp.supabase.co', 'https://dmwgnjxdppkgusxefxov.supabase.co'].includes(origin))
    return transport
  return async (input, init) => {
    const target = new URL(input instanceof Request ? input.url : input)
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
    if (target.origin === origin && target.pathname.startsWith('/rest/v1/') && ['GET', 'HEAD'].includes(method)) {
      const source = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
      const headers = new Headers({ 'Content-Type': 'application/json' })
      for (const key of ['authorization', 'apikey']) {
        const value = source.get(key)
        if (value) headers.set(key, value)
      }
      const quota = await transport(origin + '/rest/v1/rpc/note_read_quota', {
        method: 'POST', headers, body: '{}', redirect: 'error',
        signal: init?.signal ?? (input instanceof Request ? input.signal : undefined),
      })
      if (!quota.ok) return quota
      await quota.body?.cancel()
    }
    return transport(input, init)
  }
}
