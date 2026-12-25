# Release 2.45.0 — Identity, Consent & Privileged Security

Status: in progress. Baseline: main `3f8d9ca` (2.44.0, migration head
00740 / 103 migrations; FIN-01 follow-up migration 00750 since added,
head 00750 / 104 migrations). Version stays 2.44.0 until 2.45 packaging.

**Gate that governs this release: real-ID intake stays OFF** until identity
hash/consent/retention/MFA/document-scanning controls are implemented and
verified, and the owner explicitly enables it. Nothing in this release may
turn on real identity-document intake, real GPS, or real money by itself.

## Gap audit at baseline (3f8d9ca)

| Scope item | State | Evidence |
|---|---|---|
| Beneficiary/worker identity lifecycle | Partial | Worker documents UI with review (`src/features/volunteers/Documents.tsx`, "Identity documents are optional"); no CNIC/national-ID model, no identity lifecycle states, no duplicate-identity matching in code/migrations |
| Consent capture/versioning | Partial | Project policy consent version/notice + immutable policy revisions (`supabase/migrations/20260926000100_governance_verification.sql`, `ProjectGovernance.tsx`); survey consent + attachment consent authority (`SurveyForm.tsx`, `CaptureFields.tsx`); no per-subject consent ledger, withdrawal, or consent-version pinning per record |
| Retention enforcement (FE-09) | Partial (policy only) | `retention_days` published per policy; UI states "deletion and exports are not automated" — no enforcement job, legal hold, or deletion proof |
| Document quarantine + scanning | Absent | No quarantine state; `Documents.tsx` states "server-side malware scanning is not part of this release" |
| MFA + step-up (by capability) | Done in WP-3 (code-side) | TOTP enrollment + AAL2 step-up in `src/lib/mfaStepUp.ts` / `MfaSecurityPanel.tsx`, audit+recovery migration 00760; hosted MFA enablement + server RPC guard still pending (see WP-3) |
| PKCE migration (SEC-02) | Absent | `src/lib/supabase/client.ts`: `flowType: "implicit"`, `detectSessionInUrl: true` |
| Session revocation (SEC-06) | Partial → **done in WP-2** | Was local-scope only; now `others`/`global` UI + `src/lib/sessionRevocation.ts`. Admin session kill still absent |
| Env allowlist (SEC-04) | Partial → **done in WP-1** | `scripts/check-env.mjs` was denylist-only (secret-shaped names/values); now allowlist |
| Bundle MapLibre + CSP (SEC-03) | Absent → **done in WP-1** | MapLibre 6.11.2 loaded from unpkg at runtime; CSP allowed unpkg script/style. Now bundled, CSP tightened |
| Abuse controls (SEC-05) | Absent (client/repo) | No captcha/rate-limit code in repo; hosted Auth rate limits are owner/hosted evidence |
| Node runtime alignment (TEST-05) | Partial | `engines: >=22.13.0`, CI/certification pin Node 24.22.0, Vercel Node 26.x — three different statements |

## Work packages (dependency order)

- **WP-1 Security baseline (merged, PR #5):** SEC-03 bundle MapLibre
  exact-pinned 6.11.2 + remove unpkg from CSP; SEC-04 frontend env
  allowlist (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`,
  `VITE_PUBLIC_APP_ORIGIN` only, fail closed). No migration, no hosted
  change, no owner decision.
  - SEC-04 follow-up (2026-12-24): Vercel injects its own exact-named
    `VITE_VERCEL_*` system aliases (deployment URLs, git metadata, and
    `VITE_VERCEL_OBSERVABILITY_CLIENT_CONFIG` public analytics client
    config). `check-env.mjs` accepts those exact names only — never a
    `VITE_VERCEL_` prefix — only when `VERCEL=1` and only from the
    process environment, with secret-pattern checks still applied;
    `vite.config.ts` `envPrefix` keeps them out of the client bundle.
    Without the observability name the Vercel production build fails.
- **WP-2 PKCE + session revocation (SEC-02/SEC-06):**
  - Session revocation (SEC-06): **done.** `src/lib/sessionRevocation.ts`
    wraps Supabase `signOut` scopes and never swallows errors; AppShell
    adds confirmed "Sign out other devices" (`others`, this device stays
    signed in) and "Sign out all devices" (`global`) beside the default
    local sign-out. Covered by `npm run test:session-245` (incl. negative
    case: failed revocation throws). No migration, no hosted change;
    admin session kill remains out of scope.
  - PKCE (SEC-02): **pending hosted coordination — not half-migrated.**
    `flowType` stays `"implicit"` in `src/lib/supabase/client.ts` until
    the owner steps below are done and a follow-up change flips it
    together with reset/callback flow tests. Exact owner steps:
    1. In the hosted Supabase dashboard (Authentication → URL
       Configuration), export/screenshot the current Site URL and
       Redirect URLs allowlist; confirm the production origin's
       `/reset` URL (the `redirectTo` used by `resetPasswordForEmail`
       in `src/features/auth/Auth.tsx`) is allowlisted.
    2. In Authentication → Email Templates, export the Confirm signup
       and Reset password templates and confirm which link format they
       emit (`{{ .ConfirmationURL }}` vs `token_hash` + `type`), since
       PKCE changes what the callback receives (`?code=` to exchange,
       verifier stored in the initiating browser — links opened on a
       different device/browser than the one that requested them can
       fail and need a handled error path).
    3. Export current Auth session/rate-limit settings (D-245-4
       evidence) so any post-switch change is attributable.
    4. Agree the switch window: the code change (`flowType: "pkce"`,
       callback/code-exchange handling, reset-flow tests) merges and
       deploys in one step; no hosted toggle is flipped before that
       deploy is READY, and in-flight implicit reset links issued
       before the switch are allowed to expire or are re-issued.
    5. Immediately after deploy, owner verifies on production with a
       test account: password reset end-to-end (request → email link →
       `/reset` → new password → sign-in), sign-in, and sign-out
       scopes; report any failure before real users are directed to
       reset.
- **WP-3 MFA + capability step-up: done (code-side).** D-245-2 policy
  adopted under owner standing autonomy (2026-12-24): TOTP MFA; AAL2/step-up
  required for `manageFinance`, `manageAccounts`, `manageMemberships`,
  `managePlatformOperations`, and workspace finance via project/organization
  ownership (`manageWorkspaceFinance`); auditor/manager review roles hold
  none of those capabilities and are excluded. 14-day enrollment grace from
  first gated encounter (unenrolled allowed in with warning; enrolled users
  must step up immediately; after grace, enroll+verify is required).
  `src/lib/mfaStepUp.ts` is the central helper (`requiresStepUp`,
  `gatedCapabilityForPage`, `evaluateStepUp`); AppShell blocks gated pages
  (Withdrawal operations, Project funding, Memberships, Accounts) behind
  `MfaSecurityPanel` (enroll QR/secret + verify, step-up prompt, factor
  list/unenroll at AAL2, recovery request) and adds a sidebar
  "Security (MFA)" entry. Login itself is unchanged. Migration
  `20261013000760_mfa_audit_recovery.sql` (head 00760 / 105 migrations, pins
  updated) adds append-only `mfa_audit_events`, `mfa_recovery_requests`
  (one pending per user, admin review), and `app_private.jwt_aal()`.
  Covered by `npm run test:mfa-245` (18 scenarios incl. AAL1-denied/AAL2-
  allowed, grace expiry, mocked Supabase MFA state machine, 00760 RLS
  negatives) in the `npm test` chain. Local `supabase/config.toml` TOTP
  enroll/verify enabled.
  - **Hosted steps still required (owner/hosted config, not code):**
    1. Hosted Supabase dashboard → Authentication → Multi-Factor: enable
       TOTP enrollment and verification (mirrors `supabase/config.toml`).
       Until then the app degrades gracefully: gated capabilities stay
       available with a clear "not enabled on the hosted auth service"
       notice — no crash, no lockout of synthetic/current users.
    2. Apply migration 00760 to the hosted database (with the pending
       00730/00740/00750 set if not already applied) so audit/recovery rows
       persist; code treats audit as best-effort and recovery filing fails
       with an explicit message until the table exists hosted-side.
    3. Verify on production with a test finance account: enroll TOTP,
       sign out/in, confirm Withdrawal operations prompts for step-up at
       AAL1 and opens at AAL2; confirm an auditor account is never prompted.
  - **Recovery process (admin-verified reset):** user files a request in
    the Security (MFA) panel → row in `mfa_recovery_requests` (pending) →
    platform admin verifies identity out of band, approves the row
    (`reviewed_by` = admin), removes the user's factor in hosted Supabase
    Auth (Authentication → Users → MFA factors), marks the request
    `completed`; audit events record each step. User re-enrolls on next
    gated access (grace clock is per-user first encounter, so a reset user
    past grace must enroll immediately — intended).
  - **Server-side RPC guard: follow-up, deliberately not in this WP.**
    Hard AAL2 checks inside existing finance RPCs would break AAL1
    synthetic/current users while hosted MFA is disabled (no AAL2 token can
    exist) and during enrollment grace. Once hosted MFA is enabled and
    grace has expired for privileged accounts, gate finance-sensitive RPCs
    on `app_private.jwt_aal() = 'aal2'` (helper already shipped) with
    negative tests, in its own migration.
- **WP-4 Consent ledger + retention enforcement (FE-09):** per-subject
  consent capture/version/withdrawal, retention enforcement with legal hold
  and deletion proof. Needs owner retention periods (D-245-3). Migration
  slot after 00750, pins updated in the same change.
- **WP-5 Document quarantine + scanning:** quarantine state, scan-before-
  release, hash pinning. Needs owner scanning choice (D-245-1). Real-ID
  intake remains OFF after this WP until the release gate passes.
- **WP-6 Identity lifecycle:** worker/beneficiary identity states,
  verification, duplicate matching — only on WP-4/WP-5 controls.
- **WP-7 Abuse controls + Node alignment (SEC-05/TEST-05):** hosted Auth
  rate-limit/captcha evidence (owner), one Node version statement across
  engines/CI/Vercel (workflow/Vercel parts are owner-only).
- **WP-8 Packaging:** version 2.44.0 → 2.45.0, certification, owner exit
  checklist (same pattern as 2.44.0).

## Owner decisions needed

- **D-245-1 Document scanning:** provider/approach (e.g. hosted AV API,
  ClamAV service, or defer + keep intake OFF) and who pays/operates it.
- **D-245-2 MFA policy: decided** (WP-3, under standing autonomy):
  capabilities, 14-day grace, and admin-verified recovery as above.
- **D-245-3 Retention periods:** per data class (identity docs, consent
  records, attendance/GPS, finance), legal-hold rules.
- **D-245-4 Hosted Auth evidence:** current hosted Auth config (flow,
  redirect allowlist, rate limits, session settings) exported/screenshot
  for WP-2/WP-7; PKCE switch steps in hosted dashboard coordinated with
  WP-2 merge/deploy timing.
- **D-245-5 Real-ID intake:** explicit yes/no after WP-3–WP-6 verified.
  Default remains OFF.

## Acceptance gates

- CSP has no unpkg / no third-party script/style origin (WP-1, tested).
- Env allowlist fails closed on unknown `VITE_*` (WP-1, negative tests).
- Reset-flow + PKCE tests pass before the PKCE part of WP-2 merges;
  no half-migrated auth (session-revocation part merged separately).
- Step-up negative tests: finance-sensitive capability denied at AAL1
  (WP-3 done, `test:mfa-245`; hosted enablement + server RPC guard remain
  as the WP-3 follow-ups above).
- Consent withdrawal + retention enforcement proven on clone with
  negative tests (legal hold blocks deletion).
- Quarantined document cannot be downloaded/shared before scan pass.
- Hosted Auth config evidenced by owner.
- Real-ID intake OFF until all above verified + D-245-5 yes.
