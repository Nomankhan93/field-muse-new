# FieldLance 2.43.1-C-r2 — Build evidence

Validated against the supplied C-r1 ZIP in an isolated working copy. Node 24.19.0; project dependencies installed with npm ci. Public RPC signatures and generated database types are unchanged.

| Check | Result |
|---|---|
| Populated upgrade | PASS — 4 scenarios; original failure reproduced, fixed/daily/survey upgrade succeeds, history retained |
| Paid RPC behavior | PASS — 12 scenarios; all three sources, holds, acceptance, decline, withdrawal, expiry, replay, cancellation and trigger guards |
| UI/retry | PASS — 4 scenarios; rendered terms, missing values, both surfaces, stable uncertain retry |
| B foundation database | PASS — 10 scenarios |
| C database | PASS — 7 scenarios |
| C-r1 catalog database | PASS — 4 scenarios |
| A specification | PASS — 5 checks; 6 source-detected closures / 8 gaps |
| B foundation source checks | PASS — 14 scenarios |
| C1 source checks | PASS — 12 scenarios |
| C2 source checks | PASS — 13 scenarios |
| C-r1 signature source checks | PASS — 9 scenarios |
| SQL authorization | PASS |
| Recruitment hardening regression | PASS |
| TypeScript | PASS |
| Production build + offline shell checks | PASS |
| Metadata/release consistency, secret scan and diff whitespace | PASS |
| Patch installer | PASS — conflict refusal, backups, reapply, unrelated-file preservation; 00630 unchanged |
| Strict financial enforcement | EXPECTED FAIL — FC-A06–A12 and FC-A14 remain open |

The C-r2 correction suite is registered in npm test. The final `certify:financial-2431` command explicitly runs strict enforcement before preflight, so known gaps cannot be hidden by characterization-mode success.

No hosted database was changed. No real PostgreSQL multi-session race test, Docker/local Supabase migration-history probe, catalog-generated type refresh, browser E2E or deployed mobile-browser verification was performed here. PGlite behavior and catalog checks do not substitute for those final gates. The full historical preflight was not claimed: this is an intermediate phase with intentional financial enforcement failures.

The actual failure found while testing C-r1 acceptance was `record "new" has no field "opportunity_id"`. The forward migration repairs table-specific trigger dispatch while retaining immutability and lifecycle validation. Applied 00630 remains byte-identical in this patch; pending-only repair is an explicit separate local preparation step.
