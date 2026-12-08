# Independent documentation through the local connector

Read-only catalog inspection on 17 November 2026 found the independent-creation
RPC in production; this alone does not verify live Codex writes. Do not reapply
installed setup. The [8 December audit](connector-api-verification-2026-12-08.md)
also confirms the [editing extension](no-te-documentation-editing.md) is installed
and verifies an audit-document edit/retry. Category allowlist setup remains pending.

The local MCP server version is 0.4.0 and exposes nine tools: the existing
five project/task tools plus `list_documentation`, `read_documentation` and
`create_documentation`, plus `update_documentation`. Task creation and completion remain
available. There is no additional server, registration or dependency to install.

## What independent means

A new note belongs to the repository-mapped project but has no task relationship.
It appears in No-Te's project documentation and Independent filter. Creating it
does not create a task, change a task's status or manufacture completion evidence.
The user can later edit, organize or link the note through the existing website.

Listing includes both independent and task-linked notes in the permitted project;
reading reports the distinction and up to 100 visible task links, with an explicit
limit flag. Search is paginated in batches of 50 and matches titles literally.
Notes in other projects and general unassigned notes are outside this connector's
scope. Titles are not unique; a matching title alone is not permission to replace
a document. Use `update_documentation` for requested edits. The optional category
policy disables new-note creation for mapped category projects.

## Safe workflow

1. Confirm the repository mapping with `list_projects`.
2. Search `list_documentation`, and inspect relevant candidates with
   `read_documentation`. Reuse their IDs for reference. If the requested guide
   already exists, edit its intended block ranges with its exact revision instead
   of creating another version. Follow the editing guide's retry rules.
3. Read the relevant project files and prepare an accurate explanation. Distinguish
   observed implementation, assumptions and limitations. A reference guide does not
   imply that new code was written or gameplay tests were executed.
4. On an explicit request to save a new note, generate `operationKey` once with
   `crypto.randomUUID()` and call `create_documentation`.
5. Read back the saved note by ID and report its actual saved state.

Example request shape (generate a real operation key at execution time):

```js
{
  projectId: permittedProjectId,
  title: 'XP progression reference',
  blocks: [
    { type: 'heading', level: 2, text: 'Overview' },
    { type: 'paragraph', text: 'Describe the actual implementation here.' },
    { type: 'bulletList', items: ['State an observed behavior.', 'Record a limitation.'] },
    { type: 'codeBlock', text: 'Example code is stored as text, never executed.' }
  ],
  operationKey: crypto.randomUUID()
}
```

Headings support levels 1–3. Titles are limited to 200 characters, paragraphs/code
blocks to 20,000 characters, bullet items to 4,000 characters with at most 100 per
list, and documents to 200 blocks with a conservative 200,000-byte formatted JSON
budget. Raw HTML, arbitrary Tiptap JSON, caller-supplied owners/IDs/timestamps,
folders and task IDs are not accepted. HTML-looking text remains literal text.
Code indentation and line breaks are preserved. No prompts or code are executed
from document contents.

## Private SQL setup and deployment sequence

Review `database-local/mcp-documentation.sql` privately; SQL remains Git-ignored.
It requires the existing notes RLS and normally enabled server timestamp trigger.
It adds a private `no_te_connector.documentation_creations` retry ledger, a project
foreign-key index and a `public.no_te_create_documentation` SECURITY INVOKER RPC.
Ownership RLS applies to all writes. The ledger uses `(select auth.uid())` policies.
The RPC is executable only by authenticated callers and uses an empty search_path.

Before applying, verify in Supabase Data API settings that **no_te_connector is
absent from Exposed schemas**. SQL comments and SQL Editor settings cannot prove
PostgREST's actual exposure. The invoker RPC needs authenticated INSERT privileges
on its ledger, so keep the ledger outside the API's exposed schemas.

This is one-time setup: an existing ledger causes an error requiring inspection,
not silent schema acceptance. Do not drop existing data or reapply completion/task
setup to force installation. After separate review, the database owner applies
only the new setup SQL, updates the local connector files and restarts the existing
Codex/MCP connection. Existing private configuration and login can be retained.
No Cloudflare deployment is needed for the local connector itself.

## Retries, edits and deletion

Creation uses an owner/operation advisory transaction lock and primary key. The
note and retry record commit together. An uncertain network response must be
retried with the **same key, project, title and blocks**. Different content under
the same key fails with IDEMPOTENCY_CONFLICT; a genuinely new request uses a new key.
Searching first helps avoid semantic duplicates across different requests.

A replay returns the note's current saved title, content, timestamps, folder and
task-link flag. It never overwrites edits or removes links added later through the
website. Moving the note outside the permitted project makes it unavailable to
this operation. Deleting a note retains a tombstone, preventing a late retry from
recreating it. Deleting the entire project cascades the ledger; this is not a
permanent audit log across project deletion/restoration.

## Verification

Recorded review-copy validation, 16 November 2026: **174 tests passed with no
skips**, including 30 connector/isolated-SQL checks. Lint and production build
passed with the existing two React warnings and bundle-size warning. No new
dependencies were added. No production SQL, live documentation write, connector
registration change, game-repository edit, commit, push or deployment was performed
for this extension. Live setup and separate-connection concurrency remain pending.

```sh
node --test tests/mcp-documentation.test.js tests/mcp-connector.test.js tests/mcp-completion-sql.test.js tests/mcp-task-creation.test.js
npm test
npm run lint
npm run build
```

SQL tests use isolated PGlite and representative ownership RLS, not production.
They exercise supported editor content, strict inputs, owner/project isolation,
atomic rollback, conflicting retries, response loss after commit, user edits/links,
deletion tombstones and setup guards. PGlite serializes its single connection;
separate-connection PostgreSQL contention remains a further integration check.
SQL tests explicitly skip if the private setup file is missing from a checkout.

After setup, manually save one clearly labeled reference note in Codex, read it
back, and confirm it appears in the website's Independent filter without a new
task or status change. A successful create/read test must not be reported as a
gameplay test or a verified restore/concurrency test.
