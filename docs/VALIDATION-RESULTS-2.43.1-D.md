# Validation results — FieldLance 2.43.1-D

Build environment: Node 24.19.0; PostgreSQL semantics exercised through the repository's PGlite migration harness. User target: Ubuntu WSL2 / Node 24.21.0. No hosted database or repository was changed.

## Passed

- 26 new D checks: 15 amendment/funding behavior cases, 6 populated-upgrade/interval/currency cases, 5 UI and generated-RPC source-contract checks.
- C-r2 upgrade, current-schema paid-offer behavior and summary/retry checks: 20 scenarios. The former shadow amendment test now exercises an authoritative funded hold and immutable terms; other offer paths still run against the current complete migration chain.
- B database foundation: 10 scenarios; C database catalog/security: 7; C-r1 RPC catalog: 4. Shadow activation expectations updated for D without permitting client writes.
- SQL authorization and recruitment hardening (20 checks).
- Workforce payable regressions: 31 scenarios. The legacy amendment test now expects review-required instead of issuing an unfunded amendment; earned payable rate snapshots remain unchanged.
- Generated database types, TypeScript check, Vite build, offline-shell checks and privileged-credential source scan.
- A characterization: 10 CLOSED, 4 GAP. D closes the release/amendment/top-up/request-identity source detectors; these static classifications are not concurrency certification.
- C1 source contracts: 12; C-r1 source signatures: 9; release consistency: 7.

## Not a full certification pass

The broader `npm test` suite was attempted. After updating the D-affected legacy amendment regression, it stopped in `scripts/test-phase2124.mjs` at `apply_work_opportunity`: `Published recruitment with open applications required`. Running that exact historical test against an unchanged C-r2 Git snapshot reproduces the same failure. This is a pre-existing historical recruitment fixture incompatibility; it was not hidden, skipped in npm test, or repaired by weakening recruitment guards. Later historical suites were not all executed.

Independent PostgreSQL session races were not executed successfully here because Docker is absent. `npm run test:amendment-concurrency-2431d` is supplied as a mandatory local gate. It uses a disposable PostgreSQL 17 container, explicitly observes advisory-lock contention, and checks both amendment/release orderings, offer/release and two pending-amendment contenders. Its syntax was checked, but its Docker execution remains unverified until run in WSL. Do not report D concurrency as passed before that result.

No browser-rendered interaction suite, hosted migration, production rollout or mobile-browser certification is claimed. UI checks are source contracts, not end-to-end interaction tests.

Four A–H gaps remain: payable realization/settlement (E), unclaimed fixed entitlement and closure (E/F), all-currency/versioned closure (F), and eligible bounded sweep (G). Strict financial certification must remain blocked until these are implemented and H completes.

## Local WSL validation — 2026-10-13

Supersedes the earlier pending local concurrency gate:
- All four independent PostgreSQL session races passed.
- C-r2 regression tests, types, build and offline checks passed.
- Migration 20261013000670 applied successfully to local Supabase.
- Post-migration types, metadata, release consistency and git diff --check passed.

The documented historical full-suite failure and E–H production gates remain.
