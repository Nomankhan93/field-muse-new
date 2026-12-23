# FieldLance 2.43.1-B — Reservation Security & Concurrency Protocol

## Authority model

The existing finance accounts, journals, postings and payable-finance bridge remain monetary authority. Reservation records only protect and explain contractual liability.

Phase-B rows are strictly `shadow`: `app_private.enforce_financial_reservation_shadow_phase()` rejects non-shadow inserts/updates. A later coordinated activation migration must deliberately replace/drop that guard before any owner can become `authoritative`.

## Lock hierarchy

Later financial mutations must acquire locks in this order:

1. `app_private.lock_project_financial_scope(project,currency)`;
2. business rows: opportunity/envelope, assignment/contract reservation, amendment/hold;
3. source evidence/payable rows using a path-specific documented order;
4. `app_private.lock_finance_accounts_ordered(account_ids)`;
5. reservation state and append-only events.

A caller that already holds a lower-order source row must not then acquire the project/currency lock. Such a path must be refactored when integrated in C–F.

Multiple currencies are sorted before advisory locking. Finance account UUIDs are sorted before `FOR UPDATE`.

## Idempotency protocol

A future financial mutation first acquires the project/currency scope lock; the private request helper also acquires that same transaction-scoped lock defensively before binding request identity. The request and mutation remain in one transaction.

The canonical payload must contain every parameter that changes financial intent. Display-only text may be omitted only if changing it cannot change liability/ownership/result.

On replay:

- committed + identical operation/scope/payload returns the stored result;
- any operation/scope/payload mismatch throws `IDEMPOTENCY_PAYLOAD_MISMATCH`;
- a non-committed prior request is recovery-required and cannot be interpreted as a fresh request.

The caller completes the request only after all required financial/reservation/event changes have succeeded in the same transaction.

## Reservation ownership rules

A protected amount has one owner at a time. Later phases must use one event per ownership transition:

- free reserve → recruitment envelope;
- recruitment envelope → contract reservation;
- free reserve → direct contract reservation;
- free reserve → amendment hold;
- amendment hold → contract reservation;
- contract reservation → realized payable;
- unused protected owner → free reserve.

The event stream records the transfer; it does not itself move finance-account money.

## Transition guards

Phase-B tables reject backwards or invented lifecycle transitions and automatically increment row version/update time on accepted updates.

Activation may progress `shadow → authoritative → retired`; an authoritative row cannot return to shadow and a retired row cannot be reactivated.

## Security

Authenticated clients cannot directly mutate new reservation/classification tables. Finance-read RLS controls read visibility. Request payload records are private even to authenticated finance readers.

Future public RPCs must be security-definer wrappers that perform authorization, acquire canonical locks, validate idempotency, mutate reservation/ledger state atomically and write append-only events.

## Legacy rule

Unresolved or not-yet-scanned legacy exposure is never a free-reserve input. In Phase B, `financial_reservation_snapshot` always returns `foundation_authoritative=false`, `legacy_backfill_required=true`, `free_reserve_if_activated=null` and `free_reserve_calculable=false`. It still reports open/unknown classification counts for review, but an empty or stale shadow classification set is never interpreted as zero exposure.
