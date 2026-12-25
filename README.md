# Current release: FieldLance 2.45.0

[Phase](docs/PHASE-2.45.0.md) · [Upgrade](docs/UPGRADE-2.45.0.md) · [Validation](docs/VALIDATION-2.45.0.md) · [Exit checklist](docs/RELEASE-2.45.0-EXIT.md)

Migration head 00800 (109 migrations). 2.45.0 code-side complete (WP-1..WP-8); hosted migrations 00760-00800, hosted Auth MFA/rate limits, PKCE coordination and job scheduling remain owner exit items (docs/RELEASE-2.45.0-EXIT.md). Real-ID intake, real GPS and real money stay OFF.

## Previous release H-r1

Current release controls are in [H-r1](docs/RELEASE-2.43.1-H-r1.md).

Current phase: [2.43.1-H — Upgrade Rehearsal, Certification & Coordinated Activation](docs/PHASE-2.43.1-H.md). Validation: `docs/VALIDATION-2.43.1-H.md`. Migration head remains 00700; H adds no migration. Production status stays NOT CERTIFIED / NOT ACTIVATED until the runtime, clone, hosted dry-run, backup/recovery and production-smoke gates pass.

H packages the final release-certification controls for the assembled A–G financial-integrity work: Node 24 full preflight, strict FC-A01–A14 enforcement, real PostgreSQL authorization and D/E/F/G races, transactional interruption/recovery rehearsal, sanitized populated-clone migration rehearsal, old/new client compatibility, hosted dry-run, restricted backup evidence, fail-closed activation and production smoke. The patch installer never changes a database.

# Historical release: FieldLance 2.43.1-G

Operational UX, Sweep & Integration Completion. G completed eligibility-first bounded sweep, server-derived funding/release states, finite-liability UX, actionable closure/payable recovery and final generated sweep-preview types. See `docs/PHASE-2.43.1-G.md`.

# Historical release: FieldLance 2.43.1-E

Payable Realization, Cancellation & Settlement. E atomically converts protected contract funding into realized payable exposure, preserves earned rights through cancellation/reversal, retains terminal protection until evidence review, and supports conservative late-evidence reopening/restoration at contract level. See `docs/PHASE-2.43.1-E.md`.

# Historical release: FieldLance 2.43.1-C

Paid Publication Envelope & Paid Offer Reservation. C1 adds finite paid-liability caps, funding-required marketplace states, authoritative recruitment envelopes, capacity/rollover protection and actionable funding UI. C2 protects every formal paid offer with an authoritative contract reservation, payload-bound retry identity, live-hold acceptance verification and conservative decline/withdrawal/expiry/cancellation handling. See `docs/PHASE-2.43.1-C.md`.

# Historical release: FieldLance 2.43.1-B

Reservation Foundation, Security & Concurrency Protocol. This development increment added shadow-only recruitment envelopes, per-contract reservations, amendment holds, append-only reservation events, payload-bound mutation identities, conservative legacy classification, RLS/grants and canonical financial locking. See `docs/PHASE-2.43.1-B.md`.

# Previous release: FieldLance 2.43.0

**2.43.0-r1 correction:** operational case due-date reporting uses an authorization-gated private helper without granting raw follow-up-table access, and the integrity fixture follows canonical accepted-assignment, versioned survey-review, and versioned follow-up-cancellation RPC paths.

Data Integrity & Reporting Consistency. Survey responses in `correction_required` remain actionable in Task Center; operational case due reporting follows canonical scheduled case follow-ups before the legacy case-level fallback; and direct-assignment work history respects staged project closure so collection closure is not misreported as operational completion. See docs/PHASE-2.43.0.md, docs/UPGRADE-2.43.0.md and docs/VALIDATION-2.43.0.md.

# Previous release: FieldLance 2.42.11

Dashboards + Dialogs / Tables / Forms Consistency. Field Worker, Organization and Staff dashboards now use the shared 2.42 metric/status/alert system with scoped responsive styling; Reports, Geography, Organization application review, Volunteer Directory and Memberships use shared desktop/mobile records and touched-form primitives; selected confirmations capture their action context; and ActionDialog presentation is aligned to current tokens and target sizes. Backend workflows, routes, capabilities, RLS, RPCs and migrations remain unchanged. See docs/PHASE-2.42.11.md, docs/UPGRADE-2.42.11.md and docs/VALIDATION-2.42.11.md.

# Previous release: FieldLance 2.42.10

Offline / Mobile Field Workspace UX. Field work now separates Surveys, Attendance and Device operations, presents downloaded survey projects in desktop/mobile 2.42 patterns, centralizes encrypted device inventory/cleanup, and replaces Offline Field browser confirmations with accessible shared dialogs including typed ERASE. Survey/attendance stores, request identity, recovery rules, service worker, routes, capabilities, RPCs, RLS and migrations remain unchanged. See docs/PHASE-2.42.10.md, docs/UPGRADE-2.42.10.md and docs/VALIDATION-2.42.10.md.

# Previous release: FieldLance 2.42.9

Beneficiary Cases UX. Manager case operations now separate Cases, Distribution and Follow-ups into focused desktop/mobile queues while preserving ownership, assessed needs, assistance requests, duplicate-support review, delivered-assistance ledger, follow-up outcomes and server-authoritative closure. Delegated Field Worker / Area Focal views use the same 2.42 presentation without widening case, assistance or finance access. Case/request/plan/follow-up creation now reuses one caller-generated identifier for an exact uncertain retry; no schema, migration, RLS, RPC, route or capability change is included. See docs/PHASE-2.42.9.md, docs/UPGRADE-2.42.9.md and docs/VALIDATION-2.42.9.md.

# Previous release: FieldLance 2.42.8

Payables & Project Finance UX. Workforce Payables now use assignment-first desktop/mobile master-detail presentation while preserving amendments, claims, receipts, immutable journal accounting and safe retry identity. Project Funding now presents actual funding position, assurance, reserve/release operations, reconciliation, closure, verified intake and latest history with context-safe loading and confirmation-bound financial requests. No schema, migration, RLS, finance RPC, calculation, capability or Project Workspace integration change is included. See docs/PHASE-2.42.8.md, docs/UPGRADE-2.42.8.md and docs/VALIDATION-2.42.8.md.

# Previous release: FieldLance 2.42.7

Project Team / Team & Access UX. Project staff responsibilities use a modern roster, role/scope context, summary metrics, authorized assignment/revocation flows, read-only operational context and secondary staffing-policy/compensation sections using the shared 2.42 design system.

# Previous release: FieldLance 2.42.6

Field Operations Map UX. Permission-scoped field evidence now uses an operational map + selected-evidence review workspace, clearer server-backed filters/full-result summaries, synchronized map/list/detail selection, mobile filter/detail BottomSheets and scoped 2.42 Map presentation. Map authorization, explicit-only location evidence, `source_openable`, keyset pagination, MapLibre/OpenFreeMap and all database contracts remain unchanged. See docs/PHASE-2.42.6.md, docs/UPGRADE-2.42.6.md and docs/VALIDATION-2.42.6.md.

# Previous release: FieldLance 2.42.5

Attendance + Timesheets UX. Field Worker Attendance now prioritizes field readiness, the current assignment/status and one explicit check-in/check-out action; My Timesheets separates historical workday summary/filtering from live attendance; and authorized project review uses a focused evidence/review drawer. Existing attendance RPCs, exact deep links, encrypted offline queue/download behavior, payables, routes, capabilities and database migrations remain unchanged. See docs/PHASE-2.42.5.md, docs/UPGRADE-2.42.5.md and docs/VALIDATION-2.42.5.md.

# Previous release: FieldLance 2.42.4

Recruitment & Marketplace UX + Local UI Debt Retirement. Field Worker opportunities use clearer operational cards and mobile filters; organization recruitment uses focused application master/detail review with readable application-time snapshots; formal offer and assignment presentation keeps lifecycle boundaries explicit; and Direct Invitations remain recruitment interest rather than assignment activation.

# Previous release: FieldLance 2.42.3

Survey Collection & Response Review UX. Survey collection now presents one focused existing section at a time on desktop with a compact progress navigator and operational status context; capture fields use readable evidence/GPS/member layouts; response review uses a focused list/detail workspace with structured answers and preserved audit detail; and the review queue is a clearer inbox. Survey save/retry semantics, answer serialization, consent/representative rules, review RPCs, routes, authorization and database migrations remain unchanged. See docs/PHASE-2.42.3.md, docs/UPGRADE-2.42.3.md and docs/VALIDATION-2.42.3.md.

# Previous release: FieldLance 2.42.2

Survey Template Builder Redesign. The builder now separates drafts, the starter library, authoring, preview, published versions and moderation into a focused workspace with desktop Questions / Canvas / Settings regions and mobile sheet/drawer presentation. Survey routes, permissions, question types, versioning, publish/moderation callbacks, RPC behavior and database migrations remain unchanged. See docs/PHASE-2.42.2.md, docs/UPGRADE-2.42.2.md and docs/VALIDATION-2.42.2.md.

## Previous release: FieldLance 2.42.1

Project Workspace Navigation & Header. The 2.42.0 foundation provides a compact project identity header, grouped desktop project navigation, a mobile Project Section bottom sheet, conservative display-only lifecycle context, and corrected heading ownership.

## Previous release: FieldLance 2.42.0

Design System & Workspace Shell Foundation. FieldLance has a reusable Operational SaaS token/component layer, consistent desktop/mobile workspace shells, cleaned navigation grouping and the initial grouped Project Workspace navigation foundation.

## Historical release: FieldLance 2.41.20

Accessibility & UX Consistency. Shared modal focus/keyboard handling, SPA content focus, crash-recovery focus, assertive blocking errors, coarse-pointer touch targets, reduced-motion, high-contrast/forced-colors and RTL fallbacks are hardened without changing permissions, workflows or database behavior. See docs/PHASE-2.41.20.md, docs/UPGRADE-2.41.20.md and docs/VALIDATION-2.41.20.md.

## Historical release: FieldLance 2.41.19

Error Handling & Production Observability. FieldLance contains uncaught React/window failures, bounded in-memory diagnostics with sensitive-data redaction, safe RPC/Supabase transport diagnostics and production context for auth/session, workspace refresh, offline sync, map renderer, notification target and service-worker failures. No database migration or remote telemetry dependency is added. See docs/PHASE-2.41.19.md.

## Historical release: FieldLance 2.41.18

Performance, Bundle & Query Efficiency. The production shell uses manifest-selected offline precaching, lazy role dashboard boundaries, demand-driven organization/member directories, a 30-second foreground refresh window and right-sized runtime branding. See docs/PHASE-2.41.18.md.

# Historical release: FieldLance 2.41.16

Production Web Security & Domain Launch. Vercel now uses modern filesystem-first SPA rewrites plus CSP/HSTS/frame/MIME/referrer/permissions/no-index headers and explicit shell/asset cache policy. Auth confirmation, reset and certificate links can use one canonical HTTPS `VITE_PUBLIC_APP_ORIGIN` while local/preview origins remain compatible when it is unset. Hosted Supabase Site URL/redirect/password/SMTP settings remain separate deployment controls. No database migration is added. See docs/PHASE-2.41.16.md, docs/UPGRADE-2.41.16.md, docs/VALIDATION-2.41.16.md and docs/PRODUCTION-WEB-2.41.16.md.

# Historical release: FieldLance 2.41.15

Project Lifecycle E2E Integrity. Project Manager assignment-finalization authority now matches the existing project recruitment/management contract: project managers can complete or cancel formal assignments they are already authorized to recruit and manage. Completion/cancellation still revoke forward survey collection, preserve immutable history and emit entity-routable worker notifications. A cross-layer lifecycle regression covers publish → marketplace → apply → review → offer → accept → collection → attendance/response review → payable generation → assignment finalization. One forward migration is included. See docs/PHASE-2.41.15.md, docs/UPGRADE-2.41.15.md, docs/VALIDATION-2.41.15.md and docs/PROJECT-LIFECYCLE-2.41.15.md.

# Historical release: FieldLance 2.41.14

Navigation & Capability Contract. FieldLance Staff, Organization, Field Worker and project-scoped navigation now derive from one typed frontend capability contract instead of repeated role arrays and inline navigation lists. Existing role boundaries are preserved; PostgreSQL RLS and guarded RPCs remain authoritative. No database migration is added. See docs/PHASE-2.41.14.md, docs/UPGRADE-2.41.14.md, docs/VALIDATION-2.41.14.md and docs/NAVIGATION-CAPABILITY-2.41.14.md.

# Historical release: FieldLance 2.41.13

Workspace Bootstrap & Refresh Efficiency. Browser focus/tab-return now revalidates account/workspace/project access and notification/activity freshness without replaying the full workspace data load. Geography reference and account-directory data are demand-loaded, audit bootstrap uses a four-row preview, duplicate own-profile fetch is removed, and narrow notification/profile refresh callbacks avoid unnecessary global reloads. No database migration is added. See docs/PHASE-2.41.13.md, docs/UPGRADE-2.41.13.md, docs/VALIDATION-2.41.13.md and docs/WORKSPACE-REFRESH-2.41.13.md.

# Historical release: FieldLance 2.41.12

Auth Recovery & Session Boundary Hardening. The `/reset` pathname no longer authorizes password mutation by itself: the new-password form requires a Supabase `PASSWORD_RECOVERY` event for the same user, recovery identity is tab-scoped and cleared after use, redirect failures become actionable reset-request states, auth initialization is race-safe, and local Auth secure-password reauthentication is enabled. No database migration is added. See docs/PHASE-2.41.12.md, docs/UPGRADE-2.41.12.md, docs/VALIDATION-2.41.12.md and docs/AUTH-SESSION-2.41.12.md.

# Historical release: FieldLance 2.41.11

Canonical Routing & Production Domain Readiness. Auth email callbacks now resolve safely into the signed-in workspace, invalid nested URLs fail closed to the existing 404 surface, public certificate verification uses `/verify/:code` with legacy query-link compatibility, and Vercel serves filesystem assets before SPA deep-link fallback. Existing `/project/:id/*` project-tool URLs remain compatible; this release does not force a risky bookmark migration. See docs/PHASE-2.41.11.md, docs/UPGRADE-2.41.11.md, docs/VALIDATION-2.41.11.md and docs/DOMAIN-ROUTING-2.41.11.md.

# Historical release: FieldLance 2.41.10

Security Advisor RPC Surface Hardening. Unnecessary owner-context execution is removed from retired draft-review compatibility RPCs and the self-only collection eligibility wrapper; the stale profile-share candidate RPC is removed from browser execution; the intentional public certificate verifier is explicitly allowlisted. High-impact finance/funding/admin RPCs retain their guarded `SECURITY DEFINER` boundary. See docs/PHASE-2.41.10.md, docs/UPGRADE-2.41.10.md, docs/VALIDATION-2.41.10.md and docs/SECURITY-ADVISOR-2.41.10.md.

# Historical release: FieldLance 2.41.9

Mobile Field UX Stabilization. Recruitment lifecycle, task-first mobile pages, compact filters/sync and sectioned survey collection preserve current branding and authorization. See docs/PHASE-2.41.9.md, docs/UPGRADE-2.41.9.md and docs/VALIDATION-2.41.9.md.

# Historical release: FieldLance 2.41.8

Recruitment & Role Dashboard Workflow Stabilization. This frontend patch covers audit F01–F10 and Attendance mobile layout. See docs/PHASE-2.41.8.md, docs/UPGRADE-2.41.8.md and docs/VALIDATION-2.41.8.md.

# Historical release: FieldLance 2.41.7

Production Capability & Offline Harness Stabilization. Production wallet enrollment and simulated provider operations are server-gated and disabled by default; historical wallet records and manual settlement remain available. Chromium offline tests now distinguish native connectivity from the application offline override and verify transport recovery. See docs/PHASE-2.41.7.md, docs/UPGRADE-2.41.7.md, docs/VALIDATION-2.41.7.md and docs/IMPLEMENTATION-2.41.7.md.

# Historical release: FieldLance 2.41.6

Transaction & Workflow Reliability. Funding retries retain one operation identity, unsaved authoring is protected during navigation, and recruitment deep links resolve independently of paginated lists. See docs/PHASE-2.41.6.md, docs/UPGRADE-2.41.6.md, docs/VALIDATION-2.41.6.md and docs/IMPLEMENTATION-2.41.6.md.

# Historical release: FieldLance 2.41.5

Recruitment & Authorization Hardening. Collection requires an accepted active work assignment; legacy activation paths and unnecessary database grants are closed. Overall release remains on hold for the remaining audit P1s. See docs/PHASE-2.41.5.md, docs/UPGRADE-2.41.5.md, docs/VALIDATION-2.41.5.md and docs/IMPLEMENTATION-2.41.5.md.

# Historical release: FieldLance 2.41.3

Notification Routing & Action Context. Actionable notifications now carry explicit event/source/action context for current operational workflows, resolve to canonical entity routes, re-check current source/workspace authorization before navigation, and preserve a controlled fallback for historical notifications. Task Center supports exact task deep links. See docs/PHASE-2.41.3.md, docs/UPGRADE-2.41.3.md and docs/VALIDATION-2.41.3.md.

# Current release: FieldLance 2.41.2

Offline Browser Validation & Release Stabilization. Browser validation now verifies native connectivity and uncached network reachability, encrypted offline capture, completed synchronization and a valid expired download. Includes actionable failure diagnostics and the date-only corrective regression fix. Existing map evidence and attendance behavior are preserved. See docs/PHASE-2.41.2.md, docs/UPGRADE-2.41.2.md and docs/VALIDATION-2.41.2.md.

# Current release: FieldLance 2.40.1

Field Evidence, Attendance & Release Stabilization. Versioned case-visit capture preserves revisions and authorized exact retries; delegated detail includes location evidence. Attendance policy refresh and encrypted device writes are stabilized. Invalid boundary geometry fails closed to unknown quality. See docs/PHASE-2.40.1.md, docs/UPGRADE-2.40.1.md and docs/VALIDATION-2.40.1.md. Existing permission boundaries remain in force.

# Current release: FieldLance 2.40.0

Field Operations Map & Geographic Quality. Project teams now have a permission-scoped Map workspace and Field Workers have `/app/field/map` for their own explicit field evidence. MapLibre/OpenFreeMap renders existing survey GPS, attendance check-in/check-out and explicitly captured case-visit locations. Optional audited GeoJSON geography boundaries enable review-only inside/outside classification; missing boundaries return `unable_to_determine`. No continuous/background tracking is introduced. See `docs/PHASE-2.40.0.md`, `docs/UPGRADE-2.40.0.md` and `docs/VALIDATION-2.40.0.md`.

# Current release: FieldLance 2.39.0

Case Ownership & Delegated Field Operations. Existing beneficiary cases can now be explicitly delegated to an eligible Field Worker or geography-authorized Area Focal Person with immutable ownership history. Delegated users receive bounded My Cases / My Follow-ups access and existing follow-up Task Center responsibility without gaining finance, assistance-approval or broad Organization permissions. See docs/PHASE-2.39.0.md, docs/UPGRADE-2.39.0.md and docs/VALIDATION-2.39.0.md.

## Previous release

# Current release: FieldLance 2.38.1

Automatic Project Marketplace Publishing. Every published active project receives a canonical all-Field-Workers marketplace listing automatically; permanent Organization profile sharing and Organization-first worker search are not prerequisites. Field Workers discover a project, apply with an application-scoped profile snapshot, the Organization reviews/selects, sends a formal offer, and the worker accepts before assignment activation. See docs/PHASE-2.38.1.md, docs/UPGRADE-2.38.1.md and docs/VALIDATION-2.38.1.md.

## Previous release

# Current release: FieldLance 2.38.0

Assignment Attendance, Work Sessions, Timesheets, Explicit Location Evidence & Daily-Payable Integration. Field Workers explicitly check in/out against active assignments; Organization Admins and active Project Managers review attendance; location evidence is explicit and session-bound rather than continuous. Approved daily-rate attendance creates/reuses the existing payable day unit while finance approval/payment remains separate. See docs/PHASE-2.38.0.md, docs/UPGRADE-2.38.0.md and docs/VALIDATION-2.38.0.md.

## Previous release

# Current release: FieldLance 2.37.0

Workforce Scheduling, Availability, Capacity & Assignment Safety. Field Workers can configure private weekly availability, unavailable dates and parallel-project limits; recruiters receive privacy-safe conflict/capacity summaries before formal offers, and hard conflicts are enforced server-side. See docs/PHASE-2.37.0.md, docs/UPGRADE-2.37.0.md and docs/VALIDATION-2.37.0.md.

## Previous release

# Current release: FieldLance 2.36.1

Partner Self-Publishing & Platform Moderation. Active Partner Organization Admins now publish their own survey templates and projects directly without a FieldLance pre-approval queue. FieldLance survey-management staff retain audited post-publication Block / Remove from operation / Restore authority; restrictions pause forward recruitment, assignment and collection while preserving history. See docs/PHASE-2.36.1.md, docs/UPGRADE-2.36.1.md and docs/VALIDATION-2.36.1.md.

## Previous release

# Current release: FieldLance 2.36.0

URL Routing, Deep Links, Workspace Navigation & Mobile Field Worker IA. Canonical browser paths now restore authorized workspace/page/project context, browser history is draft-safe, project tabs and case/recruitment records support deep links, and the Field Worker mobile workspace has Home / Work / Field / Earnings / Profile primary navigation. No database migration is added. See docs/PHASE-2.36.0.md, docs/UPGRADE-2.36.0.md and docs/VALIDATION-2.36.0.md.

## Previous release

# Current release: FieldLance 2.31.0

Operational Analytics, Dashboard Accuracy & Reporting. Permission-scoped exact totals, paginated drill-downs, UTC filters, monthly current-state trends and audited CSV exports. See docs/PHASE-2.31.0.md and docs/UPGRADE-2.31.0.md.

## Previous release

# Current release: FieldLance 2.30.1

Project Workspace Stabilization: guarded document deletion, draft-safe project navigation,
correct pending application counts, effective lazy feature boundaries, and updated permission regression tests.

Apply the forward migration after 2.30.0; no reset is required.
See docs/PHASE-2.30.1.md, docs/UPGRADE-2.30.1.md and docs/VALIDATION-2.30.1.md.

## Previous release

# Current release: FieldLance 2.30.0

## Project Workspace Completion & UX Consolidation

FieldLance 2.30.0 turns the project workspace into a real project command center. Overview, Team, Recruitment, Field Work, Responses, Cases, Finance, Governance, Documents and Activity now have distinct project-scoped responsibilities. Finance and Governance remain locked to the current project context, Organization/authorized Staff users can open the full workspace from a project detail, and Project Manager/Area Focal visibility remains aligned with backend authority.

This release adds one forward migration: `20261012000100_project_workspace_completion.sql`. It introduces a private project-document registry/storage bucket and a guarded project activity-feed RPC; existing survey evidence, organization compliance files, finance ledgers and audit history remain authoritative. Destructive project actions use an in-app reason dialog instead of browser prompts, and new project UI uses production-readable typography and responsive tabs.

See docs/PHASE-2.30.0.md, docs/UPGRADE-2.30.0.md and docs/VALIDATION-2.30.0.md.

## Field Worker Reputation & Certificates

See docs/PHASE-2.29.0.md and docs/UPGRADE-2.29.0.md for this release.

## Organization Settings, Team & Compliance

See docs/PHASE-2.28.0.md and docs/UPGRADE-2.28.0.md for this release.

## 2.27 Project Workspace & Recruitment UX Consolidation

Desktop sidebar uses 280px expanded and 76px compact layouts with an optional persistent preference. Mobile uses the existing full-label drawer. Workspace-specific collapsible groups keep tasks/updates near Home and move optional impact modules into their own group. Navigation renders only the authorized page set from 2.25.1. Its active group expands on navigation, compact icons retain accessible names and native titles, and navigation scrolls separately from identity/sign-out controls.

Public navigation, onboarding and verification terminology now uses Organization and Field Worker. Unavailable Email/Push preference controls are hidden while stored preferences are preserved. Wallet Sandbox is excluded from the production frontend import/render path; existing backend finance permissions and mock-provider services are unchanged. Audit actors prefer authorized account names and expose UUIDs only in technical details.

This release consolidates project delivery and recruitment into one project-scoped workspace. See `docs/PHASE-2.27.md`, `docs/UPGRADE-2.27.md` and `docs/VALIDATION-2.27.md`.

## Previous release notes retained

Identity, Onboarding & Workspace Routing Stabilization. See [release notes](docs/PHASE-2.25.1.md), [upgrade](docs/UPGRADE-2.25.1.md), and [validation](docs/VALIDATION-2.25.1.md).

- One universal login; Worker / Organization choices at signup only.
- Persistent account onboarding intent, optional worker profile, server-derived workspace eligibility.
- Dedicated organization onboarding and preserved project-scoped staff access.
- Existing worker profiles retain explicitly labelled legacy compatibility access; no records are deleted.
- **One additive database migration:** `20261009000900_identity_workspace_stabilization.sql`. Apply it before the new frontend.
- 2.26 adds atomic paid-opportunity funding coverage, commitment expiry/release, and explicit project finance closure states.

## Previous 2.25.0 release (historical)

Earnings, Wallet & Withdrawal UX. See [release notes](docs/PHASE-2.25.0.md), [WSL upgrade](docs/UPGRADE-2.25.0.md) and [validation](docs/VALIDATION-2.25.0.md).

FieldLance 2.25.0 turns the existing payable/e-wallet core into a coherent finance journey for Field Workers, Organizations and FieldLance Finance without creating a second ledger or pretending that live JazzCash/Easypaisa APIs are connected.

## 2.25.0 release rules

- **No database migration.** Local and remote migration head remains `20261009000800_notifications_communication_center.sql`.
- Field Worker **Earnings** summarizes approved, available, reserved-withdrawal and paid amounts from existing server-calculated sources.
- Detailed work claims/disputes remain in the existing payable ledger; Field Workers still cannot approve/pay their own work.
- **Wallet & withdrawals** continues to use verified JazzCash/Easypaisa wallet records, secure transaction PIN controls and reserved payable allocations.
- Organization finance continues to approve eligible Field Worker payable units through the existing guarded payable RPCs.
- FieldLance **Payout operations** continues to use existing guarded withdrawal/reconciliation RPCs; balances are never manually edited.
- JazzCash/Easypaisa remain **manual/mock development modes** until official live-provider credentials and integration work are explicitly approved.
- Existing finance journals, payable units, withdrawal allocations and reconciliation bridges remain authoritative.

## Current product boundaries

- PostgreSQL RLS, guarded RPCs and Storage policies remain the authorization boundary; finance dashboards/navigation are presentation only.
- Historical internal `volunteer`, `ngo` and `poem_*` identifiers remain compatible while public UX uses Field Worker / Organization / FieldLance Staff.
- No second payable ledger, wallet balance table, editable balance source, bank/IBAN integration or fake provider API is added.

## Historical foundation notes

# FieldLance Phase 2.3

Standalone React + TypeScript + Vite frontend with Supabase Auth and PostgreSQL. Designed for local WSL development with a local Supabase Docker stack. Independent of the earlier Sites-backed source snapshot.

**Start here:** [WSL setup](docs/SETUP-WSL.md).

**Existing Phase 2.2 users:** follow [safe upgrade instructions](docs/UPGRADE-2.3.md). Keep your existing project folder and database.

**Phase 2.3:** [Needs Assessment & Assistance Follow-up](docs/PHASE-2.3.md).

**Inherited Phase 2.2:** [Registry Review & Assistance Ledger](docs/PHASE-2.2.md).

**Inherited Phase 2.1:** [Survey & Registry Pilot](docs/PHASE-2.1.md).

**Inherited Phase 1.4:** [Verified experience, NGO opportunities and invitations](docs/PHASE-1.4.md).

**Inherited Phase 1.3:** [Phase 1.3 scope, permissions and checklist](docs/PHASE-1.3.md). Search/filter volunteers in 50-record pages, manage NGO operating areas/programs, maintain private shortlists and assign separate staff roles.

## Included

- Email/password signup, confirmation, login, logout and password recovery.
- Safe signup defaults: new accounts are volunteers; client metadata cannot grant admin access.
- FieldLance Super Admin / FieldLance Admin, NGO Admin memberships and volunteer workspaces.
- CV-style profile drafts, submissions, review feedback and L0/L1 verification display.
- Editing invalidates previous approval; optimistic version checks reject stale saves/reviews.
- Partner NGO self-onboarding, private registration evidence, FieldLance approval, operational status and assignment of registered accounts to organizations.
- One account can belong to multiple NGOs; explicit workspace switching.
- Recruitment/application snapshots plus project/assignment-scoped NGO profile access; the old permanent profile-sharing control is not exposed in the current UI.
- Database-enforced permissions, active-account checks, protected RPC mutations and audit events.
- Admin geography manager and cascading volunteer location selection.
- Private PDF/JPG/PNG volunteer documents with upload recovery, removal and FieldLance review.
- Verification checklist and document-review gates; evidence changes invalidate approval.
- Actionable in-app Communication Center with recipient-only access, categories, deep links, archive/history and stored delivery preferences.
- Local first-Super-Admin bootstrap helper, `.env.example`, locked npm dependencies and validation scripts.

## Important boundaries

- This is a development foundation. It is not the full FieldLance roadmap or a certified production release.
- App accounts are active after email confirmation. Volunteer profiles are self-published/active; independent verification is separate. NGO memberships are assigned through the current FieldLance/NGO administration rules. Account suspension is separate from profile publication and identity verification.
- Legacy database profile status `verified` means active/published profile in compatibility code; independent identity verification, completed training and performance are separate concepts.
- NGO “active” is operational approval. FieldLance 2.13 stores private onboarding evidence and records the application decision, while independent organization verification remains a separate governance concept.
- Volunteer recruitment access is application/assignment-scoped in the current UI. Beneficiary coordination remains a separate explicit source-NGO approval plus FieldLance authorization workflow with field allowlist, expiry and revocation. Past viewed/copied data cannot be recalled.
- Volunteer profiles now use the project-supplied Pakistan Province/Territory → Division → District → Taluka/Tehsil/Subdivision reference hierarchy. Islamabad skips Division. Union Council is manual/optional and full address is mandatory. Admin geography tools remain available for controlled maintenance; existing approvals survive upgrade until edited/reviewed.
- Survey builder and project-scoped provisional person/household registry are included. FieldLance survey managers also have a canonical cross-project identity foundation with explainable candidate review and reversible merges. Phase 2.5 adds controlled partner-NGO coordination summaries. Phase 2.6 adds encrypted device drafts and queued reconnect sync after a project/form has loaded; cold-start offline navigation, offline documents/photos and full PWA caching are still not included. Workforce payable accounting is included, but custodial account balances/payment-provider transfer, automatic performance scoring, bulk beneficiary export and SMS/email notifications beyond Auth are not included.
- No migration/import from the older Cloudflare/Sites database is included.
- Volunteer directory uses server-side filters and 50-record pages with authorized counts. Supporting UI lists still cap at 500 accounts/organizations, 1,000 memberships and 100 events; keep the operational pilot within those supporting-list caps.
- Database revocation takes effect on the next request; already rendered data is not remotely erased. Refresh the UI after account, membership, organization or grant changes.
- Never put service-role keys or server secrets into any `VITE_*` variable. The build includes a check for common secret-key mistakes.

## Commands

```bash
npm ci
npx supabase start
npx supabase migration up --local
npm run env:local
npm run dev
```

Requires Node 24 (see `.nvmrc`) and Docker for local Supabase. Frontend runs directly in WSL. No extra Dockerfile is required for this phase.

## Checks

```bash
npm run check
npm test
npm run build
npm run test:local
```

FieldLance 2.4.2 keeps `npm run test:operations` fixture teardown canonical-registry-aware. FieldLance 2.5 adds a dedicated embedded PostgreSQL sharing/RLS suite. FieldLance 2.6 adds structural regression checks for encrypted IndexedDB drafts/queue semantics and global field-sync wiring. FieldLance 2.7 adds an embedded PostgreSQL marketplace/assignment lifecycle suite. FieldLance 2.7.1 adds seeded Pakistan geography and profile-location regression checks. FieldLance 2.7.2 adds runtime profile/geography regression coverage and strict non-ICT district-parent validation.

The first three were run in the build environment. `npm test` runs the real SQL migration and RLS workflows using embedded PostgreSQL (PGlite) with a simulated Auth schema and JWT subject. The 26 foundation tests, 19 document/geography regression tests 22 Phase 1.3 tests 28 Phase 1.4 tests 20 Phase 2.1 tests 23 Phase 2.2 tests and 25 Phase 2.3 tests simulate Auth and Storage metadata; they do not verify actual Auth or Storage HTTP services. `test:local` verifies real local Auth/API and private Storage upload/download/removal once Docker is running; it is supplied for local execution and was not run in this environment.

## Documentation

- [WSL setup and first admin](docs/SETUP-WSL.md)
- [Permission matrix](docs/PERMISSIONS.md)
- [Data model and next phases](docs/ARCHITECTURE.md)
- [Release files and manual checks](docs/RELEASE-CHECKLIST.md)

## Official implementation references

- [Supabase local development](https://supabase.com/docs/guides/local-development/cli/getting-started)
- [Supabase Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Password reset](https://supabase.com/docs/reference/javascript/auth-resetpasswordforemail)

These references informed the local CLI setup, database access controls and Auth recovery flow. Browser UI testing, external email delivery and production deployment remain separate verification steps.

Document controls and release limits: [Phase 1.2 architecture](docs/ARCHITECTURE.md). No server-side malware scanner is included. Public rollout needs a scanning/quarantine workflow and a retention policy.

[Supabase Storage access controls](https://supabase.com/docs/guides/storage/security/access-control) and [bucket restrictions](https://supabase.com/docs/guides/storage/buckets/creating-buckets) informed the private upload workflow.
# povo23
