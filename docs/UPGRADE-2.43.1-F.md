# Upgrade to FieldLance 2.43.1-F

Start from validated 2.43.1-E source with local migration history through `20261013000680`. The patch installer checks exact baseline hashes for hand-edited files, backs up replaced files, regenerates project metadata and does not touch any database or Git history.

## Before local migration

Use Node 24 in WSL2 and keep the existing local Supabase stack running. First validate E and F source/contracts:

```bash
nvm use 24
npm run test:payable-realization-2431e
npm run test:closure-2431f
npm run test:financial-contract-2431a
npm run check
npm run build
git diff --check
```

Then run the independent PostgreSQL race gates. The race scripts create/remove disposable PostgreSQL 17 containers and do not connect to the application database:

```bash
docker pull postgres:17
npm run test:realization-concurrency-2431e
npm run test:amendment-concurrency-2431d
npm run test:closure-concurrency-2431f
```

Inspect migration history:

```bash
npx supabase migration list --local
```

Only `20261013000690_all_currency_closure_concurrency.sql` should be pending. If `00680` or anything earlier is pending, finish that phase first. Do not reset the database or mark an unapplied migration as applied.

## Apply locally

```bash
npx supabase migration up --local
npm run types:generate
npm run types:check
npm run test:closure-2431f
npm run metadata:generate
npm run release:consistency
git diff --check
```

The bundled type declaration reflects the intended F catalog shape, but the generated local catalog remains authoritative after applying `00690`; `types:check` must agree before certification.

## Manual checks

Verify at least one project with PKR plus a second finance-only currency; a Project Manager without finance authority; stale closure version retry; residual reserve blocking final close; funded unpaid liability visible at reconciliation but blocking final close; pre-F financially-final review state; late evidence rejection after full close; audited reopen and re-review.

Do not push `00690` to hosted Supabase as a standalone production activation. F depends on coordinated C/D/E semantics and remains behind G/H certification. After an applied F migration, correct defects with a reviewed forward migration rather than reverting only UI/types or rewriting migration history.
