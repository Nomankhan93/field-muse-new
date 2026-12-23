import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {schemaDb} from './schema-test-db.mjs';import {paidFixture} from './fixtures/paid-offer2431cr2.mjs';
const db=await schemaDb('20261013000670_amendments_funding_mutation_safety.sql');let passed=0;
const test=async(n,fn)=>{await fn();console.log('PASS '+n);passed++;};
try {
 const f=await paidFixture(db);f.dates.start=(await f.rows('select current_date::text d'))[0].d;
 async function setup(worker,units){const p=await f.project();await f.compensate(p);await f.fund(p,900);await f.as('ngo');const w=await f.call('create_work_assignment',f.offerArgs(p,worker));await f.as(worker);await f.call('respond_work_assignment',[w,'accepted',1,crypto.randomUUID()]);const ids=[];
 for(let i=0;i<units;i++){await f.as(null);const id=(await f.rows("insert into public.work_payable_units(assignment_id,source_kind,work_date,rate,currency,terms_snapshot,note,created_by) select id,'day',current_date+$2::integer,rate,currency,app_private.payable_effective_terms(w,current_date+$2::integer),'Pre-E approved attendance fixture',user_id from public.work_assignments w where id=$1 returning id",[w,i]))[0].id;await f.as('ngo');await f.call('act_work_payable',[id,'approve',null,'Pre-E approval fixture',null,null,null,1,crypto.randomUUID(),null]);ids.push(id);}
 return {p,w,ids};}
 const covered=await setup('worker',1),over=await setup('second',4);await f.as(null);
 const before=(await f.rows('select count(*)::int n from public.finance_journals'))[0].n;
 await db.exec(readFileSync('supabase/migrations/20261013000680_payable_realization_contract_settlement.sql','utf8'));
 await test('populated upgrade adopts verified bridge liability without posting another journal',async()=>{
 const r=(await f.rows('select * from public.work_contract_reservations where assignment_id=$1',[covered.w]))[0];assert.equal(Number(r.remaining_amount),200);assert.equal(Number(r.realized_amount),100);assert.equal((await f.rows('select count(*)::int n from public.finance_journals'))[0].n,before);
 await f.as('ngo');assert.equal((await f.call('project_funding_assurance',[covered.p,'PKR'])).releasable_amount,300);
 });
 await test('pre-E over-cap exposure is explicit review-required and cannot be restored blindly',async()=>{
 await f.as('ngo');const s=await f.call('work_contract_settlement_status',[over.w]);assert.equal(s.needs_review,true);assert.ok(s.blockers.includes('realization_drift'));assert.equal((await f.call('project_funding_assurance',[over.p,'PKR'])).releasable_amount,null);
 await assert.rejects(()=>f.call('restore_work_contract_protection',[over.w,crypto.randomUUID()]),/LEGACY_REALIZATION_REVIEW_REQUIRED/);
 });
 await test('operational correction retains evidence and records an unresolved bridge exception',async()=>{
 await f.as(null);await db.query("insert into public.work_payable_events(unit_id,assignment_id,kind,amount,note,actor_id) values($1,$2,'adjustment',-100,'Operational review withdrawal fixture',$3)",[over.ids[0],over.w,f.ids.ngo]);
 const x=await f.rows('select * from public.work_payable_finance_exceptions where assignment_id=$1 and resolved_at is null',[over.w]);assert.equal(x.length,1);assert.match(x[0].reason,/LEGACY_REALIZATION/);
 assert.equal((await f.rows("select count(*)::int n from public.work_payable_events where assignment_id=$1 and kind='adjustment'",[over.w]))[0].n,1);
 });
 await test('bridge recovery is idempotent after adopted history',async()=>{
 await f.as('ngo');const first=await f.call('reconcile_work_payable_finance',[covered.ids[0]]);assert.equal(first.processed,0);assert.equal(first.complete,true);
 const second=await f.call('reconcile_work_payable_finance',[covered.ids[0]]);assert.equal(second.processed,0);
 });
 await test('private restoration and direct state writes remain inaccessible',async()=>{
 await f.as(null);for(const signature of ['app_private.restore_contract_protection(uuid)','app_private.touch_contract_finance(uuid,text)','app_private.act_work_payable_before_e(uuid,text,numeric,text,text,date,uuid,integer,uuid,uuid)'])assert.equal((await f.rows("select has_function_privilege('authenticated',$1,'execute') allowed",[signature]))[0].allowed,false);
 for(const table of ['work_contract_finance_state','work_payable_authorizations','work_payable_finance_exceptions'])assert.equal((await f.rows("select has_table_privilege('authenticated',$1,'UPDATE') allowed",['public.'+table]))[0].allowed,false);
 });
 console.log(`${passed} E populated-upgrade and exception scenarios passed`);
}finally{await db.close();}
