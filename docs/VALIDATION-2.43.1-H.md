# Validation contract — FieldLance 2.43.1-H

H is accepted only when the assembled 2.43.1 release has evidence for every gate below.

## Mandatory certification evidence

- sanitized populated clone migration rehearsal succeeds and data exceptions are reviewed;
- interrupted migration recovery succeeds for the 2.43.1 financial chain on real PostgreSQL;
- per-currency reconciliation remains independent with no cross-currency netting;
- Phase-A strict matrix reports FC-A01 through FC-A14 CLOSED;
- SQL authorization/security suites pass;
- real PostgreSQL finance authorization checks pass;
- G sweep database behavior suite passes on the corrected 00700 implementation;
- D/E/F/G multi-session concurrency suites pass;
- old/new client compatibility checks pass and legacy closure version `0` fails safe;
- full final preflight passes under Node 24 (`types:check`, all tests, TypeScript, production build);
- `git diff --check` passes;
- the signed direct read-only plan matches the reviewed history and migration bytes;
- backup/recovery evidence exists and restore procedure is verified on an isolated target;
- matching web artifact is deployed after coordinated database activation;
- production smoke passes, including authenticated finance/closure role checks.

## Production activation rule — mandatory

> **A–H may be implemented as separate reviewable patches/commits, but C1/C2/D/E/F financial semantics must not be independently activated in production unless the resulting intermediate system satisfies the same conservation, ownership, release, and concurrency invariants.**

A source-only or container-limited PASS is not production certification. Missing clone, Docker/PostgreSQL, hosted dry-run, backup or production smoke evidence keeps release status at **NOT CERTIFIED / NOT ACTIVATED**.
