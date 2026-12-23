
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, lstatSync, readFileSync, readdirSync } from 'node:fs';

export const release = '2.43.1-I';
const baseline = '20261013000600';
const head = '20261013000740_withdrawal_allocation_reversal_guard.sql';
const version = name => name.split('_')[0];

export function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const diagnostic = result.stderr?.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, '[database URL]').trim();
    throw new Error([command + ' failed', diagnostic].filter(Boolean).join('\n'));
  }
  return result;
}

const migrationFiles = () => {
  const files = readdirSync('supabase/migrations').filter(name => name.endsWith('.sql')).sort();
  assert.equal(files.at(-1), head, 'Unexpected local migration head');
  assert.ok(files.every(name => /^\d{14}_.+\.sql$/.test(name)), 'Invalid local migration filename');
  assert.equal(new Set(files.map(version)).size, files.length, 'Duplicate local migration version');
  return files;
};

function digestPaths(paths) {
  const hash = createHash('sha256');
  for (const path of paths) {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    assert.ok(!stat || stat.isFile(), 'Unexpected non-regular release input: ' + path);
    const digest = stat && createHash('sha256').update(readFileSync(path)).digest('hex');
    hash.update(JSON.stringify([path, stat && Boolean(stat.mode & 0o111), digest ?? null]) + '\n');
  }
  return hash.digest('hex');
}

export function releaseIdentity() {
  const paths = run('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard']).stdout.split('\0').filter(Boolean);
  return {
    revision: run('git', ['rev-parse', 'HEAD']).stdout.trim(),
    source_sha256: digestPaths([...new Set(paths)].sort()),
    migrations_sha256: digestPaths(migrationFiles().map(name => 'supabase/migrations/' + name)),
    migration_head: head,
  };
}

export function linkedProject() {
  const ref = readFileSync('supabase/.temp/project-ref', 'utf8').trim();
  assert.match(ref, /^[a-z0-9]{20}$/, 'Missing or invalid linked Supabase project reference');
  return ref;
}

export function parseMigrationHistory(output, files) {
  const rows = output.split(/\r?\n/).map(line => line.match(/^\s*(\d{14})?\s*\|\s*(\d{14})?\s*\|/))
    .filter(row => row && (row[1] || row[2]));
  assert.deepEqual(rows.flatMap(row => row[1] ? [row[1]] : []), files.map(version), 'CLI local migration list differs from release files');
  const applied = rows.flatMap(row => row[2] ? [row[2]] : []);
  assert.deepEqual(applied, files.slice(0, applied.length).map(version), 'Database migration history is not a contiguous prefix of the release');
  assert.ok(applied.includes(baseline), 'Database must be at or beyond the supported 2.43.0-r1 baseline');
  return { applied, pending: files.slice(applied.length) };
}

export function checkDryRun(output, pending) {
  const filenames = output.match(/\b\d{14}_[^\s]+\.sql\b/g) ?? [];
  assert.deepEqual(filenames, pending, 'Dry-run migration plan differs from the expected suffix');
  if (!pending.length) assert.match(output, /remote database is up to date/i, 'Missing up-to-date result');
}

export function migrationHistory(target) {
  const result = run('npx', ['supabase', 'migration', 'list', ...target]);
  console.log(result.stdout.trim());
  return parseMigrationHistory(result.stdout, migrationFiles());
}

export function checkMigrationPlan(target) {
  const history = migrationHistory(target);
  const result = run('npx', ['supabase', 'db', 'push', ...target, '--dry-run']);
  const output = result.stdout + '\n' + result.stderr;
  console.log(output.trim());
  checkDryRun(output, history.pending);
  return history;
}

export async function fileEvidence(path) {
  const stat = lstatSync(path);
  assert.ok(stat.isFile(), 'Expected a regular backup file');
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return { path, size: stat.size, sha256: hash.digest('hex') };
}

export function readBackup(path) {
  const bytes = readFileSync(path);
  const manifest = JSON.parse(bytes);
  assert.equal(manifest.release, release, 'Unexpected backup release');
  assert.match(manifest.project_ref, /^[a-z0-9]{20}$/, 'Invalid backup project reference');
  assert.ok(Array.isArray(manifest.applied_migrations), 'Missing backup migration history');
  const files = migrationFiles();
  const applied = manifest.applied_migrations;
  assert.deepEqual(applied, files.slice(0, applied.length).map(version), 'Invalid backup migration history');
  assert.ok(applied.includes(baseline), 'Unsupported backup migration baseline');
  assert.equal(manifest.source_migration_head, applied.at(-1), 'Backup head differs from its migration history');
  assert.ok(Array.isArray(manifest.files) && manifest.files.length === 2, 'Expected schema and data backup files');
  for (const [index, kind] of ['schema', 'data'].entries()) {
    const entry = manifest.files[index];
    assert.ok(typeof entry.path === 'string' && entry.path.endsWith('-' + kind + '.sql'), 'Invalid backup file path');
    assert.ok(Number.isSafeInteger(entry.size) && entry.size >= 100, 'Invalid backup file size');
    assert.match(entry.sha256, /^[0-9a-f]{64}$/, 'Invalid backup checksum');
  }
  return { manifest, manifest_sha256: createHash('sha256').update(bytes).digest('hex') };
}

export async function verifyBackupFiles(files) {
  for (const expected of files) {
    const actual = await fileEvidence(expected.path);
    assert.equal(actual.size, expected.size, 'Backup file size mismatch: ' + expected.path);
    assert.equal(actual.sha256, expected.sha256, 'Backup file checksum mismatch: ' + expected.path);
  }
}
