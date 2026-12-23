# FieldLance 2.43.1-H handoff

H is the certification and coordinated activation increment over the G migration head `20261013000700_operational_sweep_integration.sql`. It adds no database migration.

Primary commands:

```bash
nvm use 24
npm ci
npm run certify:2431h
npm run rehearse:clone-2431h
npm run hosted:dry-run-2431h
npm run hosted:backup-2431h -- --output-dir=/secure/path
npm run hosted:verify-restore-2431h
```

Hosted operations require separate release authorization. Follow docs/UPGRADE-2.43.1-H.md for the pinned direct target, frozen snapshot, signed evidence, isolated database recovery and separate Storage recovery. A local PASS alone is not activation evidence.

Production activation rule: **A–H may be implemented as separate reviewable patches/commits, but C1/C2/D/E/F financial semantics must not be independently activated in production unless the resulting intermediate system satisfies the same conservation, ownership, release, and concurrency invariants.**
