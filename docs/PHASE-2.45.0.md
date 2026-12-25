# Release 2.45.0 — Identity, Consent & Privileged Security

Status: **code-side complete, packaged as 2.45.0 (WP-8).** WP-1..WP-7
merged to main (WP-7 at `6542dbe`, production READY, Vercel Node 24.x);
WP-8 bumps version 2.44.0 → 2.45.0 with migration head unchanged at
00800 / 109 migrations. Baseline was main `3f8d9ca` (2.44.0, head
00740 / 103; FIN-01 follow-up 00750 since added). Remaining work is
hosted/owner only — see "Owner exit checklist" below and
`docs/RELEASE-2.45.0-EXIT.md`. PKCE (part of WP-2) is pending hosted
coordination and is not in this release.

**Gate that governs this release: real-ID intake stays OFF** until identity
hash/consent/retention/MFA/document-scanning controls are implemented and
verified, and the owner explicitly enables it. Nothing in this release may
turn on real identity-document intake, real GPS, or real money by itself.

## Gap audit at baseline (3f8d9ca)

| Scope item | State | Evidence |
|---|---|---|
| Beneficiary/worker identity lifecycle | Done in WP-6 (code-side) | Lifecycle states + reviewer verification + hash-only duplicate matching in migration 00790 / `src/lib/identityLifecycle.ts`; real-ID intake OFF, no raw CNIC stored. Was: worker documents UI only, no lifecycle states or duplicate matching |
| Consent capture/versioning | Done in WP-4 (code-side) | Per-subject append-only ledger migration 00770 + `src/lib/consentLedger.ts` / privacy panel; hosted apply pending (see WP-4). Was: | Project policy consent version/notice + immutable policy revisions (`supabase/migrations/20260926000100_governance_verification.sql`, `ProjectGovernance.tsx`); survey consent + attachment consent authority (`SurveyForm.tsx`, `CaptureFields.tsx`); no per-subject consent ledger, withdrawal, or consent-version pinning per record |
| Retention enforcement (FE-09) | Done in WP-4 (code-side) | Enforcement function + legal hold + deletion proof in migration 00770; hosted apply + scheduling pending (see WP-4). Was: | `retention_days` published per policy; UI states "deletion and exports are not automated" — no enforcement job, legal hold, or deletion proof |
| Document quarantine + scanning | Done in WP-5 (code-side, provider deferred) | Quarantine state + sha256 pinning + manual release in migration 00780; no scanning provider yet (D-245-1), real-ID intake OFF. Was: no quarantine state |
| MFA + step-up (by capability) | Done in WP-3 (code-side) | TOTP enrollment + AAL2 step-up in `src/lib/mfaStepUp.ts` / `MfaSecurityPanel.tsx`, audit+recovery migration 00760; hosted MFA enablement + server RPC guard still pending (see WP-3) |
| PKCE migration (SEC-02) | Absent | `src/lib/supabase/client.ts`: `flowType: "implicit"`, `detectSessionInUrl: true` |
| Session revocation (SEC-06) | Partial → **done in WP-2** | Was local-scope only; now `others`/`global` UI + `src/lib/sessionRevocation.ts`. Admin session kill still absent |
| Env allowlist (SEC-04) | Partial → **done in WP-1** | `scripts/check-env.mjs` was denylist-only (secret-shaped names/values); now allowlist |
| Bundle MapLibre + CSP (SEC-03) | Absent → **done in WP-1** | MapLibre 6.11.2 loaded from unpkg at runtime; CSP allowed unpkg script/style. Now bundled, CSP tightened |
| Abuse controls (SEC-05) | Done in WP-7 (code-side) | Client throttling/generic errors/honeypot in `src/lib/authAbuseControls.ts`; server miss-rate limit on the one anon RPC in migration 00800; hosted Auth rate limits/captcha remain owner steps (see WP-7). Was: no captcha/rate-limit code in repo |
| Node runtime alignment (TEST-05) | Done in WP-7 | One statement: Node 24.x (engines/lockfile/.nvmrc/.node-version/@types/node/Vercel); CI/certification exact pin 24.22.0 sits inside that range. Was: `engines: >=22.13.0`, CI/certification 24.22.0, Vercel 26.x |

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
- **WP-4 Consent ledger + retention enforcement (FE-09): done (code-side).**
  D-245-3 periods adopted under owner standing autonomy (2026-12-24):
  identity documents deleted 90 days after the verification decision unless
  legal hold; consent records retained life-of-consent + 1 year after
  withdrawal (active consent never auto-deleted); attendance/GPS raw
  coordinates 12 months then aggregate-only; finance per accounting law, no
  automated finance deletion. Migration
  `20261013000770_consent_ledger_retention.sql` (head 00770 / 106 migrations,
  pins updated) adds append-only `consent_ledger` (subject type/id, purpose,
  consent version pinned, granted/withdrawn events, capture channel, actor;
  RLS subject-own + org NGO-admin + platform-admin read, no update/delete,
  trigger-enforced), seeded `retention_policies`, `legal_holds`,
  `retention_deletion_proofs` (counts + ids hash, never content), and
  `app_private.retention_enforce` behind service-role-only
  `run_retention_enforcement` (dry-run default, batch-limited, idempotent)
  plus admin-only dry-run `retention_preview`. Schema mapping: identity
  documents are `volunteer_documents` kind='identity' (no separate identity
  table exists; real-ID intake stays OFF) — enforcement moves aged decided
  rows to the existing 'deleting' state and scrubs file_name/review_note;
  raw GPS is `assignment_session_locations` coordinates, nulled with a
  `coordinates_redacted_at` marker while session/quality/permission
  aggregates are preserved. `src/lib/consentLedger.ts` + Privacy & consent
  panel (own history, grant/withdraw; retention policy/dry-run/proof log
  gated to `managePlatformOperations`) degrade gracefully until 00770 is
  hosted. Survey-form capture into the ledger is deliberately not wired yet:
  survey submission runs through the offline queue, so ledger recording
  there needs its own idempotency design; the helper supports
  beneficiary/survey_form capture when that lands. Covered by
  `npm run test:consent-retention-245` (11 scenarios incl. RLS negatives,
  90-day/12-month boundaries, legal hold, idempotent re-run) in `npm test`.
  - **Hosted steps still required (owner/hosted, not code):**
    1. Apply migration 00770 to the hosted database (with any pending
       00730–00760 set). Until then the privacy panel shows a clear
       "not available yet" notice and records nothing.
    2. Verify a dry run first: platform admin opens Privacy & consent →
       retention dry-run preview (or service role calls
       `run_retention_enforcement(true, 500)`); confirm counts and the
       proof-log rows look right before any apply.
    3. Schedule the job (pg_cron or hosted scheduler) to call
       `run_retention_enforcement(false, 500)` as service role on a daily
       cadence; keep batch limit bounded and monitor proof rows.
    4. Storage cleanup: identity documents moved to state 'deleting' still
       hold bytes in bucket `poem-private-documents` under their retained
       `object_path`; delete those objects with a service-role storage job
       (reads are already blocked by state) and confirm object absence.
    5. Place/release legal holds only as platform admin via
       `legal_holds` (reason required); a global hold stops all classes.
- **WP-5 Document quarantine + scanning: done (code-side).** D-245-1
  decided under owner standing autonomy (2026-12-24): build the quarantine
  state first, defer the scanning provider choice, no AV integration and
  no paid service; real-ID intake stays OFF. Migration
  `20261013000780_document_quarantine.sql` (head 00780 / 107 migrations,
  pins updated) adds a distinct `state='quarantined'` to
  `volunteer_documents` — chosen over a side column because every existing
  consumer (`document_access` storage read, `document_download_path`,
  `review_document`, profile-approval evidence) already fails closed on
  `state<>'ready'` — plus `sha256_hash` pinning (required at
  `begin_document_upload`, computed client-side via WebCrypto;
  size/content-type already recorded), `scan_status`
  (pending/pass/fail/manual_release/legacy_unscanned), `scanned_at`,
  `scanner` (null until a provider exists), `hash_mismatch`, and release
  by/at/reason. `finish_document_upload` enters quarantine, never ready.
  Release requires a scan pass recorded by service-role-only
  `record_document_scan_result` (future scanner backend) OR
  `release_document_from_quarantine` by an authorized reviewer
  (`can_manage_volunteers`, never the owner) with an explicit reason;
  both paths audit to append-only `document_quarantine_events` and
  `audit_events`. A verified hash that disagrees with the pin flags
  `hash_mismatch` + scan fail and does not release; a flagged document
  can only be released with a matching verified hash. Quarantined/failed
  documents cannot be downloaded/shared (storage policy + signed-path RPC
  refuse) or reviewed as ready, and block profile approval. Existing
  ready documents are grandfathered `legacy_unscanned` and labelled as
  not scanned, never silently passed. WP-4 retention deletes aged
  identity documents from both quarantined and released states; owner
  removal works from quarantine. `src/lib/documentQuarantine.ts`
  (`REAL_ID_INTAKE_ENABLED=false` explicit guard; identity kind stays
  optional as-is) + Documents UI quarantine/scan labels, blocked-download
  messaging, reviewer manual-release form, download hash verification,
  and graceful fallback to the previous upload signature while 00780 is
  not hosted. Covered by `npm run test:quarantine-245` (11 scenarios
  incl. pre-release download/share/storage/review negatives, unauthorized
  and reason-less release refusal, hash mismatch, scan fail, legacy
  labelling, retention interplay) in `npm test`.
  - **Hosted steps still required (owner/hosted, not code):**
    1. Deploy this frontend first (it falls back gracefully), then apply
       migration 00780 to the hosted database (with any pending
       00730–00770 set). After apply, stale cached clients fail upload
       closed until refresh — intended.
    2. Verify storage policy: as a test volunteer upload a document,
       confirm state `quarantined`, download is refused in UI and via
       `document_download_path`, and the object is not readable from
       bucket `poem-private-documents`; manual-release it as a reviewer
       with a reason and confirm download then works and both audit logs
       show the release.
    3. Confirm pre-existing documents show "Legacy document — not
       scanned" and decide whether to backfill-scan them once a provider
       exists; do not relabel them as passed without a real scan.
    4. Future scanner webhook design sketch (provider choice still
       D-245-1-deferred): a backend worker (never the browser) lists
       `state='quarantined' and scan_status='pending'` rows, downloads
       bytes with the service role, verifies sha256 against the pin,
       submits to the chosen AV provider, and on the provider's signed
       webhook callback re-verifies the signature + document id + hash
       before calling `record_document_scan_result(id, pass|fail,
       '<provider>', computed_sha256)` with the service role. Failures
       stay quarantined; retries are idempotent because the RPC only
       acts on quarantined rows. No provider keys in the frontend, no
       public webhook without signature verification.
- **WP-6 Identity lifecycle: done (code-side).** Migration
  `20261013000790_identity_lifecycle.sql` (head 00790 / 108 migrations,
  pins updated) adds `identity_records` (one per subject; worker =
  `accounts.id`, beneficiary = `registry_persons.id` with org derived via
  its survey project) with states
  unverified/pending_review/verified/rejected/expired/revoked, verification
  method, verified_by/at, expires_at (default +2 years), document reference
  to a released `volunteer_documents` identity document (beneficiary
  document_id always null — no beneficiary document store), and a nullable
  `identifier_fingerprint`: a 64-hex salted hash computed only by a
  backend/test path with a server-side salt that is never stored or sent to
  the browser. **No raw CNIC/national ID is collected or stored, and the UI
  has no ID-number field.** A partial unique index allows at most one
  verified record per fingerprint; verifying a duplicate flags
  `duplicate_flag` and leaves the record pending. Transitions only via RPCs
  (`submit_identity_for_review`, `review_identity`, `revoke_identity`,
  `withdraw_identity_submission`, reviewer-only `check_identity_duplicate`
  returning existence/state only, reviewer-only `identity_review_queue`,
  service-role `expire_identity_records` sweep); direct DML is revoked and
  guard-trigger-blocked, reviewer capability is `can_manage_volunteers()`
  (manageVolunteers-equivalent), self-verify/self-revoke refused, reason
  required for reject/revoke, referenced documents must be released from
  quarantine (WP-5), every transition appends to append-only
  `identity_events` + `audit_events`. RLS: worker-own + reviewer/platform
  read, beneficiary reviewer-only, no NGO-admin read (no cross-org identity
  leakage); fingerprint and duplicate_flag are withheld from authenticated
  column SELECT (duplicate warning reaches reviewers via the queue RPC
  only). `src/lib/identityLifecycle.ts` + `IdentityPanel` in Documents
  (own status/submit/withdraw, reviewer queue verify/reject/revoke with
  reason + duplicate warning, intake-OFF notice preserved) degrade
  gracefully until 00790 is hosted. Covered by
  `npm run test:identity-245` (10 scenarios incl. invalid transitions,
  self-verify and unauthorized refusal, duplicate flag without subject/org
  leak, expiry sweep, append-only audit, RLS/column negatives, quarantined
  document cannot verify, beneficiary lifecycle) in `npm test`.
  - **Hosted steps still required (owner/hosted, not code):**
    1. Deploy this frontend first (it degrades gracefully), then apply
       migration 00790 to the hosted database (with any pending
       00730–00780 set).
    2. Schedule `expire_identity_records()` as service role (pg_cron or
       hosted scheduler, daily) so verified identities expire on time;
       until scheduled, expiry is enforced lazily in the UI
       (`isIdentityCurrent`) but state flips only on sweep.
    3. Verify on production with synthetic accounts: submit → reviewer
       verify/reject/revoke, confirm self-verify is refused, a quarantined
       identity document cannot be submitted, and the duplicate warning
       appears in the reviewer queue for a synthetic duplicate fingerprint
       seeded via backend SQL.
    4. Before any fingerprint is computed for real people (D-245-5 gate):
       provision the fingerprint salt/HMAC key in backend secret storage
       (never in the frontend, database, or repo), define key rotation
       (fingerprints must be recomputed or versioned), and record the
       lawful basis/consent purpose (`identity_verification` in the WP-4
       ledger) for duplicate matching.
  - **D-245-5 gate restated:** real-ID intake remains OFF
    (`REAL_ID_INTAKE_ENABLED=false`) after WP-6. WP-6 builds lifecycle
    machinery only; enabling intake still needs WP-3–WP-6 hosted
    verification plus the owner's explicit D-245-5 yes, in its own change.
- **WP-7 Abuse controls + Node alignment (SEC-05/TEST-05): done
  (code-side + Vercel setting).**
  - **Public-surface map (verified in repo):** the only unauthenticated
    forms are Auth (sign-in/sign-up/forgot/reset in
    `src/features/auth/Auth.tsx`) and certificate verification
    (`CertificateVerification`); the only anonymous RPC is
    `verify_field_worker_certificate(text)` (opt-in public projection,
    asserted sole anon SECURITY DEFINER by `test-security-advisor24110`).
    No other public form or anon RPC exists, so no other surface needed
    honeypot/rate-limit work.
  - **Client throttling** (`src/lib/authAbuseControls.ts`, wired into Auth
    and certificate verification): per scope+account (identifier stored
    only as a hash) in localStorage; first two failures free, then
    progressive delay 2s/5s/10s/20s/30s before the next attempt, then a
    bounded lockout from the 8th consecutive failure (5 minutes, doubling,
    capped at 30) with a clear wait message. Success clears the counter,
    stale failures decay after 30 minutes, storage failure degrades open —
    the legitimate path is never blocked. Sign-up/reset-email sends count
    toward send-spacing (the send is the abusable action). This is UX
    friction, not a security boundary; hosted limits below are authority.
  - **Non-enumerating errors:** raw provider messages are never shown for
    sign-in/sign-up/forgot/reset/certificate. Invalid credentials, unknown
    user, unconfirmed email, and already-registered all map to one generic
    message per scope; forgot-password always answers "If this email is
    registered, a reset link will arrive shortly." Existence-independent
    guidance (weak password, rate limit, network) stays specific.
  - **Honeypot + timing** on both public forms: hidden `company_website`
    field and a minimum human fill time are soft signals adding a 2-second
    friction delay only — never a refusal, so autofill cannot lock a
    legitimate user out.
  - **Server-side (migration `20261013000800_public_rpc_abuse_limits.sql`,
    head 00800 / 109 migrations, pins updated):** per-caller miss-rate
    limit on `verify_field_worker_certificate` — only `unavailable`
    outcomes count (unknown/unshared/malformed codes), 30 per fixed
    5-minute window per caller bucket (auth uid, else hashed forwarded IP;
    only the SHA-256 bucket hash is stored, pruned after a day), then the
    identical indistinguishable `unavailable` shape until the window
    rolls. Legitimate shared-certificate verifications never consume quota.
    No authenticated RPC (finance included) is touched.
  - **Node alignment — one statement: Node 24.x.** `package.json` engines
    `24.x` (verified already set), lockfile root engines corrected from
    stale `>=22.13.0` to `24.x`, `.nvmrc` `24` (already present),
    `.node-version` `24` (added), `@types/node` 22.19.19 → 24.19.5.
    **Exact pin vs range:** CI (`.github/workflows/release-validation.yml`,
    both jobs `node-version: '24.22.0'`) and certification
    (`scripts/certify-release2431h.mjs` requires exactly 24.22.0) keep
    their reproducibility pin, which sits inside the 24.x range — no
    workflow change is needed and none was made (Muse also cannot push
    workflow files: the GitHub App lacks Workflows permission; if the pin
    ever moves outside 24.x, the owner must edit those two `node-version`
    lines). **Vercel:** project Node setting was 26.x; changed to 24.x via
    the Vercel connector under standing deploy autonomy and read back as
    `nodeVersion: 24.x` — no owner step remains there. Local runtime here
    is v24.22.1 (inside 24.x, not the certification pin).
  - Covered by `npm run test:abuse-node-245` (backoff schedule/lockout/
    decay/reset-on-success, persistence privacy + degradation,
    non-enumeration mapping, honeypot/timing softness, Node statement
    consistency across engines/lockfile/version files/types/CI/cert pin,
    and DB scenarios: hits unthrottled, 30-miss limit, cross-caller
    isolation, hash-only buckets, pruning, privilege negatives) in
    `npm test`.
  - **Hosted steps still required (owner/hosted config, not code):**
    1. Apply migration 00800 to the hosted database (with any pending
       00730–00790 set). Until then certificate verification behaves as
       before (no miss limit); the frontend needs no change either way.
    2. Hosted Supabase dashboard → Authentication → Rate Limits: set/verify
       sign-in + sign-up ≤ 30 per 5 minutes per IP, token refresh ≤ 150
       per 5 minutes, token verifications ≤ 30 per 5 minutes, emails sent
       ≤ 30 per hour (mirrors the `[auth.rate_limit]` values already in
       `supabase/config.toml`), and Authentication → Email: minimum
       interval between reset/confirmation emails 60 seconds (local
       config's `max_frequency = "1s"` is a dev convenience — do not mirror
       that one hosted-side). Screenshot/export the values as D-245-4
       evidence; these hosted limits, not the client backoff, are what
       stops credential stuffing and reset-email flooding.
    3. Captcha: provider choice deferred (same posture as D-245-1 scanning
       provider). When chosen: create the provider site/secret keys,
       enable it in Authentication → Bot and Abuse Protection (hCaptcha or
       Turnstile), then a follow-up code change adds the widget + token to
       sign-in/sign-up/reset (CSP `frame-src`/`script-src` must be widened
       for the provider in that same change). Do not enable hosted captcha
       before that frontend change deploys, or every auth attempt fails.
    4. Verify on production with a test account: 3 wrong passwords show
       the progressive wait message, correct password still signs in after
       the wait; forgot-password for an unregistered email shows the same
       generic message as for a registered one; 31 bogus certificate codes
       from one network make even a valid shared code answer
       "unavailable" for the rest of the 5-minute window (only after
       step 1).
- **WP-8 Packaging: done.** Version 2.44.0 → 2.45.0 everywhere release
  machinery pins it (package.json/lock, release-evidence constant —
  certification report dir `.fieldlance-certification/2.45.0` — test
  version pins accepting 2.45.0 alongside historical ranges,
  current-release doc headings, `docs/UPGRADE-2.45.0.md`,
  `docs/VALIDATION-2.45.0.md`, `docs/RELEASE-2.45.0-EXIT.md`, metadata
  regenerated). Historical docs stay historical. Migration head stays
  00800 / 109; WP-8 adds no migration and no runtime behavior change.
  Certification script requires exactly Node 24.22.0 (CI pin inside the
  24.x range); where local Node differs it refuses rather than passing,
  and the workflow's explicit `--report-dir=.fieldlance-certification/2.43.1-I`
  plus push-to-main trigger/branch protection remain owner steps
  (GitHub App lacks Workflows permission; CI green not claimable, 403).

## Owner decisions needed

- **D-245-1 Document scanning: decided-defer-provider** (WP-5, under
  standing autonomy): quarantine state built first, provider choice and
  who pays/operates it deferred, intake OFF. Choosing a provider later
  only needs the webhook worker in the WP-5 hosted steps.
- **D-245-2 MFA policy: decided** (WP-3, under standing autonomy):
  capabilities, 14-day grace, and admin-verified recovery as above.
- **D-245-3 Retention periods: decided** (WP-4, under standing autonomy):
  identity docs 90 days post-decision, consent life + 1 year, GPS raw
  12 months, finance no automated deletion, legal hold blocks all.
- **D-245-4 Hosted Auth evidence:** current hosted Auth config (flow,
  redirect allowlist, rate limits, session settings) exported/screenshot
  for WP-2/WP-7; PKCE switch steps in hosted dashboard coordinated with
  WP-2 merge/deploy timing.
- **D-245-5 Real-ID intake:** explicit yes/no after WP-3–WP-6 verified.
  Default remains OFF.

## Acceptance gates

| Gate | State | Evidence / remaining |
|---|---|---|
| CSP has no unpkg / no third-party script/style origin (WP-1) | Verified code-side | Bundled MapLibre, tightened CSP, `test:security-245` in `npm test` |
| Env allowlist fails closed on unknown `VITE_*` (WP-1) | Verified code-side | Negative tests in `test:security-245`; exact-name Vercel aliases only under `VERCEL=1` |
| Session revocation scopes (WP-2, SEC-06) | Verified code-side | `test:session-245` incl. failure-throws negative; synthetic prod check in exit checklist |
| PKCE + reset-flow tests (WP-2, SEC-02) | **Pending hosted coordination** | Not half-migrated; `flowType` stays `"implicit"`. Owner steps in WP-2 / exit checklist §3; merges only with reset-flow tests |
| Step-up denied at AAL1 for finance-sensitive capabilities (WP-3) | Verified code-side; **hosted enablement pending** | `test:mfa-245`; hosted TOTP enable + migration 00760 apply + server RPC AAL2 guard follow-up remain |
| Consent withdrawal + retention enforcement, legal hold blocks deletion (WP-4) | Verified code-side; **hosted apply/scheduling pending** | `test:consent-retention-245` on clone; 00770 apply, dry-run, daily schedule, storage cleanup remain |
| Quarantined document cannot be downloaded/shared before scan pass/manual release (WP-5) | Verified code-side; **hosted apply pending** | `test:quarantine-245`; 00780 apply + storage-policy verification remain; scanning provider deferred (D-245-1) |
| Identity lifecycle reviewer-gated, never self-verified, duplicate flagged without cross-org leak, quarantined doc cannot verify (WP-6) | Verified code-side; **hosted apply/scheduling pending** | `test:identity-245`; 00790 apply + expiry sweep scheduling remain |
| Abuse controls + one Node 24.x statement (WP-7) | Verified code-side; **hosted limits pending** | `test:abuse-node-245`; 00800 apply, hosted Auth rate limits/captcha decision remain; Vercel Node set to 24.x |
| Packaging consistency at 2.45.0 (WP-8) | Verified code-side | `release:consistency`, full `npm test`, `check`, `types:check`, `build` on the packaging commit; certification exact-Node pin labelled in `docs/VALIDATION-2.45.0.md` |
| Hosted Auth config evidenced (D-245-4) | **Pending owner** | Export/screenshot per exit checklist §2 |
| Real-ID intake OFF until all above verified + D-245-5 yes | **OFF, decision pending** | `REAL_ID_INTAKE_ENABLED=false`; enabling needs its own change after hosted verification |

## Owner exit checklist

Standalone version: `docs/RELEASE-2.45.0-EXIT.md`. Summary:

1. **Hosted migrations:** confirm 00730/00740/00750 state (never 00740
   without 00750), back up + verify restore, apply 00760, 00770, 00780,
   00790, 00800 in order, verify contiguous history ending at 00800 and
   function hashes matching repo replay.
2. **Hosted Auth MFA:** enable TOTP enrollment/verification; verify
   enroll → AAL1 step-up prompt → AAL2 opens gated pages; auditor never
   prompted; recovery flow end-to-end.
3. **Hosted Auth rate limits:** sign-in/sign-up ≤30/5min/IP, refresh
   ≤150/5min, verifications ≤30/5min, emails ≤30/hour, email interval
   60s; export as D-245-4 evidence. Captcha deferred — never enable
   hosted-side before the frontend widget change.
4. **PKCE coordination:** redirect allowlist + template format
   confirmed, switch window agreed, one-step code deploy, synthetic
   reset/sign-in/sign-out verification immediately after.
5. **Job scheduling:** retention enforcement (dry-run first, then daily
   `run_retention_enforcement(false, 500)` service-role), identity
   expiry sweep daily, storage cleanup of 'deleting' identity-document
   objects in `poem-private-documents`; monitor deletion proofs.
6. **Synthetic production verification:** MFA, consent grant/withdraw,
   quarantine upload/refused-download/manual-release, identity
   submit/verify/reject/revoke + self-verify refusal + duplicate
   warning, abuse backoff/generic errors/certificate miss limit,
   session-revocation scopes (exit checklist §5).
7. **D-245-5 real-ID intake:** explicit owner yes/no after 1–6; default
   OFF. Fingerprint salt provisioning/rotation and lawful-basis record
   precede any real fingerprint.
8. **CI:** workflow report-dir → `.fieldlance-certification/2.45.0`,
   push-to-main trigger, branch protection (owner-only; Workflows
   permission).
