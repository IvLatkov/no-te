import { useState } from 'react'
import { useAuth } from './useAuth'

const descriptions = { login: 'Signed in', ended: 'Session ended', added: 'Authenticator added', removed: 'Authenticator removed' }

export function SecurityHistory({ disabled }) {
  const { client } = useAuth()
  const [events, setEvents] = useState(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  async function load() {
    if (busy || disabled) return
    setBusy(true)
    setFailed(false)
    try {
      const { data, error } = await client.rpc('no_te_security_history', {})
      if (error || !Array.isArray(data)) throw new Error()
      setEvents(data)
    } catch {
      setEvents(null)
      setFailed(true)
    } finally { setBusy(false) }
  }

  return <section className="data-management-row session-settings" aria-labelledby="history-title">
    <div>
      <h2 id="history-title">Security history</h2>
      <p>Up to 25 recent sign-ins, session endings and authenticator changes from the last 30 days.</p>
      {failed && <p role="alert" className="storage-error">Could not load your history. Try again.</p>}
      {events?.length === 0 && <p role="status">No recent events.</p>}
      {!!events?.length && <ul>{events.map((event,i) => <li key={i}>
        <strong>{descriptions[event.kind] ?? 'Account activity'}{event.device && ' · ' + event.device}</strong>
        {event.unfamiliar && <p>Unfamiliar browser and platform combination</p>}
        <p><time dateTime={event.occurred}>{new Date(event.occurred).toLocaleString()}</time></p>
      </li>)}</ul>}
    </div>
    <button className="button secondary" type="button" disabled={disabled || busy} onClick={load}>
      {busy ? 'Loading…' : events ? 'Refresh history' : 'View history'}
    </button>
  </section>
}

export default function SessionSettings({ disabled }) {
  const { client, user } = useAuth()
  const [sessions, setSessions] = useState(null)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function review(revoke = false) {
    if (busy || disabled) return
    setBusy(true)
    setConfirm(false)
    setMessage('')
    setError('')
    setSessions(null)
    let revoked = false
    try {
      if (revoke) {
        const { data, error } = await client.auth.getUser()
        if (error || data?.user?.id !== user.id) throw new Error()
        const result = await client.auth.signOut({ scope: 'others' })
        if (result.error) throw new Error()
        revoked = true
        setMessage('Other sessions signed out. You’re still signed in here.')
      }
      const { data, error } = await client.rpc('no_te_sessions', {})
      if (error || !Array.isArray(data) || data.filter(row => row.current_session).length !== 1)
        throw new Error()
      setSessions(data)
    } catch {
      setError(revoke && !revoked ? 'Could not confirm sign-out. Review your sessions and try again.' :
        'Could not load sessions. Try again.')
    } finally { setBusy(false) }
  }

  return <section className="data-management-row session-settings" aria-labelledby="sessions-title">
    <div>
      <h2 id="sessions-title">Signed-in devices</h2>
      <p>Review browser and connector sessions. Each sign-in appears separately.</p>
      {sessions && <>
        <ul>{sessions.map((row,i) => <li key={i}>
          <strong>{[row.browser,row.platform].filter(Boolean).join(' on ')}{row.current_session && ' · This session'}</strong>
          <p>Signed in <time dateTime={row.started}>{new Date(row.started).toLocaleString()}</time></p>
          <p>Last refreshed <time dateTime={row.last_seen}>{new Date(row.last_seen).toLocaleString()}</time></p>
        </li>)}</ul>
        {sessions.length === 50 && <p>Only the 50 most recent sessions are displayed.</p>}
      </>}
      {confirm && <p role="alert">Sign out all other browsers and connectors? Unsaved changes there may be lost. This session stays open.</p>}
      {message && <p role="status">{message}</p>}
      {error && <p className="storage-error" role="alert">{error}</p>}
    </div>
    <div className="mfa-actions">
      {confirm ? <>
        <button type="button" className="button primary" disabled={disabled || busy} onClick={() => review(true)}>Confirm sign-out</button>
        <button type="button" className="button secondary" onClick={() => setConfirm(false)}>Cancel</button>
      </> : <>
        <button type="button" className="button secondary" disabled={disabled || busy} onClick={() => review()}>
          {busy ? 'Please wait…' : sessions ? 'Refresh sessions' : 'Review sessions'}
        </button>
        {sessions?.length > 1 && <button type="button" className="button secondary" disabled={disabled || busy}
          onClick={() => setConfirm(true)}>Sign out other sessions</button>}
      </>}
    </div>
  </section>
}
