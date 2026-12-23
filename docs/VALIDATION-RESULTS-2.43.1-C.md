# FieldLance 2.43.1-C — Validation Results

This file records validation executed while building the artifact. Environment-dependent gates not actually executed must remain explicitly pending.

## Build-environment results

- `test:paid-publication-envelope-2431c1`: PASS — 12 scenarios.
- `test:paid-offer-reservation-2431c2`: PASS — 13 scenarios.
- `test:financial-contract-2431a`: PASS characterization; expected state after C is 6 CLOSED / 8 GAP.
- `test:financial-reservation-2431b`: PASS — 14 scenarios after making the B foundation gate phase-aware.
- `git diff --check`: PASS against the 2.43.1-B baseline after final overlay.
- metadata: PASS; release consistency: PASS — 7 scenarios.
- dependency install (`npm ci --ignore-scripts --prefer-offline --no-audit --no-fund`): TIMED OUT in the sandbox, so dependency-backed TypeScript/build/PGlite results are not claimed here.
- TypeScript/TSX parser syntax check for the three modified UI files plus `database.types.ts`: PASS.
- `test:paid-funding-db-2431c`, full semantic TypeScript check and Vite build: pending for the user's normal WSL2 environment because dependencies were unavailable after the timed-out install.
- baseline migration integrity: PASS — all 91 A/B migrations unchanged; C adds only `00630` and `00640`, for 93 total.
- real PostgreSQL multi-session concurrency: required in the normal WSL2/local Supabase environment before any coordinated production activation.

## Inherited historical preflight note

The user's B certification run already showed the C baseline has several inherited historical regression gates with stale release/head assumptions while the B financial reservation static/DB gates and build passed. C does not treat those inherited failures as proof of a C financial defect, but it also does not claim a fully green historical preflight until those maintained gates are reconciled in a later narrow test-maintenance correction.
