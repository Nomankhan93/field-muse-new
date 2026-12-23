# FieldLance 2.43.1-H upgrade rehearsal and certification

H adds no migration. Migration head remains `20261013000700_operational_sweep_integration.sql`.

## Production activation rule — mandatory

> **A–H may be implemented as separate reviewable patches/commits, but C1/C2/D/E/F financial semantics must not be independently activated in production unless the resulting intermediate system satisfies the same conservation, ownership, release, and concurrency invariants.**

## 1. Local final certification

Use the pinned runtime and a clean working tree:

```bash
nvm use 24
npm ci
npm run certify:2431h
```

This intentionally runs the full final preflight because H is the certification phase. It also reruns the G sweep database behavior suite before the real PostgreSQL D/E/F/G race suites, plus H authorization, H interruption recovery and compatibility checks. Docker must be available.

The certificate records the Git revision, exact source and migration hashes, and every gate result. Run certification again after changing or committing the release inputs. A PASS certificate is written to `.fieldlance-certification/2.43.1-H/local-certification.json`. With `FIELDLANCE_H_SIGNING_KEY` set to a restricted Ed25519 private key, the certifier also writes `signed-local-certification.json`. Use an out-of-band trusted public key on the release runner. Never add the private key to the repository.

## 2. Sanitized populated-clone rehearsal

Use a sanitized, isolated, non-production PostgreSQL clone. Never point this command at production.

```bash
export FIELDLANCE_H_CLONE_DATABASE_URL='postgresql://...sanitized-clone...'
export FIELDLANCE_H_CLONE_ACK='sanitized-nonproduction-clone'

npm run rehearse:clone-2431h
# Review inventory and pending migrations.
npm run rehearse:clone-2431h -- --apply
```

For a deliberately remote sanitized Supabase clone, add `FIELDLANCE_H_ALLOW_REMOTE_CLONE=yes` only after verifying it is not production. The script never uses `--linked`.

Start from the same migration history as the hosted backup. The rehearsal inventories the baseline before migration and verifies project counts, per-currency journal totals, and closure review flags after migration. After clone apply, manually inspect project/currency exceptions, legacy review-required rows, closure state, payable/reconciliation anomalies and representative fixed/daily/per-survey workflows.

## 3. Hosted evidence and recovery

The following instructions require a separate hosted release authorization. Keep the application, Storage replication and all database deployers frozen through backup, dry-run review and activation. Use the approved project reference in `FIELDLANCE_H_PROJECT_REF` and a direct URL in `FIELDLANCE_H_DIRECT_DATABASE_URL` (form `postgresql://postgres@db.PROJECT_REF.supabase.co/postgres?sslmode=verify-full`). Set `FIELDLANCE_H_PGPASSFILE` to the restricted credential file and `FIELDLANCE_H_TLS_ROOT` when the provider CA is required. Provision the root-owned release authority public key at `/etc/fieldlance/release-authority.pem` through independent release configuration and provision the authorized signing key separately. See [H-r1 release controls](RELEASE-2.43.1-H-r1.md) for the current evidence requirements.

Run `npm run hosted:dry-run-2431h` to inspect source identity, the server history fingerprint and pending filenames and digests. Verify the applied historical statements against the authorized historical record where available. Review the plan, then set `FIELDLANCE_H_REVIEWED_HISTORY_SHA256`, `FIELDLANCE_H_REVIEWED_MIGRATIONS_SHA256`, and `FIELDLANCE_H_PLAN_OUTPUT`. Invoke `npm run hosted:dry-run-2431h -- --approve-reviewed-plan` to sign an unchanged plan.

Run `npm run hosted:backup-2431h -- --output-dir=/secure/fieldlance-backups` in the freeze window. The custom database archive and the manifest inventory come from the same PostgreSQL snapshot. The archive contains the database, including managed schemas where permitted, and requires access by the authorized backup role. Store it encrypted outside the repository. The snapshot records history rows, journals/postings, projects, object metadata, roles and membership digests.

Provision a fresh, disposable PostgreSQL cluster on its own loopback port. Match the source major version, extensions, roles and role memberships through the approved role recovery process. Create an empty database named `fieldlance_restore_<32 lowercase hex digits>`. Set its database-level `fieldlance.restore_challenge` to an independent random 64-digit lowercase hex value, then supply the same value in `FIELDLANCE_H_RESTORE_CHALLENGE`. Set `FIELDLANCE_H_BACKUP_MANIFEST` to the signed `backup-manifest.json`, `FIELDLANCE_H_RESTORE_DATABASE_URL` to the dedicated loopback database with `?sslmode=disable`, and `FIELDLANCE_H_RESTORE_ACK=empty-isolated-restore-target`. Run `npm run hosted:verify-restore-2431h`. The tool restores a verified private copy and requires the restored history, financial data, storage metadata, and role inventory to match. It emits signed `restore-verification.json`.

Separately recover and verify **actual object bytes** against the database's storage metadata under the same freeze. PostgreSQL dumps contain metadata only. The Storage recovery reviewer must sign a payload with release `2.43.1-H`, kind `object-storage-recovery`, status `PASS`, project, SHA-256 `manifest_sha256` of the signed backup manifest bytes, `storage_sha256` from the manifest inventory, encrypted `archive` object with absolute path, byte size and SHA-256, nonempty `recovery_location` and ISO `updated_at`. Use the shared Ed25519 evidence envelope. Issue PASS only after testing the actual recovered objects. The supplied archive must remain available for checksum verification.

## 5. Controlled activation

Pass the signed local certificate, signed clone rehearsal, signed approved plan, signed backup manifest, signed restore report and signed object recovery report using `FIELDLANCE_H_CERTIFICATE`, `FIELDLANCE_H_CLONE_REHEARSAL`, `FIELDLANCE_H_APPROVED_PLAN`, `FIELDLANCE_H_BACKUP_MANIFEST`, `FIELDLANCE_H_RESTORE_VERIFICATION` and `FIELDLANCE_H_STORAGE_VERIFICATION`. Clone rehearsal emits `signed-clone-rehearsal.json` when the signing key is configured. All evidence must be fresh within 24 hours and match the exact candidate and applicable project, plan or backup.

Use the activation confirmation and execution flag only after independent authorization. The runner uses direct verified TLS, snapshots the approved SQL bytes locally, and verifies the database history and backup inventory under lock in the same transaction that applies SQL and records the migration versions. The locks can block traffic. Keep the maintenance freeze and run a separately authorized representative hosted rehearsal before relying on the procedure.

## 6. Matching web deploy and production smoke

Deploy the exact certified 2.43.1-H web revision after the coordinated DB activation. Then:

```bash
export FIELDLANCE_H_PRODUCTION_ORIGIN='https://your-production-origin.example'
npm run smoke:production-2431h
```

Complete authenticated smoke for organization funding, paid offer acceptance, amendment, payable realization, closure/reopen permissions and a safe bounded sweep. Record results and any rollback decision.
