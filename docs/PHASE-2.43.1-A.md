# FieldLance 2.43.1-A — Financial Contract Specification & Failure Matrix

## Status

2.43.1-A is the specification and characterization phase of the coordinated FieldLance 2.43.1 Paid Contract Funding & Financial Closure Integrity release.

This phase deliberately makes **no production funding-behavior change**. It adds no database migration, does not alter RLS/grants/RPC semantics, does not change recruitment, payables, project closure, routing, capabilities or UI behavior, and is **not production-certified** as the completed 2.43.1 financial-integrity release.

The purpose of 2.43.1-A is to freeze the accounting contract before schema/RPC changes begin and to turn the currently known funding/closure weaknesses into a living failure matrix that can be closed incrementally without leaving normal CI permanently red.

Baseline retained by this phase:

- prior production package: `2.43.0` / `2.43.0-r1` database behavior;
- migration count: 89;
- migration head: `20261013000600_data_integrity_reporting_security_fix.sql`;
- existing finance journals and payable-finance bridge remain authoritative for actual monetary postings;
- existing safeguards remain enabled until later 2.43.1 phases replace them with compatible authoritative controls.

## Deliverables

2.43.1-A adds:

- `docs/FINANCIAL-CONTRACT-SPEC-2.43.1.md` — frozen financial invariants and lifecycle semantics;
- `docs/FAILURE-MATRIX-2.43.1-A.md` — current-source gap inventory and closure phases;
- `scripts/fixtures/financial-contract-spec2431a.json` — machine-readable specification contract;
- `scripts/fixtures/financial-contract-failure-matrix2431a.json` — machine-readable acceptance/failure matrix;
- `scripts/test-financial-contract2431a.mjs` — characterization plus optional enforcement harness;
- `npm run test:financial-contract-2431a` — safe characterization gate;
- `npm run test:financial-contract-enforce-2431a` — strict final acceptance mode, intentionally expected to fail until later implementation phases close the documented gaps.

## Phase-A decisions frozen before implementation

### 1. Finite paid liability is mandatory

A new paid offer may not be issued unless the server can derive a finite maximum liability from accepted terms. Uncapped daily or per-survey liability is not estimated silently.

- fixed assignment: one fixed payable unit; maximum liability is the accepted fixed rate;
- daily rate: explicit `max_payable_days`; maximum liability is accepted rate × maximum payable days;
- per verified survey: explicit `max_payable_survey_units`; maximum liability is accepted rate × maximum payable survey units.

`work_assignments.target_surveys` remains an operational target and is **not** reinterpreted as a contractual payment cap.

### 2. One protected amount has one liability owner

Within one project/currency, protected RESERVED funds are partitioned into mutually exclusive ownership buckets. Moving protection from recruitment capacity to a formal contract, or from an amendment hold into accepted contract authorization, is an atomic ownership transfer rather than a second reserve.

### 3. Liability representation and money movement are separate

When work becomes payable, protection changes representation atomically while the existing finance bridge performs the actual RESERVED → COMMITTED monetary movement. Payment later performs COMMITTED → SPENT. Neither step may consume or post the same amount twice.

### 4. Currency accounting is isolated

All funding sufficiency, conservation, release and closure checks are evaluated independently per currency. PKR surplus cannot offset USD shortfall, and closure must discover currencies from all relevant contracts/reservations/payables/finance/legacy exposure rather than only currently open opportunities.

### 5. Exact server arithmetic and rounding

Current compensation rates are accepted at two decimal places. Financial ledger amounts use four decimal places. Authoritative multiplication/delta logic uses PostgreSQL `NUMERIC`, rounds once to four decimal places at the financial-liability boundary, and compares stored values exactly. Client floating-point totals are display-only and never determine available funding.

### 6. Unknown legacy exposure is not zero

Legacy exposure is classified as known-covered, known-underfunded, unknown-review-required, or eligible-terminal with evidence/provenance and resolution status. Unknown exposure blocks unsafe release/new exposure/final closure as appropriate; it is never fabricated into a cap or treated as free reserve.

### 7. Evidence survives finance failure

Eligible attendance, survey responses and worker claims must remain recorded if a financial mutation cannot complete. The system surfaces an explicit unresolved finance exception rather than discarding legitimate work evidence.

### 8. Release requires proof

Decline, expiry, cancellation, amendment rejection, reversal or settlement do not automatically make money free. The server releases only the amount proven to back no unresolved obligation.

### 9. Payload-bound idempotency

A financial/reservation mutation request identity is bound to its canonical payload and outcome. Same request + same payload returns the original outcome; same request + different payload is rejected.

### 10. Coordinated activation

Development phases may be separate reviewable commits, but production activation is not allowed to expose an intermediate state that violates conservation, ownership, release or concurrency invariants. C1, C2, D, E and F may be developed separately; activation must remain coordinated or explicitly compatibility-safe.

## Concurrency boundary for Phase B onward

Phase B must implement the reservation mutation lock protocol rather than postponing concurrency to closure work.

Target order:

1. project/currency serialization boundary;
2. opportunity/envelope and assignment/contract/amendment state;
3. source evidence/payable-unit state in a documented compatible order;
4. finance-account rows in deterministic account-ID order;
5. reservation/event writes.

Before applying this order, existing source-row lock paths must be inventoried. A helper must not obtain a project/currency lock after holding a lower-order row when another path uses the inverse order. Final closure in Phase F joins this same protocol; it does not invent a separate closure-only locking model.

## Characterization versus enforcement

`npm run test:financial-contract-2431a` is intentionally a **living characterization** command. It validates the frozen spec and reports each known source condition as either `GAP` or `CLOSED`, while exiting successfully so normal development CI is not permanently red.

`npm run test:financial-contract-enforce-2431a` uses the same scenarios but exits non-zero while any gap remains. Later 2.43.1 phases should close these scenarios incrementally; final 2.43.1 certification must run enforcement mode successfully.

A green characterization command does **not** mean funding integrity is fixed. It means the specification and failure inventory are internally consistent.

## Next phase

2.43.1-B — Reservation Foundation, Security & Concurrency Protocol.

Phase B is additive first: reservation/envelope/amendment-hold/event structures, provenance, legacy classification, RLS/grants, payload-bound idempotency, canonical concurrency helpers and resumable backfill framework. “Additive” must not mean disabling existing safeguards or classifying unknown legacy exposure as zero.
