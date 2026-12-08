import test from 'node:test'
import assert from 'node:assert/strict'
import { prepareCloudRestore, restoreCloudBackup, validateCloudRestore } from '../src/data/cloudRestore.js'
import { cloudSupabase } from './helpers/cloudSupabase.js'
import { cloudRestoreFixture, restoreOwner, restoreOther } from './helpers/cloudRestoreFixture.js'

const memoryStorage = () => {
  const values = new Map()
  return { values, getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) }
}
function client(response) {
  const db = cloudSupabase()
  db.emit(restoreOwner)
  db.rpcCalls = []
  db.rpc = (name, args) => {
    const call = { name, args }
    db.rpcCalls.push(call)
    const request = {
      setHeader(name, value) { call[name] = value; return request },
      abortSignal(signal) { call.signal = signal; return request },
      then(resolve, reject) { return Promise.resolve().then(() => response(call)).then(resolve, reject) },
    }
    return request
  }
  return db
}
const success = operation => ({ data: { operation_key: operation.operationKey, counts: operation.counts, replayed: false }, error: null })

test('restore preparation validates owner, structure, empty/large files and persists only a retry key across reload', async () => {
  const storage = memoryStorage()
  const backup = cloudRestoreFixture()
  const first = await prepareCloudRestore(backup, restoreOwner, storage)
  const retry = await prepareCloudRestore(JSON.parse(JSON.stringify(backup)), restoreOwner, storage)
  assert.equal(first.operationKey, retry.operationKey)
  assert.notEqual(first.backup, backup)
  assert.equal(storage.values.size, 1)
  assert.ok(!JSON.stringify([...storage.values]).includes('Rich note'))
  assert.throws(() => validateCloudRestore(backup, restoreOther), /account changed/)
  const empty = structuredClone(backup)
  for (const table of Object.keys(empty.data)) empty.data[table] = []
  assert.throws(() => validateCloudRestore(empty, restoreOwner), /between 1 and/)
  const big = structuredClone(backup)
  big.data.notes[0].content.content[0].content[0].text = 'x'.repeat(10 * 1024 * 1024)
  assert.throws(() => validateCloudRestore(big, restoreOwner), /10 MB/)
  await assert.rejects(prepareCloudRestore(backup, restoreOwner, { getItem() { throw new Error('blocked') } }), /retry key/)
})

test('restore uses one owner-pinned RPC, validates counts and removes the pending key only after confirmed success', async () => {
  const storage = memoryStorage()
  const operation = await prepareCloudRestore(cloudRestoreFixture(), restoreOwner, storage)
  const db = client(() => success(operation))
  assert.equal((await restoreCloudBackup(db, restoreOwner, operation, { storage })).replayed, false)
  assert.equal(storage.values.size, 0)
  assert.equal(db.rpcCalls.length, 1)
  assert.equal(db.rpcCalls[0].name, 'no_te_restore_cloud_backup')
  assert.equal(db.rpcCalls[0].Authorization, `Bearer test-${restoreOwner}`)
  assert.deepEqual(db.rpcCalls[0].args, { p_backup: operation.backup, p_operation_key: operation.operationKey })
  assert.equal(db.calls.length, 0, 'no table-by-table fallback')
})

test('lost response retains the original operation through reload; replay reconciles without a new key', async () => {
  const storage = memoryStorage()
  const backup = cloudRestoreFixture()
  const operation = await prepareCloudRestore(backup, restoreOwner, storage)
  let lost = true
  const db = client(() => { if (lost) throw new TypeError('secret response'); return { ...success(operation), data: { ...success(operation).data, replayed: true } } })
  await assert.rejects(restoreCloudBackup(db, restoreOwner, operation, { storage }), error => /not confirmed/.test(error.message) && !error.message.includes('secret'))
  assert.equal(storage.values.size, 1)
  const reloaded = await prepareCloudRestore(backup, restoreOwner, storage)
  lost = false
  assert.equal((await restoreCloudBackup(db, restoreOwner, reloaded, { storage })).replayed, true)
  assert.equal(db.rpcCalls[0].args.p_operation_key, db.rpcCalls[1].args.p_operation_key)
  assert.equal(storage.values.size, 0)
})

test('missing setup, rejected payloads, unconfirmed responses, account changes and aborts never report restore success', async () => {
  const storage = memoryStorage()
  const operation = await prepareCloudRestore(cloudRestoreFixture(), restoreOwner, storage)
  for (const [response, pattern] of [
    [{ error: { code: 'PGRST202', message: 'secret' } }, /setup is required/],
    [{ error: { code: 'NT422', message: 'secret' } }, /No records/],
    [{ error: { code: '42501', message: 'secret' } }, /signed-in account/],
    [{ error: { code: 'NT409', message: 'secret' } }, /different backup/],
    [{ data: { ...success(operation).data, counts: {} } }, /not confirmed/],
    [{ data: { ...success(operation).data, operation_key: crypto.randomUUID() } }, /not confirmed/],
  ]) await assert.rejects(restoreCloudBackup(client(() => response), restoreOwner, operation, { storage }), error => pattern.test(error.message) && !error.message.includes('secret'))
  const db = client(() => success(operation))
  db.emit(restoreOther)
  await assert.rejects(restoreCloudBackup(db, restoreOwner, operation, { storage }), /account changed/)
  assert.equal(db.rpcCalls.length, 0)
  db.emit(restoreOwner)
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(restoreCloudBackup(db, restoreOwner, operation, { storage, signal: controller.signal }), { name: 'AbortError' })
  db.rpc = () => { db.emit(restoreOther); return { setHeader() { return this }, abortSignal() { return this }, then(resolve) { return Promise.resolve(success(operation)).then(resolve) } } }
  await assert.rejects(restoreCloudBackup(db, restoreOwner, operation, { storage }), /account changed/)
  assert.equal(storage.values.size, 1)
})
