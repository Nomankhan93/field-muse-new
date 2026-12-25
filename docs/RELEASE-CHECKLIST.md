# Current release checklist — FieldLance 2.45.0

[Phase](PHASE-2.45.0.md) · [Upgrade](UPGRADE-2.45.0.md) · [Validation](VALIDATION-2.45.0.md) · [Exit checklist](RELEASE-2.45.0-EXIT.md)

Migration head 00800 (109 migrations). 2.45.0 code-side complete (WP-1..WP-8); hosted migrations 00760-00800, hosted Auth MFA/rate limits, PKCE coordination and job scheduling remain owner exit items (docs/RELEASE-2.45.0-EXIT.md). Real-ID intake, real GPS and real money stay OFF.

## Previous release H-r1

Current release controls are in [H-r1](RELEASE-2.43.1-H-r1.md).

Current phase: [2.43.1-H — Upgrade Rehearsal, Certification & Coordinated Activation](PHASE-2.43.1-H.md). Migration head remains 00700; H adds no migration.

- [ ] Use Node 24 and a clean reviewed G baseline; do not add or rewrite financial migration history.
- [ ] Run `npm ci` and `npm run certify:2431h`; require PASS certificate and `git diff --check`.
- [ ] Confirm FC-A01 through FC-A14 are all CLOSED.
- [ ] Run real PostgreSQL authorization plus D/E/F/G multi-session race suites.
- [ ] Run H transactional interruption/recovery and old/new client compatibility gates.
- [ ] Rehearse the coordinated migration chain on a sanitized populated non-production clone and review per-currency/legacy/closure exceptions.
- [ ] Review direct hosted history and approve the exact read-only migration plan. Stop on unexpected pending migrations.
- [ ] Verify signed single-snapshot database recovery and separate object-storage recovery against the same backup manifest.
- [ ] Keep exact certified web revision ready before database activation.
- [ ] Use the guarded activation command only with all fresh signed evidence, the exact confirmation token and `--execute`.
- [ ] Deploy matching web revision immediately after DB activation and run public + authenticated production smoke.
- [ ] Record migration head, Git revision, certificate, backup evidence, smoke result and rollback/operator decision.

> **A–H may be implemented as separate reviewable patches/commits, but C1/C2/D/E/F financial semantics must not be independently activated in production unless the resulting intermediate system satisfies the same conservation, ownership, release, and concurrency invariants.**

# Historical release checklist — FieldLance 2.43.1-G

Current phase: [2.43.1-G — Operational UX, Sweep & Integration Completion](PHASE-2.43.1-G.md). Validation: `docs/VALIDATION-2.43.1-G.md`. Forward migration 00700. Development candidate; Phase H certification and coordinated activation remain mandatory before production rollout.

- [ ] Start from validated F with local migration head 00690; only 00700 is pending for this increment.
- [ ] Apply 00700 only to a disposable/local database and verify the sweep preview before any mutation.
- [ ] Confirm FC-A01 through FC-A14 are all CLOSED with `npm run test:financial-contract-enforce-2431a`.
- [ ] Verify authoritative and legacy sweep eligibility is filtered before LIMIT; ineligible early rows cannot starve later releasable rows.
- [ ] Verify repeated/concurrent sweep attempts produce one release effect per record and use deterministic `SKIP LOCKED` selection.
- [ ] Verify Funding Workspace uses server-derived releasable amount, sweep eligibility, all-currency closure blockers and audited reopen/correction.
- [ ] Verify compensation, offer and amendment screens show finite payable-unit caps, maximum liability and authoritative funding state.
- [ ] Verify payable exceptions preserve worker evidence and expose actionable recovery guidance.
- [ ] Verify finance-restricted closure/sweep data remains hidden from operational-only roles.
- [ ] Verify the 639px mobile contract, 44/48px targets, live status/error states and keyboard-accessible dialogs.
- [ ] Regenerate/check database types; the G sweep preview RPC must be present with no unrelated generated-type drift.
- [ ] Run targeted D/E/F regressions, G source + DB tests, TypeScript check/build, metadata/release consistency and `git diff --check` under Node 24.
- [ ] Run `npm run test:sweep-concurrency-2431g` on real PostgreSQL before local G acceptance.
- [ ] Do not push hosted 00700 or claim production certification before Phase H coordinated activation.

# Historical release checklist — FieldLance 2.43.1-E

- [ ] Apply `20261013000650_paid_rpc_signature_unification.sql` after C1/C2.
- [ ] Confirm exactly one catalog function exists for each corrected public RPC name.
- [ ] Run `npm run types:generate` and confirm no duplicate RPC identifiers are emitted.
- [ ] Run `npm run test:paid-rpc-signatures-2431cr1` and `npm run test:paid-rpc-signatures-db-2431cr1`.
- [ ] Run C1/C2/B financial regressions, `npm run types:check`, `npm run check`, build and `git diff --check`.
- [ ] Keep hosted C activation deferred until D closes release/top-up/amendment safety.

# Historical release checklist — FieldLance 2.43.1-C
- [ ] Confirm package/lockfile are `2.43.1-C`, migration count is 93 and head is `20261013000640_paid_offer_reservation.sql`.
- [ ] Rehearse C1 + C2 together on a sanitized populated clone; do not intentionally operate production on C1 alone.
- [ ] Confirm daily/per-survey paid work has an explicit finite cap and fixed work is capped at one unit.
- [ ] Confirm paid publication without a RESERVED account or sufficient free reserve is blocked.
- [ ] Confirm the recruitment envelope owns maximum remaining recruitment exposure and capacity/compensation rollover releases only unallocated remainder.
- [ ] Confirm application, invitation and direct-shortlist paid offers all receive authoritative contract protection.
- [ ] Confirm current-envelope offer allocation transfers envelope protection rather than double-reserving.
- [ ] Confirm worker acceptance verifies the same offer/version/hold and does not create a second reservation.
- [ ] Confirm decline, withdrawal and expiry release only offered holds; active cancellation remains `terminal_protected` for E.
- [ ] Confirm cached paid clients fail safely and current UI sends cap/expiry/request identity.
- [ ] Confirm authenticated clients still cannot directly mutate reservation tables and amendment holds remain shadow-only.
- [ ] Run A/B/C static + DB gates and targeted funding/recruitment/security regressions.
- [ ] Regenerate catalog-derived Supabase types after local migration execution and require `types:check`.
- [ ] Run real PostgreSQL concurrent offer/accept-expiry/project-sync-vs-finance scenarios; verify retry instead of deadlock.
- [ ] Run `npm run check`, build, `git diff --check`, metadata and release consistency.
- [ ] Record inherited historical preflight failures separately; do not misreport them as C financial failures.
- [ ] Do not claim production-certified 2.43.1; D/E/F/G/H remain.

# Historical release checklist — FieldLance 2.43.1-B

- [x] Reservation/security/concurrency foundation added and B static/database gates established before C activation.
- [x] Recruitment envelopes/contract reservations/amendment holds initially defaulted shadow and direct authenticated mutation remained denied.
- [x] Payload-bound request and canonical project/currency lock primitives established.

# Historical release checklist — FieldLance 2.43.1-A

- [ ] Confirm this artifact is Phase A specification/characterization only and is **not** production-certified 2.43.1.
- [ ] Confirm migration inventory remains 89 with `20261013000600_data_integrity_reporting_security_fix.sql` as head.
- [ ] Confirm no migration, RLS, grant, RPC/runtime, route, capability, recruitment, payable or closure behavior change is present.
- [ ] `docs/FINANCIAL-CONTRACT-SPEC-2.43.1.md` freezes finite-liability, ownership, conservation, rounding, release, legacy, idempotency, concurrency and activation rules.
- [ ] Fixed, daily and per-survey compensation semantics are explicit; `target_surveys` is not a payment cap.
- [ ] Unknown legacy exposure is review-required rather than zero/free reserve.
- [ ] Phase B owns reservation security, idempotency and concurrency foundations; concurrency is not deferred to Phase F.
- [ ] C1/C2/D/E/F are treated as development boundaries, not automatically independent production-activation boundaries.
- [ ] `npm run test:financial-contract-2431a` passes and reports the living GAP/CLOSED matrix.
- [ ] `npm run test:financial-contract-enforce-2431a` is documented as the future strict gate and is not required to be green in Phase A.
- [ ] Funding assurance, finance/payables, project-lifecycle and 2.43.0 data-integrity regressions pass.
- [ ] `npm run check`, `npm run build`, `git diff --check`, `npm run metadata:generate` and `npm run release:consistency` pass.
- [ ] No Hosted Supabase push is performed for Phase A.

# Historical release checklist — FieldLance 2.43.0

- [ ] `npm ci` completed under Node 24.
- [ ] Local Supabase is running and `npx supabase migration up --local` applies pending 2.43.0/r1 migrations successfully.
- [ ] `npx supabase migration list` shows `20261013000600_data_integrity_reporting_security_fix.sql` as the local head before hosted deployment.
- [ ] `npm run test:data-integrity-2430` passes.
- [ ] `correction_required` responses retain/repair an actionable survey-review task.
- [ ] Task Center authority is unchanged.
- [ ] Case `__due` reporting follows scheduled structured follow-ups and uses the legacy case date only as fallback.
- [ ] Direct-assignment work remains recorded (not completed) at `collection_closed` and becomes completed at operational completion.
- [ ] Closed-project historical response/case reporting remains readable to already-authorized users.
- [ ] Attendance/payable generation, finance reconciliation and project-closure transition RPCs are unchanged.
- [ ] Targeted Task Center, analytics, cases, project-lifecycle, attendance/payables and dashboard regressions pass.
- [ ] `npm run types:check`, `npm run check`, `npm run build`, `git diff --check` and `npm run release:consistency` pass.
- [ ] Migration lint / linked migration verification passes.
- [ ] Final certification: `npm run preflight` passes.
- [ ] Migration inventory is 89 with `20261013000600_data_integrity_reporting_security_fix.sql` as head.
- [ ] `authenticated` retains no direct SELECT privilege on `beneficiary_case_followups`.
- [ ] `app_private.analytics_rows(...)` remains `SECURITY INVOKER`; the r1 case-due helper is authorization-gated.

# Historical release checklist — FieldLance 2.42.11

- [ ] `npm ci` completed in the normal development environment.
- [ ] `npm run test:ui-consistency-24211` passes.
- [ ] Field Worker, Organization and Staff dashboard regressions pass with existing data sources/navigation/capability gates.
- [ ] Missing/malformed finance display is unavailable rather than fabricated zero; valid zero remains zero.
- [ ] Reports, Geography, Organization application review, Volunteer Directory and Memberships use desktop tables plus mobile record cards without changing RPC/filter/pagination contracts.
- [ ] Touched forms preserve field names and RPC argument shapes.
- [ ] Organization-review and membership confirmations use captured context and focus-managed shared dialogs.
- [ ] ActionDialog focus/Escape/reason/busy semantics remain intact with 44px desktop / 48px mobile actions.
- [ ] New feature modules use FieldLance tokens, >=12px operational type and only 1023px/639px breakpoints.
- [ ] Browser/mobile acceptance passes at 360/390/430px without horizontal overflow.
- [ ] `npm run check`, `npm run build`, `git diff --check`, `npm run release:consistency` and final `npm run preflight` pass.
- [ ] No database migration, RLS, grant, RPC, route, capability or unrelated workflow change is present.

# Historical release checklist — FieldLance 2.42.10

- [ ] `npm ci` completed in the normal development environment.
- [ ] `npm run test:offline-mobile-24210` passes.
- [ ] Device recovery, corrective/offline network, mobile-browser, survey collection and attendance regressions pass.
- [ ] Surveys / Attendance / Device navigation verified on desktop and deployed mobile browser.
- [ ] Survey queue retry preserves the original request identity and rejected-copy recovery semantics.
- [ ] Attendance offline queue/download behavior remains unchanged.
- [ ] Financial actions, case operations and basemaps remain unavailable offline.
- [ ] No background GPS or Background Sync dependency is introduced.
- [ ] Device erase requires exact `ERASE`, reports unsynchronized inventory and states that server records remain unchanged.
- [ ] Desktop controls are at least 44px; mobile controls at least 48px; feature CSS uses only 1023px/639px breakpoints and 2.42 tokens.
- [ ] `npm run release:consistency`, `npm run types:check`, `npm run check`, `npm run build` and `git diff --check` pass.
- [ ] Final certification: `npm run preflight` passes.
- [ ] No database migration, RLS, grant, RPC, capability, route, offline-store format or service-worker policy change is present.

# Historical release checklist — FieldLance 2.42.9

- [ ] `npm ci` completed in the normal development environment.
- [ ] `npm run test:beneficiary-cases-2429` passes.
- [ ] Case, distribution, assistance, follow-up and case-ownership regressions pass.
- [ ] Field-map explicit visit-location regression passes.
- [ ] Project Workspace, UI Foundation, accessibility and mobile-production regressions pass.
- [ ] Cases / Distribution / Follow-ups desktop tables and mobile cards verified in browser.
- [ ] Delegated case views do not expose assistance approval, delivery-recording, finance or organization-admin operations.
- [ ] Repeating an uncertain case/request/plan/follow-up create with the exact same payload reuses the same client-generated identifier.
- [ ] Changing a create payload starts a new intent identifier; successful creation clears the retained intent.
- [ ] Approved request, operational plan and delivered-assistance ledger semantics remain distinct.
- [ ] Duplicate-support protected-source privacy and override rules remain unchanged.
- [ ] Closure remains disabled until server `closure_eligibility.can_close` is true.
- [ ] Desktop/mobile target sizes and narrow-screen queue presentation verified.
- [ ] `npm run release:consistency`, `npm run types:check`, `npm run check`, `npm run build` and `git diff --check` pass.
- [ ] Final certification: `npm run preflight` passes.
- [ ] No database migration, RLS, grant, RPC, capability, route or Project Workspace integration change is present.
