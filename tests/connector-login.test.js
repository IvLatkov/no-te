import test from 'node:test'
import assert from 'node:assert/strict'
import { connectorLogin } from '../connector/browserLogin.js'
import { uiHarness } from './helpers/uiHarness.js'

const config = { url: 'https://eevvvhusgpkeynnduzlp.supabase.co/' }

test('connector page transfers only a disposable challenge to the hidden login prompt', async () => {
  const ui = await uiHarness('connector-login', { module: '/src/auth/ConnectorLogin.jsx', turnstileKey: 'example' })
  let widget, copied, opened = 0
  window.turnstile = { render(_, options) { widget = options; return 'id' }, remove() {} }
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => { copied = value } } })
  try {
    await ui.mount()
    assert.equal(widget.action, 'connector')
    assert.equal(document.querySelector('input'), null)
    const button = ui.byText('Copy verification code')
    assert.equal(button.disabled, true)
    await ui.act(async () => widget.callback('0.example-token_1'))
    await ui.click(button)
    assert.equal(copied, 'note-verify:0.example-token_1')
    assert.doesNotMatch(document.body.textContent, /example-token/)
    const answers = ['a@example.com', 'dummy', copied]
    const prompt = async (_, hidden) => {
      if (answers.length < 3) assert.equal(hidden, true)
      return answers.shift()
    }
    const client = { auth: { async signInWithPassword(input) {
      assert.deepEqual(input, { email: 'a@example.com', password: 'dummy', options: { captchaToken: '0.example-token_1' } })
      return { data: { session: 'ok' } }
    } } }
    assert.equal(await connectorLogin(client, config, prompt, () => { opened++ }), 'ok')
    assert.equal(opened, 1)
    await ui.click(ui.byText('Get a new code'))
    assert.equal(ui.byText('Copy verification code').disabled, true)
  } finally { await ui.close() }
})

test('connector rejects malformed proofs locally and sanitizes rejected challenges', async () => {
  let calls = 0
  const client = { auth: { async signInWithPassword() {
    calls++
    return { error: { code: 'captcha_failed', message: 'private' } }
  } } }
  for (const proof of ['', 'access-token', 'note-verify:bad code', 'note-verify:expired']) {
    await assert.rejects(connectorLogin(client, config, async () => proof, () => {}),
      error => error.code === 'VERIFICATION_REQUIRED' && !error.message.includes('private'))
  }
  assert.equal(calls, 1)
})

test('unrelated Supabase projects never receive a production challenge', async () => {
  const auth = { async signInWithPassword(input) {
    assert.equal(input.options, undefined)
    return { data: { session: 'ok' } }
  } }
  await connectorLogin({ auth }, { url: 'https://example.supabase.co' }, async () => 'dummy', assert.fail)
})
