import { createReadGateway } from './handler.ts'

const keys = JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') || '{}')
Deno.serve(createReadGateway({
  url: Deno.env.get('SUPABASE_URL') ?? '',
  publicKey: keys.default || Deno.env.get('SUPABASE_ANON_KEY') || '',
  gatewayKey: Deno.env.get('NO_TE_GATEWAY_KEY') ?? '',
}))
