# Validation results — FieldLance 2.43.1-E

Build environment: repository PGlite migration harness and Node 24. No hosted database was changed. User target: Ubuntu WSL2 / Node 24.21.0.

## Evidence

- 21 E checks passed: 13 lifecycle/settlement scenarios, 5 populated D→E adoption/exception/security scenarios and 3 UI/generated-RPC source contracts.
- Lifecycle coverage includes approval/payment/reversal conservation, replay, correction token reuse, protected cancellation/completion, worker acknowledgment, independent settlement, late evidence after release, restoration shortage/top-up, cap rejection, fixed entitlement, actor isolation and pending amendment acceptance after realization.
- A protected daily attendance workflow passed through public check-in, checkout, completion, attendance review and payable approval, asserting unresolved evidence and unpaid-balance settlement blockers.
- 26 D behavior, upgrade/interval/currency and UI contract checks passed on E.
- C-r2 populated upgrade and current offer/UI/retry checks: 20; B database/security foundation: 10; C database/security: 7; C-r1 database RPC catalog: 4; SQL authorization gate passed.
- Existing workforce payable regressions: 31 scenarios passed, including legacy survey withdrawal/reapproval, daily attendance and fixed claims.
- Generated database types and TypeScript check passed. Vite production build, offline-shell asset/navigation/cache-isolation checks and release-secret scan passed.
- A characterization: 11 CLOSED, 3 GAP. E closes FC-A09 payable realization linkage. FC-A10/11 final closure and FC-A12 sweep remain explicitly open. Static characterization is not concurrency certification.
- Metadata and all 7 release-consistency checks passed; Git whitespace check passed. The 23-file installer passed baseline check, conflict rejection without writes, successful application, repeat no-op and preservation of local D validation additions. ZIP integrity and payload hashes were verified.
- E race-runner syntax and all four sequential fixture rehearsals passed; actual simultaneous sessions remain unexecuted here.

## Required local gates and limitations

Docker is unavailable in the build environment. The supplied four independent PostgreSQL session races have not been executed here and remain mandatory in WSL. Sequential fixture rehearsal verifies setup/assertions only; it is not concurrency evidence. The existing D race gate should also run against E.

No browser-rendered interaction, mobile-browser, hosted upgrade or full production certification is claimed. UI checks inspect source contracts. Focused lifecycle scenarios use synthetic approved-attendance payable rows; one new protected attendance scenario and existing workforce regressions also exercise public source workflows. Historical npm test has the previously reproduced C-r2 recruitment fixture failure in `test-phase2124.mjs`; E does not hide or weaken that guard. F/G/H remain before production activation.
