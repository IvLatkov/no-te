# Cloud backup restoration

Settings → Cloud backup validates a downloaded `no-te-cloud` version 1 file,
shows counts for all eight tables, and offers **Review restore** for files owned
by the signed-in account. Preview does not send the file to the database. Type
`RESTORE` and select **Restore copies** to submit the transaction. Cancel and
Escape leave cloud records unchanged before submission.

Restore is additive. Projects, tasks, folders and notes receive new IDs; their
relationships are remapped within the file. No existing records are overwritten
or deleted. Full note JSON, including unknown extension nodes and marks, is
preserved. Existing tags with matching names (ignoring case) and matching colors
are reused without updating them. A matching name with a different color rejects
the entire restore. Restores cannot attach imports to arbitrary live IDs.

New records have new server timestamps. Done tasks are restored as Done with a
fresh seven-day archive window; previously archived tasks return to active Done.
Source creation, edit, completion and archive timestamps are not installed. This
keeps normal workflow triggers active. This is a copy import, not a database
snapshot recovery or a replacement of the account.

Preview supports 100 MB. Restore supports 10 MB and 10,000 records including links;
database/request timeouts can reject large imports atomically. Empty files,
foreign owners, missing references, folder cycles/depth beyond three, malformed
rich-text structures and unsupported fields are rejected. Imports are restricted
to the source account; transferring backups to another account is not supported.

The authenticated client makes one `no_te_restore_cloud_backup` RPC under the
verified owner's pinned token. The RPC runs as SECURITY INVOKER, retains table
RLS and existing triggers, and uses one transaction for data, links and a private
retry ledger. An exception, including failure writing the final ledger row,
rolls back all rows from that attempt. No sequential REST insert/rollback fallback
exists. Existing records and other users' data are not changed.

A random operation key is saved in browser storage under an account/file digest.
Neither backup content nor credentials are saved there. If a response is lost,
retry the same file in the same browser: the same key reconciles the committed
transaction without creating more copies. Conflicting content with the same key
is rejected. The key is removed after confirmed success; selecting and explicitly
confirming the file again then intentionally creates another copy. Clearing
browser storage, using another browser or changing the file loses this retry
association: inspect the account before starting a new restore in those cases.
Replay never recreates imported records deleted afterward.

After confirmation, the app refreshes projects and documentation. A failed refresh
is reported as a refresh failure after a successful restore, not as a failed
import. Reload cloud data instead of importing again.

## Private database setup and rollout

The implementation does not install a production migration automatically. The
additive migration is intentionally Git-ignored at
`database-local/cloud-backup-restore.sql`; transfer and review it privately. It
adds a private `no_te_backup.restores` ledger and the authenticated restore RPC.
Keep `no_te_backup` outside the Data API's exposed schemas. It requires the
existing task-workflow setup, all eight tables and their ownership RLS. Review
the actual folder and timestamp triggers before rollout. The migration is
one-time: an existing ledger/function causes installation to stop for review.

Before installation, create a current full PostgreSQL custom-format backup and
a roles-only export with role passwords excluded. Keep both local and private.
The backup must include table data, schema, RLS policies, functions, triggers,
constraints, relationships, owners and grants. Restore it without ignored errors
into a dedicated, compatible PostgreSQL 17 environment, including the source's
Supabase Vault extension. Compare data and catalog manifests, then run the
proposed migration and its regression checks against that restored database.
An application JSON export or the synthetic PGlite tests alone does not satisfy
this pre-migration recovery gate. No production migration may proceed until the
backup's isolated recovery has been verified and recorded.

Install only after that recovery check, isolated tests and production rollout
approval are complete.
Before enabling the new frontend, verify the RPC is available to authenticated
users and unavailable to anonymous users. Missing setup fails closed in the UI.
Never use service-role credentials in the frontend or integration CI. No live
account restore should be used as a test without a reviewed disposable backup.

The separate **Private cloud restore integration** workflow expects the encrypted
Actions secret `CLOUD_BACKUP_RESTORE_SQL` and the existing `TASK_WORKFLOW_SQL`.
Uploading the new private fixture requires the owner's explicit approval; it has
not been uploaded. After approval and configuration, dispatch the workflow on
main and require zero failures/skips before setting `CLOUD_RESTORE_CI_ENABLED=true`
for automatic main-push runs. The workflow suppresses raw SQL diagnostics and
removes fixtures and diagnostics even on failure. Existing private SQL CI remains
unchanged. Public PR CI skips the four private restore SQL tests when fixtures
are absent; all client and UI tests run normally.

## Verification

Run the focused checks with both private SQL files present:

```text
node --test tests/cloud-backup*.test.js tests/cloud-restore*.test.js
```

The SQL tests use isolated PGlite with representative ownership RLS and the real
private workflow/restore functions. They cover export/import round trips, rich
content and relationships, owner isolation, malformed payloads, cycles, duplicate
links, replay/conflict behavior, tag conflicts and rollback at the final ledger
write. Client/UI tests cover typed confirmation, cancellation, reload-safe retry
keys, lost responses, missing setup, redaction, account changes and pending-state
guards. PGlite does not prove separate-connection lock contention or deployed
Supabase policies. Automated UI checks use jsdom, not a live browser/device.
