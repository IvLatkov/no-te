export class ConnectorError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

export function fail(code, message) {
  throw new ConnectorError(code, message)
}

export function safeError(error) {
  return error instanceof ConnectorError
    ? { code: error.code, message: error.message }
    : { code: 'REQUEST_FAILED', message: 'Request failed. Check connectivity and retry. No completion is confirmed; reuse the same operation key and content after a timeout.' }
}

export function checkDatabase(error, operation = 'completion') {
  if (!error) return
  if (['PGRST301', 'PGRST302', 'PGRST303'].includes(error.code)) {
    fail('LOGIN_REQUIRED', 'Database authentication expired or was rejected. Retry to refresh the session; sign in interactively again if it remains unavailable.')
  }
  if (['PGRST202', '42P01', '42703', '42883'].includes(error.code)) {
    fail('MIGRATION_REQUIRED', `The connector ${operation} migration or task workflow schema is missing. Ask the database owner to review the local migration; do not bypass the transactional workflow.`)
  }
  const messages = {
    RATE_LIMITED: 'Too many requests. Wait a few seconds and retry.',
    REVISION_CONFLICT: 'Task changed. Read it again and review changes before starting a new completion operation.',
    IDEMPOTENCY_CONFLICT: 'Operation key was already used with different content. Do not retry it with modified arguments.',
    TASK_NOT_TODO: 'Task is no longer To Do. Read its current state before proceeding.',
    INVALID_REPORT: 'Completion requires a complete report and successful verification.',
    INVALID_TASK_INPUT: 'Task creation requires a concise nonempty title, a description containing behaviour and acceptance criteria, and a UUID v4 operation key.',
    INVALID_DOCUMENTATION_INPUT: 'Documentation requires a nonempty title, supported bounded text blocks and a UUID v4 operation key.',
    DOCUMENTATION_REVISION_CONFLICT: 'Documentation changed since it was read. Re-read it and reconcile the intended edits; do not blindly substitute a newer revision.',
    DOCUMENTATION_EDIT_RANGE: 'A block range is invalid or overlaps another range. Re-read the original block index and correct the edit plan.',
    DOCUMENTATION_FORMAT_UNSUPPORTED: 'The saved document structure cannot be safely edited. Its contents were preserved; inspect it before retrying.',
    DOCUMENTATION_NOT_FOUND: 'The existing document is unavailable in the permitted project. No replacement was created.',
    CREATED_DOCUMENTATION_UNAVAILABLE: 'The original note is no longer available in this project. No replacement was created. Inspect the project before starting a genuinely new operation.',
    CREATED_TASK_UNAVAILABLE: 'The original task is no longer available. No replacement was created. Inspect the project and clarify with the user before starting a genuinely new operation.',
    NOT_AUTHORIZED: 'Task or project is unavailable to this authenticated owner.',
  }
  if (['RATE_LIMITED', 'PT429'].includes(error.code)) fail('RATE_LIMITED', messages.RATE_LIMITED)
  if (messages[error.message]) fail(error.message, messages[error.message])
  if (error.code === '42501') fail('NOT_AUTHORIZED', messages.NOT_AUTHORIZED)
  const action = operation === 'creation' ? 'task creation' : operation.startsWith('documentation') ? operation : 'completion'
  fail('DATABASE_FAILED', `Database request failed. No ${action} is confirmed. For an uncertain response, retry the exact operation key and content.`)
}
