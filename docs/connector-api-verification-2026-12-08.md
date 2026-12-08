# Connector editing and API verification — 8 December 2026

Follow-up: the [deployment preparation](api-v1-deployment.md) supersedes this
audit's pending category-policy and dependency-lock status. The four-category
policy is now configured and checked through a fresh stdio session, and a real
frozen Deno lock is generated. The API remains undeployed and real gateway tests
remain pending. The observations below preserve the earlier audit state.

Task: **Verify connector document editing and API integration**. Status: local
checks and production inventory completed; real non-production gateway/Auth/RLS
verification and category-policy setup remain pending. The task stays To Do.
This audit examines the current workspace, including pre-existing uncommitted
connector/API work; it does not imply those files are committed or deployed.

## Observed production state

- The document-editing and document-aware completion RPCs are installed. All six
  function bodies from the private editing migration, including its helpers,
  match production SHA256 values after normalizing CRLF and outer whitespace.
  Older setup notes saying the migration is absent are superseded by this audit.
- Public editing/completion RPCs use SECURITY INVOKER, an empty search path and
  authenticated-only execution grants. The retry ledgers have RLS enabled, with
  owner/project/note checks on the document-update ledger. The task-workflow view
  uses `security_invoker=true`. Notes/tasks timestamp triggers and task completion
  trigger are enabled for normal execution.
- A legitimate update to the existing No-Te audit document was saved through the
  normal-user editing RPC with its exact revision. Readback preserved its existing
  blocks, ID, creation date, folder and task links; project note IDs were unchanged.
  Replaying the identical key/payload reported `replayed=true` and left the saved
  document, including its revision, unchanged. No game category notes were edited.
- The current private connector configuration has one mapping for the game
  project. Mechanics, Optimization, Animation and Design Choices, and Bugs each
  resolve to one existing document. Normal-user reads confirm project scope and
  valid revisions for all four. However, the mapping has **no
  `documentationPolicy` allowlist**, so category restrictions are not active.
  The No-Te repository has no persistent connector mapping. Configuration,
  other-repository instructions and MCP registration were not changed.
- The production Edge Functions inventory is empty. **API v1 is not deployed.**
  Local `verify_jwt=true` is a configuration check, not evidence that a deployed
  gateway enforces JWT verification. No deployment, schema/policy/grant change,
  test account or production fixture creation was performed.

The audit's No-Te document update exercises live editing, not real two-user API
isolation. Production rollback failures, cross-user writes and lock contention
were not deliberately induced. Private schema exposure settings and actual
Codex tool discovery still need owner/runtime verification.

## Automated and runtime checks

| Check | Result and scope |
| --- | --- |
| Full workspace `npm test` | **224 passed, 0 failed, 1 skipped**, 225 total. The skip is the opt-in real gateway/Auth/PostgREST/RLS suite. |
| API suite after correction | **11 passed, 0 failed, 0 skipped**. Real SDK with simulated Auth/PostgREST transport, including 30 overlapping requests using two identities, plus isolated PostgreSQL literal-search checks. |
| Connector editing/SQL tests | Exercised in the full suite with private migrations present: strict inputs, revisions/conflicts, owner/project/allowlist boundaries, rich-content/metadata/link preservation, atomic completion, late rollback, lost responses and identical/conflicting/deleted-note retries. |
| Native Deno loopback HTTP exercise | **37 checks passed**, including 20 overlapping requests and 105 synthetic backend requests. Actual Deno handler and SDK over HTTP; backend Auth/PostgREST fixture is synthetic. No production contact or genuine gateway/RLS verification. |
| Deno 2.9.6 / TypeScript 6.0.3 | Entry-point strict type-check passed using existing installed npm dependencies, manual node_modules resolution and no lockfile writes. |
| Lint / frontend build | Passed with the two existing React warnings and bundle-size advisory. |
| Real API integration | Explicitly skipped: no approved non-production served endpoint, two real Auth accounts, fixtures or genuine expired JWT are configured. The suite rejects the linked production project. |

The temporary Deno binary/cache and loopback fixtures are Git-ignored under
`database-local/`. The loopback servers were stopped after verification. Clean
Deno npm-cache extraction failed on Windows, so the passing check used the
existing pinned SDK installation; clean-cache reproducibility and a Deno
transitive lockfile are not claimed.

Reproduce the successful type-check using Deno on PATH:

```text
deno check --config supabase/functions/v1/deno.json --no-lock --node-modules-dir=manual supabase/functions/v1/index.ts
```

## Correction found during verification

The strict Deno check initially failed with TS7015 at the response projection in
`supabase/functions/v1/queries.ts`. A dynamic SELECT string does not provide the
SDK with a precise indexable row type. The projection now validates that backend
rows are non-null, non-array objects, narrows them to records and applies the
existing field allowlist. It does not suppress the error with a trusted data cast.

An added API regression checks null/object payloads and null, array, string,
numeric and boolean row entries. They fail closed with sanitized service errors.
Valid endpoint fields, read-only methods and per-request JWT forwarding remain
covered. This correction and report are local, alongside the pre-existing API
feature work; no unrelated changes were committed.

## Remaining verification

1. Review and configure the intended repository/category allowlist using existing
   stable document IDs. Do not reapply installed SQL or create substitute notes.
   Restart the existing MCP connection and verify real tool discovery/policy.
2. Provide an approved non-production Supabase gateway with two genuine Auth
   accounts, known project/task/note fixtures and a genuine expired token. The
   exact environment variables and marker format are in [API v1](api-v1.md).
3. Run `API_V1_INTEGRATION=1 node --test tests/api-v1.integration.test.js` with
   those private process variables. Record real authentication rejection, both
   directions of RLS isolation, literal search, pagination and overlapping
   requests. Never substitute the linked production project.

Keep the task open until these checks are complete. No credentials, private SQL
or document bodies are included in this report. The separate verified-backup
prerequisite still applies before any production migration.
