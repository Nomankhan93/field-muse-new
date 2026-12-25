# FieldLance 2.45.0 validation

Validation contract for the 2.45.0 packaging commit (WP-8). Version
2.45.0 is pinned consistently across package.json/package-lock.json,
the release-evidence constant (certification report dir
`.fieldlance-certification/2.45.0`), current-release doc headings and
test version pins (2.45.0 accepted alongside historical ranges).
Migration head stays 00800 / 109 migrations; WP-8 adds no migration.

## Local gates

- `npm run release:consistency` — metadata check + release-consistency
  pins at 2.45.0 (package/lockfile version, current-release headings,
  phase/upgrade/validation docs present).
- `npm run types:check` and `npm run check` — generated types current,
  TypeScript no errors.
- `npm test` — full suite, including the 2.45 suites in the chain:
  `test:security-245`, `test:session-245`, `test:mfa-245`,
  `test:consent-retention-245`, `test:quarantine-245`,
  `test:identity-245`, `test:abuse-node-245` (plus `test:safety-244`
  and `test:fin01-245`).
- `npm run build` — production build.
- `npm run certify:2431h` — local certification; report directory
  defaults to `.fieldlance-certification/2.45.0` from the release
  constant. Certification requires exactly Node 24.22.0 (CI pin, inside
  the Node 24.x range); on any other Node it refuses to run — a refusal
  is not a PASS. The workflow file still passes
  `--report-dir=.fieldlance-certification/2.43.1-I` explicitly and has
  no push-to-main trigger; the owner updates both (Muse's GitHub App
  lacks Workflows permission), together with branch protection.

## Not validated by packaging

Hosted database state and migration application (00760–00800, plus
confirming 00730/00740/00750), hosted Auth MFA/rate-limit enablement,
PKCE, job scheduling, storage cleanup and synthetic production
verification remain owner exit items (`docs/RELEASE-2.45.0-EXIT.md`).
A local PASS is not hosted activation evidence. Real-ID intake stays
OFF until WP-3–WP-6 are hosted-verified and the owner gives the
explicit D-245-5 yes.
