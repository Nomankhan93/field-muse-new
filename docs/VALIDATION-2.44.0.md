# FieldLance 2.44.0 validation

Validation contract for the 2.44.0 packaging commit. Certification must run
on the exact commit that will be deployed, so the version bump lands before
certification/deploy (see `docs/PHASE-2.44.0.md`).

## Local gates

- `npm run check` — TypeScript, no errors.
- `npm test` — full suite, including `test:safety-244` (DB-01/FIN-01
  behavioral regressions, 6/6) and release-consistency pins at 2.44.0
  (package/lockfile version, current-release headings, phase/upgrade/
  validation docs present).
- `npm run build` — production build.
- `npm run certify:2431h` — local certification; report directory defaults
  to `.fieldlance-certification/2.44.0` from the release constant. The
  workflow file still passes `--report-dir=.fieldlance-certification/2.43.1-I`
  explicitly; the owner updates that path together with the WP-5
  push-to-main trigger (Muse's GitHub App lacks Workflows permission).

## Not validated by packaging

Hosted database state, hosted migration application (00730/00740/00750),
production deployment, and real GPS/money behavior remain owner-gated
(WP-0/WP-5/WP-6 in `docs/PHASE-2.44.0.md`). A local PASS is not hosted
activation evidence.
