import { ApiError } from './responses.ts'
import type { Parameters, Resource } from './types.ts'

function invalid(message: string): never {
  throw new ApiError(400, 'INVALID_PARAMETER', message)
}

function integer(value: string | null, fallback: number, min: number, max: number, name: string) {
  if (value === null) return fallback
  if (!/^(0|[1-9][0-9]*)$/.test(value)) invalid(`Invalid ${name}.`)
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) invalid(`Invalid ${name}.`)
  return parsed
}

export function validate(params: URLSearchParams, route: Resource | 'search'): Parameters {
  const supported = new Set(['limit', 'offset',
    ...(route === 'tasks' || route === 'notes' ? ['project_id'] : []),
    ...(route === 'tasks' ? ['status'] : []), ...(route === 'search' ? ['q'] : []),
  ])
  for (const key of params.keys()) {
    if (!supported.has(key) || params.getAll(key).length !== 1)
      invalid('Unsupported or duplicate query parameter.')
  }
  const result: Parameters = {
    limit: integer(params.get('limit'), 20, 1, 100, 'limit'),
    offset: integer(params.get('offset'), 0, 0, 10000, 'offset'),
  }
  const project = params.get('project_id')
  if (project !== null) {
    if (route === 'notes' && project === 'null') result.projectId = null
    else {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(project))
        invalid('Invalid project_id.')
      result.projectId = project.toLowerCase()
    }
  }
  const status = params.get('status')
  if (status !== null) {
    if (status !== 'todo' && status !== 'done') invalid('Invalid status.')
    result.status = status
  }
  if (route === 'search') {
    const raw = params.get('q') ?? ''
    const term = raw.trim()
    if (term.length < 2 || term.length > 200 || [...raw].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127))
      invalid('q must contain 2–200 characters without control characters.')
    result.q = term
  }
  return result
}

// imatch uses PostgreSQL ARE, not LIKE. Escape every regex metacharacter so
// %, _, * and PostgREST filter syntax are always literal user text.
export function literalPattern(term: string): string {
  return term.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')
}

export function quotedFilterValue(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}
