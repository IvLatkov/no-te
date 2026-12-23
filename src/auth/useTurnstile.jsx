import { useState } from 'react'
import Challenge from './TurnstileChallenge'

export function useTurnstile(action) {
  const [token, setToken] = useState('')
  const [attempt, setAttempt] = useState(0)
  const required = !!import.meta.env.VITE_TURNSTILE_SITE_KEY?.trim() && !!action
  return {
    blocked: required && !token,
    consume() {
      setToken('')
      if (required) setAttempt(value => value + 1)
      return required ? token : undefined
    },
    widget: required && <Challenge key={attempt} action={action} onToken={setToken} />,
  }
}
