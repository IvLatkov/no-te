import { openDocumentation } from './helpers/documentationNavigation.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { uiHarness } from './helpers/uiHarness.js'
import { backupFixture, seedBackupData } from './helpers/backupFixture.js'
import { USER_DATA_KEYS } from '../src/data/storageSafety.js'

function fakeSupabase() {
  const listeners = new Set()
  let session = null
  const fake = {
    loginError: null,
    loginCalls: [],
    queryError: null,
    logoutError: null,
    identityError: null,
    signupError: null,
    signupCalls: [],
    signupSession: false,
    recoveryCalls: [],
    resetCalls: [],
    passwordCalls: [],
    recoveryError: null,
    resetError: null,
    passwordError: null,
    confirmed: true,
    initialEvent: false,
    queries: [],
    emit(value) {
      session = value
      for (const listener of listeners) listener(value ? 'SIGNED_IN' : 'SIGNED_OUT', value)
    },
    session(id = 'account-a', expires_at = Math.floor(Date.now() / 1000) + 3600) {
      return {
        access_token: `test-token-${id}`,
        expires_at,
        user: { id, email: `${id}@example.com`, email_confirmed_at: fake.confirmed ? new Date().toISOString() : null },
      }
    },
    auth: {
      onAuthStateChange(listener) {
        listeners.add((_event, value) => listener(_event, value))
        if (fake.initialEvent) queueMicrotask(() => listener('INITIAL_SESSION', session))
        const handler = [...listeners].at(-1)
        return {
          data: {
            subscription: {
              unsubscribe() {
                listeners.delete(handler)
              },
            },
          },
        }
      },
      async getSession() {
        return { data: { session }, error: null }
      },
      async getUser() {
        return { data: { user: session?.user }, error: fake.identityError }
      },
      async signInWithPassword({ email, password, options }) {
        fake.loginCalls.push(options)
        if (fake.loginError) return { error: fake.loginError }
        assert.equal(email, 'owner@example.com')
        assert.equal(password, 'test-password')
        const value = fake.session()
        fake.emit(value)
        return { data: { session: value } }
      },
      async signUp(input) {
        fake.signupCalls.push(input)
        if (fake.signupError) return { error: fake.signupError }
        const value = fake.signupSession ? fake.session() : null
        if (value) fake.emit(value)
        return { data: { user: { id: 'new-user' }, session: value }, error: null }
      },
      async setSession(input) {
        fake.recoveryCalls.push(input)
        if (fake.recoveryError) return { data: { session: null }, error: fake.recoveryError }
        const value = fake.session()
        fake.emit(value)
        return { data: { session: value }, error: null }
      },
      async resetPasswordForEmail(email, options) {
        fake.resetCalls.push({ email, options })
        return { error: fake.resetError }
      },
      async updateUser(input) {
        fake.passwordCalls.push(input)
        return { error: fake.passwordError }
      },
      async signOut(options) {
        assert.deepEqual(options, { scope: 'local' })
        if (fake.logoutError) return { error: fake.logoutError }
        fake.emit(null)
        return { error: null }
      },
    },
    schema(value) {
      fake.queries.push(['schema', value])
      return fake
    },
    from(value) {
      fake.queries.push(['from', value])
      return fake
    },
    select(value) {
      fake.queries.push(['select', value])
      return fake
    },
    eq() {
      return fake
    },
    order() {
      return fake
    },
    range() {
      return fake
    },
    abortSignal() {
      return fake
    },
    setHeader() {
      return fake
    },
    then(resolve, reject) {
      return Promise.resolve({ data: [], error: null }).then(resolve, reject)
    },
    async limit(value) {
      fake.queries.push(['limit', value])
      return { data: [], error: fake.queryError }
    },
  }
  return fake
}

const rawLegacy = () => USER_DATA_KEYS.map((key) => localStorage.getItem(key))
async function login(ui) {
  if (!document.querySelector('#login-email')) await ui.click(document.querySelector('.home-login'))
  await ui.input(document.querySelector('#login-email'), 'owner@example.com')
  await ui.input(document.querySelector('#login-password'), 'test-password')
  await ui.act(async () =>
    document
      .querySelector('form')
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
  )
}
async function settings(ui) {
  await ui.click(document.querySelector('.sidebar-bottom button'))
}

test('session review confirms remote sign-out, preserves this tab and handles failures', async () => {
  const client = fakeSupabase()
  const current = { current_session: true, browser: 'Chrome', platform: 'Windows', started: '2026-01-02', last_seen: '2026-01-03' }
  let rows = [current, { ...current, current_session: false, browser: 'Firefox' }]
  let calls = 0
  client.rpc = async (name, args) => {
    if (name === 'no_te_security_history') return { data: [
      { kind: 'login', device: 'Safari on Mac', unfamiliar: true, occurred: '2026-01-03T10:15:00Z' },
      { kind: 'added', occurred: '2026-01-01T10:15:00Z' },
    ] }
    assert.equal(name, 'no_te_sessions')
    assert.deepEqual(args, {})
    return { data: rows }
  }
  client.auth.signOut = async options => {
    assert.deepEqual(options, { scope: 'others' })
    if (++calls === 1) return { error: { message: 'SECRET' } }
    rows = [current]
    return { error: null }
  }
  const ui = await uiHarness('account-sessions', { module: '/src/App.jsx', props: { client, configError: '' } })
  try {
    await ui.mount()
    await login(ui)
    await ui.waitFor(() => document.querySelector('.sidebar'))
    await settings(ui)
    await ui.click(ui.byText('Review sessions'))
    assert.match(document.body.textContent, /Firefox/)
    await ui.click(ui.byText('Sign out other sessions'))
    await ui.click(ui.byText('Cancel'))
    assert.equal(calls, 0)
    await ui.click(ui.byText('Sign out other sessions'))
    await ui.click(ui.byText('Confirm sign-out'))
    assert.match(document.body.textContent, /Could not confirm/)
    assert.doesNotMatch(document.body.textContent, /SECRET/)
    await ui.click(ui.byText('Review sessions'))
    await ui.click(ui.byText('Sign out other sessions'))
    await ui.click(ui.byText('Confirm sign-out'))
    assert.equal(calls, 2)
    assert.match(document.body.textContent, /This session/)
    assert.doesNotMatch(document.body.textContent, /Firefox/)
    await ui.click(ui.byText('View history'))
    assert.match(document.body.textContent, /Safari on Mac/)
    assert.match(document.body.textContent, /Unfamiliar browser/)
    assert.match(document.body.textContent, /Authenticator added/)
    assert.ok(document.querySelector('.sidebar'))
  } finally { await ui.close() }
})

test('authentication gates production UI, handles invalid login, restores sessions and signs out without touching legacy content', async () => {
  const client = fakeSupabase()
  const ui = await uiHarness('test-auth-ui', {
    module: '/src/App.jsx',
    props: { client, configError: '' },
  })
  try {
    seedBackupData(localStorage, backupFixture('Quarantined').data)
    const original = rawLegacy()
    await ui.mount()
    assert.ok(document.querySelector('#home-heading'))
    assert.equal(document.querySelector('.sidebar'), null)
    assert.doesNotMatch(document.body.textContent, /Quarantined/)
    client.loginError = { code: 'invalid_credentials', status: 400 }
    await login(ui)
    assert.match(document.querySelector('[role="alert"]').textContent, /incorrect/)
    client.loginError = new TypeError('Failed to fetch')
    await login(ui)
    assert.match(document.querySelector('[role="alert"]').textContent, /connection/)
    client.loginError = null
    await login(ui)
    await ui.waitFor(() => document.querySelector('.sidebar'))
    await ui.click(document.querySelectorAll('.primary-nav button')[1])
    assert.match(document.body.textContent, /Local-only browser content remains quarantined/)
    assert.doesNotMatch(document.body.textContent, /Quarantined/)
    await openDocumentation(ui)
    await ui.waitFor(() => document.querySelector('.notes-panel'))
    assert.equal(document.querySelector('.note-prose'), null)
    await ui.mount()
    await ui.waitFor(() => document.querySelector('.sidebar'))
    await settings(ui)
    assert.match(document.body.textContent, /account-a@example.com/)
    client.queries.length = 0
    await ui.click(ui.byText('Test connection'))
    assert.match(document.querySelector('.connection-success').textContent, /Connected/)
    assert.deepEqual(client.queries, [
      ['schema', 'public'],
      ['from', 'projects'],
      ['select', 'id'],
      ['limit', 1],
    ])
    client.queryError = { code: '42501', status: 403 }
    await ui.click(ui.byText('Test connection'))
    assert.match(document.querySelector('[role="alert"]').textContent, /Permission/)
    client.queryError = { status: 0, message: 'Failed to fetch' }
    await ui.click(ui.byText('Test connection'))
    assert.match(document.querySelector('[role="alert"]').textContent, /Network/)
    client.logoutError = { status: 0 }
    await ui.click(ui.byText('Sign out'))
    assert.ok(document.querySelector('.sidebar'))
    assert.match(document.querySelector('[role="alert"]').textContent, /connection/)
    client.logoutError = null
    await ui.click(ui.byText('Sign out'))
    assert.ok(document.querySelector('#home-heading'))
    assert.equal(document.querySelector('.sidebar'), null)
    assert.deepEqual(rawLegacy(), original)
  } finally {
    await ui.close()
  }
})

test('header sign out works from the dashboard, preserves the session on failure and returns to the homepage on retry', async () => {
  const client = fakeSupabase()
  client.emit(client.session())
  const ui = await uiHarness('test-header-sign-out', { module: '/src/App.jsx', props: { client, configError: '' } })
  try {
    await ui.mount()
    await ui.waitFor(() => document.querySelector('.workspace-sign-out'))
    const actions = document.querySelector('.workspace-account-actions')
    assert.match(actions.textContent, /Account workspace/)
    const button = actions.querySelector('button')
    assert.equal(button.textContent.trim(), 'Sign out')
    assert.match(document.querySelector('.page-label').textContent, /Dashboard/)
    client.logoutError = { status: 0 }
    await ui.click(button)
    assert.ok(document.querySelector('.sidebar'))
    assert.equal(button.disabled, false)
    assert.match(document.querySelector('[role="alert"]').textContent, /connection/)
    client.logoutError = null
    await ui.click(button)
    assert.ok(document.querySelector('#home-heading'))
    assert.equal(document.querySelector('.workspace-header'), null)
  } finally {
    await ui.close()
  }
})

test('Turnstile gates login, signup and reset, retiring tokens on errors, expiration and navigation', async () => {
  const client = fakeSupabase()
  client.loginError = { code: 'captcha_failed', message: 'private error' }
  const ui = await uiHarness('test-turnstile', {
    module: '/src/App.jsx', props: { client, passwordCheck: async () => '', configError: '' }, turnstileKey: 'test-public-key', strictMode: true,
  })
  const widgets = []
  const removed = []
  const current = () => widgets.at(-1)
  const button = () => document.querySelector('button[type="submit"]')
  const submit = () => ui.act(async () => document.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  const solve = token => ui.act(async () => current().callback(token))
  try {
    await ui.mount()
    assert.equal(document.querySelector('script'), null)
    await ui.click(document.querySelector('.home-login'))
    assert.equal(button().disabled, true)
    await submit()
    assert.equal(client.loginCalls.length, 0)
    const script = document.querySelector('script[src^="https://challenges.cloudflare.com/"]')
    await ui.act(async () => script.dispatchEvent(new Event('error')))
    window.turnstile = {
      render(_host, options) { widgets.push(options); return widgets.length },
      remove(id) { removed.push(id) },
    }
    await ui.click(ui.byText('Retry verification'))
    assert.equal(current().sitekey, 'test-public-key')
    assert.equal(current().action, 'login')
    await solve('expired')
    assert.equal(button().disabled, false)
    await ui.act(async () => current()['expired-callback']())
    await submit()
    assert.equal(client.loginCalls.length, 0)
    await solve('first')
    await submit()
    assert.equal(client.loginCalls[0].captchaToken, 'first')
    assert.match(document.body.textContent, /Verification failed/)
    assert.doesNotMatch(document.body.textContent, /private error/)
    assert.equal(button().disabled, true)
    assert.ok(removed.includes(1))
    const previous = current()
    await ui.click(document.querySelector('.auth-footnote:last-child button'))
    assert.equal(current().action, 'signup')
    await ui.act(async () => previous.callback('late'))
    await submit()
    assert.equal(client.signupCalls.length, 0)
    await solve('second')
    await submit()
    assert.equal(client.signupCalls[0].options.captchaToken, 'second')
    await ui.click(ui.byText('Back to log in'))
    await ui.click(ui.byText('Forgot password?'))
    assert.equal(current().action, 'recovery')
    await ui.act(async () => current()['error-callback']())
    await submit()
    assert.equal(client.resetCalls.length, 0)
    await ui.click(ui.byText('Retry verification'))
    await solve('third')
    await submit()
    assert.equal(client.resetCalls[0].options.captchaToken, 'third')
    await ui.click(ui.byText('Back to log in'))
    client.loginError = null
    await ui.input(document.querySelector('#login-email'), 'owner@example.com')
    await ui.input(document.querySelector('#login-password'), 'test-password')
    await solve('fourth')
    await submit()
    assert.equal(client.loginCalls[1].captchaToken, 'fourth')
    assert.ok(document.querySelector('.sidebar'))
    assert.equal(removed.length, widgets.length)
  } finally { await ui.close() }
})

test('homepage exposes account actions, keeps private data gated, and restores focus after Escape', async () => {
  const client = fakeSupabase()
  const ui = await uiHarness('test-public-homepage', { module: '/src/App.jsx', props: { client, configError: '' } })
  try {
    window.history.replaceState(null, '', '/#access_token=untrusted-link-token&refresh_token=untrusted-refresh-token&type=signup')
    await ui.mount()
    assert.equal(window.location.hash, '', 'Confirmation-link credentials must not remain in the URL or sign someone in')
    assert.equal(document.querySelector('#home-heading').getAttribute('aria-label'), 'No-te')
    assert.equal(document.querySelector('#home-heading .no-te-wordmark').getAttribute('aria-label'), 'no-te')
    assert.equal(document.querySelector('.home-intro').textContent, 'Keep your projects, notes and tasks together.')
    assert.equal(document.querySelector('form'), null)
    assert.equal(document.querySelector('.sidebar'), null)
    assert.equal(client.queries.length, 0)
    assert.deepEqual([...document.querySelectorAll('.home-account-nav button')].map(b => b.textContent.trim()), ['Log in', 'Sign up'])
    const loginButton = document.querySelector('.home-login')
    loginButton.focus()
    await ui.click(loginButton)
    assert.ok(document.querySelector('dialog[open] #login-email'))
    await ui.act(async () => document.querySelector('dialog').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    assert.equal(document.querySelector('dialog'), null)
    assert.equal(document.activeElement, loginButton)
  } finally { await ui.close() }
})

test('signup validates confirmation, requests email confirmation, and returns to login without exposing a workspace', async () => {
  const client = fakeSupabase()
  const ui = await uiHarness('test-signup-confirmation', { module: '/src/App.jsx', props: { client, passwordCheck: async () => '', configError: '' } })
  const submit = () => ui.act(async () => document.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  try {
    await ui.mount()
    await ui.click(document.querySelector('.home-account-nav .primary'))
    await ui.input(document.querySelector('#login-email'), 'new@example.com')
    await ui.input(document.querySelector('#login-password'), 'SecurePassword42')
    await ui.input(document.querySelector('#signup-confirm-password'), 'Mismatch42')
    await submit()
    assert.match(document.querySelector('[role="alert"]').textContent, /do not match/)
    assert.equal(client.signupCalls.length, 0)
    await ui.input(document.querySelector('#signup-confirm-password'), 'SecurePassword42')
    await submit()
    assert.equal(client.signupCalls.length, 1)
    assert.equal(client.signupCalls[0].email, 'new@example.com')
    assert.equal(client.signupCalls[0].options.emailRedirectTo, 'http://localhost/')
    assert.match(document.querySelector('.auth-confirmation').textContent, /Check your inbox/)
    assert.equal(document.querySelector('.sidebar'), null)
    assert.equal(document.querySelector('input[type="password"]'), null)
    await ui.click(ui.byText('Back to log in'))
    assert.ok(document.querySelector('#login-heading'))
    assert.equal(document.querySelector('#signup-confirm-password'), null)
  } finally { await ui.close() }
})

test('signup errors stay sanitized; an immediate signup session still requires normal identity verification', async () => {
  const client = fakeSupabase()
  const ui = await uiHarness('test-signup-errors', { module: '/src/App.jsx', props: { client, passwordCheck: async () => '', configError: '' } })
  async function submit() {
    await ui.input(document.querySelector('#login-email'), 'new@example.com')
    await ui.input(document.querySelector('#login-password'), 'SecurePassword42')
    await ui.input(document.querySelector('#signup-confirm-password'), 'SecurePassword42')
    await ui.act(async () => document.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  }
  try {
    await ui.mount()
    await ui.click(document.querySelector('.home-account-nav .primary'))
    client.signupError = { code: 'weak_password', message: 'PRIVATE BACKEND DETAILS', status: 422 }
    await submit()
    assert.match(document.querySelector('[role="alert"]').textContent, /at least 8 characters/)
    assert.doesNotMatch(document.body.textContent, /PRIVATE BACKEND DETAILS/)
    client.signupError = null
    client.signupSession = true
    client.identityError = { status: 0 }
    await submit()
    assert.equal(document.querySelector('.sidebar'), null)
    client.identityError = null
    await ui.click(ui.byText('Retry session check'))
    await ui.waitFor(() => document.querySelector('.sidebar'))
  } finally { await ui.close() }
})

test('account switches and auth loss clear account UI and pending connection output; expired sessions stay gated', async () => {
  const client = fakeSupabase()
  client.emit(client.session())
  const ui = await uiHarness('test-auth-switch-ui', {
    module: '/src/App.jsx',
    props: { client, configError: '' },
  })
  try {
    seedBackupData(localStorage, backupFixture('Private').data)
    const original = rawLegacy()
    await ui.mount()
    await settings(ui)
    let resolveQuery
    client.limit = () =>
      new Promise((resolve) => {
        resolveQuery = resolve
      })
    await ui.click(ui.byText('Test connection'))
    await ui.act(async () => client.emit(client.session('account-b')))
    assert.doesNotMatch(document.body.textContent, /account-a@example.com/)
    await settings(ui)
    assert.match(document.body.textContent, /account-b@example.com/)
    await ui.act(async () => resolveQuery({ data: [], error: null }))
    assert.equal(document.querySelector('.connection-success'), null)
    await ui.act(async () => client.emit(null))
    assert.ok(document.querySelector('#home-heading'))
    await ui.act(async () =>
      client.emit(client.session('expired', Math.floor(Date.now() / 1000) - 1)),
    )
    await ui.waitFor(() => document.querySelector('#home-heading'))
    assert.equal(document.querySelector('.sidebar'), null)
    assert.deepEqual(rawLegacy(), original)
  } finally {
    await ui.close()
  }
})

test('missing configuration disables login and never exposes workspace', async () => {
  const ui = await uiHarness('test-auth-config-ui', {
    module: '/src/App.jsx',
    props: {
      client: null,
      configError: 'Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.',
    },
  })
  try {
    await ui.mount()
    assert.ok(document.querySelector('#home-heading'))
    assert.equal(document.querySelector('dialog'), null, 'A hosting configuration issue must not obscure the public homepage')
    await ui.click(document.querySelector('.home-login'))
    assert.match(document.querySelector('[role="alert"]').textContent, /VITE_SUPABASE/)
    assert.equal(document.querySelector('button[type="submit"]').disabled, true)
    assert.equal(document.querySelector('.sidebar'), null)
  } finally {
    await ui.close()
  }
})

test('unverified cached sessions stay gated and retry can restore a verified session', async () => {
  const client = fakeSupabase()
  client.emit(client.session())
  client.identityError = { status: 0, message: 'Failed to fetch' }
  const ui = await uiHarness('test-auth-identity-ui', {
    module: '/src/App.jsx',
    props: { client, configError: '' },
  })
  try {
    await ui.mount()
    assert.ok(document.querySelector('#home-heading'))
    assert.equal(document.querySelector('.sidebar'), null)
    assert.match(document.querySelector('[role="alert"]').textContent, /connection/)
    client.identityError = null
    await ui.click(ui.byText('Retry session check'))
    await ui.waitFor(() => document.querySelector('.sidebar'))
  } finally {
    await ui.close()
  }
})

test('email-unconfirmed sessions cannot open a workspace even when the SDK returns a session', async () => {
  const client = fakeSupabase()
  client.confirmed = false
  client.emit(client.session())
  const ui = await uiHarness('test-email-confirmation-gate', { module: '/src/App.jsx', props: { client, configError: '' } })
  try {
    await ui.mount()
    assert.equal(document.querySelector('.sidebar'), null)
    assert.equal(client.queries.length, 0)
    assert.match(document.body.textContent, /Confirm your email/)
  } finally { await ui.close() }
})

test('forgot password sends the approved redirect and uses an account-neutral success message', async () => {
  const client = fakeSupabase()
  const ui = await uiHarness('test-password-reset-request', { module: '/src/App.jsx', props: { client, configError: '' } })
  try {
    await ui.mount()
    await ui.click(document.querySelector('.home-login'))
    await ui.click(ui.byText('Forgot password?'))
    await ui.input(document.querySelector('#reset-email'), 'new@example.com')
    await ui.act(async () => document.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    assert.deepEqual(client.resetCalls, [{ email: 'new@example.com', options: { redirectTo: 'http://localhost/' } }])
    assert.match(document.querySelector('[role="status"]').textContent, /If an account exists/)
    assert.equal(document.querySelector('.sidebar'), null)
    await ui.click(ui.byText('Back to log in'))
    assert.ok(document.querySelector('#login-email'))
  } finally { await ui.close() }
})

test('recovery links reset the verified account password while the workspace stays gated, including Strict Mode and reload', async () => {
  const client = fakeSupabase()
  const ui = await uiHarness('test-password-recovery-link', { module: '/src/App.jsx', strictMode: true, props: { client, passwordCheck: async () => '', configError: '' } })
  const submit = () => ui.act(async () => document.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  try {
    window.history.replaceState(null, '', '/#access_token=recovery-token&refresh_token=recovery-refresh&type=recovery')
    await ui.mount()
    await ui.waitFor(() => document.querySelector('#reset-password'))
    assert.equal(window.location.hash, '')
    assert.equal(client.recoveryCalls.length, 1)
    assert.deepEqual(client.recoveryCalls[0], { access_token: 'recovery-token', refresh_token: 'recovery-refresh' })
    assert.equal(client.queries.length, 0)
    assert.equal(document.querySelector('.sidebar'), null)
    await ui.mount()
    await ui.waitFor(() => document.querySelector('#reset-password'))
    assert.equal(document.querySelector('.sidebar'), null)
    await ui.input(document.querySelector('#reset-password'), 'NewPassword42!')
    await ui.input(document.querySelector('#reset-confirm-password'), 'Different42!')
    await submit()
    assert.equal(client.passwordCalls.length, 0)
    assert.match(document.body.textContent, /do not match/)
    await ui.input(document.querySelector('#reset-confirm-password'), 'NewPassword42!')
    client.passwordError = { code: 'weak_password', status: 422, message: 'PRIVATE BACKEND DETAILS' }
    await submit()
    assert.match(document.body.textContent, /at least 8 characters/)
    assert.doesNotMatch(document.body.textContent, /PRIVATE BACKEND DETAILS/)
    client.passwordError = null
    await ui.input(document.querySelector('#reset-password'), 'NewPassword42!')
    await ui.input(document.querySelector('#reset-confirm-password'), 'NewPassword42!')
    await submit()
    assert.match(document.body.textContent, /Password updated/)
    assert.equal(document.querySelector('input[type="password"]'), null)
    assert.equal(document.querySelector('.sidebar'), null)
    await ui.click(ui.byText('Back to log in'))
    assert.equal(window.sessionStorage.getItem('no-te:password-recovery'), null)
    assert.ok(document.querySelector('#home-heading'))
    assert.equal(document.querySelector('.sidebar'), null)
  } finally { await ui.close() }
})

test('rejected recovery credentials and expired email links remain gated with sanitized errors', async () => {
  const client = fakeSupabase()
  client.initialEvent = true
  client.recoveryError = { code: 'bad_jwt', status: 401, message: 'SECRET TOKEN DETAILS' }
  const ui = await uiHarness('test-recovery-invalid-link', { module: '/src/App.jsx', props: { client, configError: '' } })
  try {
    window.history.replaceState(null, '', '/#access_token=invalid&refresh_token=invalid&type=recovery')
    await ui.mount()
    assert.equal(window.location.hash, '')
    assert.equal(document.querySelector('#reset-password'), null)
    assert.equal(document.querySelector('.sidebar'), null)
    assert.equal(client.passwordCalls.length, 0)
    assert.doesNotMatch(document.body.textContent, /SECRET TOKEN DETAILS/)
    await ui.click(ui.byText('Back to log in'))
    window.history.replaceState(null, '', '/#error=access_denied&error_code=otp_expired&error_description=SECRET')
    await ui.mount()
    assert.equal(window.location.hash, '')
    assert.match(document.body.textContent, /invalid or has expired/)
    assert.doesNotMatch(document.body.textContent, /SECRET/)
  } finally { await ui.close() }
})

test('reset request errors can be retried without exposing account or server details', async () => {
  const client = fakeSupabase()
  client.resetError = { status: 429, message: 'SECRET SMTP DETAILS' }
  const ui = await uiHarness('test-reset-request-errors', { module: '/src/App.jsx', props: { client, configError: '' } })
  const submit = () => ui.act(async () => document.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  try {
    await ui.mount()
    await ui.click(document.querySelector('.home-login'))
    await ui.click(ui.byText('Forgot password?'))
    await ui.input(document.querySelector('#reset-email'), 'new@example.com')
    await submit()
    assert.match(document.body.textContent, /Too many attempts/)
    assert.doesNotMatch(document.body.textContent, /SECRET SMTP DETAILS/)
    assert.ok(document.querySelector('#reset-email'))
    client.resetError = null
    await submit()
    assert.match(document.querySelector('[role="status"]').textContent, /If an account exists/)
  } finally { await ui.close() }
})

test('recovery requires server identity verification before offering password updates', async () => {
  const client = fakeSupabase()
  client.identityError = { status: 401, message: 'PRIVATE BACKEND DETAILS' }
  const ui = await uiHarness('test-reset-identity-required', { module: '/src/App.jsx', props: { client, configError: '' } })
  try {
    window.history.replaceState(null, '', '/#access_token=recovery-token&refresh_token=recovery-refresh&type=recovery')
    await ui.mount()
    assert.equal(document.querySelector('#reset-password'), null)
    assert.equal(document.querySelector('.sidebar'), null)
    assert.equal(client.queries.length, 0)
    assert.equal(client.passwordCalls.length, 0)
    assert.doesNotMatch(document.body.textContent, /PRIVATE BACKEND DETAILS/)
  } finally { await ui.close() }
})

test('cancelling recovery suppresses a late session result and keeps the account signed out', async () => {
  const client = fakeSupabase()
  let resolveRecovery
  client.auth.setSession = () => {
    client.emit(client.session())
    return new Promise(resolve => { resolveRecovery = resolve })
  }
  const ui = await uiHarness('test-reset-cancel-race', { module: '/src/App.jsx', props: { client, configError: '' } })
  try {
    window.history.replaceState(null, '', '/#access_token=recovery-token&refresh_token=recovery-refresh&type=recovery')
    await ui.mount()
    await ui.click(ui.byText('Back to log in'))
    await ui.act(async () => resolveRecovery({ data: { session: client.session() }, error: null }))
    assert.ok(document.querySelector('#home-heading'))
    assert.equal(document.querySelector('.sidebar'), null)
    assert.equal(client.queries.length, 0)
    assert.equal(window.sessionStorage.getItem('no-te:password-recovery'), null)
  } finally { await ui.close() }
})

test('a breached password stops signup and recovery before the password reaches Auth', async () => {
  for (const recovery of [false, true]) {
    const client = fakeSupabase()
    const ui = await uiHarness('blocked-password-' + recovery, { module: '/src/App.jsx',
      props: { client, configError: '', passwordCheck: async () => 'Choose a different password.' } })
    try {
      if (recovery) window.history.replaceState(null, '', '/#access_token=example&refresh_token=refresh&type=recovery')
      await ui.mount()
      if (!recovery) {
        await ui.click(document.querySelector('.home-account-nav .primary'))
        await ui.input(document.querySelector('#login-email'), 'new@example.com')
      }
      const password = recovery ? '#reset-password' : '#login-password'
      await ui.waitFor(() => document.querySelector(password))
      await ui.input(document.querySelector(password), 'TestPassword42')
      await ui.input(document.querySelector(recovery ? '#reset-confirm-password' : '#signup-confirm-password'), 'TestPassword42')
      await ui.act(async () => document.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
      assert.match(document.body.textContent, /Choose a different password/)
      assert.equal(client.passwordCalls.length + client.signupCalls.length, 0)
    } finally { await ui.close() }
  }
})

test('login and recovery stay gated through a failed MFA challenge and resume only at aal2', async () => {
  for (const recovery of [false, true]) {
    const client = fakeSupabase()
    const session = client.session()
    session.user.factors = [{ id: 'test', factor_type: 'totp', status: 'verified' }]
    client.session = () => session
    let level = 'aal1'
    client.auth.mfa = {
      getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: level } }),
      challengeAndVerify: async ({ code }) => {
        if (code !== '123456') return { error: { message: 'SECRET' } }
        level = 'aal2'
        const upgraded = { ...session, access_token: 'upgraded' }
        client.emit(upgraded)
        return { data: upgraded }
      },
    }
    const ui = await uiHarness('auth-step-up-' + recovery, { module: '/src/App.jsx', props: { client, configError: '' } })
    try {
      if (recovery) window.history.replaceState(null, '', '/#access_token=example&refresh_token=refresh&type=recovery')
      await ui.mount()
      if (!recovery) await login(ui)
      for (const code of ['000000', '123456']) {
        await ui.waitFor(() => document.querySelector('#mfa-code'))
        assert.equal(document.querySelector('.sidebar, #reset-password'), null)
        assert.equal(client.queries.length, 0)
        await ui.input(document.querySelector('#mfa-code'), code)
        await ui.act(async () => document.querySelector('.mfa-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
        if (code === '000000') {
          assert.match(document.body.textContent, /Verification failed/)
          assert.doesNotMatch(document.body.textContent, /SECRET/)
        }
      }
      await ui.waitFor(() => document.querySelector(recovery ? '#reset-password' : '.sidebar'))
      if (recovery) assert.equal(client.queries.length, 0)
    } finally { await ui.close() }
  }
})
