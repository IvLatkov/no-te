import { useState } from 'react'
import { useTurnstile } from './useTurnstile'
import Wordmark from '../components/Wordmark'
import { useAuth } from './useAuth'

export default function LoginPage({ mode = 'login', embedded = false, onSwitch }) {
  const { signIn, signUp, configError, error: sessionError, retry } = useAuth()
  const signup = mode === 'signup'
  const captcha = useTurnstile(signup ? 'signup' : 'login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [sent, setSent] = useState(false)

  async function submit(event) {
    event.preventDefault()
    if (busy || configError || captcha.blocked) return
    if (signup && password !== confirmation) { setError('Your passwords do not match.'); return }
    setBusy(true)
    setError('')
    const token = captcha.consume()
    const result = signup ? await signUp(email, password, token) : { error: await signIn(email, password, token) }
    setPassword('')
    setConfirmation('')
    setError(result.error || '')
    if (!result.error && result.needsConfirmation) setSent(true)
    setBusy(false)
  }

  const Container = embedded ? 'div' : 'main'
  return (
    <Container className={embedded ? 'auth-embedded' : 'auth-screen'}>
      <section className="auth-panel" aria-label={signup ? 'Sign up' : 'Log in'}>
        {!embedded && <><Wordmark className="auth-mark" /><h1>{signup ? 'Create your account' : 'Sign in to No-Te'}</h1></>}
        <p id={signup ? 'signup-heading' : 'login-heading'} className="auth-description">{signup ? 'A fresh space for your projects, tasks and notes.' : 'Your quiet space for projects and notes.'}</p>
        {configError && (
          <p className="storage-error" role="alert">
            {configError}
          </p>
        )}
        {sessionError && (
          <div className="auth-session-error">
            <p className="storage-error" role="alert">
              {sessionError}
            </p>
            <button type="button" className="button secondary" onClick={retry}>
              Retry session check
            </button>
          </div>
        )}
        {sent ? <div className="auth-confirmation" role="status">
          <h3>Check your inbox</h3>
          <p>Open the confirmation link in your email to verify your address, then return here to log in. Your workspace becomes available after verification.</p>
          <button type="button" className="button primary" onClick={() => onSwitch?.('login')}>Back to log in</button>
        </div> : <form onSubmit={submit} aria-busy={busy}>
          <label htmlFor="login-email">Email</label>
          <input
            id="login-email"
            name="email"
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            disabled={busy || !!configError}
          />
          <label htmlFor="login-password">Password</label>
          <input
            id="login-password"
            name="password"
            type="password"
            autoComplete={signup ? 'new-password' : 'current-password'}
            minLength={signup ? 8 : undefined}
            aria-describedby={signup ? 'signup-password-help' : undefined}
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={busy || !!configError}
          />
          {signup && <>
            <p id="signup-password-help" className="auth-password-help">Use at least 8 characters, with uppercase and lowercase letters and a number. We check for known breaches using a partial password hash.</p>
            <label htmlFor="signup-confirm-password">Confirm password</label>
            <input id="signup-confirm-password" name="confirm-password" type="password" autoComplete="new-password" required value={confirmation} onChange={event => setConfirmation(event.target.value)} disabled={busy || !!configError} />
          </>}
          {error && (
            <p className="storage-error" role="alert">
              {error}
            </p>
          )}
          {!busy && !configError && captcha.widget}
          <button type="submit" className="button primary" disabled={busy || !!configError || captcha.blocked}>
            {busy ? (signup ? 'Creating account…' : 'Signing in…') : signup ? 'Create account' : 'Sign in'}
          </button>
        </form>}
        {onSwitch && !signup && <p className="auth-footnote"><button type="button" className="auth-text-button" onClick={() => onSwitch('recovery')} disabled={busy}>Forgot password?</button></p>}
        {onSwitch && !sent && <p className="auth-footnote">{signup ? 'Already have an account? ' : 'New to No-Te? '}<button type="button" className="auth-text-button" onClick={() => onSwitch(signup ? 'login' : 'signup')} disabled={busy}>{signup ? 'Log in' : 'Sign up'}</button></p>}
      </section>
    </Container>
  )
}
