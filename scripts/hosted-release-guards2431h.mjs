
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { release } from './release-evidence2431h.mjs';
import { recoveryInventory, optionalRecoveryInventory } from './database-recovery2431hr1.mjs';

export const certificationPlan = Object.freeze([
  'npm run test:certification-2431h',
  'npm run test:client-compat-2431h',
  'npm run test:financial-contract-enforce-2431a',
  'npm run test:sql-authorization',
  'npm run test:security-advisor-24110',
  'npm run test:authorization-pg-2431h',
  'npm run test:amendment-concurrency-2431d',
  'npm run test:realization-concurrency-2431e',
  'npm run test:financial-corrective-j1',
  'npm run test:sweep-db-2431g',
  'npm run test:sweep-concurrency-2431g',
  'npm run test:upgrade-recovery-2431h',
  'npm run test:upgrade-baselines-j1',
  'npm run test:application-stabilization-j1',
  'npm run preflight',
  'git diff HEAD --check',
]);

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

export function signEvidence(payload, keyPath = process.env.FIELDLANCE_H_SIGNING_KEY) {
  assert.ok(keyPath, 'Set FIELDLANCE_H_SIGNING_KEY to the trusted Ed25519 private key');
  assert.equal(statSync(keyPath).mode & 0o077, 0, 'Signing key must be private');
  const key = createPrivateKey(readFileSync(keyPath));
  assert.equal(key.asymmetricKeyType, 'ed25519');
  return { payload, signature: sign(null, Buffer.from(JSON.stringify(payload)), key).toString('base64') };
}

export function verifySigningAuthority() {
  const payload = {kind:'clone-signing-authority-check'};
  const envelope = signEvidence(payload);
  const key = createPublicKey(readFileSync(trustedReleaseKey()));
  assert.equal(key.asymmetricKeyType,'ed25519');
  assert.ok(verify(null,Buffer.from(JSON.stringify(payload)),key,Buffer.from(envelope.signature,'base64')), 'Signing key differs from protected release authority');
}

export function readSigned(path, publicKeyPath) {
  return readSignedFile(path, publicKeyPath).payload;
}

export function trustedReleaseKey() {
  const root = '/etc/fieldlance';
  const path = root + '/release-authority.pem';
  for (const directory of ['/etc', root]) {
    const stat = lstatSync(directory);
    assert.ok(stat.isDirectory() && stat.uid === 0 && !(stat.mode & 0o022), 'Unprotected release authority directory');
  }
  const stat = lstatSync(path);
  assert.ok(stat.isFile() && stat.uid === 0 && !(stat.mode & 0o022), 'Unprotected release authority key');
  return path;
}

export function readSignedFile(path, publicKeyPath) {
  assert.ok(path, 'Signed evidence is required');
  const publicKey = createPublicKey(readFileSync(publicKeyPath ?? trustedReleaseKey()));
  assert.equal(publicKey.asymmetricKeyType, 'ed25519');
  const bytes = readFileSync(path);
  const { payload, signature } = JSON.parse(bytes);
  assert.ok(payload && typeof signature === 'string', 'Missing evidence signature');
  assert.ok(verify(null, Buffer.from(JSON.stringify(payload)), publicKey, Buffer.from(signature, 'base64')), 'Invalid evidence signature');
  return { payload, digest: sha256(bytes) };
}

export function fresh(timestamp, now = Date.now(), maxAge = 24 * 60 * 60 * 1000) {
  const time = Date.parse(timestamp);
  assert.ok(Number.isFinite(time) && time <= now && now - time <= maxAge, 'Evidence is stale or has an invalid timestamp');
  return time;
}

export function validateCertificate(certificate, identity, now = Date.now()) {
  assert.equal(certificate.release, release);
  assert.equal(certificate.status, 'PASS');
  assert.equal(certificate.scope, 'local-full-certification');
  assert.equal(certificate.node, '24.22.0');
  assert.deepEqual(certificate.identity, identity, 'Certificate is for different source, revision or migrations');
  assert.ok(Array.isArray(certificate.results), 'Missing certification results');
  assert.deepEqual(certificate.results.map(result => result.command), certificationPlan, 'Certification results must match the complete ordered plan');
  const completed = fresh(certificate.updated_at, now);
  let previous = now - 24 * 60 * 60 * 1000;
  for (const result of certificate.results) {
    assert.equal(result.exit_code, 0);
    assert.equal(result.signal, null);
    assert.equal(result.error, undefined);
    const start = Date.parse(result.started_at);
    const finish = Date.parse(result.finished_at);
    assert.ok(Number.isFinite(start) && Number.isFinite(finish) && previous <= start && start <= finish && finish <= completed, 'Invalid certification result timestamps');
    previous = finish;
  }
}

export function directTarget(input, project) {
  assert.match(project, /^[a-z0-9]{20}$/);
  const url = new URL(input);
  assert.equal(url.protocol, 'postgresql:');
  assert.equal(url.hostname, 'db.' + project + '.supabase.co');
  assert.ok(!url.port || url.port === '5432');
  assert.equal(url.username, 'postgres');
  assert.equal(url.pathname, '/postgres');
  assert.ok(!url.password && !url.hash);
  assert.equal(url.search, '?sslmode=verify-full', 'Direct TLS with hostname verification is required');
  return url.href;
}

export function isolationTarget(input) {
  const url = new URL(input);
  assert.equal(url.protocol, 'postgresql:');
  assert.equal(url.hostname, '127.0.0.1', 'Restore requires a dedicated local PostgreSQL instance');
  assert.ok(url.port && url.username && !url.password && !url.hash);
  assert.match(url.pathname, /^\/fieldlance_restore_[a-f0-9]{32}$/);
  assert.equal(url.search, '?sslmode=disable');
  return url.href;
}

export function pgEnv() {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('PG')));
  env.PGTZ = 'UTC';
  env.PGPASSFILE = process.env.FIELDLANCE_H_PGPASSFILE || '/dev/null';
  if (process.env.FIELDLANCE_H_TLS_ROOT) env.PGSSLROOTCERT = process.env.FIELDLANCE_H_TLS_ROOT;
  return env;
}

export function pgTool(command, args, input) {
  const result = spawnSync(command, args, { input, env: pgEnv(), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(command + ' failed (exit ' + result.status + '). Inspect the isolated database logs.');
  return result.stdout.trim();
}

export function query(target, sql) {
  return pgTool('psql', [target, '-XqAt', '-v', 'ON_ERROR_STOP=1', '-c', sql]);
}

export const literal = value => "'" + String(value).replaceAll("'", "''") + "'";
export const historyJson = "(select coalesce(jsonb_agg(to_jsonb(m) order by m.version), '[]'::jsonb) from supabase_migrations.schema_migrations m)";
export const historyHash = "encode(sha256(convert_to((" + historyJson + ")::text, 'UTF8')), 'hex')";

export function migrationSnapshot() {
  const directory = 'supabase/migrations';
  return readdirSync(directory).filter(name => name.endsWith('.sql')).sort().map(name => {
    assert.match(name, /^\d{14}_[a-z0-9_]+\.sql$/);
    const bytes = readFileSync(directory + '/' + name);
    const sql = bytes.toString('utf8');
    assert.ok(Buffer.from(sql).equals(bytes) && !sql.includes('\0'), 'Invalid migration encoding: ' + name);
    const executable = Boolean(statSync(directory + '/' + name).mode & 0o111);
    return { name, version: name.slice(0, 14), sha256: sha256(bytes), executable, sql };
  });
}

export function verifyMigrationSnapshot(migrations, digest) {
  const lines = migrations.map(({ name, executable, sha256 }) => JSON.stringify(['supabase/migrations/' + name, executable, sha256]) + '\n');
  assert.equal(sha256(lines.join('')), digest, 'Captured migration bytes differ from the release fingerprint');
}

export function snapshotPlan(rows, migrations) {
  const applied = rows.map(row => row.version);
  assert.equal(new Set(migrations.map(item => item.version)).size, migrations.length);
  assert.deepEqual(applied, migrations.slice(0, applied.length).map(item => item.version), 'Unexpected migration history');
  assert.ok(applied.includes('20261013000600'), 'Unsupported upgrade baseline');
  return { applied, pending: migrations.slice(applied.length).map(({ name, version, sha256 }) => ({ name, version, sha256 })) };
}

export function readHistory(target) {
  const sql = "select jsonb_build_object('rows', " + historyJson + ", 'sha256', " + historyHash + ");";
  return JSON.parse(query(target, sql));
}

// Catalog deparsers qualify names based on search_path. Use the same path
// in backup, guarded activation checks, and inside the restore transaction.
const inventorySearchPath = 'pg_catalog';
export const inventorySearchPathSql = 'set local search_path = ' + inventorySearchPath + ';\n';

// The dump and evidence inventory share one exported snapshot.
export const inventoryQuery = "select jsonb_build_object('history', " + historyJson + ", 'history_sha256', " + historyHash + ", "
  + "'ledger_sha256', (select encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(p) order by p.id), '[]'::jsonb)::text, 'UTF8')), 'hex') from public.finance_postings p), "
  + "'journals_sha256', (select encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(j) order by j.id), '[]'::jsonb)::text, 'UTF8')), 'hex') from public.finance_journals j), "
  + "'projects', (select count(*) from public.survey_projects), "
  + "'storage_sha256', (select encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(o) order by o.id), '[]'::jsonb)::text, 'UTF8')), 'hex') from storage.objects o), "
  + "'roles_sha256', (select encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) - 'oid' - 'rolpassword' order by r.rolname), '[]'::jsonb)::text, 'UTF8')), 'hex') from pg_roles r where r.rolname not like 'pg\\_%'), "
  + "'recovery_sha256', jsonb_build_object(" + recoveryInventory + ', ' + optionalRecoveryInventory + '), '
  + "'memberships_sha256', (select encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(m) - 'oid' - 'roleid' - 'member' - 'grantor' || jsonb_build_object('role', r.rolname, 'member', u.rolname, 'grantor', g.rolname) order by r.rolname, u.rolname, g.rolname), '[]'::jsonb)::text, 'UTF8')), 'hex') from pg_auth_members m join pg_roles r on r.oid=m.roleid join pg_roles u on u.oid=m.member join pg_roles g on g.oid=m.grantor));";

export function guardedMigrationSql(historyDigest, migrations, inventory) {
  assert.match(historyDigest, /^[a-f0-9]{64}$/);
  // Lock the history before the first snapshot/read. The frozen app data remains protected
  // by the normal database locks taken by this single, all-or-nothing migration transaction.
  let before = "set local lock_timeout = '10s';\nset local standard_conforming_strings = on;\n"
    + 'lock table supabase_migrations.schema_migrations in access exclusive mode;\n'
    + "do $h1$ begin if " + historyHash + " <> " + literal(historyDigest)
    + " then raise exception 'Approved migration history changed'; end if; end $h1$;\n";
  if (inventory) {
    const { history: _history, ...protectedInventory } = inventory;
    before += "do $h1$ declare relation record; previous_path text := current_setting('search_path'); begin for relation in select n.nspname, c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace "
      + "where n.nspname in ('public','app_private','storage') and c.relkind in ('r','p') order by n.nspname,c.relname loop "
      + "execute format('lock table %I.%I in access exclusive mode',relation.nspname,relation.relname); end loop; "
      + "perform set_config('search_path'," + literal(inventorySearchPath) + ",true); "
      + "if (" + inventoryQuery.replace(/;$/, '') + ") - 'history' <> " + literal(JSON.stringify(protectedInventory))
      + "::jsonb then raise exception 'Database inventory changed since the verified snapshot'; end if; perform set_config('search_path',previous_path,true); end $h1$;\n";
  }
  const rows = migrations.map(({ name, version, sql }) => {
    assert.ok(!/^\s*\\/m.test(sql) && !/^\s*(begin|commit|rollback|end transaction)\s*;/im.test(sql), 'Migration is not a transactional SQL file: ' + name);
    return sql + "\ninsert into supabase_migrations.schema_migrations(version, name, statements) values ("
      + [literal(version), literal(name.slice(15, -4)), 'array[' + literal(sql) + ']'].join(', ') + ');\n';
  });
  return before + rows.join('\n');
}
