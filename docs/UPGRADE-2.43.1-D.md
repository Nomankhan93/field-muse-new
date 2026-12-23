# Upgrade to FieldLance 2.43.1-D

Use Ubuntu WSL2, Node 24 and the validated C-r2 source. The ZIP installer verifies hashes and creates a file backup. It does not run migrations or change Git history. If it reports local source conflicts, reconcile them; do not force overwrite.

Review the SQL and run the embedded tests before applying locally:

```bash
npm run test:amendment-funding-2431d
npm run test:paid-correction-2431cr2
npm run test:financial-reservation-db-2431b
npm run test:paid-funding-db-2431c
npm run test:paid-rpc-signatures-db-2431cr1
npm run test:sql-authorization
npm run test:recruitment-hardening-2415
npm run check
npm run build
```

Then run the independent PostgreSQL session gate. This creates and removes its own uniquely named `postgres:17` Docker container; it never connects to or resets `poem-phase11`. Docker may pull the image on first use.

```bash
npm run test:amendment-concurrency-2431d
```

Only after these pass, inspect local migration history:

```bash
npx supabase migration list --local
```

C-r2 migrations through `20261013000660` must already be applied. The only pending migration for this patch should be `20261013000670`. If earlier migrations are pending, finish `docs/UPGRADE-2.43.1-C-r2.md` first; do not reset the database.

```bash
npx supabase migration up --local
npm run types:check
npm run metadata:generate
npm run release:consistency
git diff --check
git status --short
```

Reload browser tabs after the API/types update. Old amendment forms safely fail closed. Review actual legacy amendment rows before any hosted rollout. Exercise a funded increase, decline/cancel/expiry, protected release rejection and closed-project top-up locally. No Android-app smoke test is required. Mobile-browser verification belongs to the later deployed validation phase.

File rollback restores the installer backup. After applying 00670, do not roll back only frontend code to old amendment signatures; use a reviewed forward corrective migration or restore a coordinated local backup. Do not edit applied migration history. No `db push`, Git push or production certification is included.
