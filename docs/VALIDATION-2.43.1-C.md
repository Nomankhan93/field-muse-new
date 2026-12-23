# FieldLance 2.43.1-C Validation

## Required C gates

```bash
npm run test:financial-contract-2431a
npm run test:financial-reservation-2431b
npm run test:financial-reservation-db-2431b
npm run test:paid-publication-envelope-2431c1
npm run test:paid-offer-reservation-2431c2
npm run test:paid-funding-db-2431c
```

Expected Phase-A characterization after C1/C2: **6 CLOSED / 8 GAP**. The remaining gaps belong to D–G and must not be falsely closed.

## Relevant regressions

```bash
npm run test:funding-assurance
npm run test:finance-payables-2428
npm run test:funding-retry-2416
npm run test:auto-marketplace-2381
npm run test:workforce-marketplace
npm run test:workforce-scheduling-237
npm run test:sql-authorization
npm run test:security-advisor-24110
npm run test:data-integrity-2430
```

Then:

```bash
npm run types:generate
npm run types:check
npm run metadata:generate
npm run metadata:check
npm run check
npm run build
git diff --check
npm run release:consistency
```

Because C changes database, finance authorization, recruitment contracts and UI/RPC signatures, run full `npm run preflight` as certification evidence when the maintained historical gates are compatible. Known inherited/stale historical-gate failures must be recorded separately rather than misreported as C1/C2 failures.

## Database behavioral evidence

`test:paid-funding-db-2431c` must execute the full migration chain and verify:

- C1/C2 columns/constraints exist;
- recruitment-envelope and contract-reservation shadow blockers are removed only by their activation phases;
- amendment holds remain shadow-only;
- old opportunity aggregate commitment triggers are no longer runtime owners;
- authenticated clients cannot directly mutate reservation tables;
- private allocation/release helpers remain non-executable by clients;
- the guarded current public RPC signatures are executable;
- an empty baseline does not create accidental authoritative exposure.

PGlite is useful for migration/schema behavior but is not concurrency proof. Real PostgreSQL/Supabase multiple sessions must exercise at least:

- simultaneous paid offers against one envelope;
- simultaneous offer allocation vs project funding reserve/top-up mutation;
- the existing funding-release path remains an explicit Phase-D gap and is **not** certified safe by C;
- acceptance vs expiry;
- offer withdrawal vs acceptance;
- project/currency trigger sync vs finance reservation, confirming `FINANCIAL_CONCURRENCY_RETRY` rather than deadlock.

## Mobile validation

FieldLance mobile validation remains deployed mobile-browser testing. Do not add Android-app smoke testing.
