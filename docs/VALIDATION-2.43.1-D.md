# Validation — FieldLance 2.43.1-D

`npm run test:amendment-funding-2431d` runs actual migrated PostgreSQL semantics in PGlite plus UI/RPC contract checks. It covers incremental holds, accepted transfer without journals, release bounds, request replay/conflicts, rollback, reductions, dispositions, expiry, stale versions, authorization, closed top-ups, legacy upgrades, interval weighting and currency isolation.

`npm run test:amendment-concurrency-2431d` uses independent PostgreSQL sessions in a disposable Docker container. It checks amendment-first/release-first, paid offer versus release, and two competing amendment offers. A failure is blocking; it must not be reported as a pass because embedded tests passed. Docker is unavailable in the build environment, so this gate requires local WSL execution.

Run relevant B/C/C-r2 database tests, SQL authorization, recruitment, generated types, TypeScript, build, release secret scan and release consistency. See `VALIDATION-RESULTS-2.43.1-D.md` for recorded evidence and limitations.

The strict A–H financial certification remains intentionally blocked on E/F/G gaps; D does not certify payable realization, final closure or sweep correctness.
