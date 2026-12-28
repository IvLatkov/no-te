# No-Te security monitoring

## Coverage

Production Supabase Cron samples the database every five minutes. A separate
job checks the email queue a minute later and sends at most one alert per
run. The recipient and restricted Resend credential stay outside Git.
All monitoring tables and functions are private. The application has no
role in sending alerts.

An hourly Codex check on the owner's device reads the Supabase connector's
aggregate logs and organization plan. The computer must be awake with
Codex running and the Supabase connection available. If 150 minutes elapse
without a complete sample, the hosted watchdog queues a single gap warning
until the next successful sample. A database outage can also prevent the
hosted sender from running. The Codex check can flag this independently.

| Signal | Starting threshold |
| --- | --- |
| Hosted gateway activity | 300 quota calls between adjacent five-minute samples |
| Production API logs | 300 events, 20 throttles or 10 server errors in a five-minute bucket |
| Production Auth | 10 client errors in a five-minute bucket across token, verification, signup, recovery and resend |
| Database pressure | 80% of connections, two lock waits over five seconds, three active queries over ten seconds, or a logged pressure error |
| Usage risk | 400 MB in either database, 13,000 daily function events, 130 MB in visible response lengths, 80 daily email-related successes or a change from Free |
| Monitor health | Hosted job age over 15 minutes, stale log collector, delivery error or more than three pending alerts |

Hourly collection uses the most recent 65 minutes of five-minute buckets
and a separate 24-hour usage total. Production and staging contribute to
organization usage. Staging test traffic does not count toward production
incident thresholds. Auth errors include expired tokens and throttling.
API events include internal calls. These counts do not identify attackers.
The hosted gateway counter uses statement statistics and can reset.

Usage warnings are early indicators based on the [Supabase allowances](https://supabase.com/docs/guides/platform/billing-on-supabase).
Some response sizes are missing. Check provider dashboards for actual egress,
invoices, Cloudflare traffic and email usage. There is no automated spending
or account suspension.

## Operations

Start with the UTC window, category and counts. Check the Supabase logs,
database health and organization usage before taking action. Review the
Resend delivery status if a message is missing. A provider acceptance
status alone does not confirm inbox receipt.

The database suppresses duplicates per category for six hours. It keeps
samples for 48 hours and alerts for 30 days. Delivery retries use the same
idempotency key and stop at four attempts or 12 hours. The private setup
and aggregate queries live in the ignored database-local directory.
Keep them out of source control. The local collector accepts only numeric
metrics and a plan indicator. Never send log lines or credentials to email.

Run `node --test tests/security-monitor.test.js` for the collector contract.
Use isolated staging without a sender key for threshold simulation. Verify
job timestamps and the email provider's delivery status separately.
