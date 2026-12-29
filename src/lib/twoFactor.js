export function verifiedFactors(user) {
  return (user?.factors ?? []).filter(factor => factor.status === 'verified')
}

// Call only after getUser has verified the identity. Never trust a factor
// flag in editable user metadata or the old session's cached user object.
export async function pendingFactors(auth, user, token) {
  const factors = verifiedFactors(user)
  if (!factors.length) return []
  const { data, error } = await auth.mfa.getAuthenticatorAssuranceLevel(token)
  if (error || !data?.currentLevel) throw new Error('Unable to verify session assurance.')
  if (data.currentLevel === 'aal2') return []
  const supported = factors.filter(factor => factor.factor_type === 'totp')
  if (!supported.length) throw new Error('No supported authenticator.')
  return supported
}

export async function verifyCode(auth, factorId, code) {
  if (!/^\d{6}$/.test(code)) throw new Error('Invalid code format')
  const { data, error } = await auth.mfa.challengeAndVerify({ factorId, code })
  if (error || !data?.access_token || !data?.user) throw new Error('Verification failed')
  return data
}
