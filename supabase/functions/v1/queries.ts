import type { SupabaseClient } from '@supabase/supabase-js'
import type { Page, Parameters, Resource } from './types.ts'
import { backendError } from './responses.ts'
import { literalPattern, quotedFilterValue } from './validation.ts'

export const FIELDS: Record<Resource, string[]> = {
  projects: ['id', 'name', 'description', 'created_at', 'updated_at'],
  tasks: ['id', 'project_id', 'title', 'description', 'status', 'implementation_notes',
    'created_at', 'updated_at', 'completed_at', 'archive_grace_started_at', 'archives_at',
    'is_archived', 'server_now', 'archive_seconds_remaining'],
  notes: ['id', 'project_id', 'folder_id', 'title', 'content', 'created_at', 'updated_at'],
}
const SEARCH_FIELDS: Record<Resource, string[]> = {
  projects: ['id', 'name', 'description', 'created_at', 'updated_at'],
  tasks: ['id', 'project_id', 'title', 'status', 'is_archived', 'created_at', 'updated_at'],
  notes: ['id', 'project_id', 'folder_id', 'title', 'created_at', 'updated_at'],
}
const MATCH_FIELDS: Record<Resource, string[]> = {
  projects: ['name', 'description'],
  tasks: ['title', 'description', 'implementation_notes'],
  notes: ['title'],
}

export async function readPage(client: SupabaseClient, userId: string, token: string,
  resource: Resource, params: Parameters, signal: AbortSignal): Promise<Page> {
  const fields = (params.q === undefined ? FIELDS : SEARCH_FIELDS)[resource]
  let query = client.schema('public').from(resource === 'tasks' ? 'task_workflow' : resource)
    .select(fields.join(','))
    // Explicitly pin every Data API request to the token verified for this request.
    .setHeader('Authorization', `Bearer ${token}`)
  // Defense in depth. Tasks are authorized through their project's existing RLS.
  if (resource !== 'tasks') query = query.eq('user_id', userId)
  if (params.projectId !== undefined)
    query = params.projectId === null ? query.is('project_id', null) : query.eq('project_id', params.projectId)
  if (params.status !== undefined) query = query.eq('status', params.status)
  if (params.q !== undefined) {
    const pattern = literalPattern(params.q)
    const columns = MATCH_FIELDS[resource]
    query = columns.length === 1 ? query.filter(columns[0], 'imatch', pattern)
      : query.or(columns.map(column => `${column}.imatch.${quotedFilterValue(pattern)}`).join(','))
  }
  const { data, error, status } = await query.order('created_at').order('id')
    .range(params.offset, params.offset + params.limit).abortSignal(signal)
  if (error) throw backendError(status, error.code)
  if (!Array.isArray(data)) throw backendError(500)
  // Dynamic SELECT strings cannot give the SDK a precise row type. Validate
  // objects before projecting the public response instead of trusting a cast.
  const rows: unknown[] = data
  if (!rows.every((row): row is Record<string, unknown> =>
    row !== null && typeof row === 'object' && !Array.isArray(row))) throw backendError(500)
  // The response allowlist is separate from SELECT so unexpected backend fields
  // cannot accidentally become part of the public v1 contract.
  return {
    data: rows.slice(0, params.limit).map(row => Object.fromEntries(fields.map(field => [field, row[field]]))),
    meta: { limit: params.limit, offset: params.offset, has_more: rows.length > params.limit },
  }
}
