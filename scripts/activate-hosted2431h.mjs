// J1-A-R1 candidate: hosted activation requires a separately reviewed release patch.
throw new Error('J1-A-R1: hosted activation is not authorized');

import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { release, releaseIdentity, verifyBackupFiles } from './release-evidence2431h.mjs';
import {
  directTarget, fresh, guardedMigrationSql, migrationSnapshot, pgTool, readSigned, readSignedFile, readHistory, sha256, signEvidence,
  snapshotPlan, validateCertificate, verifyMigrationSnapshot,
} from './hosted-release-guards2431h.mjs';

assert.ok(process.argv.includes('--execute'), 'Hosted activation requires --execute');
assert.equal(process.env.FIELDLANCE_H_ACTIVATION_CONFIRM, 'ACTIVATE_FIELDLANCE_2.43.1_H');
const identity = releaseIdentity();
validateCertificate(readSigned(process.env.FIELDLANCE_H_CERTIFICATE), identity);

const project = process.env.FIELDLANCE_H_PROJECT_REF;
const target = directTarget(process.env.FIELDLANCE_H_DIRECT_DATABASE_URL, project);
const build = readSigned(process.env.FIELDLANCE_R1_BUILD_RECEIPT);
assert.equal(build.kind, 'immutable-frontend-build');
assert.equal(build.release, release);
assert.equal(build.backend_project, project);
assert.deepEqual(build.identity, identity);
assert.equal(build.artifact_sha256, sha256(JSON.stringify(build.files)));
fresh(build.updated_at);
const receiptPath = process.env.FIELDLANCE_R1_DATABASE_RECEIPT;
assert.ok(receiptPath && !existsSync(receiptPath) && process.env.FIELDLANCE_H_SIGNING_KEY, 'Configure an unused signed database receipt output before activation');
const plan = readSigned(process.env.FIELDLANCE_H_APPROVED_PLAN);
assert.equal(plan.kind, 'approved-migration-plan');
assert.equal(plan.release, release);
fresh(plan.updated_at);
assert.equal(plan.project, project);
assert.equal(plan.target, target);
assert.deepEqual(plan.identity, identity);

const clone = readSigned(process.env.FIELDLANCE_H_CLONE_REHEARSAL);
assert.equal(clone.release, release);
assert.equal(clone.status, 'PASS');
assert.equal(clone.source_project, project);
fresh(clone.completed_at);
assert.deepEqual(clone.identity, identity);
assert.deepEqual(clone.source_migrations, plan.applied);
assert.equal(clone.target_migration_head, identity.migration_head);
assert.deepEqual(clone.applied_migration_files, plan.pending.map(item => item.name));

const manifestPath = process.env.FIELDLANCE_H_BACKUP_MANIFEST;
const { payload: backup, digest: manifestDigest } = readSignedFile(manifestPath);
assert.equal(backup.release, release);
assert.equal(backup.kind, 'snapshot-backup');
assert.equal(backup.project, project);
assert.equal(backup.target, target);
fresh(backup.updated_at);
assert.equal(backup.inventory.history_sha256, plan.history_sha256);
assert.deepEqual(backup.inventory.history.map(row => row.version), plan.applied);

const restore = readSigned(process.env.FIELDLANCE_H_RESTORE_VERIFICATION);
assert.equal(restore.release, release);
assert.equal(restore.kind, 'isolated-recovery-verification');
assert.equal(restore.status, 'PASS');
fresh(restore.updated_at);
assert.equal(restore.project, project);
assert.equal(restore.manifest_sha256, manifestDigest);
assert.deepEqual(restore.inventory, backup.inventory);

const storage = readSigned(process.env.FIELDLANCE_H_STORAGE_VERIFICATION);
assert.equal(storage.kind, 'object-storage-recovery');
assert.equal(storage.release, release);
assert.equal(storage.status, 'PASS');
assert.equal(storage.project, project);
assert.equal(storage.manifest_sha256, restore.manifest_sha256);
assert.equal(storage.storage_sha256, backup.inventory.storage_sha256);
assert.match(storage.archive.sha256, /^[a-f0-9]{64}$/);
assert.ok(typeof storage.recovery_location === 'string' && storage.recovery_location.trim());
fresh(storage.updated_at);

await verifyBackupFiles([backup.archive, storage.archive]);
const migrations = migrationSnapshot();
verifyMigrationSnapshot(migrations, identity.migrations_sha256);
const expected = snapshotPlan(backup.inventory.history, migrations);
assert.deepEqual({ applied: plan.applied, pending: plan.pending }, expected);
assert.ok(plan.pending.length, 'No pending release migrations');
assert.deepEqual(releaseIdentity(), identity, 'Source changed while reading approved migration bytes');

const sql = guardedMigrationSql(plan.history_sha256, migrations.slice(plan.applied.length), backup.inventory);
pgTool('psql', [target, '-XqAt', '-v', 'ON_ERROR_STOP=1', '--single-transaction', '-f', '-'], sql);
const applied = readHistory(target).rows;
assert.deepEqual(applied.map(row => row.version), migrations.map(migration => migration.version), 'Applied history differs from the release');
for (const migration of migrations.slice(plan.applied.length)) {
  assert.deepEqual(applied.find(row => row.version === migration.version).statements, [migration.sql], 'Applied SQL bytes differ from the approved plan');
}
const receipt = {
  release, kind:'applied-database-release',status:'PASS',project,identity,
  actual_migration_head:identity.migration_head,applied_migrations_sha256:identity.migrations_sha256,
  artifact_sha256:build.artifact_sha256,updated_at:new Date().toISOString(),
};
writeFileSync(receiptPath, JSON.stringify(signEvidence(receipt), null, 2) + '\n', {flag:'wx',mode:0o600});
console.log('Committed the verified migration plan for project ' + project + '.');
