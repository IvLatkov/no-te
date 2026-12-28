# No-Te request limits

Supabase Auth uses per-IP refill rates. The configured rates per five minutes
are 30 combined password logins and token refreshes, 10 token verifications,
and 5 per endpoint for signup, recovery, resend and user updates. Existing
email caps and the 60-second per-user email interval still apply. Short bursts
are possible. A shared IP can serve multiple users.

## Data API

Each accepted reservation spends one unit from an account bucket, a network
bucket and a project-wide bucket. Buckets start full and refill continuously.
The shared limits are initial operating choices. Review latency, 429 rates
and database utilization before changing them.

| Scope | Burst | Sustained rate |
| --- | ---: | ---: |
| Account reads across dashboard and MCP | 90 | 5 per second |
| Account write attempts including MCP operations | 60 | 2 per second |
| Account API v1 requests in staging only | 30 | 1 per second |
| IPv4 address or IPv6 /64 across all accounts and lanes | 240 | 20 per second |
| Entire Supabase project across all accounts and lanes | 600 | 100 per second |

The dashboard and connector send reads and writes to the existing
`/functions/v1/data-read/<resource>` route. The historical name keeps older
read clients compatible. Only the nine application resources and five named
connector operations are accepted. The task workflow view is read-only.
Supabase verifies the JWT. A private database hook requires the server
credential on user REST requests including quota RPCs. The quota reservation
commits separately before the application request, so even a failed database
write consumes quota. Reads retain the 16 concurrent transaction cap per
account. Row-level security uses the same user JWT throughout.

The source address comes from hosted ingress CF-Connecting-IP. Never trust a
caller-provided forwarding chain. Recheck source handling before changing
ingress providers. The limiter stores keyed digests, with opportunistic
cleanup after 24 hours of inactivity. Users sharing a network share its
allowance. API v1 charges one unit per validated request, including search.
Respect HTTP 429 Retry-After and avoid automatic retries of non-idempotent
writes.

The gateway accepts single JSON objects up to 2 MiB, 32 root keys, depth 48
and 100,000 nodes. It checks bytes while streaming. URLs are capped at 8,192
characters and 12 distinct query parameters. The allowlist supports pages of
up to 500 rows, offsets through 100,000, 100 project IDs, 24 selected fields,
two sort keys and one fixed task-to-note projection. The v1 endpoint keeps
its own stricter validation. Auth limits are separate.

These budgets govern authenticated application data work. Invalid requests
rejected before reservation, preflight, platform traffic and direct denials
can still consume ingress resources. The quotas themselves require a database
call. Realtime, administrative access and volumetric DDoS mitigation are
outside these limits.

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
