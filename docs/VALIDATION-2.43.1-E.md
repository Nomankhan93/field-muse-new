# Validation — FieldLance 2.43.1-E

Run `npm run test:payable-realization-2431e` for fresh-chain lifecycle, populated D→E adoption/security and UI source contracts. Run `npm run test:realization-concurrency-2431e` for four real independent PostgreSQL session races, then the existing D race gate.

Use all commands in `docs/UPGRADE-2.43.1-E.md`. Record actual WSL outcomes here or in `docs/VALIDATION-RESULTS-2.43.1-E.md`; never infer a concurrency pass from PGlite or source inspection.

Acceptance requires journal/reservation conservation, immutable snapshot rates, persistent cap tokens, protected cancellation, no settlement with pending/disputed/unpaid/unbridged/unclaimed evidence, fresh worker acknowledgment, independent manager authorization, idempotent settlement and late-evidence review. Restoration shortage must preserve evidence and block releases. Old bridge links must not cause a second journal during migration.

The A source detector closes payable-bridge linkage in E. Final project closure and bounded sweep remain F/G gaps, so `certify:financial-2431` is expected to remain blocked. Full historical npm test also has a documented pre-existing C-r2 recruitment-fixture incompatibility in `test-phase2124.mjs`. No claim of full preflight, browser E2E, hosted migration or production certification follows from the targeted suite.
