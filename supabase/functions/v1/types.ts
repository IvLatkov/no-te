export type Resource = 'projects' | 'tasks' | 'notes'

export interface Parameters {
  limit: number
  offset: number
  projectId?: string | null
  status?: 'todo' | 'done'
  q?: string
}

export interface Configuration {
  url: string
  publishableKey: string
  gatewayKey: string
  allowedOrigins?: string[]
  timeoutMs?: number
}

export interface Metadata {
  limit: number
  offset: number
  has_more: boolean
}

export interface Page {
  data: Record<string, unknown>[]
  meta: Metadata
}
