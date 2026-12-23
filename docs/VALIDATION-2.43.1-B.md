# FieldLance 2.43.1-B Validation

## Required targeted gates

```bash
npm run test:financial-contract-2431a
npm run test:financial-reservation-2431b
npm run test:financial-reservation-db-2431b
npm run test:funding-assurance
npm run test:finance-payables-2428
npm run test:funding-retry-2416
npm run test:sql-authorization
npm run test:security-advisor-24110
npm run test:data-integrity-2430
npm run types:generate
npm run types:check
npm run check
npm run build
git diff --check
npm run metadata:generate
npm run release:consistency
```

Because B adds finance/security/database schema and lock primitives, the full preflight is appropriate once targeted checks are green in the normal WSL2/Node 24 environment:

```bash
npm run preflight
```

Do not run Android-app smoke tests for FieldLance. Mobile browser validation belongs to deployed web releases, and Phase B has no UI behavior change.

## Static B gate

`test:financial-reservation-2431b` verifies:

- migration count/head and package registration;
- shadow-only ownership buckets and conservation checks;
- no redefinition of current funding/offer/payable/closure routines;
- RLS/grant restrictions;
- append-only events;
- payload-bound idempotency primitives;
- canonical lock order helpers;
- ownership/currency guards;
- guarded state transitions;
- deterministic resumable legacy classification;
- no invented daily/survey caps;
- the shadow foundation never reports a calculable/spendable free reserve before controlled activation, even if the legacy classification set is empty or stale;
- generated database types/docs are registered.

## Database behavioral gate

`test:financial-reservation-db-2431b` must execute the complete migration chain in PGlite and verify the new schema/helpers against representative fixtures. After the migration-chain gate is green, regenerate the catalog-derived database types with `npm run types:generate`, review the diff, then require `npm run types:check`. Real PostgreSQL is still required for genuine concurrent-session/advisory-lock/deadlock certification; PGlite is not sufficient evidence for that part.

## Production activation prohibition

A green B test does not authorize C1/C2 behavior. `foundation_authoritative` must remain false and no authoritative reservation row may be created by the B migrations.
