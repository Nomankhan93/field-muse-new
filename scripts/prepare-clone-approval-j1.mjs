// Produce an unsigned review request. This does not sign, migrate or alter any database.
import assert from 'node:assert/strict';
import { release, releaseIdentity } from './release-evidence2431h.mjs';
import { migrationSnapshot, verifyMigrationSnapshot, readHistory, snapshotPlan, sha256, query } from './hosted-release-guards2431h.mjs';
import { clonePolicy, cloneHead, validateClonePlan, validateCloneTarget, verifyCloneInstance, assertCloneBaselineCompatible } from './release-clone-target2431hr1.mjs';
import { reconciliation } from './release-reconciliation-j1.mjs';
const env=process.env, baseline=env.FIELDLANCE_H_CLONE_BASELINE;
assert.match(baseline??'',/^20261013000(?:600|650|700)$/,'Explicit clone baseline is required');
const identity=releaseIdentity(), migrations=migrationSnapshot();verifyMigrationSnapshot(migrations,identity.migrations_sha256);
const value=env.FIELDLANCE_H_CLONE_DATABASE_URL;
const proposal={release,policy:clonePolicy,kind:'sanitized-clone-approval',scope:'apply-'+baseline.slice(-5)+'-to-00780',source_migration_head:baseline,target_migration_head:cloneHead,
 updated_at:new Date().toISOString(),rehearsal_id:env.FIELDLANCE_H_CLONE_REHEARSAL_ID,challenge:env.FIELDLANCE_H_CLONE_CHALLENGE,owner:env.FIELDLANCE_H_CLONE_OWNER,source_project:env.FIELDLANCE_H_PROJECT_REF,
 history_sha256:'0'.repeat(64),snapshot_sha256:'0'.repeat(64),target:value,identity};
const target=validateCloneTarget(value,proposal);verifyCloneInstance(target,proposal);
const history=readHistory(target),plan=snapshotPlan(history.rows,migrations);
proposal.pending=plan.pending;proposal.history_sha256=history.sha256;validateClonePlan(proposal,identity,plan);
assertCloneBaselineCompatible(baseline, sql=>query(target,sql));
const before=reconciliation(target,baseline,false);assert.ok(before.historical.projects.count>0,'Clone must be populated');
if(baseline!=='20261013000600')assert.equal(before.inconsistent_currencies,0,'Baseline requires financial review');
proposal.snapshot_sha256=sha256(JSON.stringify(before));
assert.deepEqual(releaseIdentity(),identity,'Source changed during preparation');
assert.equal(readHistory(target).sha256,history.sha256,'History changed during preparation');
assert.equal(sha256(JSON.stringify(reconciliation(target,baseline,false))),proposal.snapshot_sha256,'Financial snapshot changed during preparation');
console.log(JSON.stringify(proposal,null,2));
