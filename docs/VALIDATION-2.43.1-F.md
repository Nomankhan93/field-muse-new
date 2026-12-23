# Validation — FieldLance 2.43.1-F

## Required targeted gates

```bash
npm run test:closure-2431f
npm run test:closure-concurrency-2431f
npm run test:payable-realization-2431e
npm run test:realization-concurrency-2431e
npm run test:amendment-funding-2431d
npm run test:amendment-concurrency-2431d
npm run test:financial-contract-2431a
npm run check
npm run build
git diff --check
```

`test:closure-2431f` includes source-contract, Funding Workspace caller and embedded PostgreSQL behavior checks. `test:closure-concurrency-2431f` is the required independent-session PostgreSQL 17 gate covering finance-vs-closure stale serialization, deterministic reversed multi-currency lock order, mutation rejection after full close and competing reopen requests.

## Acceptance matrix

- Currency discovery covers reservation, payable and finance sources independently per ISO currency.
- `p_version=0` and stale versions fail; locks do not replace version checks.
- Project-global closure lock is always acquired before financial currency locks.
- Finalization re-discovers currencies and rechecks blockers while locks are held.
- Operational evidence changes and financial mutations invalidate stale readiness.
- Fully closed projects reject new obligations until audited reopening.
- Reopen is finance-authorized, versioned, request-idempotent and append-only-audited.
- Project Manager operational access does not disclose finance balances/blocker amounts.
- Historical pre-F financial-final states are review-required rather than silently certified.
- Existing E contract settlement, reversals and late-evidence preservation remain intact.

Full production certification remains 2.43.1-H.
