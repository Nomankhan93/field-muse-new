import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { certificationPlan, directTarget, isolationTarget, guardedMigrationSql, readSigned, signEvidence, validateCertificate } from './hosted-release-guards2431h.mjs';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkDryRun, fileEvidence, parseMigrationHistory, release, releaseIdentity, verifyBackupFiles } from './release-evidence2431h.mjs';

const read=p=>readFileSync(p,'utf8');
const pkg=JSON.parse(read('package.json'));
const migrations=readdirSync('supabase/migrations').filter(n=>n.endsWith('.sql')).sort();
const phase=read('docs/PHASE-2.43.1-H.md');
const upgrade=read('docs/UPGRADE-2.43.1-H.md');
const validation=read('docs/VALIDATION-2.43.1-H.md');
const activation=read('docs/ACTIVATION-2.43.1-H.md');
const certify=read('scripts/certify-release2431h.mjs');
const clone=read('scripts/rehearse-populated-clone2431h.mjs');
const hosted=read('scripts/hosted-dry-run2431h.mjs');
const activate=read('scripts/activate-hosted2431h.mjs');
const backup=read('scripts/backup-hosted2431h.mjs');
const restore=read('scripts/verify-backup-restore2431h.mjs');
let passed=0;const ok=(name,fn)=>{fn();passed++;console.log('PASS '+name)};

ok('I adds exactly two forward corrections after G',()=>{
  assert.equal(pkg.version,release);
  assert.equal(migrations.at(-1),'20261013000740_withdrawal_allocation_reversal_guard.sql');
  assert.deepEqual(migrations.slice(-3),['20261013000720_serialized_closure_replay.sql','20261013000730_attendance_workspace_row_scope.sql','20261013000740_withdrawal_allocation_reversal_guard.sql']);
});
ok('H registers local, clone, hosted, backup and activation workflows',()=>{
  for(const key of ['test:certification-2431h','test:client-compat-2431h','test:upgrade-recovery-2431h','certify:2431h','rehearse:clone-2431h','hosted:dry-run-2431h','hosted:backup-2431h','hosted:verify-restore-2431h','hosted:activate-2431h']) assert.ok(pkg.scripts[key],key);
  for(const path of ['docs/PHASE-2.43.1-H.md','docs/UPGRADE-2.43.1-H.md','docs/VALIDATION-2.43.1-H.md','docs/ACTIVATION-2.43.1-H.md']) assert.ok(existsSync(path),path);
});
ok('local certification includes final preflight, finance matrix, authorization and all real PostgreSQL race suites',()=>{
  assert.equal(certificationPlan.length,16);
  for(const token of ['preflight','test:financial-contract-enforce-2431a','test:sql-authorization','test:authorization-pg-2431h','test:amendment-concurrency-2431d','test:realization-concurrency-2431e','test:financial-corrective-j1','test:sweep-db-2431g','test:sweep-concurrency-2431g','test:client-compat-2431h','test:upgrade-recovery-2431h','test:upgrade-baselines-j1','test:application-stabilization-j1']) assert.ok(certificationPlan.includes('npm run '+token),token);
  assert.match(certify,/process\.versions\.node/);
  assert.match(certify,/process\.versions\.node !== '24\.22\.0'/);
});
ok('clone verifies positive target identity before reading or mutating an explicit approved baseline',()=>{
  assert.match(clone,/verifyCloneInstance\(target, approval\)/);
  assert.match(clone,/validateClonePlan\(approval, identity, plan\)/);
  assert.match(clone,/reconciliationSql\(baseline, false\)/);
  assert.match(clone,/reconcileUpgrade\(baseline, before, after\)/);
  assert.match(clone,/--single-transaction/);
  assert.doesNotMatch(clone,/--linked/);
});
ok('hosted preflight is read-only and activation uses a pinned all-or-nothing migration plan',()=>{
  assert.match(hosted,/readHistory\(target\)/);
  assert.match(backup,/pg_export_snapshot/);
  assert.match(backup,/--snapshot=/);
  assert.ok(restore.indexOf('await verifyBackupFiles') < restore.indexOf("pgTool('pg_restore'"));
  assert.match(restore,/Restore inventory differs from the backup snapshot/);
  assert.match(restore,/'-c', guard, '-f', sql, '-f', '-'\], verifyInventory/);
  assert.doesNotMatch(activate,/--linked|db.*,.*push/);
  assert.match(activate,/validateCertificate\(readSigned/);
  assert.match(activate,/--single-transaction/);
  assert.match(activate,/FIELDLANCE_H_STORAGE_VERIFICATION/);
});
ok('database targets reject aliases, poolers and override parameters',()=>{
  const project='abcdefghijklmnopqrst';
  const target='postgresql://postgres@db.'+project+'.supabase.co/postgres?sslmode=verify-full';
  assert.equal(directTarget(target,project),target);
  assert.throws(()=>directTarget(target+'&hostaddr=127.0.0.1',project));
  assert.throws(()=>directTarget(target.replace('db.','pooler.'),project));
  assert.throws(()=>isolationTarget(target));
  assert.throws(()=>isolationTarget('postgresql://postgres@127.0.0.1:5432/postgres?sslmode=disable'));
});
ok('migration guard compares server history under lock before executing literal reviewed bytes',()=>{
  const sql=guardedMigrationSql('a'.repeat(64), [{name:'20261013000610_example.sql',version:'20261013000610',sql:"select 'value';"}]);
  assert.ok(sql.indexOf('lock table') < sql.indexOf('Approved migration history changed'));
  assert.ok(sql.indexOf('Approved migration history changed') < sql.indexOf("select 'value';"));
  assert.match(sql,/insert into supabase_migrations\.schema_migrations/);
  assert.throws(()=>guardedMigrationSql('a'.repeat(64),[{name:'test.sql',sql:'commit;'}]));
});
ok('migration plan rejects missing, unexpected and out-of-order migrations',()=>{
  const versions = migrations.map(name => name.split('_')[0]);
  const count = versions.indexOf('20261013000600') + 1;
  const table = (applied) => versions.map((version, index) => '  ' + version + ' | ' + (applied[index] ?? '') + ' |').join('\n');
  const history = parseMigrationHistory(table(versions.slice(0, count)), migrations);
  assert.deepEqual(history.pending, migrations.slice(count));
  checkDryRun(history.pending.map(name => ' • ' + name).join('\n'), history.pending);
  checkDryRun('Remote database is up to date.', []);
  assert.throws(() => parseMigrationHistory(table(versions.slice(1, count)), migrations), /contiguous/);
  assert.throws(() => parseMigrationHistory(table([...versions.slice(0, count), '20990101000000']), migrations), /contiguous/);
  assert.throws(() => checkDryRun(history.pending.slice(1).join('\n'), history.pending), /differs/);
  assert.throws(() => checkDryRun([...history.pending].reverse().join('\n'), history.pending), /differs/);
  assert.throws(() => checkDryRun('missing status', []), /up-to-date/);
});
ok('release evidence identifies the checkout and migration bytes',()=>{
  const identity = releaseIdentity();
  assert.match(identity.revision, /^[0-9a-f]{40}$/);
  assert.match(identity.source_sha256, /^[0-9a-f]{64}$/);
  assert.match(identity.migrations_sha256, /^[0-9a-f]{64}$/);
  assert.equal(identity.migration_head, migrations.at(-1));
});
const temporary = mkdtempSync(join(tmpdir(), 'fieldlance-h-evidence-'));
try {
  ok('certificate rejects incomplete, stale, failed and unsigned or modified evidence', () => {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    const signing = join(temporary, 'sign.pem');
    const trusted = join(temporary, 'trust.pem');
    const path = join(temporary, 'certificate.json');
    writeFileSync(signing, privateKey.export({type:'pkcs8',format:'pem'}), {mode:0o600});
    writeFileSync(trusted, publicKey.export({type:'spki',format:'pem'}));
    const now = Date.now();
    const time = new Date(now).toISOString();
    const identity = releaseIdentity();
    const valid = {release,status:'PASS',scope:'local-full-certification',node:'24.22.0',identity,updated_at:time,
      results:certificationPlan.map(command=>({command,started_at:time,finished_at:time,exit_code:0,signal:null}))};
    const envelope = signEvidence(valid, signing);
    writeFileSync(path, JSON.stringify(envelope));
    validateCertificate(readSigned(path,trusted),identity,now);
    assert.throws(()=>validateCertificate({...valid,results:[]},identity,now),/complete ordered plan/);
    assert.throws(()=>validateCertificate({...valid,updated_at:'2000-01-01T00:00:00Z'},identity,now),/stale/);
    assert.throws(()=>validateCertificate({...valid,results:valid.results.map(r=>({...r,exit_code:1}))},identity,now));
    writeFileSync(path, JSON.stringify({...envelope,payload:{...valid,results:[]}}));
    assert.throws(()=>readSigned(path,trusted),/Invalid evidence signature/);
    writeFileSync(path, JSON.stringify(valid));
    assert.throws(()=>readSigned(path,trusted),/Missing evidence signature/);
  });
  const path = join(temporary, 'test-schema.sql');
  writeFileSync(path, 'A'.repeat(100));
  const entry = await fileEvidence(path);
  await verifyBackupFiles([entry]);
  writeFileSync(path, 'B'.repeat(100));
  await assert.rejects(verifyBackupFiles([entry]), /checksum mismatch/);
  writeFileSync(path, 'A'.repeat(99));
  await assert.rejects(verifyBackupFiles([entry]), /size mismatch/);
  ok('restore rejects an altered dump even when its byte count is unchanged', () => {});
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
ok('roadmap activation boundary is prominent and retains conservation invariants',()=>{
  const rule='A–H may be implemented as separate reviewable patches/commits, but C1/C2/D/E/F financial semantics must not be independently activated in production';
  for(const doc of [phase,upgrade,validation,activation]) assert.ok(doc.includes(rule));
  assert.match(phase,/conservation[\s\S]*ownership[\s\S]*release[\s\S]*concurrency/i);
});
ok('H explicitly requires populated clone, interrupted recovery, per-currency, auth, client compatibility, preflight, backup and production smoke',()=>{
  for(const token of ['sanitized populated clone','interrupted migration recovery','per-currency reconciliation','authorization','old/new client compatibility','full final preflight','backup/recovery','production smoke']) assert.match((phase+'\n'+validation).toLowerCase(),new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
});
console.log(`\n${passed} FieldLance 2.43.1-H certification-contract scenarios passed.`);
