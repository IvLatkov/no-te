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
transactions. GET and HEAD are read-only, so No-Te and MCP make one additional
authenticated quota request before each read. A direct REST client can omit
that reservation. The concurrency cap still applies, but this design does
not enforce a timed read quota on arbitrary direct clients. A trusted gateway
with restricted origin access would be needed for that guarantee.

API v1 verifies the caller before reserving one unit, including for a search
over three resources. No service key is used. Rejected calls receive HTTP 429.
Respect Retry-After and avoid automatic retries of non-idempotent operations.

## Deployment and verification

Private SQL remains outside Git. Apply the reviewed base limiter and permission
hardening before enabling the PostgREST hook. Check for an existing hook first.
Only staging requires the v1 quota and its hardening. Deploy clients after the
quota functions are available. Restart existing MCP processes to load changes.
Keep the quota functions available during client rollback. The hook can be
removed independently using the private rollback script.

Use synthetic accounts to check exhaustion, refill, independent access and
concurrency. Restore the test counters and rerun the integration suite.
Avoid exercising production limits to exhaustion.
