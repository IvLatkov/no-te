import { pathToFileURL } from 'node:url'

function metric(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Missing or invalid aggregate')
  return value
}

// Preserve the database function's positional contract. Only aggregate
// numbers and a boolean can cross from provider logs to the alert queue.
export function parameters({ production: p, staging: s, plan }) {
  if (!['free', 'pro', 'team', 'enterprise'].includes(plan)) throw new Error('Unknown plan')
  const shared = name => metric(metric(p[name]) + metric(s[name]))
  return [
    ...['traffic', 'limited', 'failures', 'errors', 'db_errors'].map(key => metric(p[key])),
    shared('functions_day'), shared('bytes_day'), shared('emails_day'),
    metric(s.db_bytes), plan === 'free',
  ]
}

export function healthWarnings(health) {
  const warnings = []
  for (const key of ['sample_age_seconds', 'sender_age_seconds']) {
    if (!Number.isInteger(health?.[key]) || health[key] < 0 || health[key] > 900) warnings.push(key)
  }
  if (!Number.isInteger(health.log_age_seconds) || health.log_age_seconds < 0 || health.log_age_seconds > 9000)
    warnings.push('log_age_seconds')
  if (metric(health.send_errors)) warnings.push('delivery')
  if (metric(health.pending) > 3) warnings.push('backlog')
  return warnings
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const data = JSON.parse(process.argv[2])
    console.log(JSON.stringify({ args: parameters(data), warnings: healthWarnings(data.health) }))
  } catch {
    console.error('Incomplete monitoring sample. Check collector access and metric types.')
    process.exitCode = 1
  }
}
