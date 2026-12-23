# FieldLance 2.43.1-D handoff

Baseline C-r2; migration head `20261013000670_amendments_funding_mutation_safety.sql`; 96 migrations. Package contains funded forward amendments, conservative interval protection, actor/payload-bound retries, authoritative reserve-release limits, and closed-collection top-ups. UI and generated types match the new single amendment signatures. Base contract and existing earned snapshots are immutable.

Read `docs/PHASE-2.43.1-D.md`, `docs/UPGRADE-2.43.1-D.md`, and `docs/VALIDATION-RESULTS-2.43.1-D.md` before applying migrations. Installer changes files only and preserves a backup. No hosted push.

Status: development candidate. Targeted validation passes. Independent PostgreSQL Docker races remain a mandatory local gate; broader npm test hits a separately reproduced C-r2 historical recruitment fixture failure. Do not claim full preflight or production readiness.

Next development: E — Payable Realization, Cancellation & Settlement. Consume contract protection atomically with actual bridge effects; preserve paid overpayment behavior, reversals, late evidence and unresolved obligations. Introduce evidence-aware cap consumption and settlement instead of releasing D's conservative retained protection. Pending-amendment acceptance currently checks reservation version; coordinate this deliberately with E's realization version changes. F must then implement all-currency/versioned closure and audited correction/reopening. G handles bounded expiry sweep and operational integration; H certifies the combined release.
