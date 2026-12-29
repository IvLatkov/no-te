# No-Te account security

## Set up an authenticator

1. Open Settings → Two-factor authentication → Set up authenticator.
2. Scan the QR code in your authenticator app or expand the manual setup key.
3. Keep a secure backup of the key somewhere separate from your phone. Anyone with the key can generate codes. Losing both your phone and the key can lock you out.
4. Enter the current six-digit code and select **Verify and enable**.

New logins, including connector logins, require a code after enrollment. Sign in again if an older session loses access. A password reset by email does not remove two-factor authentication. To disable it in Settings, choose **Turn off** and enter a fresh code.

## Prepare for a lost device

Before losing access to your phone, select **Add backup authenticator** in Settings. Verify a fresh code from your existing device, then scan the new QR code on a separate device and verify its code. Record which label belongs to each device. Either device can now complete sign-in.

If a device goes missing, select the backup label at login. In Settings, choose **Remove** for the missing device and confirm with a new code from the remaining device. Sign out other sessions and enroll a replacement. Losing both authenticators and their setup keys can lock you out.

## Review sessions

Open Settings → Signed-in devices → **Review sessions**. The account list shows up to 50 sessions. Browser and platform names are estimates. The refresh time reflects token renewal and may differ from when someone last used the app.

**Sign out other sessions** keeps this session open, including tabs that share it. It also signs out connectors and sessions beyond the displayed list. Save work elsewhere first. Revocation blocks subsequent No-Te database requests but cannot erase information already loaded on another device.

## Security history and alerts

Open Settings → Security history → **View history** for up to 25 events from the past 30 days. History begins at deployment. Browser and platform labels come from the client and can be inaccurate. Two devices using the same browser and platform look alike.

The first successful sign-in establishes a baseline. With email delivery enabled, a combination missing from the preceding 30 days triggers an alert to the account's verified address. Browser version changes alone do not count. A ten-minute cooldown limits repeated emails. If you see activity you don't recognize, sign out other sessions, reset your password and review your authenticators.

## Password checks

When you submit a new password during signup or recovery, the browser checks it against [Pwned Passwords](https://haveibeenpwned.com/API/v3#PwnedPasswords). The service sees your IP address and the first five characters of a password hash. The browser compares the remaining characters locally. The password and full hash stay out of the lookup request.

Choose a different password if there is a match. If the lookup fails, retry later. Existing sign-ins do not depend on this service.

## Deployment

Deploy the private session migration and the matching data-read gateway before the new interface. Check that the signed-out token can no longer read or write, that the initiating session still works, and that another account stays signed in.

Apply history and login classification in order. Verify account isolation, factor events, unfamiliar sign-ins and the sender dry run before scheduling delivery. Keep delivery disabled on staging. Check for failed or expired messages after release.

Apply and verify the private database assurance policies before publishing the settings UI. With a verified authenticator, a password-only session must be denied both reads and writes. Verify access again with a valid code and check that accounts without a factor retain access.

The browser check covers No-Te forms. Clients calling Supabase Auth directly can skip it. [Supabase's native leaked-password protection](https://supabase.com/docs/guides/auth/password-security) requires Pro or higher.
