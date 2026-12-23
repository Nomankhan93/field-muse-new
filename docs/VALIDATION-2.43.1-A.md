# FieldLance 2.43.1-A Validation

## Scope

2.43.1-A validates that the future financial-integrity implementation starts from a frozen, machine-checkable contract. It deliberately does not claim that current funding defects are fixed.

## Dedicated specification/characterization gate

```bash
npm run test:financial-contract-2431a
```

This must verify:

- package/lockfile identify `2.43.1-A`;
- migration inventory remains 89 with the 2.43.0-r1 head;
- mandatory conservation, rounding, liability-ownership, release, legacy, idempotency and activation rules exist in the machine-readable spec;
- fixed/daily/per-survey semantics are explicit;
- `target_surveys` is not a payment-cap contract;
- lock/concurrency responsibility begins in Phase B;
- all documented failure scenarios have valid detectors and map to frozen invariants;
- current source is reported as `GAP`/`CLOSED` without forcing normal CI red.

## Expected-gap enforcement command

```bash
npm run test:financial-contract-enforce-2431a
```

In Phase A this command is expected to fail while one or more known gaps remain. Do not add it to ordinary green CI until implementation phases have closed the full acceptance matrix. At final 2.43.1 certification it becomes mandatory.

## Relevant regression gates

Because Phase A changes no runtime/database behavior, targeted regressions are sufficient:

```bash
npm run test:funding-assurance
npm run test:finance-payables-2428
npm run test:project-lifecycle-24115
npm run test:data-integrity-2430
npm run check
npm run build
git diff --check
npm run metadata:generate
npm run release:consistency
```

A full historical preflight is not required merely for the Phase-A specification artifact. The final assembled 2.43.1 finance/security/database release must run full preflight, real PostgreSQL multi-session concurrency tests and populated-upgrade rehearsal.

See `docs/VALIDATION-RESULTS-2.43.1-A.md` for the commands actually executed in the build workspace and the dependency-install limitation recorded without overstating validation.

## Database/release assertions

Phase A must not:

- add or alter a migration;
- alter RLS/grants;
- change existing RPC behavior;
- change funding/payable/closure runtime semantics;
- treat unknown legacy exposure as zero;
- advertise production certification.

No hosted database deployment is part of 2.43.1-A.
