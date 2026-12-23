# FieldLance 2.43.1-C-r1 — Validation Results

Artifact-build validation:

- `test:financial-contract-2431a`: PASS — 5 specification scenarios; living matrix remains 6 CLOSED / 8 GAP.
- `test:financial-reservation-2431b`: PASS — 14 scenarios.
- `test:paid-publication-envelope-2431c1`: PASS — 12 scenarios.
- `test:paid-offer-reservation-2431c2`: PASS — 13 scenarios.
- `test:paid-rpc-signatures-2431cr1`: PASS — 9 scenarios.
- Metadata check: PASS.
- Release consistency: PASS — 7 scenarios.
- Generated type snapshot contains one declaration for each corrected RPC and marks trailing defaults optional.

Not claimed in the artifact-build sandbox because project dependencies/local Supabase are unavailable here:

- `test:paid-rpc-signatures-db-2431cr1`
- `test:paid-funding-db-2431c`
- catalog-derived `npm run types:generate` / `npm run types:check`
- full TypeScript check/build/preflight

Those are required on the user's WSL2 local Supabase before commit/deployment. The purpose of C-r1 is specifically to make real catalog-derived type generation deterministic; a hand-maintained type snapshot is not the final acceptance authority.
