import { useEffect, useRef, useState } from 'react'

const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY?.trim()
let loading

function loadTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
      script.async = true
      const fail = () => {
        clearTimeout(timer)
        script.remove()
        loading = undefined
        reject(new Error('Verification unavailable'))
      }
      const timer = setTimeout(fail, 15000)
      script.onerror = fail
      script.onload = () => {
        clearTimeout(timer)
        if (window.turnstile) resolve(window.turnstile)
        else fail()
      }
      document.head.append(script)
    })
  }
  return loading
}

export default function Challenge({ action, onToken }) {
  const host = useRef(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (failed) return
    let active = true
    let remove
    const fail = () => {
      if (active) {
        onToken('')
        setFailed(true)
      }
      return true
    }
    loadTurnstile().then(api => {
      if (!active) return
      const id = api.render(host.current, {
        sitekey: siteKey, action, size: host.current.clientWidth < 300 ? 'compact' : 'flexible',
        'response-field': false, retry: 'never',
        callback: token => { if (active) onToken(token) },
        'expired-callback': () => { if (active) onToken('') },
        'error-callback': fail, 'timeout-callback': fail,
      })
      remove = () => api.remove(id)
    }).catch(fail)
    return () => { active = false; remove?.() }
  }, [action, failed, onToken])

  return failed ? <div role="alert">
    <p>Verification could not load. Check your connection or browser settings.</p>
    <button className="button secondary" type="button" onClick={() => setFailed(false)}>Retry verification</button>
  </div> : <div ref={host} aria-label="Cloudflare verification" />
}
