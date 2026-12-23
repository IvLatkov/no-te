# Turnstile for No-Te Auth

The login, signup and reset email forms mount a widget when
`VITE_TURNSTILE_SITE_KEY` is set. The password update step uses the verified
recovery session. The client sends each token in Supabase's `captchaToken`
option. The project must enforce CAPTCHA for this to protect direct Auth requests.

## Local checks

Run `node --test tests/auth-ui.test.js tests/security.test.js`.
For a browser check use a disposable local Auth service and the Cloudflare
[test site key](https://developers.cloudflare.com/turnstile/troubleshooting/testing/)
`1x00000000000000000000AA` with `npm run dev`. Test keys are rejected by
the production build. Leave the variable blank for development without CAPTCHA.
Never use a production Auth endpoint with test keys.

## Rollout

1. Update the MCP CLI before enforcement. Production login obtains a one-time
   proof through [browser verification](no-te-mcp.md). Other Supabase projects
   retain their existing prompt flow. Check any other password-based integrations.
2. Use separate managed widgets for staging and production. Restrict each to
   its intended hostname. Store only the public site key in the frontend build.
   The build adds Cloudflare's challenge origin to script and frame policy.
3. Deploy the frontend first. Verify the widget loads, then configure the matching
   secret in [Supabase Auth CAPTCHA settings](https://supabase.com/docs/guides/auth/auth-captcha).
   Never put the secret in a Vite variable, Git, screenshots or logs.
4. On staging, verify tokenless and invalid requests are rejected and ordinary
   login, signup, confirmation, reset and connector login work. Check expired
   challenges and retries. Repeat on production with approved test accounts.
5. To roll back, disable server enforcement before removing the frontend key
   and rebuilding. A client without a widget cannot satisfy enforcement.
