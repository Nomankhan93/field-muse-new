# FieldLance 2.43.1-E handoff

Build: Payable Realization, Cancellation & Settlement. Baseline D; forward migration 00680. Start with `docs/PHASE-2.43.1-E.md`, `docs/UPGRADE-2.43.1-E.md` and the validation-results record.

Existing immutable finance journals remain money authority. Contract protection tracks unrealized versus realized exposure; payment does not consume twice and reversals restore protection. Cancellation and completion retain protection until evidence-aware settlement with fresh worker acknowledgment and independent NGO Admin review. Late evidence reopens review; funding restoration and bridge reconciliation are explicit.

New tables: work_contract_finance_state, work_payable_authorizations, work_payable_finance_exceptions. New public RPCs: work_contract_settlement_status, acknowledge_contract_evidence, settle_work_contract, restore_work_contract_protection. The existing act_work_payable signature stays canonical, now wrapping shared scope locking and atomic financial failure. The original implementation is private and client execute is revoked.

Known limits: conservative full restoration of released protection; historical unknown/over-cap adoption requires explicit later review; request keys are in-memory and uncertain reloads require state inspection. Do not clear finance-review flags manually or edit applied migration history. No external payment execution is added.

Next: 2.43.1-F — currency-complete versioned project closure, unclaimed/contract-settlement readiness and audited correction/reopening. G — sweeps and remaining operations. H — production rehearsal/certification. Do not deploy C/D/E independently to production.

User project: /home/noman/projects/poem-phase1.1; local Supabase poem-phase11. No Android-app smoke tests. The patch does not commit, push or run migrations. Required WSL E/D concurrency gates are separate from embedded tests.
