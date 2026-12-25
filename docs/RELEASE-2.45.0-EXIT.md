# FieldLance 2.45.0 — Owner Exit Checklist

Status: WP-1..WP-8 complete code-side and packaged as 2.45.0
(migration head 00800 / 109 migrations). Everything below is
hosted/owner work that code cannot do. Until it is done the frontend
degrades gracefully (clear notices, no lockout, no crash), and
**real-ID intake, real GPS and real money stay OFF**.

Detail and rationale per item: `docs/PHASE-2.45.0.md` (WP-2..WP-7
hosted steps). Work top to bottom; each block is independently
verifiable.

Update 2026-12-24: owner pushed hosted migrations; read-only hosted
probe (`npm run verify:hosted-245`, anon key) confirms all 2.45
tables/RPCs present with RLS refusing anon. Remaining: SQL pack +
dashboard/Auth steps + synthetic smoke in the owner verification pack.

## 1. Hosted migrations

- [ ] Confirm hosted state of 00730 / 00740 / 00750 first (2.44.0 set).
      Never apply 00740 without 00750. Stop on any unexpected pending
      migration or parity diff.
- [ ] Back up the hosted database and verify the restore path.
- [ ] Apply, in order: `20261013000760_mfa_audit_recovery.sql`,
      `20261013000770_consent_ledger_retention.sql`,
      `20261013000780_document_quarantine.sql`,
      `20261013000790_identity_lifecycle.sql`,
      `20261013000800_public_rpc_abuse_limits.sql`.
      Frontend is already deployed; after 00780 stale cached clients
      fail document upload closed until refresh — intended.
- [ ] Verify migration history is a contiguous prefix ending at 00800
      and function hashes match repo replay.

## 2. Hosted Auth: MFA + rate limits (D-245-4 evidence)

- [ ] Authentication → Multi-Factor: enable TOTP enrollment and
      verification (mirrors `supabase/config.toml`). Until then gated
      capabilities show a "not enabled on the hosted auth service"
      notice and stay available — no lockout.
- [ ] Authentication → Rate Limits: sign-in + sign-up ≤ 30 per
      5 minutes per IP, token refresh ≤ 150 per 5 minutes, token
      verifications ≤ 30 per 5 minutes, emails sent ≤ 30 per hour
      (mirrors `[auth.rate_limit]` in `supabase/config.toml`).
- [ ] Authentication → Email: minimum interval between
      reset/confirmation emails 60 seconds (do **not** mirror local
      config's dev `max_frequency = "1s"`).
- [ ] Export/screenshot Site URL, Redirect URLs allowlist, email
      templates, session and rate-limit settings as D-245-4 evidence.
- [ ] Captcha: provider deferred. Do not enable hosted captcha before
      a frontend change adds the widget + token and widens CSP, or
      every auth attempt fails.

## 3. PKCE coordination (SEC-02, WP-2 remainder)

- [ ] Confirm production `/reset` URL is in the Redirect URLs
      allowlist; confirm Confirm-signup / Reset-password template link
      format (`{{ .ConfirmationURL }}` vs `token_hash` + `type`).
- [ ] Agree the switch window: code change (`flowType: "pkce"`,
      callback/code-exchange handling, reset-flow tests) merges and
      deploys in one step; no hosted toggle before that deploy is
      READY; in-flight implicit reset links expire or are re-issued.
      Links opened on a different device/browser than requested can
      fail under PKCE and need the handled error path.
- [ ] Immediately after that deploy, verify on production with a test
      account: password reset end-to-end, sign-in, sign-out scopes.

## 4. Scheduled jobs + storage cleanup

- [ ] Retention: platform admin dry-run first (Privacy & consent →
      retention preview, or service role
      `run_retention_enforcement(true, 500)`); confirm counts/proof
      rows. Then schedule `run_retention_enforcement(false, 500)` as
      service role daily (pg_cron or hosted scheduler), bounded batch,
      monitor `retention_deletion_proofs`.
- [ ] Identity expiry: schedule `expire_identity_records()` as service
      role daily. Until scheduled, expiry is UI-lazy only.
- [ ] Storage cleanup: service-role job deletes objects in bucket
      `poem-private-documents` for identity documents in state
      'deleting' (retained `object_path`); confirm object absence.
      Reads are already blocked by state.
- [ ] Legal holds only as platform admin via `legal_holds` (reason
      required); a global hold stops all retention classes.

## 5. Synthetic production verification (after 1–4)

- [ ] MFA: test finance account enrolls TOTP, sign out/in, Withdrawal
      operations prompts step-up at AAL1 and opens at AAL2; auditor
      account is never prompted. Recovery request → admin approve →
      factor removed hosted-side → re-enroll works.
- [ ] Consent/retention: grant + withdraw in Privacy & consent panel;
      history shows both events; dry-run counts sane.
- [ ] Quarantine: test volunteer upload lands `quarantined`, download
      refused in UI and via `document_download_path`, object unreadable
      in bucket; reviewer manual-release with reason, download then
      works, both audit logs show it. Pre-existing documents show
      "Legacy document — not scanned".
- [ ] Identity: synthetic submit → reviewer verify/reject/revoke;
      self-verify refused; quarantined identity document cannot be
      submitted; duplicate warning in reviewer queue for a synthetic
      duplicate fingerprint seeded via backend SQL.
- [ ] Abuse: 3 wrong passwords show progressive wait, correct
      password still signs in after; forgot-password message identical
      for registered/unregistered email; 31 bogus certificate codes
      from one network make even a valid shared code answer
      "unavailable" for the rest of the 5-minute window.
- [ ] Session revocation: "Sign out other devices" keeps this device
      signed in; "Sign out all devices" ends every session.

## 6. Decisions still the owner's

- [ ] D-245-5 real-ID intake: explicit yes/no **after** WP-3–WP-6
      hosted verification above. Default remains OFF
      (`REAL_ID_INTAKE_ENABLED=false`). Before any real fingerprint:
      provision salt/HMAC key in backend secret storage (never
      frontend/database/repo), define rotation, record lawful
      basis/consent purpose.
- [ ] D-245-1 scanning provider choice (who pays/operates) — later;
      quarantine state already built.
- [ ] Server-side AAL2 guard inside finance RPCs — follow-up migration
      once hosted MFA is on and enrollment grace has expired for
      privileged accounts (`app_private.jwt_aal()` helper shipped).
- [ ] CI: workflow report-dir → `.fieldlance-certification/2.45.0`,
      push-to-main trigger, branch protection (require PR +
      certification check). Muse's GitHub App lacks Workflows
      permission; CI green is not claimable from here (403).

## Exit gate

Hosted migrations at 00800 with hash match, hosted MFA + rate limits
evidenced, jobs scheduled and dry-run-verified, synthetic production
verification green, and D-245-5 decided explicitly. Only then may
real-ID intake be enabled, in its own change. Real GPS / real money
remain gated by 2.46.
