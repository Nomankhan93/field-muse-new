# FieldLance handoff — 2.43.1-G

2.43.1-G completes the operational UX, bounded expired-protection sweep and cross-screen financial copy/type integration on top of F.

Migration head: `20261013000700_operational_sweep_integration.sql`.

Primary regression entry points:

- `npm run test:operational-finance-2431g`
- `npm run test:sweep-db-2431g`
- `npm run test:sweep-concurrency-2431g`
- `npm run test:financial-contract-enforce-2431a`

Expected financial matrix after G: all FC-A01 through FC-A14 CLOSED. This is implementation acceptance, not production activation certification.

## Mandatory activation boundary

A–H may be separate reviewable commits. C1/C2/D/E/F financial semantics must not be independently activated in production unless the intermediate state satisfies the complete conservation, ownership, release and concurrency invariants. 2.43.1-H owns populated-clone rehearsal, authorization/concurrency certification, hosted dry run, backup/recovery verification, coordinated activation and production smoke validation.
