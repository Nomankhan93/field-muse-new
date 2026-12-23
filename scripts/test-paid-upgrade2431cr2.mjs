import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { schemaDb } from './schema-test-db.mjs';
import { paidFixture } from './fixtures/paid-offer2431cr2.mjs';
import { migrationPath, repairPendingPublicationMigration, preparationDecision } from './prepare-paid-upgrade2431cr2.mjs';
let passed=0;
const ok=async(n,f)=>{await f();passed++;console.log(`PASS ${n}`);};
const original=readFileSync('scripts/fixtures/paid-publication-00630-original.sql','utf8');
assert.ok([original,repairPendingPublicationMigration(original)].includes(readFileSync(migrationPath,'utf8')), '00630 must match the audited applied or pending-prepared form');
const db=await schemaDb('20261013000620_financial_reservation_legacy_classification.sql');
try {
  const f=await paidFixture(db);
  const projects=[];
  for(const type of ['fixed_assignment','daily_rate','per_verified_survey']) {
    const project=await f.project();projects.push(project);
    await f.as('ngo');
    const status=await f.call('project_compensation_status',[project]);
    await f.call('set_project_compensation_defaults',[project,'paid',type,'PKR',100,'Historical accepted paid snapshot','Legacy fixture',status.version]);
  }
  await f.as(null);
  const before=await f.rows("select id,work_mode,rate,compensation_type,compensation_snapshot_version from public.work_opportunities where payment_type='paid' order by id");
  assert.equal(before.length,3);
  await ok('unrepaired 00630 fails on a populated paid baseline (regression reproduction)',async()=>{
    await db.exec('begin');
    try { await assert.rejects(()=>db.exec(original),/work_opportunity_paid_cap_snapshot_valid/); }
    finally { await db.exec('rollback'); }
  });
  await ok('applied history remains byte-identical; pending repair is deterministic and rerunnable',async()=>{
    assert.equal(preparationDecision(original,true).sql,original);
    assert.equal(preparationDecision(original,true).changed,false);
    const repaired=preparationDecision(original,false);
    assert.equal(repaired.changed,true);
    assert.equal(repairPendingPublicationMigration(repaired.sql),repaired.sql);
    assert.equal(preparationDecision(repaired.sql,false).changed,false);
  });
  await ok('repaired pending migration upgrades fixed, daily and survey paid snapshots',async()=>{
    await db.exec('begin');
    try { await db.exec(repairPendingPublicationMigration(original));await db.exec('commit'); }
    catch(e){await db.exec('rollback');throw e;}
    const after=await f.rows('select id,work_mode,rate,compensation_type,compensation_snapshot_version from public.work_opportunities where id=any($1::uuid[]) order by id',[before.map(x=>x.id)]);
    assert.deepEqual(after,before);
    const caps=await f.rows('select compensation_type,compensation_max_payable_units from public.survey_projects where id=any($1::uuid[])',[projects]);
    for(const row of caps) assert.equal(row.compensation_max_payable_units,row.compensation_type==='fixed_assignment'?1:null);
  });
  await ok('populated upgrade completes through C-r2 without rewriting historical money',async()=>{
    for(const name of readdirSync('supabase/migrations').filter(n=>n.endsWith('.sql')&&n>'20261013000630_paid_publication_envelope.sql').sort()) await db.exec(readFileSync(`supabase/migrations/${name}`,'utf8'));
    assert.equal(Number((await f.rows('select count(*) n from public.finance_journals'))[0].n),0);
    assert.equal(Number((await f.rows("select count(*) n from public.work_opportunities where payment_type='paid' and publication_state='published' and status='open' and marketplace_current"))[0].n),0);
  });
  console.log(`\n${passed} C-r2 populated upgrade scenarios passed.`);
} finally {await db.close();}
