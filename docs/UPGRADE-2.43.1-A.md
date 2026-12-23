# Upgrade to FieldLance 2.43.1-A

Baseline: FieldLance 2.43.0-r1 database head `20261013000600_data_integrity_reporting_security_fix.sql`.

2.43.1-A is a specification/characterization development increment only. It is **not** the production activation of the 2.43.1 financial-integrity model.

## Database

No database migration is included.

Expected migration inventory remains:

- count: 89;
- head: `20261013000600_data_integrity_reporting_security_fix.sql`.

Do not create placeholder reservation tables/functions in Phase A and do not disable the existing 2.43.0-r1 safeguards.

## Package/release marker

The source package is marked `2.43.1-A` so the development artifact is not confused with production-certified `2.43.1`.

Final package `2.43.1` is reserved for the assembled, migrated and certified release after phases B–H.

## Validation

```bash
npm run test:financial-contract-2431a
npm run test:funding-assurance
npm run test:finance-payables-2428
npm run test:project-lifecycle-24115
npm run check
git diff --check
npm run metadata:generate
npm run release:consistency
```

`npm run test:financial-contract-enforce-2431a` is expected to remain non-zero in Phase A because it is the future completed-release gate, not the Phase-A green gate.

No hosted Supabase push is required or authorized by this phase.
