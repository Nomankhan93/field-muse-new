# FieldLance 2.43.1-D — Amendments & Funding Mutation Safety

Baseline: validated 2.43.1-C-r2 (95 migrations). This patch adds forward migration `20261013000670_amendments_funding_mutation_safety.sql` (96 total). Historical migrations are unchanged.

## Financial contract

An independent NGO Admin previews proposed rate, cumulative payable-unit cap and a future effective date. The server derives the additional protection from immutable base terms and accepted amendment intervals. Daily intervals contribute at most one unit per day; survey intervals allow their cumulative authorization; fixed contracts remain one entitlement. A weighted allocation respects prefix caps so a later extension does not retroactively authorize earlier units. Accepted amendments must be in strictly increasing effective-date order. There is at most one pending amendment per assignment; cancel, decline or expire it before reoffering. No silent supersession.

Protection deliberately uses the highest historical cap as a conservative floor after a reduction and never reduces the contract's existing authorized protection in D. Thus the protected maximum can exceed currently forward-authorized work. This preserves earlier earned, pending-review, disputed and late evidence until phase E implements evidence-aware settlement. Zero-increase amendments create an append-only zero-value event, not a fabricated positive hold. Existing payable snapshots are unchanged; future payable snapshots choose accepted rate and cap by work date.

A funded offer freezes previous/proposed terms, reservation version, effective date, incremental amount and expiry. Positive increases create an authoritative amendment hold before issuance. Acceptance verifies worker identity, active organization/project/contract, unexpired terms, reservation version and the matching hold; it transfers protection into the contract without a second journal. Decline/cancellation/expiry release only the incremental hold. Expiry uses a `cancelled` row with an explicit `expired` audit/event disposition and must be invoked explicitly; the general sweep is phase G.

## Funding mutations

Release checks authoritative free reserve after recruitment, contract and amendment protection under the project/currency scope lock and sorted account locks. Unknown legacy contract/amendment exposure or negative coverage blocks release with an actionable error. USD and PKR are never netted. Amounts are validated before rounding. Fully closed projects reject new reserve/release mutations; authorized closed-collection top-ups resolve obligations without reopening recruitment or work.

Offer/respond/reserve/release requests bind original actor, operation, scope and canonical payload. Committed retries return their original result before mutable balance/date/version checks. A pre-D funding journal can be recovered only with matching actor/project/type/currency/reason/amount. Permissions are rechecked on every retry. Cached amendment signatures remain single RPCs with nullable trailing defaults and fail closed if required request/cap/version is missing.

Lock order: financial scope → project → assignment → amendment/contract/hold → sorted finance accounts where money is checked. No journal is created for hold transfer. A failure rolls back request, amendment, hold, event and ledger effects together. Existing payable bridge integration and final-closure concurrency are deferred to E/F; D is not a complete production financial release.

## UI and legacy upgrade

Managers preview previous/proposed terms, shortfall and incremental funding before issuance. Worker review shows cap, effective date, expiry and frozen protection; the worker cannot query organizational free funding through the preview RPC. Forms retain entered data on failure. Request keys survive uncertain outcomes while the workspace remains mounted; financial terms are not persisted in browser storage. After reload, inspect amendment history before reissuing an uncertain request.

Funding status and assurance return nullable server-derived `releasable_amount` and a blocker; unknown is displayed as unavailable. Old offered/accepted amendments have null financial snapshots and block new paid exposure and releases. An old pending amendment can be cancelled and reissued with funding. Accepted legacy amendments require explicit later review/migration; no caps or coverage are invented.

## Remaining gates

E: payable realization, reversals, evidence-aware cap consumption and settlement. F: currency-complete closure, readiness versions and correction/reopening. G: sweep and complete operational integration. H: production migration rehearsal and certification. Independent PostgreSQL race tests must pass on the supplied isolated Docker harness before D is accepted locally. No hosted push is authorized or performed by this patch.
