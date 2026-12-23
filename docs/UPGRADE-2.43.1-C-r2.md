# FieldLance 2.43.1-C-r2 — Local Upgrade

Apply the patch to the uploaded C-r1 baseline. The patch installer verifies every changed baseline file and saves a backup before writing. It never changes databases or rewrites 00630.

## Local database preparation

Run from Ubuntu WSL2 with the project's local Supabase running:

```bash
cd /home/noman/projects/poem-phase1.1 || exit 1
node scripts/prepare-paid-upgrade2431cr2.mjs --check
node scripts/prepare-paid-upgrade2431cr2.mjs --prepare
git diff -- supabase/migrations/20261013000630_paid_publication_envelope.sql
npx supabase migration up --local
```

The helper derives the local Docker container from `supabase/config.toml`, reads `supabase_migrations.schema_migrations`, and performs no database writes. It accepts no remote connection string. If history cannot be read, it stops without altering a file.

- **00630 already applied:** its file remains unchanged. Apply 00660 forward (and any earlier locally pending migrations in order).
- **00630 pending/failed:** the helper verifies the original file hash, backs it up, and moves legacy classification before constraint validation. This changes only the pending local migration source. Review and commit that explicit repair after populated testing. Re-running the helper is harmless.
- **00630 modified outside this patch:** the helper refuses to overwrite it. Reconcile the local diff first.

Before any future hosted rollout, inspect that target's actual migration history. A repair prepared for a pending local database is not authority to rewrite already-applied hosted history. No hosted `db push` belongs in this C-r2 workflow.

## Validation

```bash
npm run test:paid-correction-2431cr2
npm run test:financial-reservation-db-2431b
npm run test:paid-funding-db-2431c
npm run test:paid-rpc-signatures-db-2431cr1
npm run check
npm run build
npm run metadata:generate
git diff --check
```

The populated-upgrade test intentionally uses the unrepaired baseline from the package fixture, reproduces its failure, then executes the repaired sequence. Both applied and pending file states are tested. Public signatures are unchanged; local catalog/type consistency remains a release gate.

Do not reset a populated database merely to make a migration pass. Retain all reservation/financial events. Once real financial events exist, recover through a reviewed forward correction rather than reverting only the SQL/UI bundle.
