# Upgrade to FieldLance 2.43.1-E

Use validated 2.43.1-D source and local migration history through `20261013000670`. The installer checks baseline file hashes, backs up changed files and refuses conflicting edits. It does not modify databases or Git history. Local additions to the D validation-results document are preserved because E does not replace that file.

Run targeted tests before applying the new migration locally:

```bash
npm run test:payable-realization-2431e &&
npm run test:amendment-funding-2431d &&
npm run test:paid-correction-2431cr2 &&
npm run test:financial-reservation-db-2431b &&
npm run test:paid-funding-db-2431c &&
npm run test:paid-rpc-signatures-db-2431cr1 &&
npm run test:sql-authorization &&
node scripts/test-phase212.mjs &&
npm run check &&
npm run build &&
npm run check:release-secrets
```

Run the required independent PostgreSQL session gates. Each creates/removes its own uniquely named disposable PostgreSQL 17 container, without application database access or exposed ports. If Docker Hub times out, retry the image pull before running the tests; do not interpret an image-download failure as a SQL test result.

```bash
docker pull postgres:17 &&
npm run test:realization-concurrency-2431e &&
npm run test:amendment-concurrency-2431d
```

Inspect local migration history:

```bash
npx supabase migration list --local
```

Only `20261013000680` should be pending. If earlier migrations are pending, complete the D upgrade first. Do not reset the local database or mark unapplied migrations as applied. After all gates pass:

```bash
npx supabase migration up --local &&
npm run types:check &&
npm run metadata:generate &&
npm run release:consistency &&
git diff --check
```

Reload open browser tabs. Locally exercise approval → partial payment → withdrawal → reversal → correction; cancellation/completion → worker acknowledgment → independent settlement; and late evidence → funding restoration → reconciliation. Review legacy blockers rather than clearing state directly. Payment recording is evidence bookkeeping and does not execute a provider transfer.

Review `docs/VALIDATION-RESULTS-2.43.1-E.md` for unexecuted gates. File rollback uses the installer backup; after applying 00680, use a reviewed forward correction or coordinated local backup restore instead of reverting only UI/types. Keep applied migration history immutable. No hosted `db push`, Git push, Android-app test or production certification is included.
