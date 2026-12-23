import assert from 'node:assert/strict';
import { schemaDb } from './schema-test-db.mjs';
let passed=0; async function ok(n,f){await f();passed++;console.log(`PASS ${n}`)}
const db=await schemaDb(); const rows=async(q,p=[]) => (await db.query(q,p)).rows;
try {
 await ok('complete migration chain applies through C1/C2 schema',async()=>{
  const cols=await rows(`select table_name,column_name from information_schema.columns where table_schema='public' and (
   (table_name='survey_projects' and column_name='compensation_max_payable_units') or
   (table_name='work_opportunities' and column_name in ('max_payable_units_per_contract','max_contract_amount','funding_state')) or
   (table_name='work_assignments' and column_name in ('max_payable_units','max_contract_amount','offer_expires_at'))) order by table_name,column_name`);
  assert.equal(cols.length,7);
 });
 await ok('C1/C2 reservation owners are authoritative-capable and D amendment holds are authoritative-capable',async()=>{
  const names=(await rows(`select tgname from pg_trigger where not tgisinternal and tgname in (
   'enforce_project_recruitment_envelope_shadow_phase','enforce_work_contract_reservation_shadow_phase','enforce_work_amendment_funding_hold_shadow_phase','block_paid_assignment_until_contract_reservations') order by tgname`)).map(r=>r.tgname);
  assert.deepEqual(names,[]);
 });
 await ok('old aggregate commitment creation/sync triggers are retired and the paid publication guard is the C1 guard',async()=>{
  const retired=(await rows(`select tgname from pg_trigger where not tgisinternal and tgname in ('create_paid_opportunity_commitment','sync_project_funding_commitment_assignment') order by tgname`)).map(r=>r.tgname);
  assert.deepEqual(retired,[]);
  const active=await rows(`select tgname,pg_get_triggerdef(oid) definition from pg_trigger where not tgisinternal and tgname in ('guard_paid_opportunity_funding','create_paid_opportunity_envelope') order by tgname`);
  assert.deepEqual(active.map(r=>r.tgname),['create_paid_opportunity_envelope','guard_paid_opportunity_funding']);
  assert.match(active.find(r=>r.tgname==='guard_paid_opportunity_funding').definition,/app_private\.guard_paid_opportunity_funding/i);
 });
 await ok('authenticated clients still cannot directly mutate reservation ownership tables',async()=>{
  for(const table of ['project_recruitment_envelopes','work_contract_reservations','financial_reservation_events']){
   const p=(await rows(`select has_table_privilege('authenticated',$1,'INSERT') i,has_table_privilege('authenticated',$1,'UPDATE') u,has_table_privilege('authenticated',$1,'DELETE') d`,[`public.${table}`]))[0];
   assert.equal(p.i,false,table);assert.equal(p.u,false,table);assert.equal(p.d,false,table);
  }
 });
 await ok('current C2 paid assignment RPCs are executable only through authenticated guarded entry points',async()=>{
  for(const signature of [
   'public.create_work_assignment(uuid,uuid,text,uuid,text,text,text,numeric,integer,date,date,text,integer,timestamp with time zone,uuid)',
   'public.respond_work_assignment(uuid,text,integer,uuid)',
   'public.cancel_work_assignment(uuid,text,integer,uuid)',
   'public.expire_work_assignment_offer(uuid,uuid)']){
    const r=(await rows(`select has_function_privilege('authenticated',$1,'EXECUTE') allowed`,[signature]))[0];assert.equal(r.allowed,true,signature);
  }
 });
 await ok('direct private allocation and release helpers remain unavailable to authenticated clients',async()=>{
  for(const signature of ['app_private.create_paid_contract_reservation(uuid,uuid)','app_private.release_offered_contract_reservation(uuid,uuid,text)']){
   const r=(await rows(`select has_function_privilege('authenticated',$1,'EXECUTE') allowed`,[signature]))[0];assert.equal(r.allowed,false,signature);
  }
 });
 await ok('empty baseline creates no accidental authoritative financial exposure',async()=>{
  for(const table of ['project_recruitment_envelopes','work_contract_reservations']){
   const r=(await rows(`select count(*)::int n from public.${table} where activation_state='authoritative'`))[0];assert.equal(r.n,0,table);
  }
 });
 console.log(`\n${passed} FieldLance 2.43.1-C database scenarios passed.`);
} finally { await db.close(); }
