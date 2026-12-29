import test from 'node:test'
import assert from 'node:assert/strict'
import { checkPassword } from '../src/lib/passwordSafety.js'
import { pendingFactors, verifyCode } from '../src/lib/twoFactor.js'
import { connectorLogin } from '../connector/browserLogin.js'

test('padded range check sends only a prefix and ignores zero-count padding', async () => {
  const digest = Buffer.from(await crypto.subtle.digest('SHA-1', new TextEncoder().encode('public fixture'))).toString('hex').toUpperCase()
  for (const count of [0, 1]) {
    const result = await checkPassword('public fixture', async (url, options) => {
      assert.equal(url, 'https://api.pwnedpasswords.com/range/' + digest.slice(0, 5))
      assert.equal(options.body, undefined)
      assert.equal(options.credentials, 'omit')
      assert.equal(options.referrerPolicy, 'no-referrer')
      assert.equal(options.redirect, 'error')
      assert.deepEqual(options.headers, { 'Add-Padding': 'true' })
      return new Response(('A'.repeat(35) + ':0\r\n').repeat(799) + digest.slice(5) + ':' + count)
    })
    if (count) assert.match(result, /breach/)
    else assert.equal(result, '')
  }
})

test('incomplete or unavailable lookups never approve a new password', async () => {
  for (const send of [async () => new Response(''), async () => new Response('invalid\n'.repeat(800)),
    async () => new Response('', { status: 503 }), async () => { throw new Error('private') }]) {
    assert.match(await checkPassword('fixture', send), /unavailable/)
  }
})

const factor = { id: 'authenticator', factor_type: 'totp', status: 'verified' }
const user = { id: 'fixture', factors: [factor] }

test('connector lets the user choose a backup by a safe label', async () => {
  const account = { ...user, factors: [factor, { ...factor, id: 'backup', friendly_name: 'Backup\nPhone' }] }
  const client = { auth: {
    signInWithPassword: async () => ({ data: { user: account, session: { user: account } } }),
    mfa: { challengeAndVerify: async ({ factorId }) => {
      assert.equal(factorId, 'backup')
      return { data: { access_token: 'verified', user: account } }
    } },
  } }
  const result = await connectorLogin(client, { url: 'https://example.supabase.co' }, async (label, hidden) => {
    if (label.includes('Authenticator number')) {
      assert.match(label, /2\. BackupPhone/)
      return '2'
    }
    if (label.includes('Authenticator code')) {
      assert.equal(hidden, true)
      return '123456'
    }
    return 'fixture'
  })
  assert.equal(result.access_token, 'verified')
})

test('only verified factors require step-up and assurance errors fail closed', async () => {
  const level = currentLevel => ({ mfa: { getAuthenticatorAssuranceLevel: async token => {
    assert.equal(token, 'token')
    return { data: { currentLevel } }
  } } })
  assert.deepEqual(await pendingFactors({}, { factors: [{ ...factor, status: 'unverified' }] }), [])
  assert.deepEqual(await pendingFactors(level('aal1'), user, 'token'), [factor])
  assert.deepEqual(await pendingFactors(level('aal2'), user, 'token'), [])
  await assert.rejects(pendingFactors(level(null), user, 'token'))
  await assert.rejects(verifyCode({}, 'id', '123'), /format/)
})

test('connector requires a hidden code, returns only the upgraded session and discards a failed login', async () => {
  for (const valid of [false, true]) {
    let discarded = false
    const client = { auth: {
      signInWithPassword: async () => ({ data: { user, session: { user, access_token: 'first' } } }),
      mfa: { challengeAndVerify: async ({ factorId, code }) => {
        assert.equal(factorId, factor.id)
        assert.equal(code, '012345')
        return valid ? { data: { user, access_token: 'upgraded' } } : { error: { message: 'private' } }
      } },
      signOut: async () => { discarded = true },
    } }
    const result = connectorLogin(client, { url: 'https://example.supabase.co' }, async (label, hidden) => {
      if (label.includes('Authenticator')) assert.equal(hidden, true)
      return '012345'
    })
    if (valid) assert.equal((await result).access_token, 'upgraded')
    else await assert.rejects(result, { code: 'MFA_REQUIRED' })
    assert.equal(discarded, !valid)
  }
})
