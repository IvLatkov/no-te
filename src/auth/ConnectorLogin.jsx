import { useState } from 'react'
import Wordmark from '../components/Wordmark'
import { useTurnstile } from './useTurnstile'

export default function ConnectorLogin() {
  const captcha = useTurnstile('connector')
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)

  async function copy() {
    if (busy || captcha.blocked || !captcha.widget) return
    setBusy(true)
    setError(false)
    try {
      await navigator.clipboard.writeText('note-verify:' + captcha.consume())
      setCopied(true)
    } catch {
      setError(true)
    } finally { setBusy(false) }
  }

  return <main className="auth-screen">
    <section className="auth-panel" aria-label="Connector verification">
      <Wordmark className="auth-mark" />
      <h1>Connect No-Te MCP</h1>
      {copied ? <>
        <p role="status" className="auth-description">Code copied. Paste it into the verification prompt in your own terminal and press Enter. The code expires within five minutes.</p>
        <button className="button secondary" onClick={() => setCopied(false)}>Get a new code</button>
      </> : !captcha.widget ? <p role="alert">Connector verification is unavailable on this site.</p> : <>
        <p className="auth-description">Only continue if you started a connector login. Keep this code private. No password is needed on this page.</p>
        {!busy && captcha.widget}
        {error && <p role="alert">Allow clipboard access and try again.</p>}
        <button className="button primary" disabled={busy || captcha.blocked} onClick={copy}>Copy verification code</button>
      </>}
    </section>
  </main>
}
