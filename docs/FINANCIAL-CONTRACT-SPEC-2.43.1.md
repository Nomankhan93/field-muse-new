# FieldLance 2.43.1 Financial Contract Specification

## 1. Purpose and authority

This document is the accounting/workflow contract for the coordinated FieldLance 2.43.1 funding-integrity release. Phase A freezes these rules before schema and RPC implementation begins.

The specification distinguishes four concepts that must never be conflated:

1. **funded cash position** — the existing immutable finance ledger and project finance accounts;
2. **authorized liability** — the maximum paid work FieldLance has promised may become payable under accepted terms;
3. **realized payable liability** — authorized work that has produced an approved/unresolved monetary payable;
4. **settlement** — actual payment resolution through the existing finance bridge/provider workflow.

Reservation metadata protects and explains liabilities against the existing finance ledger. It does not become a competing payment ledger.

## 2. Core invariants

### INV-01 — Finite new paid liability

Every newly issued paid formal offer has a finite, server-authoritative maximum liability. If a required maximum cannot be derived, the operation is rejected rather than estimated.

### INV-02 — Exactly one owner for protected reserve

For a given project/currency, each protected amount belongs to exactly one unresolved RESERVED-liability bucket at a time:

- unallocated recruitment envelope;
- remaining contract authorization;
- incremental amendment hold;
- another explicitly modeled unresolved RESERVED obligation approved by this specification.

Protection cannot simultaneously exist in both an envelope and a contract reservation for the same amount.

### INV-03 — RESERVED partition conservation

For each project/currency:

```text
RESERVED ledger balance
=
free reserve
+ unallocated recruitment holds
+ remaining contract holds
+ incremental amendment holds
+ other explicitly protected unresolved reserve
```

Every term is non-negative. Unknown/inconsistent coverage is not represented as free reserve.

### INV-04 — Project finance conservation

The existing finance model remains monetary authority:

```text
project funding total = RESERVED + COMMITTED + SPENT
```

A protected liability transfer within RESERVED changes ownership metadata but does not post money a second time.

### INV-05 — Realization handoff

When an authorized unit becomes a realized payable for amount `X`, the same transaction must ensure:

```text
RESERVED -= X
COMMITTED += X
remaining contract protection -= X
```

No second `X` hold is created. Free reserve is unchanged merely because authorized protection became realized payable liability.

### INV-06 — Payment is not a second authorization consumption

When the existing finance bridge settles a realized payable:

```text
COMMITTED -= X
SPENT += X
```

The contract reservation is not consumed again because INV-05 already transferred the liability representation at realization.

### INV-07 — Currency isolation

All equations are evaluated independently for each currency. Surplus/coverage in one currency cannot offset a shortfall in another currency.

### INV-08 — Unknown is not zero

Legacy exposure with insufficient evidence is `unknown_review_required`. It may restrict new exposure, unsafe release and final closure, but does not silently cancel accepted work, erase worker claims, invent a cap or become free reserve.

### INV-09 — Release requires server proof

A release may not exceed authoritative free reserve. Client-calculated availability is never authoritative.

### INV-10 — Evidence survives financial failure

Attendance, response and claim evidence that passes its operational persistence rules remains available for later review/reconciliation even when financial realization is temporarily blocked.

### INV-11 — Idempotent financial intent

Every new reservation/funding mutation that can duplicate liability or money must bind request identity to canonical payload identity and result identity.

- same request + same canonical payload → original outcome;
- same request + different payload → explicit mismatch rejection;
- retries cannot duplicate a hold, event, journal or contract effect.

### INV-12 — Coordinated production activation

Development phases can be separate. Production activation can be separate only when the intermediate deployed state independently satisfies all applicable invariants. Development phases are not automatically safe deployment boundaries.

## 3. Monetary precision and rounding

FieldLance currently uses two relevant precisions:

- accepted compensation rates: maximum two decimal places;
- finance postings/reservations: maximum four decimal places.

The 2.43.1 contract therefore uses these rules for every supported currency until an explicit future currency-precision model replaces them:

1. normalize currency to uppercase three-letter code;
2. store/compute authoritative values in PostgreSQL `NUMERIC`, never binary floating point;
3. accept compensation rate at at most two decimal places under the current contract;
4. compute `rate × integer units` or amendment delta in `NUMERIC`;
5. round once to four decimal places at the financial-liability boundary;
6. compare stored four-decimal values exactly; do not use epsilon/tolerance comparisons;
7. do not net or convert currencies during funding sufficiency or closure;
8. a future ISO-minor-unit/currency-metadata implementation requires an explicit migration and must not silently reinterpret existing accepted terms.

## 4. Compensation semantics

### 4.1 Fixed assignment

- payable unit kind: `fixed`;
- maximum payable units: exactly `1`;
- maximum liability at offer: accepted fixed rate;
- realization: a valid paid fixed assignment completion must deterministically create the fixed payable unit **or** remain an explicit unresolved closure blocker until that entitlement is resolved;
- completion without a payable row cannot make the entitlement disappear.

### 4.2 Daily rate

New paid daily terms require an explicit positive integer `max_payable_days`.

```text
maximum contract liability = accepted rate × max_payable_days
```

An eligible independently approved attendance day consumes one authorized unit at the effective accepted rate for that work date. Assignment date range and attendance eligibility still apply; date range alone is not silently converted into a payable-day promise unless the accepted contract explicitly does so.

### 4.3 Per verified survey

New paid per-survey terms require an explicit positive integer `max_payable_survey_units`.

```text
maximum contract liability = accepted rate × max_payable_survey_units
```

A unique independently approved response that validly maps to the paid assignment consumes one payable unit. Rejected or `correction_required` responses are not final payable units. Duplicate/corrected copies must not create duplicate payable consumption.

`work_assignments.target_surveys` is an operational target and is **not a payment cap**. No migration may reinterpret historical `target_surveys` as accepted maximum payable units.

Evidence collected beyond automatic authorization must be retained under the offline/late-evidence policy and routed to an explicit exception/extension process; it must not be silently discarded or silently converted into unpaid earned work.

## 5. Recruitment envelope and contract reservation ownership

A funded recruitment envelope protects capacity that may become formal contracts. It is not itself a worker contract.

When a formal offer uses capacity from the applicable envelope, protection transfers atomically:

```text
before offer
unallocated envelope = 50,000
contract hold       = 0

issue max-10,000 offer
unallocated envelope = 40,000
contract hold        = 10,000

protected total      = 50,000
```

The system must never record `50,000 + 10,000` protected against the same `50,000` RESERVED balance.

A direct shortlist/formal offer with no applicable envelope acquires its maximum liability atomically from authoritative free reserve. It must not silently consume another opportunity's envelope.

Capacity decreases cannot release protection already transferred to live offers/contracts or otherwise backing unresolved obligations.

## 6. Offer lifecycle

### 6.1 Formal offer creation

A paid formal offer may commit only when all of the following are true in one authoritative transaction:

- immutable compensation source/version is valid;
- finite maximum payable units are known where required;
- maximum liability is computed server-side;
- sufficient applicable envelope/free reserve is available;
- contract reservation is created/transferred exactly once;
- request identity/payload is idempotently recorded;
- offer snapshot and reservation reference/version agree.

Application, invitation-to-formal-offer and direct-shortlist paths must converge on the same protection helper. A direct invitation that is only recruitment interest remains financially distinct from a formal paid offer.

### 6.2 Acceptance

Acceptance does **not** create a second reserve. It verifies the existing live offer reservation, exact terms version and terminal-state race under lock, then changes the reservation's lifecycle to active contract protection.

Acceptance versus expiry/withdrawal must produce exactly one committed terminal outcome.

### 6.3 Decline, withdrawal and expiry

Pre-work decline/withdrawal/expiry may release only the offer protection proven to back no remaining obligation. The release returns to envelope/free reserve according to the authoritative ownership model and is recorded as an auditable reservation event.

## 7. Amendments

An amendment that can increase maximum liability must obtain the incremental protection **before the amendment is offered**.

For an amendment from maximum liability `A` to `B` where `B > A`:

```text
incremental amendment hold = B - A
```

On acceptance, the hold becomes part of contract authorization without a second money movement. On rejection/cancellation/expiry, only the amendment hold is released.

A rate/cap reduction cannot reduce earned, realized, submitted, pending-review, disputed or otherwise unresolved protection. Historical work keeps the effective accepted terms that applied when it was earned.

Conflicting pending amendments are forbidden or explicitly superseded under a defined transactional rule. Retry identity follows INV-11.

## 8. Realization, cancellation, reversal and settlement

### 8.1 Authorized is not realized

A contract may authorize future liability that has not yet produced a payable.

### 8.2 Realized is not settled

Creating/approving a payable transforms part of authorized protection into realized unpaid liability; it does not mean the worker has been paid.

### 8.3 Cancellation

Cancellation stops forward work authorization. It does not erase:

- earned work;
- submitted/pending-review evidence;
- disputes/claims;
- realized unpaid payables;
- other legitimate unresolved obligations.

Only future authorization proven unused can become free reserve.

### 8.4 Reversal

A payable reversal does not automatically increase free reserve.

- duplicate/invalid payable removal may free or restore protection after proof;
- temporary approval withdrawal for re-review remains protected;
- replacement/correction transfers protection to the replacement obligation;
- dispute opening remains protected;
- a monetary bridge reversal must reconcile to the corresponding reservation/liability event.

### 8.5 Settlement

A contract is financially settled only when its agreed terminal conditions hold. No unpaid/disputed realized payable, pending-review payable-producing work, unclaimed fixed entitlement, pending amendment/offer hold, unknown exposure or unreconciled bridge event may be hidden by the settled state.

## 9. Post-collection top-ups and release

Collection closure must not prevent authorized top-up required to resolve an existing legitimate obligation. Later implementation must therefore distinguish:

- normal new-exposure funding;
- resolution-only top-up after collection closes;
- fully closed correction/reopening authority.

`release_project_funding` must eventually release only server-derived free reserve after every envelope/contract/amendment/legacy/unresolved-reserve owner is accounted for.

## 10. Legacy classification

Backfill/migration may derive exposure only from trustworthy accepted terms and evidence.

Required classifications:

- `known_covered`;
- `known_underfunded`;
- `unknown_review_required`;
- `eligible_terminal`.

Each classification requires provenance sufficient to explain the decision, including relevant source identifiers/terms, derived exposure when known, classification reason, review/resolution status and audit actor/system origin.

Backfill must be resumable and rerunnable without duplicate reservations/events. It must not reserve the same RESERVED balance once for an old aggregate opportunity commitment and again for its contracts.

## 11. Concurrency and lock protocol

Concurrency protection starts in Phase B.

Target logical lock order:

1. project/currency serialization boundary;
2. opportunity/envelope and assignment/contract/amendment rows;
3. source evidence/payable-unit rows in a documented compatible order;
4. finance-account rows ordered deterministically by account ID;
5. reservation/event writes.

Before implementation, inventory all existing source-first locks (response, attendance/session, payable unit, finance account) and refactor incompatible paths so the target graph cannot deadlock. A new reservation helper must not acquire a high-order project/currency lock after a low-order row if another path acquires the same locks in the reverse order.

Required race coverage includes at least:

- two offers competing for the same coverage;
- offer versus release;
- acceptance versus expiry;
- amendment versus release;
- payable realization versus release;
- cancellation versus late approval;
- final closure versus late payable-producing approval/evidence;
- overlapping sweeps.

## 12. Closure contract

Closure must derive a distinct currency universe from all relevant unresolved/historical financial-contract sources, including contract snapshots/reservations, payable units/events/bridge links, finance accounts/journals and legacy exposure classification.

### Collection closed

Stops new recruitment/forward collection under the chosen policy while retaining permitted pending evidence/review/late-sync handling.

### Operational completed

No active/offered assignments or unresolved operational work that blocks completion. Financial obligations may remain visible.

### Financially reconciled

Every relevant currency reconciles; there are no unknown exposures, unbridged monetary events or unresolved payable-producing work hidden from the financial state. Funded unpaid liabilities remain explicitly visible.

### Fully closed

No unpaid/disputed obligations, pending offer/amendment/contract holds, unknown exposure, funding shortfall or unreconciled event remains; residual funding has an explicit disposition. All checks are rerun under the same serialization protocol immediately before the transition.

A dedicated closure version is meaningful only if obligation-changing mutations invalidate/increment it. The UI submits the fresh version; stale clients receive a reload/update error and never bypass the check.

Exceptional late evidence after finalization uses an audited correction/reopening path. Historical closure state, worker claims and immutable journals remain auditable.

## 13. Error taxonomy

Later RPC implementation should provide stable, non-secret categories sufficient for actionable UI behavior, including:

- `FUNDING_INSUFFICIENT`;
- `LIABILITY_CAP_REQUIRED`;
- `FUNDING_REVIEW_REQUIRED`;
- `STALE_CONTRACT_VERSION`;
- `IDEMPOTENCY_PAYLOAD_MISMATCH`;
- `UNRESOLVED_OBLIGATIONS`;
- `CURRENCY_MISMATCH`;
- `CLOSURE_VERSION_STALE`.

UI must preserve entered terms after recoverable funding/version errors.

## 14. Production activation boundary

> **MANDATORY: A–H may be implemented as separate reviewable patches/commits, but C1/C2/D/E/F financial semantics must not be independently activated in production unless the resulting intermediate system satisfies the same conservation, ownership, release, and concurrency invariants.**

Development phases are not automatically production activation boundaries. C1, C2, D, E and F can be built/reviewed separately, but they must not be independently enabled if old/new paths can double-reserve, under-reserve, prematurely release, or bypass closure/concurrency protections. G completes operational integration; H remains the coordinated production-certification and activation boundary.

Preferred rollout shape:

1. additive schema/security foundation;
2. inactive/compatibility-safe runtime code;
3. legacy classification/backfill;
4. invariant reconciliation;
5. compatible frontend/backend deployment;
6. controlled pause of affected financial mutations if required;
7. authoritative-path activation;
8. constraint/enforcement activation;
9. reconciliation and authorized smoke tests;
10. resume normal operations.
