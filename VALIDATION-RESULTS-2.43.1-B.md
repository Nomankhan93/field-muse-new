# FieldLance 2.43.1-B — Validation Results

Date: 2026-10-12

## Completed in the build workspace

### Phase-A financial contract characterization

Command:

```bash
npm run test:financial-contract-2431a
```

Equivalent script execution was completed successfully in this build workspace.

Result: **PASS**.

- 5 specification/harness checks passed.
- All 14 remaining implementation scenarios still report `GAP`.
- No C1/C2/D/E/F/G runtime defect was falsely marked closed merely because Phase B added shadow schema/primitives.

### Phase-B reservation foundation static gate

Command:

```bash
npm run test:financial-reservation-2431b
```

Equivalent script execution was completed successfully.

Result: **PASS — 14/14 scenarios**.

Verified:

- package `2.43.1-B` and migration count/head (`91`, `20261013000620_financial_reservation_legacy_classification.sql`);
- additive shadow envelope/contract/amendment ownership buckets and conservation constraints;
- current funding/offer/payable/closure RPCs are not redefined by B;
- RLS/direct-write denial and finance-read boundaries;
- append-only reservation events;
- payload-bound idempotency primitives;
- canonical project/currency + ordered finance-account lock helpers;
- cross-project/organization/currency ownership checks;
- guarded lifecycle/activation transitions;
- conservative legacy evidence classification without deriving daily/survey caps from dates or `target_surveys`;
- bounded deterministic operator-driven backfill with duplicate-safe source/event keys;
- no reservation authority created by backfill and no unbounded all-data backfill loop inside the schema migration;
- the shadow status never presents a calculable/prospective free reserve before controlled activation;
- event links are scope-validated, including legacy-event ownership;
- committed mutation requests and their identity/payload are immutable;
- B docs and generated database type registrations.

### Generated database type syntax

A standalone TypeScript compile of `src/lib/supabase/database.types.ts` was run with a temporary compiler configuration that disables project-level external type libraries.

Result: **PASS**.

This validates the syntax/shape of the generated-type edits; it does not replace full `npm run types:check` against the installed project dependency graph.

### Metadata/release consistency

Commands equivalent to:

```bash
npm run metadata:generate
npm run metadata:check
npm run release:consistency
```

Result: **PASS**.

- FILES/project tree/analysis context regenerated and checked;
- release consistency: **7/7 PASS**;
- package/lockfile/current-doc release marker: `2.43.1-B`.

### Script syntax / package JSON

New/updated Node test scripts passed `node --check`. `package.json` and `package-lock.json` parse successfully.

## Database engine / dependency-backed validation limitation

A clean dependency install was attempted repeatedly, including a focused PGlite install, but the sandbox network/package download timed out and left an incomplete package. The partial `node_modules` tree was removed from the release artifact.

Therefore this workspace does **not** claim these commands as executed/passed:

```bash
npm run test:financial-reservation-db-2431b
npm run test:funding-assurance
npm run test:finance-payables-2428
npm run test:funding-retry-2416
npm run test:sql-authorization
npm run test:security-advisor-24110
npm run test:data-integrity-2430
npm run types:check
npm run check
npm run build
npm run preflight
```

`test:financial-reservation-db-2431b` is included in the artifact and is registered in the normal test aggregate. It must execute the full migration chain through 2.43.1-B in the normal FieldLance WSL2/Node 24 environment.

Real PostgreSQL/Supabase multi-session concurrency validation remains mandatory before C1/C2/D/E/F authoritative activation; PGlite alone is not concurrency/deadlock certification.

## Activation/certification status

**2.43.1-B source artifact: built and statically validated.**

**Hosted B migration / final FieldLance 2.43.1 financial-integrity release: not certified by this sandbox.**

The B migrations are designed to remain shadow-only. Existing funding/offer/payable/closure runtime authority remains unchanged until later coordinated activation.

## Final hardening/integrity checks

A final source review tightened the B foundation before packaging:

- `activation_state` is now DB-enforced as `shadow` for all three reservation-owner tables during Phase B; a later activation migration must deliberately replace the guard;
- committed financial mutation requests are immutable, request identity/payload cannot be rewritten, and PL/pgSQL result variables use unambiguous names;
- reservation events validate the project/organization/currency scope of linked envelope, contract, amendment, request and legacy-classification records;
- contract reservations preserve an immutable `original_authorized_amount = round(base_rate × max_payable_units, 4)` for initial offer provenance while leaving current authorization available for later amendment-aware phases;
- the legacy backfill is operator-driven and bounded rather than an unbounded all-data loop inside the schema migration transaction;
- Phase-B status always reports `foundation_authoritative=false`, `legacy_backfill_required=true`, `free_reserve_if_activated=null` and `free_reserve_calculable=false` so an empty/stale shadow classification set can never be mistaken for spendable reserve.

Final integrity checks completed in this workspace:

- the original **89** baseline migrations are byte-for-byte unchanged;
- `src/` differs from the A baseline only at `src/lib/supabase/database.types.ts`;
- standalone TypeScript compilation of that database type declaration passes;
- SQL dollar-quoted body counts are balanced for both new migrations;
- `git diff --check` against the 2.43.1-A baseline passes;
- no `node_modules`, `dist`, `.git`, accidental generated `database.types.js`, local secret `.env`, private key or certificate artifact is present in the release input.

Because the PGlite dependency could not be installed in this sandbox, `src/lib/supabase/database.types.ts` was synchronized to the new public schema/type surface and syntax-checked, but the normal catalog-driven `npm run types:generate` was **not** executed here. In the normal WSL2 environment, run the migration-chain database gate first, then `npm run types:generate` / `npm run types:check` and review any generated diff before commit/deployment.
