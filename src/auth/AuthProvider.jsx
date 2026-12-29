import { checkPassword } from '../lib/passwordSafety'
import { pendingFactors } from '../lib/twoFactor'
import { useEffect, useRef, useState } from 'react'
import { supabase, configurationError } from '../lib/supabaseClient'
import { describeSupabaseError } from '../lib/supabaseErrors'

import { AuthContext } from './AuthContext'

const recoveryKey = 'no-te:password-recovery'

function savedRecoveryAccount() {
  try { return window.sessionStorage.getItem(recoveryKey) || '' } catch { return '' }
}

function saveRecoveryAccount(id) {
  try {
    if (id) window.sessionStorage.setItem(recoveryKey, id)
    else window.sessionStorage.removeItem(recoveryKey)
  } catch { /* Recovery still works when browser storage is unavailable. */ }
}

export function AuthProvider({ children, passwordCheck = checkPassword, client = supabase, configError = configurationError }) {
  const [candidate, setCandidate] = useState(undefined)
  const [verified, setVerified] = useState(null)
  const [error, setError] = useState(() => new URLSearchParams(window.location.hash.slice(1)).has('error')
    ? 'This email link is invalid or has expired. Request a new link.' : '')
  const [retry, setRetry] = useState(0)
  const [recovering, setRecovering] = useState(() =>
    new URLSearchParams(window.location.hash.slice(1)).get('type') === 'recovery' || !!savedRecoveryAccount())
  const [recoveryAccount, setRecoveryAccount] = useState(savedRecoveryAccount)
  const initialization = useRef(null)

  useEffect(() => {
    // Signup requires manual login. Recovery credentials are accepted only in
    // the dedicated password-reset screen, which never opens the workspace.
    const fragment = new URLSearchParams(window.location.hash.slice(1))
    if (fragment.has('access_token') || fragment.has('refresh_token') || fragment.has('error'))
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
    if (!client || configError) return
    let active = true
    let events = 0
    let latestToken
    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((event, session) => {
      // Keep this callback synchronous; Auth calls run in effects outside its lock.
      events += 1
      latestToken = session?.access_token
      if (active) {
        if (event !== 'INITIAL_SESSION') setError('')
        if (event === 'PASSWORD_RECOVERY' && session) {
          setRecovering(true)
          setRecoveryAccount(session.user.id)
          saveRecoveryAccount(session.user.id)
        }
        if (!session) setVerified(null)
        setCandidate(session ? { ...session, continuity: event === 'TOKEN_REFRESHED' || event === 'MFA_CHALLENGE_VERIFIED' } : null)
      }
    })
    if (!initialization.current || initialization.current.client !== client) {
      const recoveryLink = fragment.get('type') === 'recovery'
      if (recoveryLink) {
        const promise = fragment.get('access_token') && fragment.get('refresh_token')
          ? client.auth.setSession({ access_token: fragment.get('access_token'), refresh_token: fragment.get('refresh_token') })
          : Promise.resolve({ data: { session: null }, error: { code: 'bad_jwt', status: 401 } })
        initialization.current = { promise, recoveryLink, client }
      } else {
        initialization.current = { promise: client.auth.getSession(), recoveryLink, client }
      }
    }
    const { promise, recoveryLink } = initialization.current
    const version = events
    promise
      .then(({ data, error: failure }) => {
        if (!active) return
        if (events !== version && (!recoveryLink || data.session?.access_token !== latestToken)) return
        if (recoveryLink && !failure && data.session) {
          setRecoveryAccount(data.session.user.id)
          saveRecoveryAccount(data.session.user.id)
        }
        if (failure) setError(describeSupabaseError(failure).message)
        setCandidate(failure ? null : data.session)
      })
      .catch((failure) => {
        if (active && events === version) {
          setError(describeSupabaseError(failure).message)
          setCandidate(null)
        }
      })
    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [client, configError, retry])

  useEffect(() => {
    if (!client || !candidate) return
    let active = true
    client.auth
      .getUser(candidate.access_token)
      .then(async ({ data, error: failure }) => {
        if (!active) return
        if (failure || !data.user || data.user.id !== candidate.user.id) {
          setError(
            failure
              ? describeSupabaseError(failure).message
              : 'Unable to verify this account. Sign in again.',
          )
          setCandidate(null)
        } else if (!data.user.email_confirmed_at) {
          setError('Confirm your email before signing in. Check your inbox for the confirmation link.')
          setVerified(null)
          setCandidate(null)
        } else {
          if (candidate.expires_at && candidate.expires_at * 1000 <= Date.now()) {
            setError('Your session expired. Sign in again.')
            setCandidate(null)
            return
          }
          const factors = await pendingFactors(client.auth, data.user, candidate.access_token)
          if (active) setVerified({ client, token: candidate.access_token, user: data.user, factors })
        }
      })
      .catch((failure) => {
        if (active) {
          setError(describeSupabaseError(failure).message)
          setCandidate(null)
        }
      })
    // Fail closed on expiry if auto-refresh cannot obtain a replacement token.
    // Re-arm long delays because browser timers have a signed 32-bit limit.
    let expiry
    function watchExpiry() {
      if (!active || !candidate.expires_at) return
      const remaining = candidate.expires_at * 1000 - Date.now()
      if (remaining > 0) {
        expiry = setTimeout(watchExpiry, Math.min(remaining, 2147483647))
      } else {
        setVerified(null)
        setCandidate(null)
        setError('Your session expired. Sign in again.')
      }
    }
    expiry = setTimeout(watchExpiry, 0)
    return () => {
      active = false
      if (expiry) clearTimeout(expiry)
    }
  }, [client, candidate])

  async function signIn(email, password, captchaToken) {
    setError('')
    try {
      const result = await client.auth.signInWithPassword({ email: email.trim(), password, options: { captchaToken } })
      if (result.error) return describeSupabaseError(result.error, 'login').message
      if (!result.data.session) return 'No session was returned. Try signing in again.'
      setCandidate(result.data.session)
      return ''
    } catch (failure) {
      return describeSupabaseError(failure, 'login').message
    }
  }

  async function signOut() {
    try {
      const { error: failure } = await client.auth.signOut({ scope: 'local' })
      if (failure) return describeSupabaseError(failure).message
      setCandidate(null)
      setVerified(null)
      setError('')
      setRecovering(false)
      setRecoveryAccount('')
      saveRecoveryAccount('')
      return ''
    } catch (failure) {
      return describeSupabaseError(failure).message
    }
  }

  async function signUp(email, password, captchaToken) {
    setError('')
    try {
      const warning = await passwordCheck(password)
      if (warning) return { error: warning }
      const { data, error: failure } = await client.auth.signUp({
        email: email.trim(), password,
        options: { captchaToken, emailRedirectTo: new URL(import.meta.env.BASE_URL || '/', window.location.origin).href },
      })
      if (failure) return { error: describeSupabaseError(failure, 'signup').message }
      if (!data?.user && !data?.session) return { error: 'Could not create an account. Please try again.' }
      if (data.session) setCandidate(data.session)
      return { needsConfirmation: !data.session }
    } catch (failure) {
      return { error: describeSupabaseError(failure, 'signup').message }
    }
  }

  async function requestPasswordReset(email, captchaToken) {
    try {
      const { error: failure } = await client.auth.resetPasswordForEmail(email.trim(), {
        ...(captchaToken && { captchaToken }),
        redirectTo: new URL(import.meta.env.BASE_URL || '/', window.location.origin).href,
      })
      return failure ? describeSupabaseError(failure).message : ''
    } catch (failure) {
      return describeSupabaseError(failure).message
    }
  }

  async function updatePassword(password) {
    if (!recovering || !user || recoveryAccount !== user.id)
      return 'Open a valid password-reset link from your email first.'
    try {
      const warning = await passwordCheck(password)
      if (warning) return warning
      const current = await client.auth.getSession()
      if (current.error || current.data.session?.access_token !== candidate.access_token)
        return 'Your session changed. Reopen the password-reset link.'
      const { error: failure } = await client.auth.updateUser({ password })
      return failure ? describeSupabaseError(failure).message : ''
    } catch (failure) {
      return describeSupabaseError(failure).message
    }
  }

  const identity =
    candidate &&
    verified?.client === client &&
    (verified.token === candidate.access_token ||
      (candidate.continuity && verified.user.id === candidate.user.id))
      ? verified
      : null
  const challenge = identity?.factors.length ? identity : null
  const user = challenge ? null : identity?.user ?? null
  return (
    <AuthContext.Provider
      value={{
        client,
        user,
        challenge,
        signIn,
        signUp,
        signOut,
        recovering,
        recoveryReady: !!user && recoveryAccount === user.id,
        requestPasswordReset,
        updatePassword,
        error,
        reportSessionNotice: setError,
        configError: configError || (!client ? 'Supabase is not configured.' : ''),
        loading: !configError && !!client && (candidate === undefined || (!!candidate && !identity)),
        retry: () => {
          setError('')
          setCandidate(undefined)
          setVerified(null)
          initialization.current = null
          setRetry((value) => value + 1)
        },
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}
