# FieldLance 2.43.1-H rebuild validation results

Rebuild date: 2026-10-21. Scope: H certification/activation tooling rebuilt against the final locally certified 2.43.1-G source state. Hosted Supabase was not mutated.

## Rebuild corrections and guard strengthening

- H remains a certification-only release and adds no database migration; migration head stays `20261013000700_operational_sweep_integration.sql`.
- The guarded installer now pins the final corrected G `00700` migration, the G sweep DB test, the G sweep concurrency harness, the corrected F closure-concurrency fixture, and the corrected Funding Workspace source.
- Local `certify:2431h` now runs `test:sweep-db-2431g` explicitly before `test:sweep-concurrency-2431g`.
- The installer itself still never connects to or mutates a database.

## Runtime-script corrections in rebuild r3

- Corrected stale/nonexistent finance relation names in the real-PostgreSQL authorization certification: `work_contract_reservations`, `work_amendment_funding_holds`, and `financial_reservation_events` are now checked instead of nonexistent `project_*` variants.
- Corrected the populated-clone inventory to derive its currency universe from the authoritative `app_private.project_closure_currencies(project_id)` function instead of stale hard-coded funding table names.
- These corrections change H certification tooling only; H still adds no database migration and does not change the G runtime schema.


## Final historical regression modernization

The full H preflight exposed fourteen historical gates whose fixtures or source-shape assertions predated later 2.43.1 safety and lifecycle contracts. This final corrective rebuild modernizes those tests only; it does not change production runtime code or add a migration.

- Paid historical fixtures now provide explicit finite payable-unit caps and current request identities instead of weakening `FINITE_PAYABLE_CAP_REQUIRED`.
- Historical paid-publication/recruitment fixtures establish authoritative protected funding before creating paid exposure.
- Funding retry coverage now requires exact same-key/same-payload replay to return the committed result without a second journal; a new-key overdraw remains a rejection.
- Collection closure history coverage now distinguishes collection closure/cancelled unfinished assignment from operational completion while preserving verified work evidence and end dates.
- Older exact-copy/source-shape UI assertions now target current safety invariants, including structured funding presentation, hard-conflict blocking, and the G sweep action.
- The C-r2 UI harness now mirrors the real `financialPresentation` dependency when transpiling `AssignmentFinancialTerms`, instead of resolving it from an artificial `scripts/finance` path.
- The 2.26 historical gate retains the later closure-version/finalization corrections while replacing obsolete legacy commitment assertions with authoritative recruitment-envelope/sweep assertions.

These are certification-regression tests only. Runtime finance, work-history, G sweep, finite-cap, closure, and idempotency implementations remain unchanged.

## Historical modernization r3 — recruitment reopen fixture correction

The first full certification run after historical modernization reached `test-phase2124.mjs` and exposed one remaining fixture-ordering defect. Closing recruitment changed `required_volunteers`, which can roll the canonical `project_auto` marketplace opportunity forward. The later withdrawal/reapply scenario incorrectly reused the pre-close opportunity id, so the current runtime correctly rejected it with `Published recruitment with open applications required`.

The r3 correction changes only the historical test fixture: after recruitment is reopened it resolves the current worker-facing `project_auto` row through `available_work_opportunities`, asserts that it is application-eligible, and refreshes the test's `autoOpportunity` id before the withdrawal/reapply scenario. No recruitment RPC, marketplace runtime, database migration, or production source is changed.

## Bundle-level validation performed for this rebuild

| Gate | Result |
|---|---|
| H guarded dry-run on reconstructed final G | **PASS** |
| H apply on reconstructed final G | **PASS** |
| H immediate re-check / idempotence | **PASS** |
| H certification source contract | **PASS** |
| H old/new client compatibility | **PASS** |
| H script syntax checks | **PASS** |
| Deterministic metadata check after apply | **PASS** |
| Internal payload checksums / manifest hashes | **PASS** |

## Runtime/hosted gates intentionally not claimed by this bundle rebuild

The following still require the user's intended WSL2 / Node 24 / Docker / sanitized-clone / linked-hosted environment:

- `npm run certify:2431h` full local certification and preflight;
- PGlite/database suites and real PostgreSQL authorization/race/recovery gates;
- sanitized populated-clone rehearsal and per-currency review;
- hosted migration dry-run;
- production backup plus isolated restore verification;
- coordinated hosted activation;
- matching web deployment and authenticated production smoke.

Final status of the rebuilt H patch remains **IMPLEMENTED, NOT CERTIFIED, NOT ACTIVATED** until those gates pass.
