# No-Te security review

Reviewed base: `764e5ee04ded12b27d03c2a85b9706a3a6f8237d` plus the local
hardening changes described below. This is a source review and a limited,
non-disruptive configuration assessment, not a penetration-test certification.
No flood, brute-force, password-guessing or destructive tests were run. Cloud
backup work and additional separate-account testing were excluded from this
review; the normal existing regression suite was run.

## Findings and changes

| Priority | Finding | Verified impact and status |
| --- | --- | --- |
| Configuration mismatch / abuse risk | Production self-service signup is enabled despite the private-app UI | The public Auth settings returned `disable_signup=false`; a read-only configuration diff independently confirmed `auth.enable_signup=true`. Someone could register their own account through Supabase without the website offering a registration form. This does **not** demonstrate access to another user's records, but conflicts with the displayed private-enrollment claim and increases abuse/cost exposure. The owner explicitly chose to keep signup enabled for future users. No Auth configuration change will be applied. Local login copy is corrected; the broader enrollment flow and abuse protections remain follow-up work. |
| Critical advisory; local tooling exposure | Vulnerable Windows process-spawning dependency | The locked `cross-spawn@7.0.6`, through the development MCP client, matched current Windows command/argument-injection advisories. Updated only that lock entry to `7.1.2`. The subsequent registry audit reports zero known advisories. This is not evidence that the deployed static website allows remote OS command execution; no attacker-controlled process-spawn entry point was identified in the application. |
| Medium | Missing deployed CSP and frame protection | The live HTML response had neither CSP nor X-Frame-Options. Framing was therefore not blocked by these headers; XSS had less containment if an injection bug arose. The build now emits Cloudflare Pages `_headers` with script self-only, exact configured backend origin, no objects, no framing, no base URL changes, no native form navigation, no-referrer and a permissions policy. CSS inline styles remain allowed for React/Tiptap. The fix is local and is **not deployed**. |
| Medium | Denial-of-service and resource/cost abuse have incomplete application controls | Static HTML is served by Cloudflare, but browser data/Auth calls go directly to Supabase. An attacker does not have to pass through the custom website domain to reach that backend. No distributed per-user/IP application limiter, storage/row quota or database payload-size constraint was found. API page limits and timeouts bound some work, but do not cap traffic volume, a large individual note, or every direct REST query. Requires infrastructure/database work before public signup or broad API rollout. |
| Medium | Credential-stuffing/account-takeover defenses are incomplete | Production CAPTCHA is disabled, leaked-password protection is disabled, and no verified MFA factor is enrolled. Password length is 8 with lower/upper/digit requirements. Existing Auth limits, email confirmation, refresh-token rotation and secure password-change settings help, but do not replace bot protection or MFA. No login attack was performed. Enabling CAPTCHA must include the website **and** connector login flow; switching it on alone would break password sign-in. |
| Medium, authenticated/local data exposure | Unbounded saved-note text traversal | Lists and global search traversed stored note JSON recursively before editor preflight. A deeply nested document could overflow the stack, and a huge document could consume excessive work. Traversal now stops at 100 levels, 100,000 nodes or 1,000,000 text characters; the original stored document is unchanged. Oversized previews/search text are truncated. This limits indexing work; it does not impose database or total-workspace quotas. |
| Low / hardening | Invalid API requests triggered unnecessary upstream Auth work | The local API handler now bounds URL length to 4,096 characters and validates public query syntax before contacting Auth/PostgREST. Malformed/oversized requests are rejected with no upstream calls. JSON responses also deny framing and external document resources. This is not a distributed rate limiter; the hosted gateway may perform its own authentication first. Changes are local, not deployed to staging or production. |

## Verified protections

- All eight public application tables and four connector-ledger tables have RLS
  enabled. The task view has `security_invoker=true` and preserves underlying
  policies. Owner policies use server Auth identity; relationship policies check
  their associated owner records. This was catalog review, not new multi-account
  execution testing.
- Anonymous roles have no application table privileges or connector schema
  access. Application RPCs are invoker functions with empty search paths and
  authenticated-only execution. Two legacy publicly executable routines return
  triggers, not a normal callable data API; no public definer data-access RPC was
  found. The definer event helper is not executable by application roles.
- Production statement timeouts are 3 seconds for `anon`, 8 seconds for
  `authenticated`, with an 8-second authenticator lock timeout. These limit
  individual statements, not aggregate load or request rate.
- Auth registration requires email confirmation, anonymous/phone sign-in is off,
  refresh-token rotation is on, token reuse interval is 10 seconds and JWT expiry
  is 3,600 seconds. Config diff matched the configured Auth sign-in/signup limit
  value of 30 and refresh limit value of 150. Default provider limits are not a
  complete defense against distributed attacks.
- The frontend and connector reject privileged frontend configuration. The
  connector stores normal sessions in the OS vault without a plaintext fallback
  and is a local stdio process, not an HTTP listener. Repository/project binding
  and the existing category allowlist remain enforced.
- Reviewed data access uses SDK parameterization/allowlists. API search escapes
  regex and filter syntax. No raw HTML rendering/eval path was identified in the
  app. Tiptap checks supported JSON and safe link protocols; React renders plain
  task/note strings as text. Regression checks cover executable links, malformed
  documents and injection-shaped API inputs. This is not a proof of absence of
  all XSS or injection vulnerabilities.
- The API is read-only, pins its verified caller token to each database request,
  sanitizes errors, uses no-store responses, validates CORS and has a 10-second
  upstream deadline. Production currently has no deployed Edge Functions.
- Pattern scanning of 208 tracked files, about 2.2 MB of available local Git
  history diffs, and both live entry scripts found no private-key, privileged JWT,
  GitHub-token, secret-key or credentialed database-URL markers. This does not
  cover every possible secret format or remote/unavailable Git object. The
  `/.env` and `/.git/config` probes returned the SPA HTML, not environment/Git
  contents. HTTP 200 on these paths was not treated as a credential leak.
- The live site has HTTPS, HSTS and nosniff. Entry scripts had no source-map
  reference. No storage buckets are configured. GitHub CI uses read-only token
  permissions, disables persisted checkout credentials and exposes private SQL
  fixtures only to the main-only dedicated job. No private SQL or credentials
  were added to source or published by this review.

## DDoS and launch work still required

1. Keep production signup enabled as explicitly requested by the owner. Align
   the future signup flow with that choice, and add abuse controls before inviting
   broader use. The local login-page copy no longer claims registration is disabled.
   No disable-signup change is included or authorized.
2. Configure Turnstile/hCaptcha with server-side verification, suitable Auth
   limits and leaked-password protection where available. Add a complete MFA
   enrollment/challenge/recovery flow before requiring MFA. CAPTCHA and MFA also
   affect connector sign-in and need a compatible flow.
3. Inspect the Cloudflare zone's WAF, bot/rate rules, alerts and alternate public
   hostnames. No Cloudflare account-management connector was available, so this
   review cannot certify those account settings or measured DDoS capacity.
   Cloudflare documents baseline DDoS mitigation, but that is not evidence that
   all No-Te backend traffic has an application-specific limiter.
4. Add durable request/cost quotas and server-enforced text/JSON/row limits.
   Limiting only the optional `v1` function or adding a browser cooldown leaves
   the direct Supabase REST path reachable. If using a gateway, explicitly design
   how direct access, caller JWTs, RLS and rate-limit enforcement interact.
5. Add bounded database search work and operational monitoring for excessive
   requests, egress, storage, Auth failures and query timeouts. Review platform
   spend limits and alerts. No live stress test was performed.
6. Deploy the reviewed headers/code only after review, then verify the actual
   emitted CSP and authenticated editor/login flows in a browser. The Pages
   header file covers static Pages assets; it does not configure Supabase or
   future Pages Functions. `connect-src` follows `VITE_SUPABASE_URL` at build time
   and therefore must be rebuilt if the backend changes. Loopback HTTP is allowed
   for local builds; remote backends require HTTPS.

## Verification

- Initial npm audit: one critical advisory group for the transitive dependency.
  After the patch: zero info/low/moderate/high/critical findings. CI now runs
  `npm audit --audit-level=high`; registry/advisory availability is required.
- Focused security/editor/notes/API checks: 24 passed, zero failed/skipped.
- Final login/security/API checks after the signup-copy correction: 19 passed,
  zero failures or skips.
- Full existing regression suite: 229 total, 228 passed, zero failures, one
  explicitly skipped live integration test. No fresh cross-account integration
  run was requested or performed.
- Lint and production build passed with the existing two React warnings and
  large-bundle warning. Build output contains `_headers` for the configured
  backend. Deno frozen type-check and Deno lint passed.
- The final loopback-build compatibility adjustment is covered by the focused
  security test. Existing private SQL fixtures were present locally; none were
  changed. Source scan and configuration evidence are kept in the ignored
  `database-local/` directory; they are not deployment files.
- Existing uncommitted README edits and screenshot are outside the security
  change set. The security changes are prepared for a separate review branch;
  deployment is not part of this change. Production Auth, database policies/schema
  and hosting settings remain unchanged. Signup remains enabled by owner choice.

## References

- [cross-spawn Windows command injection advisory](https://github.com/advisories/GHSA-w3gc-668g-rf8f)
- [Cloudflare Pages response headers](https://developers.cloudflare.com/pages/configuration/headers/)
- [Cloudflare DDoS protection](https://developers.cloudflare.com/ddos-protection/)
- [Supabase Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits)
- [Supabase CAPTCHA protection](https://supabase.com/docs/guides/auth/auth-captcha)
- [Supabase password security](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection)
- [Supabase product security](https://supabase.com/docs/guides/security/product-security)
