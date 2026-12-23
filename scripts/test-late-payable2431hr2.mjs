import assert from 'node:assert/strict';
import {schemaDb} from './schema-test-db.mjs';
import {paidFixture} from './fixtures/paid-offer2431cr2.mjs';
const db=await schemaDb();
try{
 const f=await paidFixture(db);
 const [dates]=await f.rows("select current_date::text earlier,(current_date+1)::text later");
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
 await approve(later);
 await f.as(null);
 const [{count:journalCount}]=await f.rows('select count(*)::int from public.finance_journals where project_id=$1',[project]);
 await approve(earlier);
 await f.as(null);
 const [early]=await f.rows('select status from public.work_payable_units where id=$1',[earlier.id]);
 assert.equal(early.status,'approved');
 assert.equal((await f.rows('select count(*)::int from public.finance_journals where project_id=$1',[project]))[0].count,journalCount+1);
 const [r]=await f.rows('select sum(realized_amount)::text realized,sum(remaining_amount)::text remaining,count(*)::int reservations from public.work_contract_reservations where assignment_id=$1',[assignment]);
 assert.equal(Number(r.realized),225);assert.equal(Number(r.remaining),25);
 assert.equal(r.reservations,1);
 console.log('PASS FL-F01 candidate: later-first admits both historical rates; 225 realized and 25 protected.');
}finally{await db.close();}
