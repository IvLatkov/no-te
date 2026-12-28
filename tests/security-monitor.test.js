import test from 'node:test'
import assert from 'node:assert/strict'
import { parameters, healthWarnings } from '../monitoring/security.js'

const production = { traffic: 44, limited: 1, failures: 10, errors: 3, db_errors: 2,
  functions_day: 400, bytes_day: 50, emails_day: 1 }
const staging = { ...production, traffic: 5000, failures: 900, db_bytes: 13000000 }
const sample = { production, staging, plan: 'free' }

test('production incident peaks are separate from organization usage', () => {
  assert.deepEqual(parameters(sample), [44, 1, 10, 3, 2, 800, 100, 2, 13000000, true])
  assert.equal(parameters({ ...sample, plan: 'pro' }).at(-1), false)
})

test('incomplete or untrusted metrics never become database arguments', () => {
  for (const failures of [undefined, null, NaN, -1, 1.2, '0);', Infinity]) {
    assert.throws(() => parameters({ ...sample, production: { ...production, failures } }))
  }
  assert.throws(() => parameters({ ...sample, plan: null }))
  assert.throws(() => parameters({ ...sample, staging: { ...staging, bytes_day: Number.MAX_SAFE_INTEGER } }))
  assert.ok(!JSON.stringify(parameters({ ...sample, production: { ...production, token: 'private' } })).includes('private'))
})

test('monitoring reports missed jobs and email failures independently', () => {
  const healthy = { log_age_seconds: 3600, sample_age_seconds: 300, sender_age_seconds: 300, send_errors: 0, pending: 0 }
  assert.deepEqual(healthWarnings(healthy), [])
  assert.deepEqual(healthWarnings({ sample_age_seconds: null, sender_age_seconds: 901, send_errors: 1, pending: 4 }),
    ['sample_age_seconds', 'sender_age_seconds', 'log_age_seconds', 'delivery', 'backlog'])
})
