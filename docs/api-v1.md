# API v1 — read-only integration

Status: implemented locally; not deployed. No schema, grants, RLS, frontend or
connector changes are required. The [8 December audit](connector-api-verification-2026-12-08.md)
verifies native Deno behavior with a synthetic HTTP backend and a passing strict
type-check after a projection correction. Real gateway/Auth/RLS integration remains
unverified; see the audit and [historical implementation report](api-v1-implementation-report.md).

Deployment preparation now includes a generated dependency lock, frozen Deno
checks and API CI. Follow the [deployment handoff](api-v1-deployment.md); the API
has not been deployed and real staging verification is still required.

## Base URL and authentication

The single Edge Function is named `v1`. Its native base URL is:

```text
https://<test-project>.supabase.co/functions/v1/v1
http://127.0.0.1:54321/functions/v1/v1
```

The first `/v1` belongs to Supabase's function gateway; the second names this
versioned function. There is no domain-root `/v1` proxy in this milestone.

Every GET requires:

```http
Authorization: Bearer <Supabase user access_token>
apikey: <project publishable key>
```

Use the existing Supabase Auth account/session. Never send a refresh token,
password, service-role key or secret key to the API. The publishable key is public
project configuration, not an integration-specific API key. The handler itself
uses the configured publishable key and independently verifies the user through
`auth.getUser(accessToken)`. Anonymous sign-ins are rejected. Clients refresh
expired access tokens through Supabase Auth and retry; this API never refreshes
sessions or creates credentials.

`supabase/config.toml` explicitly keeps `verify_jwt = true`. The handler also
verifies users. Gateway rejections happen before the handler and can use
Supabase's JSON error format instead of the envelope below. Do not disable gateway
verification to normalize errors. Verify actual gateway behavior with the target
CLI/platform version before release. Browser preflight can also be affected by
gateway behavior; OPTIONS handling alone does not prove browser compatibility.

## Endpoints

| GET path | Query parameters | Description |
| --- | --- | --- |
| `/projects` | `limit`, `offset` | Owned projects |
| `/tasks` | `limit`, `offset`, `project_id`, `status` | Visible tasks, including archived tasks |
| `/notes` | `limit`, `offset`, `project_id` | Owned notes, including unassigned notes |
| `/search` | `limit`, `offset`, required `q` | Separate project/task/note result pages |

- `limit`: decimal integer 1–100, default 20.
- `offset`: decimal integer 0–10,000, default 0. No signs, decimals, exponents,
  whitespace or leading zeroes except the value `0`.
- `project_id`: UUID. Notes also accept the literal `null` for unassigned notes.
  An inaccessible or nonexistent project produces an empty list without revealing
  which case applies. Notes filter by their own `project_id`; task-linked notes
  from other projects are not automatically included.
- `status`: exactly `todo` or `done`. Archive is a server-derived flag, not a
  status. `done` includes archived Done tasks; no archive filter is exposed.
- `q`: trimmed 2–200 UTF-16 code units, with no control characters. Search matches
  literal substrings case-insensitively under PostgreSQL text semantics.
- Unknown or duplicate parameters return `400`; query parameters are case-sensitive.
- Sort order is `created_at ASC, id ASC`. Pagination is offset-based, not a
  snapshot: concurrent edits/deletions can shift subsequent pages.

Search fields:

| Resource | Fields searched |
| --- | --- |
| Projects | `name`, `description` |
| Tasks | `title`, `description`, `implementation_notes` |
| Notes | `title` only |

No note-body, tag, fuzzy, full-text, relevance-ranked or cross-field phrase search
is provided. Regex operators and `%`, `_`, `*` are literal characters. The
implementation uses escaped PostgreSQL `imatch` rather than `ilike`, whose `*`
alias would otherwise act as a wildcard. OR operands are separately quoted for
PostgREST. Callers must URL-encode parameters; use Postman's Params editor.

## Responses

Successful lists, including empty results, return `200`:

```json
{
  "data": [],
  "meta": { "limit": 20, "offset": 0, "has_more": false }
}
```

Each query fetches at most `limit + 1` rows to determine `has_more`; there is no
exact total-count query. Search applies the same supplied `limit` and `offset`
independently to each resource, so at most `3 * limit` results are returned:

```json
{
  "data": { "projects": [], "tasks": [], "notes": [] },
  "meta": {
    "projects": { "limit": 20, "offset": 0, "has_more": false },
    "tasks": { "limit": 20, "offset": 0, "has_more": false },
    "notes": { "limit": 20, "offset": 0, "has_more": false }
  }
}
```

Search fails as one response if any resource query fails; it does not silently
return partial data. No user/owner IDs or unrestricted `select=*` are exposed.
Fields retain database snake_case names:

| Result | Explicit response fields |
| --- | --- |
| Project list/search | `id,name,description,created_at,updated_at` |
| Task list | `id,project_id,title,description,status,implementation_notes,created_at,updated_at,completed_at,archive_grace_started_at,archives_at,is_archived,server_now,archive_seconds_remaining` |
| Task search | `id,project_id,title,status,is_archived,created_at,updated_at` |
| Note list | `id,project_id,folder_id,title,content,created_at,updated_at` |
| Note search | `id,project_id,folder_id,title,created_at,updated_at` |

Note `content` remains Tiptap JSON, not HTML. Project/folder IDs and completion
dates can be null as defined by the database. Consumers must treat note content
as untrusted data and render it safely. Search never returns full note bodies.

Handler errors use:

```json
{ "error": { "code": "INVALID_PARAMETER", "message": "Invalid limit." } }
```

| Status | Meaning |
| --- | --- |
| `200` | Successful GET, including empty results |
| `204` | Accepted handler-level CORS preflight |
| `400` | Invalid parameters or preflight |
| `401` | Missing/invalid/expired user token; handler adds `WWW-Authenticate: Bearer` |
| `403` | Denied origin or database permission |
| `404` | Unknown endpoint |
| `405` | Unsupported method; handler adds `Allow: GET, OPTIONS` |
| `500` | Unexpected database contract failure |
| `503` | Auth/data service unavailable or upstream throttling |
| `504` | Request timeout or database statement timeout |

All handler responses have `Cache-Control: no-store`, `Vary: Origin`,
`X-Content-Type-Options: nosniff` and a generated `X-Request-Id`. Gateway failures
may differ. Backend messages, note contents, search terms and credentials are
never logged by this function. Platform gateway/observability systems can still
record request URLs; do not put secrets in `q` or query-string credentials.

Only GET and narrowly checked OPTIONS are accepted. CORS is disabled for browser
origins unless listed in `API_V1_ALLOWED_ORIGINS`; non-browser clients such as
Postman need no Origin header. CORS is not an authorization boundary.

## Local configuration and checks

The review environment has Node 24 and npm. Deno, Supabase CLI and Docker were
not found on PATH or the common installation paths checked. Nothing was installed.
Install/setup those dependencies only after the environment owner approves that
step. Docker must also have a running engine; a binary alone is insufficient.

Check installed versions and discover the CLI commands before running them:

```powershell
node --version
deno --version
supabase --version
docker version
supabase --help
supabase start --help
supabase functions serve --help
```

With a compatible installed CLI and Docker, start the isolated local stack and
serve `v1` using the documented `--env-file` option if supported. Use an ignored
file such as `.env.api.local` containing:

```dotenv
API_V1_PUBLISHABLE_KEY=sb_publishable_<local-project-key>
API_V1_ALLOWED_ORIGINS=http://localhost:5173
```

The Edge runtime supplies `SUPABASE_URL`; direct Deno serving additionally needs
that environment variable. The function never reads `SUPABASE_SERVICE_ROLE_KEY`.
Do not use `--no-verify-jwt`. The configuration is intentionally not linked to a
new remote deployment and does not contain production deployment commands.

This repository does not distribute its full private database setup. An empty
`supabase start` database is insufficient for integration testing. Use an existing,
approved isolated environment with matching schema, RLS and the invoker view.
Do not copy production data or apply schema changes as part of this milestone.

```powershell
npm run test:api
npm run test:api:integration
npm run check:api
npm test
npm run lint
npm run build
```

The first test command uses Node 24's TypeScript stripping and the installed
Supabase SDK; it tests the real client against a simulated HTTP transport plus
actual PostgreSQL regex semantics in PGlite. It does not validate gateway or live
RLS. `check:api` requires Deno and verifies the committed `deno.lock` in frozen
mode. The direct SDK import is pinned to 2.119.0; transitive npm integrity values
were generated by Deno. The [deployment handoff](api-v1-deployment.md) describes
staging and production approval gates.

## Real integration suite

`test:api:integration` is skipped by default and prints that fact. To run it,
provide all of these process environment variables (the Node runner does not
automatically load `.env.local`):

```text
API_V1_INTEGRATION=1
API_V1_TEST_SUPABASE_URL=http://127.0.0.1:54321
API_V1_TEST_BASE_URL=http://127.0.0.1:54321/functions/v1/v1
API_V1_TEST_PUBLISHABLE_KEY=<local publishable key>
API_V1_TEST_A_TOKEN=<account A access token>
API_V1_TEST_B_TOKEN=<account B access token>
API_V1_TEST_EXPIRED_TOKEN=<genuine expired user JWT from this test project>
API_V1_TEST_A_PROJECT_ID=<A fixture project UUID>
API_V1_TEST_A_TASK_ID=<A fixture task UUID>
API_V1_TEST_A_NOTE_ID=<A fixture note UUID>
API_V1_TEST_A_MARKER=<unique A marker with suffix below>
API_V1_TEST_B_PROJECT_ID=<B fixture project UUID>
API_V1_TEST_B_TASK_ID=<B fixture task UUID>
API_V1_TEST_B_NOTE_ID=<B fixture note UUID>
API_V1_TEST_B_MARKER=<unique B marker with suffix below>
```

For hosted staging, set `API_V1_TEST_NONPRODUCTION=true` as an explicit
acknowledgement. The suite rejects the known linked production project. It only
makes GET API/Auth requests and invalid-method requests to the read-only function;
it creates no users or database records and calls no admin APIs.

Prepare two distinct test accounts in an approved test environment. Each must
have its own project, a task in that project and a note directly assigned to it.
Use the complete marker as project name, task title and note title. Markers must
be unique between accounts and end with the following exact characters, including
the initial space, quote and one backslash:

```text
 %_*(),."\[x]+?^$|{2}
```

Use small dedicated accounts: the known project must be in the first 100 sorted
projects and fixture task/note in the first 100 filtered results. Keep tokens out
of terminal history, source control and shared exports. Supply a real expired JWT;
an arbitrary invalid string is not an expiry test. Missing configuration fails
an explicitly enabled suite rather than claiming success.

The suite verifies both identities through real Auth, known nonempty fixtures,
gateway token rejection, RLS in both directions, literal PostgREST search,
20 concurrent requests split between users, filtering, paging, empty results and
method rejection. An unexecuted suite provides no evidence of real isolation.

## Postman manual testing

Import [the collection](postman/no-te-api-v1.postman_collection.json). Set its
variables `supabase_url`, `base_url`, `publishable_key`, `project_id` and `q` to
your **test** environment. Keep `access_token`, email and password local/private.
Use a Postman Vault reference or private environment values; never sync/export
filled credentials. The collection contains placeholders only.

1. Use **Auth — sign in** with a test email/password. It calls
   `POST {{supabase_url}}/auth/v1/token?grant_type=password` using the publishable
   key and saves only `access_token` to the collection variable. This is a
   Supabase Auth operation, not a writable API v1 endpoint. Alternatively paste
   an existing test session access token into the private variable.
2. Send **Projects**, **Tasks**, **Notes** and **Search**. Expect `200`, the
   documented fields and pagination metadata. Tasks uses `project_id` and `todo`;
   change to `done` to check the other status. Notes can use `project_id=null`.
3. Use Params to change `limit=1`, `offset=0`, then `offset=1`. Verify stable
   ordering, at most one result and resource-specific `has_more` for search.
4. Search the exact fixture marker above, then substrings `%_`, `_*`, `()` and
   `\[x]`. Results must contain those literal characters, not wildcard matches.
   Repeat with changed letter case. Search a fresh UUID for empty arrays.
5. Send **Missing token**, **Invalid pagination** and **Unsupported method**.
   Expect `401`, `400`, `405`. Also test an expired and tampered access token.
   The gateway's `401` body may differ from handler errors.
6. Sign in as a second test user in a separate private environment. Supply the
   first user's project UUID for tasks and notes: expect `200` with empty data.
   Search their unique marker: all three collections must be empty. Confirm
   known own fixtures still appear. Repeat in the reverse direction.
7. Run the automated integration suite for reliable overlapping two-user
   concurrency; sequential Postman requests do not prove concurrency isolation.

Example requests represented in the collection:

```http
GET {{base_url}}/projects?limit=20&offset=0
GET {{base_url}}/tasks?project_id={{project_id}}&status=todo&limit=20&offset=0
GET {{base_url}}/notes?project_id={{project_id}}&limit=20&offset=0
GET {{base_url}}/search?q={{q}}&limit=20&offset=0
Authorization: Bearer {{access_token}}
apikey: {{publishable_key}}
```

## Release limits

No production deployment, commit, push, schema change, policy change, grants,
API-key lifecycle or MCP implementation is included. The API is read-only at its
handler; the same user JWT still retains the user's existing permissions through
other Supabase interfaces. This milestone does not turn user tokens into globally
read-only credentials. Row limits do not bound database scan cost or individual
note size. There are no text-search indexes or per-user rate limits added here;
the 10-second fetch deadline cancels upstream requests, but is not a new database
statement-timeout setting. Reassess resource limits before broad public exposure.

References: [Supabase authorization headers](https://supabase.com/docs/guides/functions/auth-headers),
[Supabase user context and RLS](https://supabase.com/docs/guides/functions/auth-legacy-jwt),
[PostgREST filtering and pattern operators](https://docs.postgrest.org/en/stable/references/api/tables_views.html).
