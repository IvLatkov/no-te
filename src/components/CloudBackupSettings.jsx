import { useEffect, useRef, useState } from 'react'
import { CLOUD_BACKUP_MAX_BYTES, downloadCloudBackup, exportCloudBackup, parseCloudBackup } from '../data/cloudBackup.js'
import { prepareCloudRestore, restoreCloudBackup } from '../data/cloudRestore.js'
import Modal from './Modal'

export default function CloudBackupSettings({ client, userId, beforeExport, disabled, onBusyChange, onRestored }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [preview, setPreview] = useState(null)
  const [operation, setOperation] = useState(null)
  const [confirming, setConfirming] = useState(false)
  const [confirmation, setConfirmation] = useState('')
  const request = useRef(null)
  useEffect(() => () => request.current?.abort(), [])
  async function run(action, { preservePreview = false } = {}) {
    if (request.current || disabled) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    onBusyChange?.(true)
    setError('')
    setMessage('')
    if (!preservePreview) { setPreview(null); setOperation(null) }
    try { await action(controller.signal) } catch (failure) {
      if (!controller.signal.aborted) setError(failure.message || 'The backup operation failed. Try again.')
    } finally {
      if (!controller.signal.aborted) {
        request.current = null
        setBusy(false)
        onBusyChange?.(false)
      }
    }
  }
  const exportData = () => run(async (signal) => {
    setMessage('Saving pending notes…')
    if (beforeExport && !(await beforeExport())) throw new Error('Save your pending notes before exporting. Retry saving in Documentation.')
    const result = await exportCloudBackup(client, userId, { signal, onProgress: setMessage })
    if (signal.aborted) return
    downloadCloudBackup(result)
    setPreview(result)
    setMessage('Cloud backup validated. Download requested; confirm the file was saved by your browser.')
  })
  async function previewFile(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    await run(async (signal) => {
      setMessage('Validating backup…')
      if (file.size > CLOUD_BACKUP_MAX_BYTES) throw new Error('The backup exceeds the 100 MB preview limit.')
      const text = await file.text()
      if (signal.aborted) return
      const result = parseCloudBackup(text)
      setPreview(result)
      try {
        const prepared = await prepareCloudRestore(result.backup, userId)
        if (signal.aborted) return
        setOperation(prepared)
        setMessage('Backup is valid. Review the counts before restoring copies. No records were changed.')
      } catch (failure) {
        setMessage('Backup preview is valid. No records were changed.')
        setError(failure.message)
      }
    })
  }
  const restore = () => run(async signal => {
    if (!operation || confirmation !== 'RESTORE') return
    if (beforeExport && !(await beforeExport())) throw new Error('Save pending notes before restoring. Your draft is still open.')
    setMessage('Restoring copies… Keep this window open.')
    const result = await restoreCloudBackup(client, userId, operation, { signal })
    if (signal.aborted) return
    setOperation(null)
    setConfirming(false)
    setConfirmation('')
    let refreshed = true
    try { if (onRestored) refreshed = await onRestored() } catch { refreshed = false }
    if (signal.aborted) return
    setMessage(`${result.replayed ? 'The previous restore was confirmed. No additional copies were created.' : 'Backup restored as new copies.'} ${refreshed === false ? 'Refresh failed; reload cloud data to see the saved records. Do not repeat the import.' : 'Your cloud workspace has been refreshed.'}`)
  }, { preservePreview: true })
  return <section aria-labelledby="cloud-backup-heading">
    <div className="data-management-row">
      <div>
        <h2 id="cloud-backup-heading">Cloud backup</h2>
        <p>Download your authorized projects, tasks, full note JSON, folders, tags and links. Pause edits in other tabs while exporting.</p>
        <p>Exports include records visible to your account. Policies may hide data. This is not a database snapshot. Keep the file private.</p>
      </div>
      <button type="button" className="button secondary" disabled={busy || disabled} onClick={exportData}>Export cloud data</button>
    </div>
    <div className="data-management-row">
      <div><h3>Restore a cloud backup</h3><p>Preview up to 100 MB. Restore up to 10 MB and 10,000 records, including links, from your own account.</p></div>
      <input type="file" aria-label="Preview cloud backup" accept=".json,application/json" disabled={busy || disabled} onChange={previewFile} />
    </div>
    <div aria-live="polite" aria-busy={busy}>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert" className="storage-error">{error}</p>}
      {preview && <div><p>Exported {preview.backup.exportedAt} · Format version {preview.backup.version}</p><dl className="backup-counts">{Object.entries(preview.counts).map(([table, count]) => <div key={table}><dt>{table}</dt><dd>{count}</dd></div>)}</dl></div>}
      {operation && <button type="button" className="button secondary" disabled={busy || disabled} onClick={() => { setConfirmation(''); setConfirming(true) }}>Review restore</button>}
    </div>
    {confirming && <Modal title="Restore backup as copies" error={error} onClose={() => { if (!request.current) setConfirming(false) }}>
      <p>Restore the previewed records into your signed-in account. Existing projects, tasks and notes will not be overwritten or deleted. New copies receive new IDs and timestamps. Done tasks start a new seven-day archive window, including tasks that were archived in the backup.</p>
      <p>Matching tag names and colors are reused. Conflicting tag colors stop the entire restore. Folders and links stay connected to the restored copies.</p>
      <p>If a response is lost, retry the same file in this browser to confirm the previous restore without adding duplicate copies. Keep the backup private.</p>
      <label htmlFor="cloud-restore-confirmation">Type RESTORE to confirm</label>
      <input id="cloud-restore-confirmation" autoComplete="off" value={confirmation} disabled={busy} onChange={event => setConfirmation(event.target.value)} />
      <div className="modal-actions">
        <button type="button" className="button secondary" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
        <button type="button" className="button primary" disabled={busy || disabled || confirmation !== 'RESTORE'} onClick={restore}>{busy ? 'Restoring…' : 'Restore copies'}</button>
      </div>
    </Modal>}
  </section>
}
