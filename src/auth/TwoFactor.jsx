import { useState } from 'react'
import { verifiedFactors, verifyCode } from '../lib/twoFactor'
import Wordmark from '../components/Wordmark'
import { useAuth } from './useAuth'

function CodeForm({ onVerify, onCancel, action, cancel = 'Cancel', disabled }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function run(operation) {
    if (busy || disabled) return
    setBusy(true)
    setError('')
    setCode('')
    try {
      const failure = await operation()
      if (failure) setError(failure)
    } catch {
      setError('Verification failed. Wait for a new code and try again.')
    } finally { setBusy(false) }
  }

  return <form className="mfa-form" onSubmit={event => {
    event.preventDefault()
    if (/^\d{6}$/.test(code)) void run(() => onVerify(code))
  }}>
    <label htmlFor="mfa-code">6-digit authenticator code</label>
    <input id="mfa-code" type="text" inputMode="numeric" autoComplete="one-time-code" required
      pattern="[0-9]{6}" maxLength={6} value={code} disabled={busy || disabled}
      onChange={event => setCode(event.target.value.replace(/\D/g, ''))} />
    {error && <p className="storage-error" role="alert">{error}</p>}
    <div className="mfa-actions">
      <button className="button primary" disabled={busy || disabled || code.length !== 6}>{busy ? 'Please wait…' : action}</button>
      <button className="button secondary" type="button" disabled={busy || disabled} onClick={() => run(onCancel)}>{cancel}</button>
    </div>
  </form>
}

export function TwoFactorChallenge({ factors }) {
  const { client, signOut } = useAuth()
  const [selected, setSelected] = useState(factors[0].id)
  return <main className="auth-screen">
    <section className="auth-panel" aria-labelledby="verify-heading">
      <Wordmark className="auth-mark" />
      <h1 id="verify-heading">Two-factor authentication</h1>
      <p className="auth-description">Enter the current code from your authenticator app to continue.</p>
      {factors.length > 1 && <select aria-label="Authenticator" value={selected} onChange={e => setSelected(e.target.value)}>
        {factors.map((f, i) => <option key={f.id} value={f.id}>{f.friendly_name || 'Authenticator ' + (i + 1)}</option>)}
      </select>}
      <CodeForm action="Verify" cancel="Back to log in" onCancel={signOut}
        onVerify={async code => { await verifyCode(client.auth, selected, code) }} />
    </section>
  </main>
}

export function TwoFactorSettings({ disabled }) {
  const { client, user } = useAuth()
  const factors = verifiedFactors(user).filter(f => f.factor_type === 'totp')
  const [pending, setPending] = useState(null)
  const [removing, setRemoving] = useState(null)
  const [approver, setApprover] = useState('')
  const [addingBackup, setAddingBackup] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const mfa = client.auth.mfa

  async function remove(factorId) {
    const { error } = await mfa.unenroll({ factorId })
    if (error) return 'Could not remove the authenticator. Reload and try again.'
    setPending(null)
    setRemoving(null)
    if (removing) {
      const result = await client.auth.refreshSession()
      if (result.error) setError('Authenticator removed. Sign in again to refresh your session.')
    }
  }

  async function start() {
    setBusy(true)
    setError('')
    try {
      const label = factors.length ? 'Backup ' : 'Authenticator '
      const result = await mfa.enroll({ factorType: 'totp', issuer: 'No-Te', friendlyName: label + crypto.randomUUID().slice(0, 8) })
      if (result.error || !result.data?.totp?.secret) throw new Error()
      setPending(result.data)
      setAddingBackup(false)
    } catch {
      setError('Could not start authenticator setup. Reload and try again.')
    } finally { setBusy(false) }
  }

  async function confirm(code) {
    const session = await verifyCode(client.auth, addingBackup ? factors[0].id : pending?.id ?? approver, code)
    if (session.user.id !== user.id) throw new Error()
    if (addingBackup) return start()
    if (removing) return remove(removing.id)
    setPending(null)
  }

  return <section className="data-management-row mfa-settings" aria-labelledby="mfa-title">
    <div>
      <h2 id="mfa-title">Two-factor authentication</h2>
      <p role="status">{factors.length ? 'On · Authenticator app' : 'Off · Add a six-digit code when you sign in.'}</p>
      {factors.length === 1 && !pending && !removing && !addingBackup && <p>Add a second authenticator on a separate device in case you lose this one.</p>}
      {addingBackup && <>
        <p>Enter a fresh code from your existing authenticator to continue.</p>
        <CodeForm action="Continue" disabled={disabled} onVerify={confirm} onCancel={() => setAddingBackup(false)} />
      </>}
      {factors.length > 1 && !removing && <p>Use either authenticator to sign in. Keep them on separate devices.</p>}
      {error && <p className="storage-error" role="alert">{error}</p>}
      {pending && <>
        <p>Scan this QR code {factors.length ? 'on a separate device' : 'with your authenticator app'}. Keep a secure backup of the setup key. Email resets cannot remove this protection.</p>
        <p>Sign-in label: {pending.friendly_name}</p>
        <img width="192" height="192" className="mfa-qr" alt="Authenticator setup QR code" src={pending.totp.qr_code} />
        <details><summary>Enter a setup key instead</summary><code>{pending.totp.secret}</code></details>
      </>}
      {removing && <>
        <p>Remove {removing.friendly_name || 'this authenticator'}? {factors.length === 1 ? 'This turns off two-factor authentication.' : 'The other authenticator will keep working.'}</p>
        {factors.length > 1 && <label>Verify with <select value={approver} onChange={e => setApprover(e.target.value)}>
          {factors.map((f,i) => <option key={f.id} value={f.id}>{f.friendly_name || 'Authenticator ' + (i + 1)}</option>)}
        </select></label>}
      </>}
      {(pending || removing) && <CodeForm key={pending?.id ?? removing.id} action={pending ? 'Verify and enable' : 'Confirm removal'} disabled={disabled}
        onVerify={confirm} onCancel={() => pending ? remove(pending.id) : setRemoving(null)} />}
    </div>
    {!pending && !removing && !addingBackup && (factors.length ? <div className="mfa-actions">
      {factors.map((f,i) => <button key={f.id} type="button" className="button secondary"
        disabled={disabled || busy} onClick={() => { setError(''); setApprover(factors.find(other => other.id !== f.id)?.id ?? f.id); setRemoving(f) }}>
        {factors.length === 1 ? 'Turn off' : 'Remove ' + (f.friendly_name || 'authenticator ' + (i + 1))}
      </button>)}
      {factors.length === 1 && <button className="button secondary" type="button" disabled={disabled || busy} onClick={() => { setError(''); setAddingBackup(true) }}>
        {busy ? 'Preparing…' : 'Add backup authenticator'}
      </button>}
    </div> : <button type="button" className="button secondary" disabled={disabled || busy} onClick={start}>
      {busy ? 'Preparing…' : 'Set up authenticator'}
    </button>)}
  </section>
}
