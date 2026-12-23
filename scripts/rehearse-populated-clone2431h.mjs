
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { release, releaseIdentity } from './release-evidence2431h.mjs';
import {
  guardedMigrationSql, literal, migrationSnapshot, pgTool, query, readHistory, readSigned, sha256,
  signEvidence, snapshotPlan, verifyMigrationSnapshot, verifySigningAuthority,
} from './hosted-release-guards2431h.mjs';
import { cloneIdentityPredicate, validateCloneTarget, verifyCloneInstance, validateClonePlan, clonePolicy, assertCloneBaselineCompatible, cloneCompatibilityGuardSql } from './release-clone-target2431hr1.mjs';
import { reconciliation, reconciliationSql, reconcileUpgrade, reconciliationGuard } from './release-reconciliation-j1.mjs';

const apply = process.argv.includes('--apply');
const approval = readSigned(process.env.FIELDLANCE_H_CLONE_APPROVAL);
const target = validateCloneTarget(process.env.FIELDLANCE_H_CLONE_DATABASE_URL, approval);
verifyCloneInstance(target, approval);

const identity = releaseIdentity();
const migrations = migrationSnapshot();
verifyMigrationSnapshot(migrations, identity.migrations_sha256);
const history = readHistory(target);
const baseline = approval.source_migration_head;
assert.equal(history.rows.at(-1)?.version, baseline, 'Clone baseline differs from signed approval');
assert.equal(history.sha256, approval.history_sha256, 'Wrong approved clone migration history');
const plan = snapshotPlan(history.rows, migrations);
validateClonePlan(approval, identity, plan);
assertCloneBaselineCompatible(baseline, sql=>query(target,sql));
const before = reconciliation(target, baseline, false);
if (baseline !== '20261013000600') assert.equal(before.inconsistent_currencies,0,'Baseline requires financial review');
assert.equal(sha256(JSON.stringify(before)), approval.snapshot_sha256, 'Clone differs from the approved financial snapshot');
assert.ok(before.historical.projects.count > 0, 'Clone must be populated');
const coverage = JSON.parse(query(target, "select jsonb_build_object('kinds',coalesce(jsonb_agg(distinct compensation_type),'[]'::jsonb),'currencies',count(distinct currency)) from public.work_assignments where work_mode='paid';"));

const reportArg = process.argv.find(arg => arg.startsWith('--report-dir='));
const reportDir = resolve(reportArg?.slice('--report-dir='.length) || '.fieldlance-certification/' + release);
process.umask(0o077);
mkdirSync(reportDir, { recursive: true });
const evidence = {
  release, policy: clonePolicy, identity, source_migration_head: baseline, target_migration_head: identity.migration_head, source_project: approval.source_project, rehearsal_id: approval.rehearsal_id,
  snapshot_sha256: approval.snapshot_sha256, source_migrations: plan.applied,
  applied_migration_files: plan.pending.map(item => item.name), before, coverage,
};
function record(status, filename, extra = {}) {
  const payload = { ...evidence, ...extra, status, completed_at: new Date().toISOString() };
  const report = resolve(reportDir, filename);
  writeFileSync(report, JSON.stringify(status === 'PASS' ? signEvidence(payload) : payload, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  console.log(status + ' clone migration rehearsal. Evidence: ' + report);
}
if (!apply) {
  record('DRY_RUN', 'clone-rehearsal-dry-run.json');
  process.exit(0);
}

for (const kind of ['fixed_assignment','daily_rate','per_verified_survey']) {
  assert.ok(coverage.kinds.includes(kind), 'Missing representative paid contract: ' + kind);
}
assert.ok(coverage.currencies > 1, 'Clone must include multiple paid currencies');
assert.ok(before.historical.work_payable_events.count > 0 && before.historical.work_payable_units.count > 0,
  'Clone must include payable and settlement/review evidence');
assert.ok(process.env.FIELDLANCE_H_SIGNING_KEY, 'Rehearsal PASS must be signed');
assert.ok(!existsSync(resolve(reportDir,'signed-clone-rehearsal.json')), 'Use a new evidence directory');
verifySigningAuthority();
assert.deepEqual(releaseIdentity(), identity, 'Release source changed during clone preflight');
const beforeSql = reconciliationSql(baseline, false).replace(/;$/, '');
const guard = "set local lock_timeout = '10s';\nlock table supabase_migrations.schema_migrations in access exclusive mode;\n"
  + "do $lock$ declare rel record; begin for rel in select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace "
  + "where n.nspname='public' and c.relkind in ('r','p') order by c.relname loop execute format('lock table public.%I in access exclusive mode',rel.relname); end loop; end $lock$;\n"
  + "do $clone$ begin if (" + cloneIdentityPredicate(approval) + ") is not true or (" + beforeSql
  + ") is distinct from " + literal(JSON.stringify(before)) + "::jsonb then raise exception 'Disposable target or approved inventory changed'; end if; end $clone$;\n";
const verify = reconciliationGuard(baseline, before);
pgTool('psql', [target, '-XqAt', '-v', 'ON_ERROR_STOP=1', '--single-transaction', '-f', '-'],
  guard + cloneCompatibilityGuardSql(baseline) + guardedMigrationSql(history.sha256, migrations.slice(plan.applied.length)) + '\n' + verify);
const after = reconciliation(target, baseline, true, before);
reconcileUpgrade(baseline, before, after);
const finalHistory = readHistory(target);
assert.deepEqual(finalHistory.rows.map(row=>row.version), migrations.map(row=>row.version));
assert.deepEqual(releaseIdentity(), identity, 'Release source changed during clone rehearsal');
record('PASS', 'signed-clone-rehearsal.json', { after, target_history_sha256: finalHistory.sha256 });
