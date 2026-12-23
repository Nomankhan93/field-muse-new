import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { cloneBaselines, cloneHead, clonePolicy, validateCloneTarget, validateClonePlan, assertCloneBaselineCompatible, cloneCompatibilityGuardSql } from './release-clone-target2431hr1.mjs';
import { release, releaseIdentity } from './release-evidence2431h.mjs';
import { migrationSnapshot, snapshotPlan, verifyMigrationSnapshot, guardedMigrationSql, signEvidence, readSigned } from './hosted-release-guards2431h.mjs';
import { reconciliationSql, reconcileUpgrade, reconciliationGuard } from './release-reconciliation-j1.mjs';
const identity=releaseIdentity(), migrations=migrationSnapshot();
verifyMigrationSnapshot(migrations, identity.migrations_sha256);
assert.equal(migrations.length,101);assert.equal(migrations.at(-1).version,cloneHead);
const now=Date.now(), rehearsal_id='a'.repeat(32), target='postgresql://audit_owner@127.0.0.1:5555/fieldlance_clone_'+rehearsal_id+'?sslmode=disable';
const sample={release,policy:clonePolicy,kind:'sanitized-clone-approval',updated_at:new Date(now).toISOString(),rehearsal_id,challenge:'b'.repeat(64),owner:'audit_owner',source_project:'abcdefghijklmnopqrst',history_sha256:'c'.repeat(64),snapshot_sha256:'d'.repeat(64),target,identity,target_migration_head:cloneHead};
const temp=mkdtempSync(join(tmpdir(),'fieldlance-j1-control-'));
try {
 assertCloneBaselineCompatible('20261013000600', sql=>{assert.match(sql,/work_mode='paid' and compensation_snapshot_version is not null/);return '0';});
 for (const result of ['1','2','',null]) assert.throws(()=>assertCloneBaselineCompatible('20261013000600',()=>result), /LEGACY_00630_BLOCKED/);
 for (const baseline of ['20261013000650','20261013000700']) {
   assertCloneBaselineCompatible(baseline,()=>{throw Error('Unexpected legacy scan');});
   assert.equal(cloneCompatibilityGuardSql(baseline),'');
 }
 assert.throws(()=>assertCloneBaselineCompatible('20261013000660',()=> '0'));
 assert.match(cloneCompatibilityGuardSql('20261013000600'),/LEGACY_00630_BLOCKED/);
 console.log('PASS J1 CONTROL legacy 00630 population gate (mocked query and SQL contract)');
 const pair=generateKeyPairSync('ed25519'); const priv=join(temp,'private.pem'),pub=join(temp,'public.pem'),file=join(temp,'approval.json');
 writeFileSync(priv,pair.privateKey.export({type:'pkcs8',format:'pem'}),{mode:0o600});writeFileSync(pub,pair.publicKey.export({type:'spki',format:'pem'}));
 for(const [baseline,count] of Object.entries(cloneBaselines)){
  const plan=snapshotPlan(migrations.slice(0,count),migrations);assert.equal(plan.applied.at(-1),baseline);assert.equal(plan.pending.length,101-count);
  const approval={...sample,scope:'apply-'+baseline.slice(-5)+'-to-00720',source_migration_head:baseline,pending:plan.pending};
  const envelope=signEvidence(approval,priv);writeFileSync(file,JSON.stringify(envelope));
  const signed=readSigned(file,pub);assert.equal(validateCloneTarget(target,signed,now),target);validateClonePlan(signed,identity,plan);
  assert.throws(()=>validateCloneTarget(target,{...approval,scope:'apply-00600-to-00700'},now));
  assert.throws(()=>validateCloneTarget(target,{...approval,source_migration_head:'20261013000660'},now));
  assert.throws(()=>validateCloneTarget(target,{...approval,target_migration_head:'20261013000700'},now));
  assert.throws(()=>validateCloneTarget(target,{...approval,policy:'wrong'},now));
  assert.throws(()=>validateCloneTarget(target.replace('127.0.0.1','localhost'),approval,now));
  assert.throws(()=>validateClonePlan({...approval,identity:{...identity,source_sha256:'0'.repeat(64)}},identity,plan));
  assert.throws(()=>validateClonePlan({...approval,pending:plan.pending.slice(1)},identity,plan));
  assert.throws(()=>validateClonePlan({...approval,pending:plan.pending.map((m,i)=>i===0?{...m,sha256:'0'.repeat(64)}:m)},identity,plan));
  assert.throws(()=>validateClonePlan(approval,identity,{...plan,applied:plan.applied.slice(1)}));
  writeFileSync(file,JSON.stringify({...envelope,payload:{...approval,snapshot_sha256:'0'.repeat(64)}}));assert.throws(()=>readSigned(file,pub),/signature/);
  const sql=guardedMigrationSql('c'.repeat(64),migrations.slice(count));assert.match(sql,/Approved migration history changed/);assert.ok(sql.includes(migrations.at(-1).sql));
  const beforeSql=reconciliationSql(baseline,false);assert.match(beforeSql,/finance_journals/);
  const fixture={historical:{projects:{count:1,sha256:'x'}},expected_review_ids:[],expected_release_timestamp_ids:[],changed_reservations:[],inconsistent_currencies:0};
  const after={historical:fixture.historical,actual_review_ids:[],invalid_replacements:0,invalid_fixed_caps:0,invalid_versions:0,inconsistent_currencies:0,receipt_count:0,new_records:Object.fromEntries(['work_contract_reservations','work_amendment_funding_holds','work_payable_authorizations'].map(n=>[n,{count:0}]))};
  reconcileUpgrade(baseline,fixture,after);
  assert.throws(()=>reconcileUpgrade(baseline,fixture,{...after,receipt_count:1}));
  assert.throws(()=>reconcileUpgrade(baseline,fixture,{...after,historical:{}}));
  assert.throws(()=>reconcileUpgrade(baseline,fixture,{...after,inconsistent_currencies:1}));
  assert.match(reconciliationGuard(baseline,fixture),/Baseline-specific clone reconciliation failed/);
  if(baseline==='20261013000650'){assert.match(beforeSql,/raw_baseline/);assert.match(beforeSql,/adoption_events/);assert.match(beforeSql,/finance_state/);}
  if(baseline==='20261013000700')assert.match(beforeSql,/work_payable_authorizations/);
  console.log('PASS J1 CONTROL '+baseline+' ('+count+' + '+plan.pending.length+')');
 }
 assert.throws(()=>reconciliationSql('20261013000660',false));
 console.log('PASS J1 CONTROL 3/3 baseline contract groups; synthetic signatures and in-memory negative tests only');
}finally{rmSync(temp,{recursive:true,force:true});}
