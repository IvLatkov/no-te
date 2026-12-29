export function securityHeaders(supabaseUrl = '', turnstile = false) {
  let connection = ''
  let local = false
  if (supabaseUrl) {
    const url = new URL(supabaseUrl)
    local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) || url.username || url.password || url.pathname !== '/' || url.search || url.hash)
      throw new Error('Production Supabase URL must be an HTTPS origin for the security policy.')
    connection = ` ${url.origin} https://api.pwnedpasswords.com/range/`
  }
  const csp = [
    "default-src 'self'",
    ...(turnstile ? ["script-src 'self' https://challenges.cloudflare.com", "frame-src https://challenges.cloudflare.com"] : ["script-src 'self'"]),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:", "font-src 'self'", `connect-src 'self'${connection}`,
    "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
    ...(!local ? ['upgrade-insecure-requests'] : []),
  ].join('; ')
  return `/*\n  Content-Security-Policy: ${csp}\n  X-Frame-Options: DENY\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()\n`
}
