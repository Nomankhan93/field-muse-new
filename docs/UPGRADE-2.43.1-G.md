# FieldLance 2.43.1-G local upgrade / verification

This is a development verification sequence. Do not push the migration to hosted Supabase as an isolated finance activation.

1. Confirm the local migration head through `20261013000690_all_currency_closure_concurrency.sql` is applied and F tests pass.
2. Apply `20261013000700_operational_sweep_integration.sql` to the disposable/local database only.
3. Regenerate types and confirm no diff beyond the expected G RPC registration.
4. Run:

```bash
npm run test:operational-finance-2431g
npm run test:sweep-db-2431g
npm run test:financial-contract-enforce-2431a
npm run test:closure-2431f
npm run test:payable-realization-2431e
npm run test:amendment-funding-2431d
npm run test:ui-consistency-24211
npm run check
git diff --check
```

5. On a Docker-capable workstation, run `npm run test:sweep-concurrency-2431g` before treating G as locally accepted.
6. Keep hosted migration/application activation blocked for H certification.
