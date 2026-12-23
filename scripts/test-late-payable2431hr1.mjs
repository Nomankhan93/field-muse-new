import assert from 'node:assert/strict';
import {schemaDb} from './schema-test-db.mjs';
import {paidFixture} from './fixtures/paid-offer2431cr2.mjs';
import {readFileSync,readdirSync} from 'node:fs';
const boundary='20261013000700_operational_sweep_integration.sql';
const db=await schemaDb(boundary);
try{
 const f=await paidFixture(db);
 for (const newestFirst of [true,false]) {
 const [dates]=await f.rows("select current_date::text earlier,(current_date+1)::text middle,(current_date+2)::text later");
 f.dates.start=dates.earlier;
 const project=await f.project();
 await f.compensate(project,'daily_rate',1);await f.fund(project,900);await f.as('ngo');
 const args=f.offerArgs(project);args[12]=1;
 const assignment=await f.call('create_work_assignment',args);
 await f.as('worker');await f.call('respond_work_assignment',[assignment,'accepted',1,crypto.randomUUID()]);
 await f.as('ngo');
 const quote=await f.call('preview_work_amendment',[assignment,125,2,dates.later]);
 const amendment=await f.call('offer_work_amendment',[assignment,125,dates.later,'Future audit fixture amendment',2,null,crypto.randomUUID(),quote.reservation_version]);
 await f.as('worker');await f.call('respond_work_amendment',[amendment,'accepted',crypto.randomUUID()]);
 async function unit(day){
   await f.as(null);
   const [u]=await f.rows("insert into public.work_payable_units(assignment_id,source_kind,work_date,rate,currency,terms_snapshot,note,created_by) select id,'day',$2::date,(app_private.payable_effective_terms(w,$2::date)->>'rate')::numeric,currency,app_private.payable_effective_terms(w,$2::date),'Independent audit attendance fixture',user_id from public.work_assignments w where id=$1 returning id,terms_snapshot",[assignment,day]);return u;
 }
 async function approve(u){
   await f.as('ngo');
   const [{version}]=await f.rows('select version from public.work_payable_units where id=$1',[u.id]);
   return f.call('act_work_payable',[u.id,'approve',null,'Audit approval of attendance',null,null,null,version,crypto.randomUUID(),null]);
 }
 const later=await unit(dates.later), earlier=await unit(dates.earlier);
 assert.equal(later.terms_snapshot.max_payable_units,2);
 assert.equal(earlier.terms_snapshot.max_payable_units,1);
 const first=newestFirst?later:earlier, second=newestFirst?earlier:later;
 await approve(first);
 if(newestFirst){
   // Upgrade an existing case with rejected, still-pending historical evidence.
   await assert.rejects(()=>approve(second),/PAYABLE_CAP_EXCEEDED/);
   await f.as(null);
   for(const file of readdirSync('supabase/migrations').filter(n=>n.endsWith('.sql') && n>boundary).sort()){
     await db.exec(readFileSync('supabase/migrations/'+file,'utf8'));
   }
   const [legacy]=await f.rows('select realized_amount from public.work_contract_reservations where assignment_id=$1',[assignment]);
   assert.equal(Number(legacy.realized_amount),125);
 }
 if(!newestFirst){
   // A later increase cannot expand the earlier date range, even with money left.
   const middle=await unit(dates.middle);
   await assert.rejects(()=>approve(middle),/PAYABLE_CAP_EXCEEDED/);
 }
 await approve(second);
 const third=await unit((await f.rows("select (current_date+3)::text d"))[0].d);
 await f.as(null);
 const journals=async()=> (await f.rows('select count(*)::int n from public.finance_journals where project_id=$1',[project]))[0].n;
 const before=await journals();
 await assert.rejects(()=>approve(third),/PAYABLE_CAP_EXCEEDED/);
 await f.as(null);
 assert.equal(await journals(),before);
 assert.equal((await f.rows('select status from public.work_payable_units where id=$1',[third.id]))[0].status,'pending');
 const [r]=await f.rows('select realized_amount,remaining_amount,authorized_amount,(select count(*)::int from public.work_payable_authorizations where contract_reservation_id=r.id) n from public.work_contract_reservations r where assignment_id=$1',[assignment]);
 assert.equal(r.n,2);
 assert.equal(Number(r.realized_amount),225);
 assert.equal(Number(r.remaining_amount)+225,Number(r.authorized_amount));
 console.log('PASS dated limits, excess rollback and conservation', {newestFirst});
 }
}finally{await db.close();}
