# FieldLance 2.44.0 — Safety & Release Gate

Status: WP-0 (files), WP-3, WP-4, WP-1, WP-2 merged to main (4ac4229). Packaging PR bumps version 2.43.1-I -> 2.44.0 (package.json, package-lock.json, release-evidence constant, current-release docs, test version pins) so certification runs once on the final commit. WP-5/WP-6 pending owner actions below. Hosted DB not yet migrated; production still serves baseline 6518389. No real GPS, no real money until 2.45/2.46 gates.

## Merged
- WP-4 gate repair + WP-3 TEST-03 Option B (PR #1, main e14d92a): metadata regenerated, stale assertions fixed, historical payable fixture writes real terms snapshot, empty-snapshot negative test. Full `npm test` green.
- WP-1 DB-01 (PR #2): migration 20261013000730 row-scopes `attendance_workspace` — managers project-wide, platform oversight read-only, workers own sessions only (D1).
- WP-2 FIN-01 (PR #2): migration 20261013000740 blocks direct reversal of withdrawal-allocated payment events at trigger level; legitimate withdrawal reversal preserved.
- Release pins updated to head 00740 / 103 migrations across certification, clone and upgrade machinery. Behavioral suite `test:safety-244` 6/6 in `npm test` chain.

## Owner actions to close 2.44.0
1. WP-5 CI: add push-to-main trigger in `.github/workflows/release-validation.yml` and update the certification report dir there from `.fieldlance-certification/2.43.1-I` to `.fieldlance-certification/2.44.0` (both lines; Muse GitHub App lacks Workflows permission, so packaging could not change the workflow file):
   ```yaml
   on:
     pull_request:
     push:
       branches: [main]
     workflow_dispatch:
   ```
   Then enable branch protection on main: require PR + certification check, no direct pushes.
2. WP-0 hosted evidence: run read-only SQL pack (parity dump, 00720 record, historical state) — resolves D3/D5.
3. WP-6 hosted apply: backup, apply 00730+00740 to hosted Supabase, verify function hashes match repo, run certification on exact main commit, deploy that commit to Vercel (git auto-deploy currently disabled), smoke test.
4. ~~Version bump to 2.44.0 at packaging~~ — done in the packaging PR; only the workflow report-dir line remains, folded into step 1 above.

## Exit gate
Both HIGH fixes live in hosted DB with hash match, certification green on exact deployed commit, TEST-03 + 00720 resolved in writing, parity clean. Then 2.45 Identity/Consent/Security.
