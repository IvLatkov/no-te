import { verifiedFactors, verifyCode } from '../src/lib/twoFactor.js'
import { spawn } from 'node:child_process'
import { fail } from './errors.js'

const verificationUrl = 'https://no-te.org/connector-login'
const production = 'https://eevvvhusgpkeynnduzlp.supabase.co'

function openVerification() {
  const [command, args] = process.platform === 'win32'
    ? ['rundll32.exe', ['url.dll,FileProtocolHandler', verificationUrl]]
    : [process.platform === 'darwin' ? 'open' : 'xdg-open', [verificationUrl]]
  // The URL is also printed for machines without a default browser.
  const child = spawn(command, args, { stdio: 'ignore', windowsHide: true })
  child.once('error', () => process.stderr.write('Open the verification page manually.\n'))
  child.unref()
}

export async function connectorLogin(client, config, prompt, open = openVerification) {
  const email = await prompt('Supabase account email: ')
  const password = await prompt('Password (hidden): ', true)
  const credentials = { email, password }
  if (new URL(config.url).origin === production) {
    process.stderr.write(`Complete verification at ${verificationUrl} and copy the code. Never paste passwords or session keys here.\n`)
    open()
    const proof = await prompt('Verification code (hidden): ', true)
    if (!/^note-verify:[A-Za-z0-9._~-]{1,2048}$/.test(proof))
      fail('VERIFICATION_REQUIRED', 'Copy a fresh verification code from No-Te and run login again.')
    credentials.options = { captchaToken: proof.slice('note-verify:'.length) }
  }
  const { data, error } = await client.auth.signInWithPassword(credentials)
  if (error?.status === 429 || error?.code === 'over_request_rate_limit')
    fail('RATE_LIMITED', 'Too many login attempts. Wait a few minutes before signing in again.')
  if (error?.code === 'captcha_failed')
    fail('VERIFICATION_REQUIRED', 'Verification failed or expired. Run login again with a fresh code.')
  if (error || !data?.session) fail('LOGIN_FAILED', 'Sign-in failed. Check credentials and connectivity. No session was saved.')
  const factors = verifiedFactors(data.user ?? data.session.user)
  if (!factors.length) return data.session
  const options = factors.filter(f => f.factor_type === 'totp')
  try {
    let index = 0
    if (options.length > 1) {
      const labels = options.map((factor, i) => {
        const label = String(factor.friendly_name ?? '').replace(/[^a-zA-Z0-9 _-]/g, '').slice(0, 48)
        return (i + 1) + '. ' + (label || 'Authenticator')
      })
      index = Number(await prompt(labels.join(' / ') + '\nAuthenticator number: ')) - 1
    }
    if (!options[index]) throw new Error('Unsupported factor')
    const code = await prompt('Authenticator code (hidden): ', true)
    const session = await verifyCode(client.auth, options[index].id, code)
    if (session.user.id !== data.session.user.id) throw new Error('Account changed')
    return session
  } catch {
    await client.auth.signOut({ scope: 'local' }).catch(() => {})
    fail('MFA_REQUIRED', 'Authenticator verification failed. Run login again with a fresh six-digit code.')
  }
}
