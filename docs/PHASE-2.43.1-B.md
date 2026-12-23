# FieldLance 2.43.1-B — Reservation Foundation, Security & Concurrency Protocol

## Status

2.43.1-B is the additive database-foundation phase of the coordinated FieldLance 2.43.1 Paid Contract Funding & Financial Closure Integrity release.

This phase introduces reservation structures, legacy classification, security boundaries, payload-bound idempotency primitives and the canonical financial lock protocol. It deliberately does **not** activate the new reservation model as monetary authority. Existing 2.43.0-r1 funding, offer, payable and closure routines remain in force until later C1/C2/D/E/F activation is coordinated.

Package marker: `2.43.1-B`.

Database head after this phase:

- `20261013000610_financial_reservation_foundation.sql`
- `20261013000620_financial_reservation_legacy_classification.sql`

Migration count: 91.

## Additive schema

### Recruitment envelopes

`project_recruitment_envelopes` models paid recruitment capacity. It stores one immutable compensation/unit snapshot, worker capacity and the exact decomposition:

```text
authorized_amount = remaining_amount + allocated_amount + released_amount
```

Every new row defaults to `activation_state='shadow'`. A Phase-B trigger rejects any non-shadow insert/update, including service-level mistakes; a later coordinated activation migration must deliberately replace that guard. Phase B does not create an authoritative envelope.

### Contract reservations

`work_contract_reservations` is the future per-assignment liability owner. It stores immutable base rate/max-unit terms plus `original_authorized_amount`, while `authorized_amount` is the future amendment-aware authorization total. New provisional/offered reservations must start with `authorized_amount = original_authorized_amount = round(base_rate × max_payable_units, 4)`. It decomposes current authorization as:

```text
authorized_amount = remaining_amount + realized_amount + released_amount
```

It is assignment-unique and validates project, organization, currency and compensation ownership against the linked assignment and optional recruitment envelope.

### Amendment holds

`work_amendment_funding_holds` is the future owner of incremental amendment liability before acceptance:

```text
authorized_amount = remaining_amount + incorporated_amount + released_amount
```

The amendment, contract reservation, assignment, project, organization and currency must all agree.

### Append-only reservation events

`financial_reservation_events` is an append-only audit/ownership-transfer event stream. Direct authenticated mutation is not granted. Updates/deletes are rejected by trigger.

The event stream is not a second finance ledger. Existing finance journals remain the monetary authority.

### Financial mutation requests

`financial_mutation_requests` binds:

- request UUID;
- operation type;
- project/organization/currency scope;
- canonical JSON payload and payload hash;
- committed result identity/payload.

Private helpers implement the Phase-A rule:

- same request + same payload → replay committed result;
- same request + different payload → `IDEMPOTENCY_PAYLOAD_MISMATCH`;
- an incomplete previously committed request record is treated as recovery-required, not silently replayed as a fresh mutation.

## Security

All new reservation/classification tables have RLS enabled.

Authenticated users receive read access only where finance-read permission is already valid. No authenticated direct INSERT/UPDATE/DELETE grant is added to reservation state.

`financial_mutation_requests` remains private and is not directly selectable by authenticated users because canonical payloads and replay metadata are implementation details.

All mutation, lock, ownership, transition and backfill helpers remain in `app_private` with execute revoked from `public`, `anon` and `authenticated`.

## Canonical concurrency protocol

Phase B implements reusable lock primitives rather than postponing concurrency design to Phase F.

Required order for later reservation-changing operations:

1. project/currency advisory serialization boundary;
2. opportunity/envelope and assignment/contract/amendment rows;
3. source evidence/payable-unit rows in a documented compatible order;
4. finance-account rows sorted by account UUID;
5. reservation/event writes.

`app_private.lock_project_financial_scope` uses a transaction-scoped advisory lock keyed by project + normalized currency. Multi-currency locking sorts distinct currency codes first. `app_private.lock_finance_accounts_ordered` locks finance accounts in deterministic UUID order.

Phase B does not retrofit these helpers into the existing offer/payable/closure paths yet. Later phases must acquire the project/currency boundary **before** lower-order rows. Phase F integrates closure into this same protocol and verifies races comprehensively.

## Legacy classification

`financial_legacy_exposures` records legacy evidence without pretending that old rows already satisfy the new contract.

Classification vocabulary remains:

- `known_covered`;
- `known_underfunded`;
- `unknown_review_required`;
- `eligible_terminal`.

The Phase-B migration is intentionally conservative:

- old opportunity-level commitments are `unknown_review_required` because aggregate commitment ownership cannot safely be attributed to individual contracts;
- paid daily/per-survey assignments remain unknown because dates and `target_surveys` are not accepted payable caps;
- fixed-assignment exposure may be recorded as derivable, while funding ownership still remains review-required;
- a declined paid offer with no payable unit can be marked `eligible_terminal`, but it is not automatically resolved.

Each classification stores source identity, evidence JSON, reason, review status and resolution status. Unknown currency remains nullable and therefore blocks any later per-currency free-reserve claim until resolved.

## Resumable/rerunnable backfill

`app_private.backfill_financial_legacy_exposures(after_key, limit)`:

- uses deterministic source keys (`assignment:…`, `commitment:…`, `opportunity:…`);
- processes at most 5,000 rows per batch;
- orders by source key;
- uses `ON CONFLICT DO NOTHING` so reruns do not duplicate classification rows or audit events;
- emits append-only `legacy_classified` events;
- creates **no** recruitment envelope, contract reservation or amendment hold.

The migration deliberately does **not** run an unbounded all-data backfill inside the schema transaction. The helper is operator-driven: run it in bounded cursor batches on a populated clone, and rerun/reconcile it inside the later controlled activation window. Restarting from the beginning is safe because source/event keys are duplicate-protected. This also avoids pretending a one-time B scan stays current while the old runtime can still create paid records.

## Shadow-only activation boundary

Phase B contains both a runtime shadow-phase trigger and a migration assertion: envelopes/reservations/amendment holds cannot become non-shadow while B is the active schema. A later activation migration must explicitly replace/drop that guard as part of C1/C2 coordination.

The read-only foundation status helper reports `foundation_authoritative=false`, `legacy_backfill_required=true`, and **never reports a spendable/prospective free reserve in Phase B**. `free_reserve_if_activated` remains null and `free_reserve_calculable=false` until a later controlled activation phase seals/reconciles legacy coverage. This is stricter than treating an empty/stale classification table as proof of zero legacy exposure.

This is intentional: 2.43.1-B provides infrastructure, not a replacement funding gate.

## Not changed in Phase B

2.43.1-B does not redefine or replace:

- `guard_paid_opportunity_funding`;
- old opportunity commitment creation/synchronization;
- `create_work_assignment` / `respond_work_assignment`;
- `reserve_project_funding` / `release_project_funding`;
- amendment offer/response behavior;
- payable-finance realization;
- project closure transitions;
- sweep behavior;
- UI funding workflow.

These remain later-phase work. Production activation remains coordinated.

## Next phase

`FieldLance 2.43.1-C1 — Paid Publication Envelope`.

C1 must add the authoritative project/opportunity payable-unit cap source, awaiting-funding/publication behavior and envelope activation while preserving compatibility with C2 offer reservation and D release/amendment paths.
