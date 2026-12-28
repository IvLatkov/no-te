const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i
const field = /^[a-z_]{1,48}$/
const ids = new Set(['id','user_id','project_id','note_id','task_id','tag_id','folder_id'])
const sort = /^(?:id|created_at|task_id|note_id|tag_id)(?:\.(?:asc|desc))?$/
const preferences = new Set(['count=exact','return=representation','return=minimal','resolution=ignore-duplicates'])
const embed = 'note_id,notes(id,title,content,updated_at)'
const maxBytes = 2 * 1024 * 1024

export function validQuery(resource: string, method: string, params: URLSearchParams, headers: Headers) {
  const write = !['GET','HEAD'].includes(method)
  const prefer = headers.get('prefer')
  if (prefer && (prefer.length > 128 || prefer.split(',').some(p => !preferences.has(p.trim())))) return false
  const range = headers.get('range')
  if (range) {
    if (write || !/^\d{1,6}-\d{1,6}$/.test(range) || params.has('limit') || params.has('offset')) return false
    const [a,b] = range.split('-').map(Number)
    if (a > 100000 || b < a || b-a >= 500) return false
  }
  if (headers.has('range-unit') && headers.get('range-unit') !== 'items') return false
  if (params.size > 12 || new Set(params.keys()).size !== params.size) return false
  if (resource.startsWith('rpc/')) return !params.size
  let targeted = false
  for (const [k,v] of params) {
    if (k === 'select') {
      if (v === '*' || (!write && resource === 'task_notes' && v === embed && params.has('task_id'))) continue
      const fields = v.split(',')
      if (fields.length > 24 || fields.some(f => !field.test(f)) || new Set(fields).size !== fields.length) return false
    } else if (ids.has(k)) {
      if (v.startsWith('eq.') && uuid.test(v.slice(3))) {
        if (k !== 'user_id') targeted = true
      } else if (!write && k === 'project_id' && v.startsWith('in.(') && v.endsWith(')')) {
        const list = v.slice(4,-1).split(',')
        if (list.length > 100 || !list.every(id => uuid.test(id))) return false
      } else if (write || v !== 'is.null' || k !== 'project_id') return false
    } else if (k === 'on_conflict' && method === 'POST') {
      if (!['task_id,note_id','task_id,tag_id','note_id,tag_id'].includes(v)) return false
    } else if (write) return false
    else if (k === 'order') {
      const by = v.split(',')
      if (by.length > 2 || !by.every(f => sort.test(f))) return false
    } else if (k === 'limit' || k === 'offset') {
      if (!/^\d{1,6}$/.test(v) || +v > (k === 'limit' ? 500 : 100000)) return false
    } else if (k === 'name' || k === 'title') {
      if (!v.startsWith('ilike.') || v.length > 512 || (v.match(/[%*]/g)?.length ?? 0) > 8) return false
    } else return false
  }
  return !['DELETE','PATCH'].includes(method) || targeted
}

// Enforce actual streamed bytes even without Content-Length. Bound nesting
// and node count iteratively before handing JSON to the database.
export async function readPayload(request: Request, signal: AbortSignal) {
  const stream = request.body?.getReader()
  const abort = () => { void stream?.cancel().catch(() => {}) }
  signal.addEventListener('abort', abort, { once: true })
  try {
    if (signal.aborted) return 408
    return await parseBody(request, stream)
  } finally {
    signal.removeEventListener('abort', abort)
  }
}

async function parseBody(request: Request, reader?: ReadableStreamDefaultReader<Uint8Array>) {
  if (!['POST','PATCH'].includes(request.method)) {
    // Hosted DELETE can expose an empty stream even with Content-Length 0.
    if (!reader) return undefined
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) return undefined
      if (chunk.value.byteLength) {
        void reader.cancel().catch(() => {})
        return 400
      }
    }
  }
  if (!/^application\/json(?:\s*;.*)?$/i.test(request.headers.get('content-type') ?? '') ||
      request.headers.has('content-encoding')) return 415
  // Returning on Content-Length alone can strand an unread upload on hosted
  // ingress. Consume at most the byte budget plus one chunk, then cancel.
  const oversized = Number(request.headers.get('content-length')) > maxBytes
  if (!reader) return 400
  const decoder = new TextDecoder('utf-8',{ fatal:true })
  let size = 0
  let raw = ''
  try {
    while (true) {
      const {value,done} = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxBytes) {
        void reader.cancel().catch(() => {})
        return 413
      }
      if (!oversized) raw += decoder.decode(value,{stream:true})
    }
    if (oversized) return 413
    raw += decoder.decode()
    const root = JSON.parse(raw)
    if (!root || typeof root !== 'object' || Array.isArray(root) || Object.keys(root).length > 32) return 400
    let nodes = 1
    const stack = [{value:root,depth:1}]
    while (stack.length) {
      const entry = stack.pop()!
      if (entry.depth > 48) return 413
      for (const child of Object.values(entry.value)) {
        if (++nodes > 100000) return 413
        if (child && typeof child === 'object') stack.push({value:child,depth:entry.depth+1})
      }
    }
    return raw
  } catch {
    return 400
  }
}
