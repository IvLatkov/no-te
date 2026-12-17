# No-Te

A personal workspace for project tasks, implementation notes and searchable documentation, built with React and Supabase.

**Product design focus:** keeping operational work and its context together. No-Te is a self-initiated, AI-assisted personal tool and a case study in internal-workspace workflows: project orientation, task-to-documentation links, retained completion history and save recovery.

## Start here: product and design

- **[Design case study](docs/design-case-study.md):** problem, user journey, interface walkthrough, decisions, tradeoffs, my role and a proposed usability study.
- **[UX and accessibility review](docs/ux-review.md):** source-based findings, small implemented improvements and a prioritized backlog with acceptance checks.
- **[Verification record](docs/portfolio-verification.md):** checks performed for this portfolio review and their limits.

The current user is me. This repository demonstrates a working product and explainable decisions; it does not claim customer research, team adoption or measured productivity gains. The case study distinguishes implemented behavior from future validation.

**[Live website](https://no-te.org/) · [Source](https://github.com/IvLatkov/no-te) · [Companion game project](https://github.com/IvLatkov/wh40k-survivors-prototype)**

The public homepage offers Log in and Sign up. Your workspace requires sign-in. Public demo credentials are not provided; the source and screenshot below are available without an account.

![No-Te dashboard](docs/images/no-te_dashboard.png)

*Dashboard showing the WH40k Survivor Game project.*

## Why I built it

I wanted one place to keep track of what I planned to build, what actually changed, and why. My website and Godot game were generating tasks, bug reports and implementation notes across different tools. No-Te brings those records together while keeping general documentation independent of individual tasks.

This is also a practical learning project: taking an idea through UI design, a working frontend, authentication, database integration, deployment and repeated testing.

## What it does

- **Projects and tasks:** create projects, add tasks, edit details, and move work between To Do and Done. Completed tasks can also be deleted with confirmation when they are no longer needed.
- **Completion history:** completed tasks stay in Done for seven days, then appear in a searchable archive. Archiving preserves tasks, notes and relationships; tasks can be restored to To Do.
- **Documentation:** a rich-text editor with autosave, folders, tags, drag-and-drop organization and task links. A resizable reading area, table of contents and in-document search help navigate longer notes. All / Task-linked / Independent filters keep reference material and implementation records in one list.
- **Dashboard:** choose a project to see To Do, Done and Documentation panels, add tasks directly, and open task or note details without leaving the dashboard. Compact app shortcuts expand from the Apps button. The project selection persists in the same browser separately for each account.
- **Appearance and navigation:** cream, dusty-blue and cobalt styling, a dark-mode switch in Settings, a quieter sidebar with clear selected states and a responsive navigation drawer. Dashboard typography, surfaces, badges and empty states follow consistent visual roles. All modals support edge resizing.
- **Typography:** self-hosted Gelasio and Arimo preserve the previous serif/sans appearance across computers, with normal/italic styles and Latin/Croatian coverage. See [font sources and licenses](public/fonts/SOURCES.md).
- **External updates:** while the page is visible, background reads check for changes about every 15 seconds and when returning to the tab or reconnecting. They wait during open edit dialogs, saving and unsaved note changes.
- **Authentication and account separation:** Supabase email/password sign-in, session handling and cloud-backed records scoped to the signed-in user.
- **Backups:** export cloud content and inspect a backup without writing it back into the database.
- **Optional local Codex connector:** nine repository-scoped MCP tools read projects, tasks and documentation; create tasks and independent notes; edit existing notes; and complete tasks with linked implementation evidence. It is a local Node process, separate from the website.
- **Read-only API v1:** project, task, note and search endpoints implemented as a Supabase Edge Function and verified in isolated staging. The production API is not deployed.

## Integration capabilities

The local MCP connector (v0.4.0) maps a repository to one permitted project and uses the authenticated owner's session. It exposes:

| Capability | Tools |
| --- | --- |
| Project and task reads | `list_projects`, `list_tasks`, `read_task` |
| Task lifecycle | `create_task`, `complete_task` |
| Documentation | `list_documentation`, `read_documentation`, `create_documentation`, `update_documentation` |

Existing-document edits use exact revisions and retry keys. Completion can atomically update existing documents, link evidence and mark the task Done. An optional repository-specific allowlist restricts document writes to approved existing notes; it is a connector policy, not a substitute for database RLS. Private mappings and session credentials are kept outside Git. See the [connector guide](docs/no-te-mcp.md) and [document editing guide](docs/no-te-documentation-editing.md).

API v1 supports authenticated GET requests to `/projects`, `/tasks`, `/notes` and `/search` under the native Edge Function base path `/functions/v1/v1`. It verifies caller JWTs, uses caller-scoped database access and rejects data-writing methods. The [API contract](docs/api-v1.md) and [deployment guide](docs/api-v1-deployment.md) describe its setup; their earlier rollout status is historical. As of 8 December 2026, staging verification was completed with two real test accounts, seven live integration tests and three CORS checks. Production deployment is deferred.

## My role and use of AI

I define the requirements, decide which workflows belong in the product, direct implementation, test the behavior and prioritize fixes. I use the application for my own projects and compare the implemented result with the original request.

Development is AI-assisted. I use Codex to generate and revise code, propose tests, investigate failures and help review changes.

My work includes reproducing issues, supplying screenshots and error output, checking fixes in the browser, reviewing changes with AI assistance, and managing GitHub, Supabase and Cloudflare setup. Examples include investigating note-editor startup failures, correcting sidebar overlap, verifying persistence after reload, and testing the create-task → linked-documentation → Done workflow end to end.

Decisions and Implementation

| Decision | Reason and implementation |
| --- | --- |
| Keep documentation independent of tasks | Reference guides should survive task completion and can be linked to more than one task. See [documentation relationships](src/data/taskDocumentation.js). |
| Archive instead of delete | Seven-day visibility keeps Done useful without losing the reason for a change. The server supplies completion and archive metadata. See [workflow handling](src/data/taskWorkflow.js). |
| Save documentation before completing work | The connector uses a transactional database operation so a completed task has its implementation record. See [connector service](connector/service.js). |
| Persist only a dashboard preference in browser storage | Remembering an account-scoped project ID does not require caching project contents or credentials in a custom store. See [dashboard preference](src/data/dashboardPreference.js). |
| Refresh quietly and protect drafts | External changes should appear without a full-page reload or interrupting unsaved edits. See [refresh coordinator](src/data/cloudRefresh.js). |

## Technologies

| Area | Tools |
| --- | --- |
| Frontend | React 19, Vite 8, JavaScript, CSS, Lucide icons |
| Rich text | Tiptap 3 / ProseMirror |
| Backend | Supabase Auth, PostgreSQL, row-level security and database functions |
| Hosting | Cloudflare Pages, custom domain `no-te.org`, GitHub |
| Verification | Node test runner, jsdom, isolated PostgreSQL tests through PGlite, Oxlint |
| Optional integration | Model Context Protocol, Node.js, Zod, OS credential storage |
| Read-only API | Supabase Edge Functions, Deno, TypeScript |
| Continuous integration | GitHub Actions, Node.js 24, Deno, isolated PGlite |

## Run locally

Use Node.js 24 or a version compatible with the lockfile.

```sh
git clone https://github.com/IvLatkov/no-te.git
cd no-te
npm ci
```

Copy `.env.example` to `.env.local`, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` for your Supabase project, then run `npm run dev`.

A working workspace needs the matching private database setup; a fresh clone does not create it. Never use secret/service-role keys in the frontend. See [task workflow requirements](docs/task-workflow.md) and the optional [local connector setup](docs/no-te-mcp.md).

## Testing

```sh
npm test
npm run lint
npm run build
```

API developers can additionally run:

```sh
npm run check:api
npm run test:api
```

The [GitHub Actions CI workflow](.github/workflows/ci.yml) runs on main pushes and pull requests targeting main: clean dependency installation, application tests, lint, production build, API type-check with frozen dependencies, Edge Function lint and API contract tests. The separate [private SQL workflow](.github/workflows/private-sql.yml) runs on main pushes when enabled, or manually on main; it restores three reviewed private migration fixtures from encrypted repository secrets, executes isolated PostgreSQL tests and fails if any are skipped. Neither workflow requires production database credentials or deploys the application.

**Verification baseline — 8 December 2026:** main commit [69c5328](https://github.com/IvLatkov/no-te/commit/69c5328674a4c7259cce7bd9e026abac4378a9ee) passed [application and API CI](https://github.com/IvLatkov/no-te/actions/runs/48177850206) and [private SQL CI](https://github.com/IvLatkov/no-te/actions/runs/48177850237) (12 tests passed, zero failures or skips). Public application CI may skip checks requiring private SQL fixtures or live staging credentials; those skips are separate from the dedicated SQL result. Local browser interaction checks were manually confirmed by the owner; they are not comprehensive device certification. See the [dated verification record](docs/portfolio-verification.md) for earlier runs and their limits.

## Current progress and limitations

The website is deployed and used as a personal workspace. Core task/documentation workflows and the local connector work; the project is a candidate for a personal-use v1.0 release. The public login page was checked on 8 December 2026, but the exact deployed Git commit and a final authenticated smoke test still need verification.

- There is no public demo account. Registration is available from the public homepage; account creation follows the configured confirmation flow.
- Cloud backup export and inspection are available. Copy-based restoration is implemented in a separate [draft PR](https://github.com/IvLatkov/no-te/pull/4), but is not merged or installed in production. Rollout requires a current database backup and verified isolated recovery first.
- Automatic import of older browser-only data is not implemented. Legacy browser data remains separate from authenticated cloud records.
- Task status is currently To Do or Done; a separate Doing stage is not implemented.
- API v1 is verified in isolated staging, not deployed to production; it supports reads only.
- Background synchronization uses polling, not an instant push feed, and pauses while editing or offline.
- Private database setup is not included, so independent deployments need additional backend preparation.
- Production RLS is enabled on the eight public tables, with owner and simulated non-owner database checks completed. Real two-account API isolation was verified in staging; production currently has one registered account and has not undergone real two-account end-to-end verification.
- Wider browser/device coverage, final deployed-version verification, production monitoring and recovery verification remain open. Existing test results are not a security certification.

See the [workflow guide](docs/task-workflow.md), [MCP guide](docs/no-te-mcp.md) and [historical development notes](docs/development-history.md) for more detail. The historical notes preserve earlier iterations; this README supersedes their older deployment/status statements.

## Security reporting

The production disclosure endpoint is intended to be `https://no-te.org/.well-known/security.txt` (RFC 9116). Before merging or deploying this change, configure and test delivery to `security@no-te.org`. Renew the expiry before 1 December 2027 and at least annually thereafter. After deployment, verify an unauthenticated HTTPS GET returns HTTP 200, `text/plain` and the actual file rather than the SPA fallback. Verify `dist/.well-known/security.txt` after the Vite build.

## Ownership and third-party assets

The project currently has no root open-source license. Public visibility should not be read as a blanket grant to reuse all code or assets. App shortcuts use third-party brand icons; their sources and notices are listed in [official app assets](public/apps/SOURCES.md).
