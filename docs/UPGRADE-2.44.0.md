# Upgrade to FieldLance 2.44.0

2.44.0 is the Safety & Release Gate release on top of 2.43.1-I. It adds
forward migrations and no other schema change:

- `20261013000730_attendance_workspace_row_scope.sql` (WP-1 / DB-01):
  row-scopes `attendance_workspace` — managers project-wide, platform
  oversight read-only, workers own sessions only.
- `20261013000740_withdrawal_allocation_reversal_guard.sql` (WP-2 / FIN-01):
  trigger-level block on direct reversal of withdrawal-allocated payment
  events; legitimate withdrawal reversal preserved.
- `20261013000750_fin01_generic_reversal_bypass.sql` (FIN-01 follow-up):
  closes the generic-reversal bypass in 00740 — knowledge of an allocation's
  `reversal_request_id` is no longer authority. Allocated reversals require
  the dedicated finance-admin operation (full allocation match +
  `can_manage_finance()` + transaction-local withdrawal marker); the generic
  `act_work_payable` RPC refuses allocated payments; dedicated manual/mock
  reversal heals an already-reversed-externally allocation. Must land
  before/with the WP-6 hosted apply; never apply 00740 without 00750.

Migration head: 00750, 104 migrations total.

## Hosted upgrade order (owner-run, after WP-0 evidence)

1. Back up the hosted database and verify the restore path.
2. Apply 00730, then 00740, then 00750, to the hosted Supabase project.
3. Re-run the function-hash query; hashes must match repo replay.
4. Certification green on the exact main commit to be deployed.
5. Deploy that exact commit to Vercel (git auto-deploy is disabled) and
   smoke test; confirm production no longer serves baseline `6518389`.

Do not apply these migrations to hosted, and do not deploy, until the WP-0
hosted-evidence parity check and the WP-5 CI/branch-protection steps in
`docs/PHASE-2.44.0.md` are complete. No real GPS / real money until the
2.45/2.46 gates.
