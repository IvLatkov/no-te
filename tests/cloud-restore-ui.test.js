import test from 'node:test'
import assert from 'node:assert/strict'
import { uiHarness } from './helpers/uiHarness.js'
import { cloudSupabase } from './helpers/cloudSupabase.js'
import { cloudRestoreFixture, restoreOwner, restoreOther } from './helpers/cloudRestoreFixture.js'
import { validateCloudRestore } from '../src/data/cloudRestore.js'

async function setup(name) {
  const db = cloudSupabase()
  db.emit(restoreOwner)
  const calls = []
  let response = call => ({ data: { operation_key: call.args.p_operation_key, counts: validateCloudRestore(call.args.p_backup, restoreOwner).counts, replayed: false }, error: null })
  db.rpc = (name, args) => {
    const call = { name, args }
    const request = {
      setHeader() { return request }, abortSignal() { return request },
      then(resolve, reject) { calls.push(call); return Promise.resolve().then(() => response(call)).then(resolve, reject) },
    }
    return request
  }
  const ui = await uiHarness(`cloud-restore-ui-${name}`, { module: '/src/App.jsx', props: { client: db, configError: '' } })
  await ui.mount()
  await ui.waitFor(() => document.querySelector('[aria-label="Open global search"]'))
  await ui.click(ui.byText('Settings'))
  return { db, calls, ui, respond: handler => { response = handler } }
}
async function file(ui, backup) {
  const input = document.querySelector('[aria-label="Preview cloud backup"]')
  const text = typeof backup === 'string' ? backup : JSON.stringify(backup)
  Object.defineProperty(input, 'files', { configurable: true, value: [{ size: text.length, text: async () => text }] })
  await ui.act(async () => input.dispatchEvent(new Event('change', { bubbles: true })))
  await ui.waitFor(() => !document.querySelector('[aria-label="Preview cloud backup"]').disabled)
}

test('cloud restore preview is read-only, cancel does not write, and typed confirmation invokes one atomic restore and refresh', async () => {
  const { db, calls, ui } = await setup('confirmation')
  try {
    await file(ui, cloudRestoreFixture())
    assert.equal(calls.length, 0)
    await ui.click(ui.byText('Review restore'))
    const dialog = () => document.querySelector('dialog')
    assert.match(dialog().textContent, /not be overwritten or deleted/)
    assert.match(dialog().textContent, /new seven-day archive window/)
    assert.equal(ui.byText('Restore copies', dialog()).disabled, true)
    await ui.click(ui.byText('Cancel', dialog()))
    assert.equal(calls.length, 0)
    await ui.click(ui.byText('Review restore'))
    await ui.input(document.querySelector('#cloud-restore-confirmation'), 'restore')
    assert.equal(ui.byText('Restore copies', dialog()).disabled, true)
    await ui.input(document.querySelector('#cloud-restore-confirmation'), 'RESTORE')
    db.calls.length = 0
    await ui.click(ui.byText('Restore copies', dialog()))
    await ui.waitFor(() => !dialog() && document.body.textContent.includes('Backup restored as new copies'))
    assert.equal(calls.length, 1)
    assert.ok(db.calls.some(call => call.table === 'projects'))
    assert.ok(db.calls.some(call => call.table === 'notes'))
    assert.equal([...document.querySelectorAll('button')].some(button => button.textContent === 'Review restore'), false)
  } finally { await ui.close() }
})

test('failed restore preserves confirmation and original retry key; retry reports replay instead of duplicate copies', async () => {
  const { calls, ui, respond } = await setup('retry')
  try {
    await file(ui, cloudRestoreFixture())
    await ui.click(ui.byText('Review restore'))
    await ui.input(document.querySelector('#cloud-restore-confirmation'), 'RESTORE')
    respond(() => { throw new TypeError('PRIVATE SERVER DETAIL') })
    await ui.click(ui.byText('Restore copies'))
    await ui.waitFor(() => document.querySelector('dialog [role="alert"]'))
    assert.match(document.querySelector('dialog').textContent, /may have completed/)
    assert.doesNotMatch(document.body.textContent, /PRIVATE SERVER DETAIL/)
    respond(call => ({ data: { operation_key: call.args.p_operation_key, counts: validateCloudRestore(call.args.p_backup, restoreOwner).counts, replayed: true } }))
    await ui.click(ui.byText('Restore copies'))
    await ui.waitFor(() => !document.querySelector('dialog'))
    assert.equal(calls.length, 2)
    assert.equal(calls[0].args.p_operation_key, calls[1].args.p_operation_key)
    assert.match(document.body.textContent, /No additional copies were created/)
  } finally { await ui.close() }
})

test('malformed, foreign-account and empty backups cannot reach restore confirmation', async () => {
  const { calls, ui } = await setup('invalid')
  try {
    const empty = cloudRestoreFixture()
    for (const table of Object.keys(empty.data)) empty.data[table] = []
    for (const backup of ['{', cloudRestoreFixture(restoreOther), empty]) {
      await file(ui, backup)
      assert.ok(document.querySelector('[role="alert"]'))
      assert.equal([...document.querySelectorAll('button')].some(button => button.textContent === 'Review restore'), false)
      assert.equal(document.querySelector('dialog'), null)
    }
    assert.equal(calls.length, 0)
  } finally { await ui.close() }
})

test('pending restore blocks repeat confirmation, Escape and sign-out until the result is known', async () => {
  const { calls, ui, respond } = await setup('pending')
  let release
  const pending = new Promise(resolve => { release = resolve })
  try {
    respond(async call => { await pending; return { data: { operation_key: call.args.p_operation_key, counts: validateCloudRestore(call.args.p_backup, restoreOwner).counts, replayed: false } } })
    await file(ui, cloudRestoreFixture())
    await ui.click(ui.byText('Review restore'))
    await ui.input(document.querySelector('#cloud-restore-confirmation'), 'RESTORE')
    await ui.click(ui.byText('Restore copies'))
    assert.equal(ui.byText('Restoring…').disabled, true)
    assert.equal(ui.byText('Sign out').disabled, true)
    await ui.act(async () => document.querySelector('#cloud-restore-confirmation').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    assert.ok(document.querySelector('dialog'))
    assert.equal(calls.length, 1)
    await ui.act(async () => release())
    await ui.waitFor(() => !document.querySelector('dialog'))
    assert.equal(ui.byText('Sign out').disabled, false)
  } finally { release(); await ui.close() }
})
