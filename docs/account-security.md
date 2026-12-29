# No-Te account security

## Set up an authenticator

1. Open Settings → Two-factor authentication → Set up authenticator.
2. Scan the QR code in your authenticator app or expand the manual setup key.
3. Keep a secure backup of the key somewhere separate from your phone. Anyone with the key can generate codes. Losing both your phone and the key can lock you out.
4. Enter the current six-digit code and select **Verify and enable**.

New logins, including connector logins, require a code after enrollment. Sign in again if an older session loses access. A password reset by email does not remove two-factor authentication. To disable it in Settings, choose **Turn off** and enter a fresh code.

## Password checks

When you submit a new password during signup or recovery, the browser checks it against [Pwned Passwords](https://haveibeenpwned.com/API/v3#PwnedPasswords). The service sees your IP address and the first five characters of a password hash. The browser compares the remaining characters locally. The password and full hash stay out of the lookup request.

Choose a different password if there is a match. If the lookup fails, retry later. Existing sign-ins do not depend on this service.

## Deployment

Apply and verify the private database assurance policies before publishing the settings UI. With a verified authenticator, a password-only session must be denied both reads and writes. Verify access again with a valid code and check that accounts without a factor retain access.

The browser check covers No-Te forms. Clients calling Supabase Auth directly can skip it. [Supabase's native leaked-password protection](https://supabase.com/docs/guides/auth/password-security) requires Pro or higher.
