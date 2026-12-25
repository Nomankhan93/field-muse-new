# Current architecture note — FieldLance 2.45.0

[Phase](PHASE-2.45.0.md) · [Upgrade](UPGRADE-2.45.0.md) · [Validation](VALIDATION-2.45.0.md) · [Exit checklist](RELEASE-2.45.0-EXIT.md)

Migration head 00800 (109 migrations). 2.45.0 code-side complete (WP-1..WP-8); hosted migrations 00760-00800, hosted Auth MFA/rate limits, PKCE coordination and job scheduling remain owner exit items (docs/RELEASE-2.45.0-EXIT.md). Real-ID intake, real GPS and real money stay OFF.

## Previous release H-r1

Current release controls are in [H-r1](RELEASE-2.43.1-H-r1.md).

Current phase: [2.43.1-H — Upgrade Rehearsal, Certification & Coordinated Activation](PHASE-2.43.1-H.md). Validation: `docs/VALIDATION-2.43.1-H.md`. Migration head remains 00700; H adds certification/activation tooling only.

H does not change the A–G runtime architecture. It certifies the existing reservation/ledger/closure/sweep model across populated-upgrade, authorization, multi-session concurrency, compatibility and production activation boundaries. Hosted mutation is fail-closed behind local PASS evidence, reviewed dry-run and backup manifest.

# Historical architecture note — FieldLance 2.43.1-G

G keeps the B/D/E/F ledger and lock architecture authoritative and finishes the operational layer. Expired protection is selected only after full eligibility filtering, then processed in deterministic order with `FOR UPDATE ... SKIP LOCKED` under the existing project-global closure lock and per-currency locks. Authoritative recruitment-envelope release records an append-only reservation event back to free reserve; legacy commitments use their existing terminal record. The UI consumes server-derived funding, release, blocker and closure state rather than inventing a parallel financial model.

# Historical architecture note — FieldLance 2.43.1-E

E introduced authoritative contract realization/settlement state while retaining the immutable finance journal as monetary authority. See `docs/PHASE-2.43.1-E.md`.

# Historical architecture note — FieldLance 2.43.1-C
2.43.1-C activates the first two liability-protection owners beside the existing monetary ledger. A paid opportunity has an explicit finite cap and a funded recruitment envelope; issuing a paid formal offer atomically transfers envelope allocation into an authoritative per-contract reservation (or acquires direct-shortlist/historical protection from proven free reserve). Worker acceptance verifies that same hold and never reserves twice. Existing finance journals remain monetary authority; amendment holds, payable realization and all-currency closure remain later phases.

The B project/currency serialization boundary remains canonical. Trigger-driven marketplace synchronization uses a non-blocking same-scope advisory acquisition so an already-held project row cannot deadlock against a concurrent canonical finance mutation; it fails with a safe retry instead. See `docs/PHASE-2.43.1-C.md` and `docs/RESERVATION-CONCURRENCY-PROTOCOL-2.43.1-B.md`.

# Historical architecture note — FieldLance 2.43.1-B

2.43.1-B added the shadow-only reservation/security/concurrency foundation: recruitment envelopes, per-contract reservations, amendment holds, append-only events, payload-bound mutation identity, conservative legacy classification and canonical financial locks.

# Historical architecture note — FieldLance 2.43.1-A

2.43.1-A adds no runtime architecture. It freezes the target 2.43.1 financial-contract model before implementation: the existing immutable finance ledger remains monetary authority, while future recruitment envelopes, contract reservations and amendment holds will form a liability-protection layer rather than a second payment ledger. Concurrency protection begins with the reservation foundation in Phase B, and C1/C2/D/E/F are development boundaries rather than automatically safe production-activation boundaries.

No database migration, table shape, RLS, grant, RPC behavior, route, capability, recruitment, payable or project-closure runtime change is included.

# Historical architecture note — FieldLance 2.43.0
2.43.0 aligns three derived/read-model surfaces with their already-authoritative workflow records. Operational tasks continue to be derived from survey-response state, but `correction_required` now matches the actual response vocabulary. Operational case reporting derives due dates from scheduled `beneficiary_case_followups` before using the older case-level fallback. Work history continues to aggregate assignment/response evidence, but direct-assignment completion now follows staged `project_closure_state` rather than treating collection closure as full operational completion.

No table shape, RLS, grant, route, capability, attendance/payable engine or finance-calculation architecture changes are included.

# Historical architecture note — FieldLance 2.42.11

2.42.11 extends the feature-local 2.42 presentation architecture to the three role dashboards and the remaining audited operational record surfaces. Dashboard CSS is scoped per feature, shared `MetricCard`/`StatusBadge`/`Alert` primitives own repeated presentation, and Reports/Geography/Organization review/Volunteer Directory/Memberships use shared desktop `DataTable` plus mobile `MobileRecordCard` patterns. Only forms adjacent to those surfaces are migrated.

`ActionDialog` keeps its behavioral API and focus contract while its presentation moves to the current token/target-size contract. Organization-review and membership confirmations capture the selected entity/action payload before confirmation. Existing data sources, pagination, RPC argument shapes, routes, capability rules and backend authorization remain authoritative.

# Historical architecture note — FieldLance 2.42.10

2.42.10 extends the feature-local 2.42 presentation architecture to Offline / Mobile Field. `OfflineFieldWorkspace.module.css` and `SurveySyncStatus.module.css` own field-workspace layout while shared 2.42 primitives own tabs, metrics, tables/mobile records, statuses, alerts, buttons and dialogs. SurveyForm and AttendanceWorkspace remain separate existing feature workspaces and are embedded without redesign.

Encrypted survey/attendance stores, owner/generation guards, attachment resume state, stable request IDs, recovery-copy rules, service-worker shell and backend authorization remain unchanged. Device erase still clears local copies only and explicitly leaves server records unchanged; case operations, finance and basemaps remain unavailable offline.

# Historical architecture note — FieldLance 2.42.9

2.42.9 extends the feature-local 2.42 presentation architecture to Beneficiary Cases. `BeneficiaryCasesWorkspace.module.css` and `DelegatedCasesWorkspace.module.css` own case-surface layout/responsive presentation while shared 2.42 primitives own metrics, tabs, tables, mobile records, statuses, alerts, filters and buttons. Existing case-detail workflows continue to call the same guarded RPCs.

Client correctness changes are limited to create-intent identity: one exact case/request/plan/follow-up payload keeps one caller-generated UUID until success, matching the idempotent replay behavior already implemented by the backend. Delivered-assistance retry identity, duplicate-support controls, follow-up location evidence, ownership, closure eligibility, RLS and RPC authorization remain unchanged. No schema or migration change is included.

# Historical architecture note — FieldLance 2.42.8

2.42.8 extends the feature-local 2.42 presentation architecture to Workforce Payables and Project Finance. `PayablesWorkspace.module.css` and `ProjectFundingWorkspace.module.css` own target-surface layout/responsive presentation while shared 2.42 primitives/tokens own controls, cards, metrics, tables, mobile records, statuses, alerts and confirmations.

Payables remain an assignment-first subledger: paid assignment selection precedes `work_payable_statement`, payable-unit accounting and the immutable event journal. Project Finance remains an aggregate immutable-ledger view using existing funding status/assurance/reconciliation/closure/history contracts. No organization-wide payable aggregation or funding approval queue is introduced.

Client correctness additions are limited to context-safe Project Funding loading, captured financial confirmation payloads and successful-only funding-source form reset. PostgreSQL RPCs/RLS remain authoritative. `fundingRequest.ts` keeps the existing stable request identity and uncertain-retry semantics unchanged. No schema or migration change is included.
