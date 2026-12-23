# FieldLance 2.43.1-H — Upgrade Rehearsal, Certification & Coordinated Activation

Baseline: 2.43.1-G with migration head `20261013000700_operational_sweep_integration.sql`. H intentionally adds **no database migration**. It is the release-certification and activation-control increment for the assembled A–G financial-integrity work.

## Goal

Prove that the complete paid-contract lifecycle can be upgraded, authorized, raced, reconciled and operated safely before the coordinated production rollout. H does not invent another funding model or weaken any C1/C2/D/E/F invariant.

## Certification gates

H requires all of the following evidence:

1. **Sanitized populated clone** — rehearse the real migration chain against a sanitized populated non-production clone, inventorying finance state before and after.
2. **Interrupted migration recovery** — inject transactional failure into each 2.43.1 financial migration and prove rollback + clean resume on disposable PostgreSQL.
3. **Per-currency reconciliation** — preserve the F rule that each project/currency is reconciled independently; no cross-currency netting is accepted.
4. **Authorization suite** — run existing SQL/security tests and real PostgreSQL grant/direct-mutation checks for finance surfaces.
5. **G runtime + real PostgreSQL concurrency** — rerun the G sweep database behavior suite, then the D amendment, E realization, F closure and G sweep multi-session race suites.
6. **Old/new client compatibility** — canonical paid-offer signatures retain safe trailing defaults; legacy closure clients with version `0` fail closed and must refresh.
7. **Full final preflight** — run project type generation/check, complete test suite, TypeScript check and production build under pinned Node 24.
8. **Hosted dry run** — inspect the pinned direct database read-only and sign the reviewed migration history and exact SQL plan.
9. **Backup/recovery verification** — create restricted schema/data backup evidence with SHA-256 manifest outside the repository before activation.
10. **Controlled activation sequence** — verify fresh signed evidence, then lock and recheck the approved database history and backup inventory before atomically applying the reviewed SQL.
11. **Production smoke** — after matching web deployment, verify production public reachability and complete authenticated role/workflow smoke manually.

## Production activation rule — mandatory

> **A–H may be implemented as separate reviewable patches/commits, but C1/C2/D/E/F financial semantics must not be independently activated in production unless the resulting intermediate system satisfies the same conservation, ownership, release, and concurrency invariants.**

H is the only planned coordinated activation boundary for this 2.43.1 program. Passing source tests alone is not activation authorization; populated-clone, real PostgreSQL, backup and hosted dry-run evidence are required.

## H tooling

- `npm run test:certification-2431h` — static certification-contract checks.
- `npm run test:client-compat-2431h` — old/new RPC compatibility checks.
- `npm run test:upgrade-recovery-2431h` — disposable PostgreSQL interruption/recovery rehearsal.
- `npm run test:authorization-pg-2431h` — real PostgreSQL finance authorization/grant checks.
- `npm run certify:2431h` — Node 24 local certification: targeted finance/security gates, explicit G sweep DB + concurrency gates, full `npm run preflight`, and `git diff --check`.
- `npm run rehearse:clone-2431h` — guarded sanitized-clone dry-run/apply rehearsal.
- `npm run hosted:dry-run-2431h` — read-only direct migration review and approval.
- `npm run hosted:backup-2431h` — single-snapshot database archive and signed SHA-256 inventory.
- `npm run hosted:verify-restore-2431h` — restore to a challenged loopback database and attest matching history, ledger, roles and storage metadata.
- `npm run hosted:activate-2431h` — fail-closed coordinated DB activation requiring signed certification, plan, clone and database/Storage recovery evidence plus the exact confirmation token.
- `npm run smoke:production-2431h` — public production HTTP smoke after matching web deployment.

## Completion semantics

`2.43.1-H` can be **built** without touching hosted Supabase. It is **certified** only after all local/clone/hosted pre-activation gates pass. It is **activated** only after the guarded hosted migration push, matching web deployment, authenticated production smoke and recorded recovery evidence complete successfully.
