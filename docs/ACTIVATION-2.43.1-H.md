# FieldLance 2.43.1-H coordinated production activation

This runbook is intentionally conservative. Stop on any mismatch; do not rewrite applied migration history to force progress.

## Production activation rule — mandatory

> **A–H may be implemented as separate reviewable patches/commits, but C1/C2/D/E/F financial semantics must not be independently activated in production unless the resulting intermediate system satisfies the same conservation, ownership, release, and concurrency invariants.**

## Required evidence before mutation

1. Fresh signed Node 24 PASS certificate containing every required successful result.
2. Sanitized populated-clone rehearsal PASS, including fixed/daily/per-survey and multi-currency review.
3. Interrupted migration recovery PASS.
4. Real PostgreSQL authorization and D/E/F/G race suites PASS.
5. Fresh signed reviewed plan with exact migration bytes and a fingerprint of the full applied migration records.
6. One encrypted database snapshot archive with a signed inventory and checksum for the pinned direct project endpoint.
7. Restore drill on an isolated PostgreSQL instance with matching history, roles, memberships and financial inventory, plus independent signed object-storage recovery evidence.
8. Exact web revision ready for immediate matching deployment.
9. Operator and rollback decision owner identified for the activation window.

## Activation sequence

1. Freeze application writes, object changes and all other database deployers.
2. Review and approve the direct read-only plan using the procedure in UPGRADE-2.43.1-H.md.
3. Supply signed certification, clone, approved plan, backup, restore and object recovery evidence from the approved producers. Supply the trusted public key from independent release configuration.
4. Run `npm run hosted:activate-2431h -- --execute`.
5. Confirm hosted migration history reaches `20261013000700_operational_sweep_integration.sql` with no unexpected migration.
6. Deploy the exact certified 2.43.1-H web revision.
7. Run public smoke and authenticated role smoke.
8. Verify one representative all-currency closure status, one paid offer path, one amendment/payable path and sweep preview without performing destructive production test actions.
9. Record timestamp, Git revision, migration head, certificate path, backup manifest, smoke results and operator decision.

## Recovery rule

If activation fails before a migration is recorded as applied, correct the cause and use the documented migration recovery procedure. If a financial migration is already applied, prefer a reviewed **forward correction**. Do not selectively revert UI/types while leaving incompatible financial schema semantics live. Use backup restoration only under an approved incident/recovery decision because restoring production data can discard post-backup activity.

## Production smoke minimum

- public origin and manifest respond over HTTPS;
- login/session boundary works;
- organization funding workspace loads role-appropriate finance data;
- finance-restricted project manager cannot read sensitive closure amounts;
- paid offer review displays immutable rate/currency/payable-unit cap and acceptance succeeds only through the protected flow;
- amendment/release controls show server-derived protection/releasable state;
- payable exception UI preserves evidence and actionable correction path;
- closure status reports all currencies and current `closure_version`;
- audited reopen is visible only to authorized finance finalizers;
- sweep preview is bounded and no cross-currency amount is aggregated.
