import { useState } from 'react'
import { useTurnstile } from './useTurnstile'
import Wordmark from '../components/Wordmark'
import { useAuth } from './useAuth'

export default function PasswordRecovery({ onBack }) {
  const { recovering, recoveryReady, loading, requestPasswordReset, updatePassword, signOut,
    configError, error: sessionError } = useAuth()
  const captcha = useTurnstile(recovering ? null : 'recovery')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [complete, setComplete] = useState(false)

  async function submit(event) {
    event.preventDefault()
    if (busy || configError || captcha.blocked || (recovering && !recoveryReady)) return
    if (recovering && password !== confirmation) {
      setError('Your passwords do not match.')
      return
    }
    setBusy(true)
    setError('')
    const failure = recovering ? await updatePassword(password) : await requestPasswordReset(email, captcha.consume())
    setPassword('')
    setConfirmation('')
    setError(failure)
    setComplete(!failure)
    setBusy(false)
  }

  async function backToLogin() {
    if (!recovering) { onBack?.(); return }
    setBusy(true)
    const failure = await signOut()
    setError(failure)
    setBusy(false)
  }

  const title = recovering ? 'Choose a new password' : 'Reset your password'
  const Container = recovering ? 'main' : 'div'
  return (
    <Container className={recovering ? 'auth-screen' : 'auth-embedded'}>
      <section className="auth-panel" aria-label={title}>
        {recovering && <Wordmark className="auth-mark" />}
        {(recovering || complete) && <h1>{complete ? (recovering ? 'Password updated' : 'Check your inbox') : title}</h1>}
        {configError && <p className="storage-error" role="alert">{configError}</p>}
        {sessionError && <p className="storage-error" role="alert">{sessionError}</p>}
        {error && <p className="storage-error" role="alert">{error}</p>}
        {complete ? <p className="auth-description" role="status">{recovering
          ? 'Your password has been updated. Return to log in with your new password.'
          : 'If an account exists for that email, you’ll receive a password-reset link.'}</p>
          : recovering && !recoveryReady ? <p className="auth-description" role="status">{loading
            ? 'Checking your reset link…' : 'Open a valid password-reset link from your email to continue.'}</p>
          : <form onSubmit={submit} aria-busy={busy}>
            {recovering ? <>
              <label htmlFor="reset-password">New password</label>
              <input id="reset-password" type="password" autoComplete="new-password" minLength={8} required
                aria-describedby="reset-password-help" value={password} onChange={event => setPassword(event.target.value)} disabled={busy || !!configError} />
              <p id="reset-password-help" className="auth-password-help">Use at least 8 characters, with uppercase and lowercase letters and a number. We check for known breaches using a partial password hash.</p>
              <label htmlFor="reset-confirm-password">Confirm password</label>
              <input id="reset-confirm-password" type="password" autoComplete="new-password" required
                value={confirmation} onChange={event => setConfirmation(event.target.value)} disabled={busy || !!configError} />
            </> : <>
              <label htmlFor="reset-email">Email</label>
              <input id="reset-email" type="email" autoComplete="email" required value={email}
                onChange={event => setEmail(event.target.value)} disabled={busy || !!configError} />
            </>}
            {!busy && !configError && captcha.widget}
            <button type="submit" className="button primary" disabled={busy || !!configError || captcha.blocked}>
              {busy ? 'Please wait…' : recovering ? 'Update password' : 'Send reset link'}
            </button>
          </form>}
        <p className="auth-footnote"><button type="button" className="auth-text-button" onClick={backToLogin} disabled={busy}>Back to log in</button></p>
      </section>
    </Container>
  )
}
