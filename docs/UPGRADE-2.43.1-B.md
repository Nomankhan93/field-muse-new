# Upgrade to FieldLance 2.43.1-B

Baseline: FieldLance `2.43.1-A`, database head `20261013000600_data_integrity_reporting_security_fix.sql`.

## New migrations

Apply in order:

1. `20261013000610_financial_reservation_foundation.sql`
2. `20261013000620_financial_reservation_legacy_classification.sql`

Expected migration count after B: **91**.

The migrations are additive. They do not replace current funding/offer/payable/closure functions and do not activate the new reservation tables.

## Upgrade behavior

The first migration creates shadow reservation structures, RLS/grants, append-only events, payload-bound request primitives and lock helpers.

The second migration creates legacy classification, an operator-driven bounded/rerunnable backfill helper, legacy-event ownership guards, and a finance-read-only foundation status RPC. It intentionally does not run an unbounded all-data scan inside the schema migration transaction.

No historical migration is edited.

## Populated data safety

The backfill helper does not create financial holds. It records uncertainty conservatively, returns a deterministic `next_after` cursor, and can be restarted or rerun without duplicate source rows/events. Run it repeatedly in bounded batches on a sanitized populated clone until `next_after` is null.

Because the old runtime remains active after B, newly created paid opportunities/assignments/commitments after the migration are not automatically converted to authoritative reservation state. Before C1/C2 activation, rerun/reconcile classification during the controlled activation window. Until that cutover is sealed, the B status RPC deliberately reports `legacy_backfill_required=true` and never reports a calculable free reserve.

## Hosted rollout

Do not treat `supabase db push --dry-run` as populated-upgrade proof. Before hosted application:

- run the two migrations on a sanitized populated clone;
- verify classification counts and exceptions;
- verify all new reservation rows remain shadow;
- run authorization/RLS checks;
- run real PostgreSQL multi-session lock/idempotency tests;
- record pre/post row counts and per-currency reconciliation snapshots.

A hosted push for Phase B is a schema-foundation deployment only, not production activation of 2.43.1 financial integrity.
