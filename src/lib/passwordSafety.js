const unavailable = 'Password safety check unavailable. Please try again in a moment.'
const exposed = 'This password appeared in a data breach. Choose a different, unique password.'

// Pwned Passwords range lookup. SHA-1 is required by the lookup protocol,
// never used for storing credentials. Only the five-character prefix is sent.
export async function checkPassword(password, send = fetch) {
  try {
    const bytes = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(password))
    const hash = Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('').toUpperCase()
    const response = await send('https://api.pwnedpasswords.com/range/' + hash.slice(0, 5), {
      headers: { 'Add-Padding': 'true' }, credentials: 'omit', referrerPolicy: 'no-referrer',
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000),
    })
    if (response.status !== 200) return unavailable
    const rows = (await response.text()).trim().split(/\r?\n/)
    if (rows.length < 800 || rows.length > 10000) return unavailable
    let seen = false
    for (const row of rows) {
      if (!/^[A-F0-9]{35}:\d+$/.test(row)) return unavailable
      if (row.slice(0, 35) === hash.slice(5) && Number(row.slice(36)) > 0) seen = true
    }
    return seen ? exposed : ''
  } catch {
    return unavailable
  }
}
