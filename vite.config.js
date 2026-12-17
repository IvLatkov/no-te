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
      this.emitFile({ type: 'asset', fileName: '_headers', source: securityHeaders(env.VITE_SUPABASE_URL?.trim()) })
    },
  }],
}))
