
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { release, releaseIdentity } from './release-evidence2431h.mjs';
import { directTarget, migrationSnapshot, readHistory, signEvidence, snapshotPlan, verifyMigrationSnapshot } from './hosted-release-guards2431h.mjs';

const project = process.env.FIELDLANCE_H_PROJECT_REF;
const target = directTarget(process.env.FIELDLANCE_H_DIRECT_DATABASE_URL, project);
const output = process.env.FIELDLANCE_H_PLAN_OUTPUT;

const identity = releaseIdentity();
const migrations = migrationSnapshot();
verifyMigrationSnapshot(migrations, identity.migrations_sha256);
const history = readHistory(target);
const plan = snapshotPlan(history.rows, migrations);
assert.deepEqual(releaseIdentity(), identity, 'Source changed while reading database history');
const evidence = {
  release, kind: 'approved-migration-plan', project, target, identity, ...plan,
  history_sha256: history.sha256, updated_at: new Date().toISOString(),
};
if (!process.argv.includes('--approve-reviewed-plan')) {
  console.log(JSON.stringify(evidence, null, 2));
  process.exit(0);
}
assert.ok(output, 'Set FIELDLANCE_H_PLAN_OUTPUT to a new evidence file');
assert.equal(process.env.FIELDLANCE_H_REVIEWED_HISTORY_SHA256, evidence.history_sha256, 'History differs from the reviewed plan');
assert.equal(process.env.FIELDLANCE_H_REVIEWED_MIGRATIONS_SHA256, identity.migrations_sha256, 'Migration bytes differ from the reviewed plan');
writeFileSync(output, JSON.stringify(signEvidence(evidence), null, 2) + '\n', { flag: 'wx', mode: 0o600 });
console.log('Recorded signed read-only migration plan with ' + plan.pending.length + ' pending migrations.');
