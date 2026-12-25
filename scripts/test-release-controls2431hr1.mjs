
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileEvidence, release } from './release-evidence2431h.mjs';
import { readSigned, sha256, signEvidence } from './hosted-release-guards2431h.mjs';
import { validateCloneTarget, validateClonePlan, clonePolicy } from './release-clone-target2431hr1.mjs';
import { reconcileUpgrade } from './release-reconciliation2431hr1.mjs';
import { artifactFiles, validateArtifact, validatePromotion } from './deployment-evidence2431hr1.mjs';
import { verifyRecoveredObjects } from './release-storage-check2431hr1.mjs';

const now = Date.now();
const updated_at = new Date(now).toISOString();
const base = { release, updated_at };
const history = { account_balances: {sha256:'balances'}, finance_journals:{sha256:'journals'}, assignments:{sha256:'ownership'} };
const before = { historical: history, expected_review_ids: ['project1'] };
const after = {
 historical: history, actual_review_ids:['project1'], invalid_replacements:0, invalid_fixed_caps:0, invalid_versions:0, inconsistent_currencies:0,
 new_records: Object.fromEntries(['work_contract_reservations','work_amendment_funding_holds','work_payable_authorizations'].map(name=>[name,{count:0}])),
};
reconcileUpgrade(before, after);
for (const key of ['account_balances','finance_journals','assignments']) {
 const changed = structuredClone(after);
 changed.historical[key].sha256 = 'mutated but same count and same global totals';
 assert.throws(()=>reconcileUpgrade(before,changed), /ownership evidence changed/);
}
assert.throws(()=>reconcileUpgrade(before,{...after,actual_review_ids:['other-project']}), /by project identity/);
assert.throws(()=>reconcileUpgrade(before,{...after,inconsistent_currencies:1}), /Currency-specific/);
assert.throws(()=>reconcileUpgrade(before,{...after,invalid_replacements:1}), /marketplace rollover/);
const fabricated = structuredClone(after);
fabricated.new_records.work_contract_reservations.count++;
assert.throws(()=>reconcileUpgrade(before,fabricated), /fabricated/);
console.log('PASS granular controls reject cross-project, identity, ownership, review flag, currency and fabricated-protection differences');

const project = 'abcdefghijklmnopqrst';
const rehearsal_id = '1'.repeat(32);
const clone = {
 ...base, kind:'sanitized-clone-approval',scope:'apply-00600-to-00800',policy:clonePolicy,source_migration_head:'20261013000600',target_migration_head:'20261013000800',rehearsal_id,challenge:'a'.repeat(64),
 owner:'audit_owner',source_project:project,history_sha256:'b'.repeat(64),snapshot_sha256:'c'.repeat(64),
 target:'postgresql://audit_owner@127.0.0.1:5555/fieldlance_clone_'+rehearsal_id+'?sslmode=disable',
};
assert.equal(validateCloneTarget(clone.target,clone,now),clone.target);
for (const target of [clone.target.replace('127.0.0.1','localhost'), clone.target+'&hostaddr=127.0.0.2',
 clone.target.replace('5555','5556'), clone.target.replace('audit_owner','postgres')]) {
 assert.throws(()=>validateCloneTarget(target,clone,now));
}
assert.throws(()=>validateCloneTarget(clone.target,{...clone, scope:'unknown'},now));
console.log('PASS disposable approvals reject alternate identity, unsafe targets and unauthorized scope');

const temp = mkdtempSync(join(tmpdir(),'fieldlance-r1-evidence-'));
try {
 const pair=generateKeyPairSync('ed25519');
 const privateKey=join(temp,'private.pem'),publicKey=join(temp,'public.pem'),receipt=join(temp,'signed.json');
 writeFileSync(privateKey,pair.privateKey.export({type:'pkcs8',format:'pem'}),{mode:0o600});
 writeFileSync(publicKey,pair.publicKey.export({type:'spki',format:'pem'}));
 writeFileSync(receipt,JSON.stringify(signEvidence(clone,privateKey)));
 assert.deepEqual(readSigned(receipt,publicKey),clone);
 process.env.FIELDLANCE_H_TRUSTED_PUBLIC_KEY=publicKey;
 assert.throws(()=>readSigned(receipt), 'Caller environment cannot select the operational trust root');
 delete process.env.FIELDLANCE_H_TRUSTED_PUBLIC_KEY;
 console.log('PASS a caller-selected evidence key cannot establish operational trust');

 const blob=join(temp,'objects');mkdirSync(blob);writeFileSync(join(blob,'synthetic.txt'),'evidence A');
 const object={...await fileEvidence(join(blob,'synthetic.txt')),path:'synthetic.txt'};
 assert.equal(await verifyRecoveredObjects(blob,[object]),1);
 writeFileSync(join(blob,'synthetic.txt'),'evidence B');
 await assert.rejects(verifyRecoveredObjects(blob,[object]),/checksum differs/);
 console.log('PASS synthetic object recovery detects same-length byte tampering');

 const dist=join(temp,'dist');mkdirSync(dist);writeFileSync(join(dist,'index.html'),'candidate');
 const files=artifactFiles(dist);
 const identity={revision:'a'.repeat(40),source_sha256:'b'.repeat(64),migrations_sha256:'c'.repeat(64),migration_head:'20261013000700_fixture.sql'};
 const build={...base,kind:'immutable-frontend-build',identity,backend_project:project,files,artifact_sha256:sha256(JSON.stringify(files))};
 validateArtifact(build,dist);
 const expectation={project,identity,staging_project:'bcdefghijklmnopqrstu',origin:'https://staged.example.test'};
 const database={...base,kind:'applied-database-release',status:'PASS',project,identity,artifact_sha256:build.artifact_sha256,actual_migration_head:identity.migration_head,applied_migrations_sha256:identity.migrations_sha256};
 const acceptance={...base,kind:'staging-role-acceptance',status:'PASS',backend_project:expectation.staging_project,artifact_sha256:build.artifact_sha256,workflow_artifact_sha256:'3'.repeat(64),origin:expectation.origin,identity,workflows:['finance','manager','worker','cross-tenant-denial','offline-sync']};
 validatePromotion(build,database,acceptance,expectation,now);
 for (const invalid of [{...build,backend_project:'wrong'},{...build,artifact_sha256:'0'.repeat(64)},{...build,identity:{...identity,revision:'0'.repeat(40)}}]) {
   assert.throws(()=>validatePromotion(invalid,database,acceptance,expectation,now));
 }
 assert.throws(()=>validatePromotion(build,{...database,actual_migration_head:'wrong'},acceptance,expectation,now));
 assert.throws(()=>validatePromotion(build,{...database,updated_at:'2000-01-01T00:00:00Z'},acceptance,expectation,now));
 assert.throws(()=>validatePromotion(build,database,{...acceptance,workflows:[]},expectation,now));
 writeFileSync(join(dist,'index.html'),'changed');
 assert.throws(()=>validateArtifact(build,dist));
 console.log('PASS staging gate rejects wrong revision, artifact, target, migration head, stale evidence and missing role acceptance');
} finally {
 rmSync(temp,{recursive:true,force:true});
}
