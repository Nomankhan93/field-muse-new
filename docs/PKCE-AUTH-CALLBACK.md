# PKCE auth callback (SEC-02)

Owner approved PKCE deployment 2026-12-29. No hosted Auth settings were
changed by this package; dashboard items below remain owner actions.

## What changed in code

- `src/lib/supabase/client.ts`: `flowType: "pkce"`,
  `detectSessionInUrl: false`. The persisted-session storage key is
  unchanged, so sessions created under the implicit flow keep working
  after deploy (no forced sign-out).
- `src/features/auth/authCallback.ts` is the single consumer of callback
  parameters on `/auth/callback` and `/reset`. Three mechanisms are
  handled distinctly:
  1. `?code=...` → `exchangeCodeForSession()` (PKCE; the code verifier
     stored by the initiating browser is required).
  2. `?token_hash=...&type=...` → `verifyOtp()` (email-template pattern;
     `type=recovery` lands on the reset form; works cross-device).
  3. Legacy implicit `#access_token=...` hash → `setSession()`, so links
     issued before the switch keep working until they expire.
- Recovery results remember the recovery user and route to `/reset`;
  the reset form stays gated on that authorization, not the pathname.
- Errors are handled, never raw: a missing code verifier (link opened in
  a different browser/device than the one that requested it) tells the
  user to request a new link from this browser; expired/invalid links
  get the generic expired message. A failed link never destroys an
  existing valid session.
- Identical callbacks are spent once (single-use codes survive
  StrictMode/remount without a double exchange).

## Owner dashboard caveats (not changed by this package)

- **B1 URL configuration is still on hold until a custom domain exists.**
  The hosted Site URL still points at localhost (authenticator issuer
  showed `localhost:3000` in the 2026-12-29 smoke). Until B1 is done,
  email links may redirect to the Site URL instead of
  `https://field-muse-new.vercel.app/reset` or `/auth/callback` if those
  exact URLs are not in the Redirect URLs allowlist — the reset-link
  end-to-end test can therefore fail for redirect reasons that are not
  PKCE defects. Do not add broad preview wildcards.
- Email templates are the Supabase defaults (B3 PASS 2026-12-29);
  editing them needs custom SMTP. Default `{{ .ConfirmationURL }}` links
  work with this code via the `?code=` exchange in the requesting
  browser. If templates are later changed to `token_hash` links, the
  same code handles them cross-device with no further change.
- Confirm email + custom SMTP remain required before real users
  (autoconfirm is accepted for the synthetic phase only).

## Owner test after deploy

1. Hard-refresh production; existing signed-in session should survive.
2. Sign out and sign in again (password flow unchanged).
3. Forgot password → open the email link **in the same browser** →
   should land on `/reset` with the new-password form (subject to the
   B1 redirect caveat above). Set a new 12+ password and sign in.
4. Optional negative: request a reset link, open it in a different
   browser → handled "same browser" message, no crash, existing
   session untouched.
