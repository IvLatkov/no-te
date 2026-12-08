# Existing-document editing through No-Te MCP

Local implementation: 17 November 2026, server **0.4.0**, nine tools.
The [8 December verification](connector-api-verification-2026-12-08.md) confirms
the editing/completion SQL is installed and matches the reviewed local bodies.
Live audit-document editing and identical retry were verified. The game category
allowlist and real API gateway integration remain pending; configuration and game
documents were not changed by that audit. Setup instructions below are historical
guidance: do not reapply installed SQL.

Preparation follow-up: the existing private game mapping now has the four-category
allowlist. Five negative checks and a fresh stdio MCP session verify rejection
without game-document writes. Restart the existing long-running connection to
load that configuration. See the [handoff](api-v1-deployment.md#connector-category-policy).

## Four-category workflow

The WH40K categories are **Mechanics**, **Optimization**, **Animation and Design
Choices**, and **Bugs**. Setup resolves these existing notes to stable IDs in the
mapped project; it never creates or renames them automatically.

`read_documentation` returns full current Tiptap JSON, the exact `updated_at`
revision and a zero-based `blockIndex`. `update_documentation` patches top-level
block ranges. Untouched blocks retain all rich formatting; note ID, creation
date, folder, tags and task links survive. Only title/content are writable;
timestamps remain server-controlled. Example, after reading the actual document:

```js
{
  projectId: permittedProjectId,
  noteId: existingNoteId,
  expectedRevision: reviewedNote.updated_at,
  edits: [{ fromBlock: 1, deleteCount: 1,
    blocks: [{ type: 'paragraph', text: 'The verified updated explanation.' }] }],
  operationKey: crypto.randomUUID()
}
```

Ranges must be ascending, non-overlapping and relative to the original document.
`deleteCount: 0` inserts before a block (or appends at the original block count).
An empty replacement deletes a range; deleting everything leaves a valid blank
paragraph. Optional `title` renames the existing note. A replaced range loses its
old formatting, so avoid rebuilding whole guides to change one section.
New blocks support paragraph, heading, bulletList and codeBlock, with the same
limits as independent creation. Arbitrary HTML/JSON and metadata are rejected.
Limits: 20 ranges/document, 200 blocks/range, 200,000-byte standalone request,
1 MB resulting document and 5,000 resulting top-level blocks. Unsupported stored
root formats fail without writing.

Conflicts require re-reading and reconciling, not blindly changing the revision.
Generate one real UUID v4 per logical operation. Retry an uncertain response with
the **identical key and arguments**. A row lock, transactional retry ledger and
ownership RLS protect edits. Conflicting key reuse fails. Replays return current
saved content without overwriting later human edits; deleted notes are never
recreated. The ledger is not a permanent audit log after project deletion.

## Complete against existing documents

`complete_task` accepts optional `documentationUpdates`: one to ten unique
patches containing `noteId`, `expectedRevision`, optional `title`, and `edits`.
Combined patch JSON is limited to 400,000 bytes. Keep the existing exact task
revision, operation key and verified completion report. `edits: []` links an
already reviewed document without changing its content or timestamp.

The new transaction validates all ownership and revisions, applies the patches,
adds task-note links, appends implementation evidence to the task's implementation
notes and marks Done through the existing seven-day archive trigger. **No note is
created.** Failure rolls back all edits, links, evidence and completion. Existing
links and independent notes survive. Replays do not duplicate evidence or complete
a subsequently reopened task again. Read back documents and task state.

Legacy completion without patches remains compatible outside the category policy
and still creates its implementation note. Both modes share the completion ledger,
so changing modes under a used key is rejected. The existing ledger references a
note with a cascading foreign key: deleting that note may remove its receipt;
this is not a permanent deletion audit.

## Remaining setup

1. Review the new ignored file locally:

   ```powershell
   Set-Location 'C:\Users\Mario\VSCode Projects\No-Te'
   Get-Content -LiteralPath '.\database-local\mcp-documentation-editing.sql'
   ```

   After separate owner review, apply **only this new SQL** through the controlled
   database process. It requires existing workflow/completion setup, ownership
   RLS and enabled timestamp/completion triggers. All new functions use SECURITY
   INVOKER. Keep `no_te_connector` outside Data API exposed schemas. Do not rerun
   installed migrations or drop an existing ledger to bypass setup guards.
   SQL remains excluded from Git and must be transferred privately for review.

2. With the existing normal-user login, run against the actual mapped repository:

   ```powershell
   node connector/cli.js configure-documents --repo 'C:\path\to\mapped-game-repository'
   ```

   At its prompt enter `Mechanics, Optimization, Animation and Design Choices, Bugs`.
   Missing or ambiguous titles require existing note UUIDs. This reads remote
   notes only and saves an allowlist in the existing private configuration:
   `documentationPolicy: { mode: 'existing', noteIds: [...] }` on that mapping.
   This connector policy blocks new-note creation, legacy completion and editing
   outside the four IDs. It does not change database permissions or website use.
   The command has not been run automatically.

3. Restart the existing Codex/MCP connection to discover the ninth tool and updated
   completion input. Do not register another server. Later merge the review-only
   [AGENTS snippet](no-te-mcp-agents-snippet.md), preserving game instructions.
   No frontend/Cloudflare deployment is needed.

4. Confirm `list_projects` reports the intended allowlist. Read the four notes;
   perform an explicitly authorized small edit and read back. Complete a real
   implementation only after checks; verify existing notes were linked without
   increasing the note count. Missing SQL reports `MIGRATION_REQUIRED`, never a
   duplicate-note fallback or direct SQL write.

## Verification limits

Validation on 17 November 2026: **198 tests passed, zero failures or skips**,
including nine focused editing tests. `npm run lint` and `npm run build` passed.
The existing two React lint warnings and large-bundle build warning remain.

Tests cover strict inputs, category restrictions, owner/project isolation,
rich-content/metadata/link preservation, conflicts, multi-document completion,
late-write rollback, identical/conflicting/simultaneous retries, lost responses,
deletion, reopened-task replays and missing setup. Existing tools remain tested.

SQL tests run in isolated PGlite with representative RLS/triggers. Its one
connection serializes requests: real PostgreSQL multi-connection contention,
production policies, Codex tool discovery and live end-to-end writes still need
controlled verification after setup. SQL integration tests explicitly skip when
private migration files are absent. No dependencies, production writes, game
edits, registration changes, commits, pushes or deployments were added.
