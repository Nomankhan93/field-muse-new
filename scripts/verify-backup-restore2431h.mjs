
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { release, verifyBackupFiles } from './release-evidence2431h.mjs';
import {
  directTarget, fresh, inventoryQuery, inventorySearchPathSql, isolationTarget, literal, pgTool, readSignedFile, signEvidence,
} from './hosted-release-guards2431h.mjs';

const manifestPath = process.env.FIELDLANCE_H_BACKUP_MANIFEST;
const { payload: backup, digest: manifest_sha256 } = readSignedFile(manifestPath);
assert.equal(backup.release, release);
assert.equal(backup.kind, 'snapshot-backup');
fresh(backup.updated_at);
directTarget(backup.target, backup.project);
assert.equal(process.env.FIELDLANCE_H_RESTORE_ACK, 'empty-isolated-restore-target');
assert.ok(process.env.FIELDLANCE_H_SIGNING_KEY, 'Restore evidence requires a trusted signing key');
const target = isolationTarget(process.env.FIELDLANCE_H_RESTORE_DATABASE_URL);
const challenge = process.env.FIELDLANCE_H_RESTORE_CHALLENGE;
assert.match(challenge, /^[a-f0-9]{64}$/, 'Provision an isolated local restore instance with a random challenge');
const guard = "do $restore$ begin if current_setting(" + literal('fieldlance.restore_challenge') + ", true) is distinct from " + literal(challenge)
  + " or inet_server_addr() is distinct from inet '127.0.0.1' or exists (select from pg_namespace where nspname in ('auth','storage','app_private','supabase_migrations'))"
  + " or exists (select from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public')"
  + " then raise exception 'Restore instance identity or emptiness check failed'; end if; end $restore$;";
const { history: _history, ...protectedInventory } = backup.inventory;
const verifyInventory = inventorySearchPathSql + "do $restore$ begin if (" + inventoryQuery.replace(/;$/, '') + ") - 'history' is distinct from "
  + literal(JSON.stringify(protectedInventory)) + "::jsonb then raise exception 'Restore inventory differs from the backup snapshot'; end if; end $restore$;";

process.umask(0o077);
const staging = mkdtempSync(resolve(tmpdir(), 'fieldlance-verified-restore-'));
try {
  const archive = resolve(staging, 'database.dump');
  copyFileSync(backup.archive.path, archive);
  await verifyBackupFiles([{ ...backup.archive, path: archive }]);
  const sql = resolve(staging, 'verified-restore.sql');
  pgTool('pg_restore', ['--file=' + sql, '--exit-on-error', '--no-tablespaces', archive]);
  pgTool('psql', [target, '-XqAt', '-v', 'ON_ERROR_STOP=1', '--single-transaction',
    '-c', guard, '-f', sql, '-f', '-'], verifyInventory + '\n');
  const evidence = {
    release, kind: 'isolated-recovery-verification', status: 'PASS', project: backup.project, manifest_sha256, inventory: backup.inventory,
    updated_at: new Date().toISOString(),
  };
  const path = resolve(dirname(manifestPath), 'restore-verification.json');
  writeFileSync(path, JSON.stringify(signEvidence(evidence), null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  console.log('PASS verified archive restored to the isolated instance. Evidence: ' + path);
} finally {
  rmSync(staging, { recursive: true, force: true });
}
