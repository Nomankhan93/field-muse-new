# FieldLance 2.43.1-F — All-Currency Closure & Concurrency Completion

Baseline: 2.43.1-E with migration head `20261013000680_payable_realization_contract_settlement.sql`. F adds one forward migration, `20261013000690_all_currency_closure_concurrency.sql`. This remains a coordinated 2.43.1 development increment; G and H remain before production activation.

## Closure model

Project closure is now explicitly versioned. `survey_projects.closure_version` changes whenever authoritative financial or operational obligation state changes. `project_closure_status` returns the current version and `advance_project_closure` requires that exact non-zero value. A stale/legacy `p_version=0` call fails closed with `STALE_CLOSURE_VERSION`.

Financial finalization discovers the project's complete currency universe from authoritative contract reservations, recruitment envelopes, amendment holds, paid assignments/payable units, payable bridge links, finance accounts/journals, reservation events, legacy project funding commitments, opportunity snapshots and project compensation. Reconciliation is performed per currency. No currency surplus offsets another currency's shortfall.

Structured blockers contain category, currency, count, amount, blocked transitions and navigation context. `financially_reconciled` requires all relevant currencies to reconcile with no unknown exposure, unbridged events or unresolved payable-producing work. A funded unpaid liability is reported but blocks only `fully_closed`; residual free reserve also blocks only `fully_closed`, so it must be explicitly disposed before final closure.

## Concurrency protocol

F adds a project-global closure advisory lock above the existing project/currency financial lock. Every authoritative financial mutation first enters the project-global closure scope and then the deterministic currency scope. Final closure acquires the same global lock, discovers the currency set while that lock is held, locks currencies in sorted order and re-runs closure status before committing.

Operational evidence paths that can already own source rows use the non-blocking project-global lock and fail with a retry rather than waiting in an inverted lock order. Finance journals and legacy commitment changes also invalidate closure readiness. This prevents a close from committing against a liability/currency inserted between precheck and finalization.

The finalization-only suppression mechanism is a private `app_private.project_closure_finalization_guards` row keyed to the current transaction/project. Authenticated clients have no access to this table. User-settable custom session variables are not trusted for bypassing invalidation.

## Late evidence and corrections

A fully closed project rejects new obligation mutations with `PROJECT_FULLY_CLOSED`. Late evidence is not discarded or silently applied. Finance-authorized users must call the audited, idempotent `reopen_project_closure` RPC with the observed `closure_version`, a reason and a request UUID. Reopening preserves journal/history immutability, records an append-only `project_closure_events` entry and returns the project to `collection_closed` for operational/financial review.

Projects that were already `financially_reconciled` or `fully_closed` before F are not automatically certified. The migration preserves their historical state/timestamps, increments the version and marks `closure_financial_review_required=true`; they must pass the reviewed reopening/re-close path.

## Permissions and UI caller

Project management and financial finalization are distinct. `project_closure_status` remains usable by authorized project readers, but financial summaries/blocker amounts are returned only when `app_private.can_read_finance` is true. A Project Manager receives operational state plus a generic finance-permission blocker, not finance amounts. Operational transitions use `can_manage_project`; `financially_reconciled`, `fully_closed` and reopening require `can_manage_project_funding`.

Project Funding now submits the exact server `closure_version`, renders structured blockers, consumes the all-currency server readiness result, separates operational and finance-authorized actions and disables finalization until the server readiness flags are true. The full correction/reopen UX remains a G operational-integration task; F provides the authoritative backend route and pre-F review warning.

## Next phase

2.43.1-G completes bounded eligible sweeps, recovery/operator UX and cross-workspace integration. 2.43.1-H performs populated-clone migration rehearsal, interruption/retry recovery, complete real PostgreSQL concurrency certification, generated-type verification, full preflight and coordinated production activation. No hosted migration or Git push is part of F.
