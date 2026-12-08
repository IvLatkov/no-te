# API v1 implementation report

Date: 30 November 2026. Status: implemented for review; not deployed, committed
or pushed. Production security/integration verification is not claimed.

Update, 8 December: see the [current verification audit](connector-api-verification-2026-12-08.md).
Production has no deployed Edge Functions. The strict Deno check now passes after
a response-projection correction, 11 API tests pass, and a native Deno/synthetic
HTTP exercise passes 37 checks. Real gateway integration is still skipped. The
tables below preserve the original 30 November results, not current totals.

## 1. Created and modified files

Created:

- `supabase/config.toml` — local project configuration and explicit gateway JWT verification.
- `supabase/functions/v1/index.ts` — Deno Edge entry point and environment configuration.
- `supabase/functions/v1/handler.ts` — routing, CORS, deadlines, authentication gate and envelopes.
- `supabase/functions/v1/auth.ts` — request-scoped Supabase client and Auth user verification.
- `supabase/functions/v1/queries.ts` — explicit projections, read-only queries and pagination.
- `supabase/functions/v1/validation.ts` — strict parameters and literal-search encoding.
- `supabase/functions/v1/responses.ts` — sanitized errors and JSON responses.
- `supabase/functions/v1/types.ts` — API configuration and response types.
- `supabase/functions/v1/deno.json` — pinned direct SDK dependency and Deno tasks.
- `tests/api-v1.test.js` — 10 executable API/transport/PostgreSQL test cases.
- `tests/api-v1.integration.test.js` — opt-in real gateway/Auth/RLS suite.
- `docs/api-v1.md` — endpoint contract, setup, examples and Postman instructions.
- `docs/postman/no-te-api-v1.postman_collection.json` — eight example requests.
- `docs/api-v1-implementation-report.md` — this report.

Modified:

- `package.json` — added `test:api`, `test:api:integration`, `check:api` scripts.
- `.env.example` — added public Edge configuration examples; no credentials.

Existing uncommitted README, connector, documentation and connector-test work was
left in place. No frontend or connector source was edited for this implementation.
No SQL, database schema, RLS policy, grants, remote deployment or Git history was
changed. Build output and test caches are ignored local artifacts.

## 2. Implemented functionality

- One TypeScript Edge Function with GET projects, tasks, notes and search routes.
- Gateway `verify_jwt=true` plus independent `auth.getUser(token)` verification.
- Only a publishable key is accepted for server configuration; no privileged-key fallback.
- Every database request explicitly carries the exact verified caller JWT.
- Per-request clients with persistence, automatic refresh and URL-session detection disabled.
- Existing ownership RLS is relied on without modification; tasks use the existing
  `security_invoker` task workflow view and its server-derived archive metadata.
- Bounded validated limits/offsets, direct project filters and task statuses.
- Stable ordering, one extra row for `has_more`, and independent resource pages for search.
- Case-insensitive literal search over approved fields; note titles only.
- Explicit SELECT fields plus response allowlists, consistent handler errors,
  appropriate status codes, read-only method restrictions, no-store responses,
  configured CORS origins, request IDs and a 10-second fetch deadline.
- No application logging of tokens, note content, search text or backend errors.

Native URLs include `/functions/v1/v1/`; a domain-root proxy is outside this change.
The contract and all response fields are documented in [API v1](api-v1.md).

## 3. Automated test results

| Check | Observed result |
| --- | --- |
| `npm test` | **210 passed, 0 failed, 1 skipped**, 211 total; approximately 54 seconds |
| `npm run test:api` after final validation refinement | **10 passed, 0 failed, 0 skipped** |
| `npm run lint` | Exit 0; two warnings in untouched frontend files |
| `npm run build` | Exit 0; existing large-chunk advisory |
| `npm run check:api` | **Could not execute:** `deno` not found; exit 1 |
| Postman artifact validation | JSON parsed; eight request definitions and embedded test-script syntax validated. Postman import/execution not performed |
| Scoped `git diff --check -- .env.example package.json` | Passed |
| Whole-worktree `git diff --check` | Reports whitespace in the pre-existing uncommitted `README.md` changes; left untouched |

The complete suite includes frontend, connector, cloud data, UI and isolated
PostgreSQL regressions, including the user's existing connector changes. Passing
jsdom tests is not a new real-browser compatibility certification.

Lint warnings: `src/hooks/useTaskDraft.js:31` (ref access during render) and
`src/LocalWorkspace.jsx:115` (effect dependency). These files were not edited.

## 4. Integration test results

**Real API integration: skipped, not passed.**

The default test run prints an explicit skip for
`API v1 real gateway/Auth/PostgREST/RLS integration`. No non-production served
Edge endpoint, two-account tokens, genuine expired token or known fixture IDs
were provided. No test accounts or fixtures were created in production.

The opt-in suite requires two distinct real Auth accounts and known nonempty
project/task/note fixtures. It covers both directions of cross-user filtering and
search, literal PostgREST search, actual expired/tampered tokens, and 20 overlapping
requests split between the two users. Explicitly enabling it without complete
setup fails rather than silently skipping missing checks.

The isolated PostgreSQL literal-pattern test did execute successfully using
PGlite. It verifies database regex semantics, not network PostgREST parsing or
the deployed policies. The concurrent transport test did execute 30 overlapping
handler requests using two simulated identities with the real Supabase SDK;
this proves request wiring under the test transport, not real-account isolation.

## 5. Security verification results

| Property | Evidence and result |
| --- | --- |
| JWT forwarded on every database call | **Passed in transport tests:** inspect actual SDK requests, including concurrent search and list requests; bearer token and publishable `apikey` are correct |
| No shared credentials between handlers | **Passed in transport simulation:** separate auth/client/request signals across 30 overlapping requests |
| Missing/malformed/rejected tokens cannot query data | **Passed in handler simulation:** auth rejection produces no Data API calls |
| Expired-token rejection by live Auth/gateway | **Not executed**; requires genuine expired test-project JWT and served function |
| Gateway verification enabled | **Passed static check:** configuration explicitly sets `verify_jwt=true`; real gateway execution unverified |
| Production RLS preservation | No schema, policies, grants or database routines changed. Prior read-only catalog review confirmed owner SELECT policies and the invoker task view |
| Real two-account RLS isolation | **Not executed**; no pass claimed from mocked rows or metadata inspection |
| Literal search | **Passed** PostgreSQL checks for 28 special/Unicode terms and wildcard decoys; quoted OR-filter wire checks passed. Real PostgREST round trip **not executed** |
| Read-only function | Transport methods are GET; unsupported methods cannot reach data queries. No insert/update/delete/RPC or administrative client paths |
| Sensitive output | Projection and response allowlist tests passed; note bodies excluded from search; error messages sanitized |
| Sensitive logging | Function contains no console request/error logging; gateway/platform logging behavior remains outside the handler |
| Resource bounds | Pagination, query-length, validation and cancellation tests passed; no new database statement-timeout or rate-limit configuration |

Service credentials are neither read nor configured by this function. The
publishable-key check rejects secret and JWT-based service-role configuration.
An incoming JWT still must identify a non-anonymous user through Supabase Auth.

Gateway failures may use Supabase's own error envelope before handler execution.
That documented formatting exception does not disable either authentication layer.

## 6. Remaining limitations and blockers

1. Deno, Supabase CLI and Docker were not found on PATH or common locations
   checked. Nothing was installed. Docker engine availability is therefore also
   unverified. Local gateway execution and Deno type checking remain blocked.
2. The direct SDK import is pinned to 2.119.0, but a Deno transitive dependency
   lockfile must be generated and reviewed when Deno is available. No fabricated
   lockfile is included.
3. This repository intentionally omits full private database setup. An empty local
   Supabase stack will not have the required existing schema/view/policies.
4. Real integration/security verification requires an approved non-production
   environment, two test accounts, a real expired token and known fixtures. The
   suite deliberately refuses the known linked production project.
5. Gateway-specific JWT, CORS preflight and error behavior must be checked against
   the installed/deployed platform version. `verify_jwt` remains enabled.
6. No text-search indexes, database tuning, rate limiter, total counts, snapshot
   pagination, note-body/tag search or custom domain proxy were added. Large note
   bodies and substring scans can remain expensive despite bounded row counts.
7. API v1 is read-only, but user JWTs retain their existing permissions through
   other Supabase interfaces; they are not new globally read-only credentials.

Production deployment, commits and pushes require subsequent review/authorization
and have not been performed.

## 7. Manual Postman testing

Import [the example collection](postman/no-te-api-v1.postman_collection.json), set
its public project/base URL variables, and keep test credentials/access tokens in
private local values. Obtain a user token through the included Supabase sign-in
request or an existing session. Send the four GET requests with bearer auth and
the publishable key. Check filters, pagination, special literal queries and error
requests. Repeat with a second account using the first account's project ID and
unique search marker; expect empty results. Use the automated suite for actual
overlapping requests.

See [the full Postman procedure and integration setup](api-v1.md#postman-manual-testing)
for exact endpoint URLs, headers, parameters, expected bodies and fixture inputs.
