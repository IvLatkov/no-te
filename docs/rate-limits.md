# No-Te request limits

Supabase Auth uses per-IP refill rates. The configured rates per five minutes
are 30 combined password logins and token refreshes, 10 token verifications,
and 5 per endpoint for signup, recovery, resend and user updates. Existing
email caps and the 60-second per-user email interval still apply. Short bursts
are possible. A shared IP can serve multiple users.

## Data API

Each account has independent budgets shared across sessions. A full bucket
starts with the specified burst allowance and refills continuously.

| Scope | Burst | Sustained rate |
| --- | ---: | ---: |
| Dashboard and updated MCP reads combined | 90 | 5 per second |
| Committed Data API writes and write-capable RPCs | 60 | 2 per second |
| API v1 in staging | 30 | 1 per second |

The database pre-request hook caps concurrent GET and HEAD transactions at
16 per authenticated account. Its write counters roll back with failed
transactions. The dashboard and MCP connector send GET and HEAD requests to
`/functions/v1/data-read/<resource>`. This Edge Function accepts only the nine
application tables and views, reserves quota with the caller's JWT, then passes
the same JWT and a server-only credential to PostgREST. The database guard
rejects direct anonymous and authenticated REST reads with HTTP 403.
Row-level security continues to apply. Auth and write routes are unchanged.
This controls application REST traffic, not administrative access or other
Supabase products such as Realtime.

API v1 verifies the caller before reserving one unit, including for a search
over three resources. No service key is used. Rejected calls receive HTTP 429.
Respect Retry-After and avoid automatic retries of non-idempotent operations.

## Deployment and verification

Private SQL remains outside Git. Apply the reviewed base limiter and permission
hardening before enabling the PostgREST hook. Check for an existing hook first.
Only staging requires the v1 quota and its hardening. Store a separate random
`NO_TE_GATEWAY_KEY` in each project's Edge secrets. Keep its SHA-256 verifier
in the private database guard. Never set a client-side variable for this key.
Deploy the gateway and update staging v1 before releasing the clients. Confirm
gateway reads work, reload web clients and restart existing MCP processes.
Enable the guard last. For key rotation, install the new verifier before
switching the Edge secret and retiring the old verifier. For rollback, restore
the prior request hook with the private gateway rollback script before reverting
clients. Keep the existing quotas active.

Use synthetic accounts to check exhaustion, refill, independent access and
concurrency. Restore the test counters and rerun the integration suite.
Avoid exercising production limits to exhaustion.
