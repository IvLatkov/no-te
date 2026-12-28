import { createHandler } from './handler.ts'

// API_V1_PUBLISHABLE_KEY is public project configuration, never a service key.
// Missing configuration fails startup without printing credentials.
const handler = createHandler({
  url: Deno.env.get('SUPABASE_URL') ?? '',
  publishableKey: Deno.env.get('API_V1_PUBLISHABLE_KEY') ?? '',
  gatewayKey: Deno.env.get('NO_TE_GATEWAY_KEY') ?? '',
  allowedOrigins: (Deno.env.get('API_V1_ALLOWED_ORIGINS') ?? '').split(',').map(value => value.trim()).filter(Boolean),
})

Deno.serve(handler)
