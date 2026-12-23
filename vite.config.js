import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { securityHeaders } from './build/securityHeaders.js'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), {
    name: 'no-te-security-headers',
    apply: 'build',
    generateBundle() {
      const env = loadEnv(mode, process.cwd(), 'VITE_')
      const siteKey = env.VITE_TURNSTILE_SITE_KEY?.trim()
      if (siteKey && !/^0x[\w-]{10,30}$/.test(siteKey))
        throw new Error('Use a live public Turnstile site key for builds, never a secret or test key.')
      this.emitFile({ type: 'asset', fileName: '_headers', source: securityHeaders(env.VITE_SUPABASE_URL?.trim(), !!siteKey) })
    },
  }],
}))
