// Never render raw server messages: they can contain request details or credentials.
export function describeSupabaseError(error, operation = 'request') {
  const code = error?.code
  const status = Number(error?.status)
  const message = String(error?.message ?? '').toLowerCase()
  if (code === 'PAYLOAD_TOO_LARGE' || status === 413) {
    return { kind: 'request', message: 'This change exceeds the size or nesting limit. Split it into smaller changes and try again.' }
  }
  if (code === 'INVALID_QUERY' || code === 'URI_TOO_LONG') {
    return { kind: 'request', message: 'This request exceeds the supported query limits. Narrow the selection and try again.' }
  }
  if (code === 'PT403') {
    return { kind: 'configuration', message: 'Reload No-Te to use the current data gateway.' }
  }
  if (code === 'RATE_LIMITED' || code === 'PT429') {
    return { kind: 'request', message: 'Too many requests. Wait a few seconds before trying again.' }
  }
  if (status === 429 || ['over_request_rate_limit', 'over_email_send_rate_limit'].includes(code)) {
    return { kind: 'request', message: 'Too many attempts. Wait a few minutes before trying again.' }
  }
  if (message.includes('invalid api key') || ['PGRST202', 'PGRST204', 'PGRST205', '42P01'].includes(code)) {
    return {
      kind: 'configuration',
      message:
        'Configuration error. Check the project URL, publishable key, and public.projects API availability.',
    }
  }
  if (code === 'captcha_failed') {
    return { kind: 'authentication', message: 'Verification failed. Complete the new check and try again.' }
  }
  if (code === 'invalid_credentials') {
    return { kind: 'authentication', message: 'Email or password is incorrect.' }
  }
  if (code === 'email_not_confirmed') {
    return {
      kind: 'authentication',
      message: 'This account’s email must be confirmed before signing in.',
    }
  }
  if (code === 'weak_password') {
    return { kind: 'authentication', message: 'Choose a password with at least 8 characters, including uppercase and lowercase letters and a number.' }
  }
  if (operation === 'signup' && ['user_already_exists', 'email_exists'].includes(code)) {
    return { kind: 'authentication', message: 'Unable to create an account with those details. Try logging in or use another email address.' }
  }
  if (code === '42501' || (status === 403 && !['bad_jwt', 'session_not_found'].includes(code))) {
    return {
      kind: 'permission',
      message:
        'Permission denied. Check the projects SELECT policy and authenticated role permissions.',
    }
  }
  if (
    status === 401 ||
    [
      'session_not_found',
      'refresh_token_not_found',
      'refresh_token_already_used',
      'bad_jwt',
      'PGRST301',
    ].includes(code)
  ) {
    return {
      kind: 'authentication',
      message: 'Your session is no longer valid. Sign out and sign in again.',
    }
  }
  if (
    error instanceof TypeError ||
    error?.name === 'AuthRetryableFetchError' ||
    status === 0 ||
    /fetch|network|offline|timeout/.test(message)
  ) {
    return {
      kind: 'network',
      message: 'Could not reach Supabase. Check your connection and try again.',
    }
  }
  return {
    kind: 'request',
    message:
      operation === 'signup'
        ? 'Could not create an account. Please try again later.'
        : operation === 'login'
        ? 'Sign-in failed. Check your credentials or try again later.'
        : 'Supabase could not complete the request. Try again or check your project configuration.',
  }
}
