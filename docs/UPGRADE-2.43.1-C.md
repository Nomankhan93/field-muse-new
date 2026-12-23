# Upgrade to FieldLance 2.43.1-C

Baseline: FieldLance `2.43.1-B`, database head `20261013000620_financial_reservation_legacy_classification.sql`.

## New migrations

Apply in order:

1. `20261013000630_paid_publication_envelope.sql`
2. `20261013000640_paid_offer_reservation.sql`

Expected migration count after C: **93**.

No historical migration is edited.

## Activation sequence

C1 and C2 are packaged together. The first migration contains a temporary database trigger that blocks paid assignment creation while recruitment envelopes are authoritative but contract reservations are not. C2 removes that blocker only after contract reservation logic is installed.

Local/disposable development upgrade only. C–F must not be independently production-enabled. Use the C-r2 pending-upgrade preparation before a populated upgrade if 00630 is not yet applied.

Recommended controlled local upgrade:

1. backup and record current migration head/finance reconciliation snapshots;
2. rehearse both migrations together on a sanitized populated clone;
3. rerun/inspect B legacy classification and resolve any mapping ambiguity needed for activation;
4. deploy a frontend compatible with the new compensation/offer signatures;
5. pause affected paid recruitment/offer mutations if continuous consistency cannot be guaranteed;
6. apply C1 then C2 in the same controlled window;
7. regenerate database types and verify the diff;
8. run C1/C2 DB/authorization/race smoke tests;
9. continue local development after verification; do not resume hosted paid financial mutations on C alone.

Do not intentionally leave production on C1 without C2. The C1 blocker is a failure-safe recovery boundary, not a supported steady state.

## Existing data

- Fixed paid projects receive the intrinsic cap of one unit.
- Existing daily/per-survey paid projects do not receive an inferred cap.
- Existing paid opportunities are marked for legacy review and automatic listings are rolled through the new publication state machine.
- Existing paid assignments without authoritative contract reservations block unsafe new paid exposure rather than being treated as zero liability.
- No existing assignment/payable/journal is rewritten to invent accepted terms.

## Cached clients

Old paid mutation signatures fail safely. Users with a cached pre-C client must refresh before setting paid compensation, creating a paid offer, responding to a paid offer or cancelling a funded assignment. Volunteer paths retain compatibility.

## Recovery

Before any new authoritative C events exist, restoring the rehearsed backup may be possible within the controlled deployment window. After authoritative envelope/contract events are created, do not roll back by reverting only SQL functions or the frontend bundle. Use a controlled pause and forward correction so legitimate protected liabilities and audit events are preserved.

## Hosted rollout

A Supabase `db push --dry-run` verifies pending migration order only. It does not replace a populated-clone upgrade rehearsal, authorization checks or real PostgreSQL multi-session concurrency testing.
