# FieldLance 2.43.1-C-r2 — Validation gates

`npm run test:paid-correction-2431cr2` runs populated upgrade, paid RPC behavior and rendered terms/retry tests. It is registered in `npm test`.

The populated upgrade includes fixed/daily/survey legacy opportunities. Paid RPC behavior covers missing funding, direct shortlist, application and accepted invitation, exact hold transfer, acceptance, decline, withdrawal, expiry, cancellation protection, request replay, changed intent/actor denial, and transition immutability.

The UI suite renders the financial summary, checks missing-value semantics and verifies identical uncertain submissions retain a request key. TypeScript/build and existing B/C/C-r1 database/security checks supplement those tests.

`npm run certify:financial-2431` starts with the strict phase-A enforcement gate and then runs the correction suite and full preflight. It must fail while the eight D–G gaps remain. A successful C-r2 targeted run is not complete financial certification.

See `VALIDATION-RESULTS-2.43.1-C-r2.md` for results from this build. Real PostgreSQL multi-session concurrency, local Supabase catalog generation and deployed mobile-browser testing must not be inferred from PGlite or rendered-summary tests.
