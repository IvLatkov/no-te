# Public homepage and account entry

Guests see a responsive homepage using the existing cream/dusty-blue theme,
wordmark and typography. Account actions stay in the top-right navigation. The
workspace illustration is static example content; it contains no account data.
Verified returning users continue directly to their existing workspace.

Log in and Sign up open the existing accessible dialog component. Escape closes
the dialog and restores focus. Switching forms clears password/error state.
Signup checks password confirmation, submits through the normal publishable-key
Supabase Auth client and displays the same confirmation message for successful
unconfirmed responses. A returned session still passes normal server identity
verification before showing a workspace. Provider messages are sanitized.

Email confirmation does not automatically authenticate this frontend:
`detectSessionInUrl` remains disabled. Users confirm their email and then log in.
Recognized session-token fragments are removed from the address bar without
being adopted as a session.
Signup uses the current app origin and Vite base path as `emailRedirectTo`.

## Production confirmation redirect

The production Supabase Auth Site URL is now `https://no-te.org/`, and the exact
same URL is in the additional redirect allowlist. The existing
`http://localhost:5173/**` development redirect was preserved. These two settings
were applied at the owner's request and read back with zero remaining differences.
Signup remains enabled and email confirmation remains required. No confirmation
email was sent as part of this configuration check.

No email template, provider limit or signup enablement was changed. The homepage
itself has not been deployed. Signup stays enabled as requested. Frontend tests
used simulated Auth responses rather than creating real accounts or sending
confirmation emails. Existing bot/rate-limit/MFA follow-up work remains in the
[security review](security-review.md).

The build-generated CSP permits the configured Supabase origin. The homepage
adds no external fonts, scripts, trackers or remote images. Real-browser visual
inspection was unavailable because Windows browser URL-policy enforcement was
unsupported by Computer Use; automated UI checks cover entry actions, Escape,
signup confirmation/errors, identity verification and existing account flows.
