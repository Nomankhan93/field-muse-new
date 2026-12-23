# FieldLance 2.43.1-F handoff

Release: `2.43.1-F — All-Currency Closure & Concurrency Completion`

- Baseline: `2.43.1-E`
- New migration: `20261013000690_all_currency_closure_concurrency.sql`
- Hosted database: not changed
- Production activation: not authorized; G/H remain

Primary implementation: all-currency closure snapshot/blockers, `closure_version`, project-global closure serialization, stale-write protection, finance permission redaction, final locked recheck, append-only closure history, pre-F review marker and audited idempotent reopening.

Run `docs/UPGRADE-2.43.1-F.md`. Do not skip the real PostgreSQL F concurrency gate before local acceptance.
