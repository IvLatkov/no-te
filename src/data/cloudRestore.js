import { validateCloudBackup, CLOUD_BACKUP_FIELDS } from './cloudBackup.js'
import { checkAbort, cloudResult, requireCloudUser } from './cloudRequest.js'

export const CLOUD_RESTORE_MAX_BYTES = 10 * 1024 * 1024
export const CLOUD_RESTORE_MAX_ROWS = 10000
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)

export function validateCloudRestore(backup, userId) {
  const result = validateCloudBackup(backup, userId)
  if (new TextEncoder().encode(JSON.stringify(backup, null, 1)).length > CLOUD_RESTORE_MAX_BYTES)
    throw new Error('Restore supports backups up to 10 MB. No records were changed.')
  const total = Object.values(result.counts).reduce((sum, count) => sum + count, 0)
  if (!total || total > CLOUD_RESTORE_MAX_ROWS) throw new Error('Restore requires between 1 and 10,000 records, including links.')
  for (const [table, rows] of Object.entries(backup.data)) for (const row of rows) {
    if (row.id && row.id.length > 200) throw new Error(`The backup has an unsupported ${table} ID.`)
    if ((row.name && row.name.length > 200) || (row.title && row.title.length > 200) ||
      (row.description && row.description.length > 4000) || (row.implementation_notes && row.implementation_notes.length > 200000) ||
      (table === 'tasks' && !row.title.trim())) throw new Error(`The backup has unsupported ${table} text lengths. No records were changed.`)
  }
  return result
}

// Persist only a digest and random retry key, never backup content or credentials.
// A lost response/reload must reuse the pending operation instead of making copies.
export async function prepareCloudRestore(backup, userId, storage = localStorage) {
  const { counts } = validateCloudRestore(backup, userId)
  const snapshot = structuredClone(backup)
  const bytes = new TextEncoder().encode(JSON.stringify(snapshot))
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(byte => byte.toString(16).padStart(2, '0')).join('')
  const storageKey = `no-te.cloud-restore:${userId}:${digest}`
  let operationKey
  try {
    operationKey = storage.getItem(storageKey)
    if (operationKey !== null && !uuid(operationKey)) throw new Error('Invalid saved retry key')
    if (!operationKey) {
      operationKey = crypto.randomUUID()
      storage.setItem(storageKey, operationKey)
      if (storage.getItem(storageKey) !== operationKey) throw new Error('Retry key not saved')
    }
  } catch {
    throw new Error('The restore retry key could not be saved in this browser. Allow browser storage before restoring; no cloud records were changed.')
  }
  return { backup: snapshot, counts, operationKey, storageKey }
}

export async function restoreCloudBackup(client, userId, operation, { signal = new AbortController().signal, storage = localStorage } = {}) {
  const { backup, counts } = validateCloudRestore(operation.backup, userId)
  if (!uuid(operation.operationKey)) throw new Error('A valid restore retry key is required.')
  await requireCloudUser(client, userId, signal)
  let saved
  try {
    saved = await cloudResult(client.rpc('no_te_restore_cloud_backup', {
      p_backup: backup, p_operation_key: operation.operationKey,
    }), signal, 'backup restore', 'RESTORE', true)
  } catch (failure) {
    if (['PGRST202', '42883'].includes(failure.code))
      throw new Error('Cloud restore setup is required. Ask the database owner to install the reviewed private restore migration. No fallback import was attempted.')
    if (failure.code === 'NT409') throw new Error('This retry key was used with different backup content. Reload and select the original file.')
    if (failure.code === 'NT422') throw new Error('The database rejected the backup or a conflicting tag name. No records from this attempt were restored.')
    if (failure.code === '42501') throw new Error('This backup cannot be restored by the signed-in account. Check ownership and database permissions.')
    throw new Error('Restore was not confirmed. It may have completed. Retry this same file to reconcile the saved operation; do not start a different import.')
  }
  checkAbort(signal)
  if (saved?.operation_key !== operation.operationKey || typeof saved.replayed !== 'boolean' ||
    !Object.keys(CLOUD_BACKUP_FIELDS).every(table => saved.counts?.[table] === counts[table]))
    throw new Error('Restore was not confirmed. Retry this same file with its saved operation key.')
  // Recheck identity before exposing success or refreshing the new account's UI.
  await requireCloudUser(client, userId, signal)
  try {
    if (storage.getItem(operation.storageKey) === operation.operationKey) storage.removeItem(operation.storageKey)
  } catch { /* Retaining the key is safe: the next attempt reconciles this restore. */ }
  return saved
}
