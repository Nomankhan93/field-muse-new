import assert from 'node:assert/strict';
import {schemaDb} from './schema-test-db.mjs';
import {paidFixture} from './fixtures/paid-offer2431cr2.mjs';
const db=await schemaDb();let passed=0;
const test=async(name,fn)=>{await fn();console.log('PASS '+name);passed++;};
try {
 const f=await paidFixture(db);const p=await f.project();await f.compensate(p);await f.fund(p,900);await f.as('ngo');
 const w=await f.call('create_work_assignment',f.offerArgs(p));await f.as('worker');await f.call('respond_work_assignment',[w,'accepted',1,crypto.randomUUID()]);
 const quote=async(rate=150,cap=3,date=f.dates.start)=>f.call('preview_work_amendment',[w,rate,cap,date]);
 const hold=async()=>{await f.as(null);return (await f.rows('select * from public.work_contract_reservations where assignment_id=$1',[w]))[0];};
 let a,args;
 await test('funded rate amendment holds only incremental interval exposure',async()=>{
  await f.as('ngo');const q=await quote();assert.equal(q.additional_hold,150);args=[w,150,f.dates.start,'Higher future daily rate',3,null,crypto.randomUUID(),q.reservation_version];
  a=await f.call('offer_work_amendment',args);assert.equal(await f.call('offer_work_amendment',args),a);
  const assurance=await f.call('project_funding_assurance',[p,'PKR']);assert.equal(assurance.amendment_hold_remaining,150);assert.equal(assurance.releasable_amount,150);
 });
 await test('changed request payload and competing pending amendment rejected',async()=>{
  await assert.rejects(()=>f.call('offer_work_amendment',args.map((v,i)=>i===1?151:v)),/IDEMPOTENCY_PAYLOAD_MISMATCH/);
  await assert.rejects(()=>f.call('offer_work_amendment',args.map((v,i)=>i===6?crypto.randomUUID():v)),/AMENDMENT_PENDING/);
 });
 await test('release cannot consume amendment or contract protection; exact free release replays',async()=>{
  await assert.rejects(()=>f.call('release_project_funding',[p,'PKR',151,crypto.randomUUID(),'Protected release']),/INSUFFICIENT_FREE_RESERVE/);
  const req=crypto.randomUUID();const params=[p,'PKR',150,req,'Release free reserve'];const journal=await f.call('release_project_funding',params);assert.equal(await f.call('release_project_funding',params),journal);
  await assert.rejects(()=>f.call('release_project_funding',[p,'PKR',149,req,'Release free reserve']),/IDEMPOTENCY_PAYLOAD_MISMATCH/);
 });
 await test('acceptance incorporates hold exactly once without a finance journal',async()=>{
  await f.as(null);const before=(await f.rows('select count(*)::int n from public.finance_journals'))[0].n;
  await f.as('worker');const req=crypto.randomUUID();await f.call('respond_work_amendment',[a,'accepted',req]);await f.call('respond_work_amendment',[a,'accepted',req]);
  const r=await hold();assert.equal(Number(r.authorized_amount),450);assert.equal(Number(r.remaining_amount),450);
  assert.equal((await f.rows('select count(*)::int n from public.finance_journals'))[0].n,before);
  const terms=(await f.rows('select app_private.payable_effective_terms(w,$2::date) t from public.work_assignments w where id=$1',[w,f.dates.start]))[0].t;assert.equal(terms.rate,150);assert.equal(terms.max_payable_units,3);
 });
 const tomorrow=(await f.rows('select (current_date+2)::text d'))[0].d;
 await test('accepted reduction retains prior protection and historical rate interval',async()=>{
  await f.as('ngo');const q=await quote(50,2,tomorrow);assert.equal(q.additional_hold,0);
  const id=await f.call('offer_work_amendment',[w,50,tomorrow,'Forward reduction with consent',2,null,crypto.randomUUID(),q.reservation_version]);
  await f.as('worker');await f.call('respond_work_amendment',[id,'accepted',crypto.randomUUID()]);assert.equal(Number((await hold()).remaining_amount),450);
  const rows=await f.rows('select app_private.payable_effective_terms(w,$2::date) old,app_private.payable_effective_terms(w,$3::date) new from public.work_assignments w where id=$1',[w,f.dates.start,tomorrow]);assert.equal(rows[0].old.rate,150);assert.equal(rows[0].new.rate,50);
 });
 await test('insufficient extension rolls back request, amendment and hold',async()=>{
  await f.as('ngo');const d=(await f.rows('select (current_date+3)::text d'))[0].d;const q=await quote(200,5,d);const req=crypto.randomUUID();
  await assert.rejects(()=>f.call('offer_work_amendment',[w,200,d,'Unfunded extension attempt',5,null,req,q.reservation_version]),/INSUFFICIENT_FUNDING/);
  await f.as(null);assert.equal((await f.rows('select count(*)::int n from public.financial_mutation_requests where request_id=$1',[req]))[0].n,0);
 });
 await test('fractional precision is rejected before numeric rounding',async()=>{
  await f.as('ngo');await assert.rejects(()=>f.call('reserve_project_funding',[p,'PKR',1.00001,crypto.randomUUID(),'Precision rejection']),/four decimal/);
  await assert.rejects(()=>f.call('release_project_funding',[p,'PKR',1.00001,crypto.randomUUID(),'Precision rejection']),/four decimal/);
 });
 await test('decline and cancellation release only incremental protection and allow reoffer',async()=>{
  await f.fund(p,500);
  const d=(await f.rows('select (current_date+3)::text d'))[0].d;
  for(const status of ['declined','cancelled']) {
   await f.as('ngo');const q=await quote(200,4,d);const id=await f.call('offer_work_amendment',[w,200,d,'Funded extension disposition',4,null,crypto.randomUUID(),q.reservation_version]);
   await f.as(status==='declined'?'worker':'ngo');await f.call('respond_work_amendment',[id,status,crypto.randomUUID()]);
   assert.equal(Number((await hold()).remaining_amount),450);
   const h=(await f.rows('select status,remaining_amount,released_amount from public.work_amendment_funding_holds where amendment_id=$1',[id]))[0];assert.equal(h.status,'released');assert.equal(Number(h.remaining_amount),0);assert.ok(Number(h.released_amount)>0);
  }
 });
 await test('expiry is explicit, cannot run early, and preserves the contract',async()=>{
  await f.as('ngo');const d=(await f.rows('select (current_date+3)::text d'))[0].d;const q=await quote(200,4,d);
  const expiry=new Date(Date.now()+700).toISOString();const id=await f.call('offer_work_amendment',[w,200,d,'Short lived amendment offer',4,expiry,crypto.randomUUID(),q.reservation_version]);
  await assert.rejects(()=>f.call('respond_work_amendment',[id,'expired',crypto.randomUUID()]),/not expired/);
  await new Promise(resolve=>setTimeout(resolve,750));
  await f.as('worker');await assert.rejects(()=>f.call('respond_work_amendment',[id,'accepted',crypto.randomUUID()]),/EXPIRED/);
  await f.call('respond_work_amendment',[id,'expired',crypto.randomUUID()]);assert.equal(Number((await hold()).remaining_amount),450);
 });
 await test('stale preview and unauthorized actor cannot issue an amendment',async()=>{
  await f.as('ngo');const d=(await f.rows('select (current_date+3)::text d'))[0].d;
  await assert.rejects(()=>f.call('offer_work_amendment',[w,200,d,'Stale preview terms',4,null,crypto.randomUUID(),0]),/STALE_VERSION/);
  await f.as('worker');await assert.rejects(()=>f.call('offer_work_amendment',[w,200,d,'Worker self amendment',4,null,crypto.randomUUID(),0]),/Independent NGO Admin/);
 });
 await test('closed collection accepts resolution top-up without reopening',async()=>{
  await f.as(null);await db.query("update public.survey_projects set status='closed' where id=$1",[p]);
  await f.fund(p,100);await f.as(null);const row=(await f.rows('select status,project_closure_state from public.survey_projects where id=$1',[p]))[0];assert.equal(row.status,'closed');assert.equal(row.project_closure_state,'collection_closed');
 });
 await test('fully closed rejects new reserve and release',async()=>{
  await f.as(null);await db.query("update public.survey_projects set project_closure_state='fully_closed' where id=$1",[p]);await f.as('ngo');
  await assert.rejects(()=>f.call('reserve_project_funding',[p,'PKR',1,crypto.randomUUID(),'Closed resolution']),/PROJECT_FULLY_CLOSED/);
  await assert.rejects(()=>f.call('release_project_funding',[p,'PKR',1,crypto.randomUUID(),'Closed release']),/PROJECT_FULLY_CLOSED/);
 });
 for(const [kind,worker,cap] of [['fixed_assignment','second',1],['per_verified_survey','third',3]]) {
  await test(`${kind} funded amendment enforces its unit semantics`,async()=>{
   const project=await f.project();await f.compensate(project,kind,cap);await f.fund(project,3000);await f.as('ngo');
   const params=f.offerArgs(project,worker);params[5]=kind;params[12]=cap;
   const assignment=await f.call('create_work_assignment',params);await f.as(worker);await f.call('respond_work_assignment',[assignment,'accepted',1,crypto.randomUUID()]);await f.as('ngo');
   const proposed=kind==='fixed_assignment'?1:5;const q=await f.call('preview_work_amendment',[assignment,150,proposed,f.dates.start]);
   assert.equal(q.additional_hold,kind==='fixed_assignment'?50:450);
   if(kind==='fixed_assignment')await assert.rejects(()=>f.call('preview_work_amendment',[assignment,150,2,f.dates.start]),/Valid positive rate/);
   const id=await f.call('offer_work_amendment',[assignment,150,f.dates.start,'Funded unit-specific amendment',proposed,null,crypto.randomUUID(),q.reservation_version]);
   await f.as(worker);await f.call('respond_work_amendment',[id,'accepted',crypto.randomUUID()]);
   await f.as(null);const r=(await f.rows('select authorized_amount,remaining_amount from public.work_contract_reservations where assignment_id=$1',[assignment]))[0];assert.equal(Number(r.authorized_amount),150*proposed);assert.equal(Number(r.remaining_amount),150*proposed);
  });
 }
 await test('private helpers and direct hold writes remain inaccessible',async()=>{
  await f.as(null);for(const signature of ['app_private.funding_mutation_free(uuid,text)','app_private.amendment_liability(uuid,numeric,integer,date)','app_private.funding_assurance_before_d(uuid,text)']) assert.equal((await f.rows("select has_function_privilege('authenticated',$1,'EXECUTE') yes",[signature]))[0].yes,false);
  assert.equal((await f.rows("select has_table_privilege('authenticated','public.work_amendment_funding_holds','UPDATE') yes"))[0].yes,false);
 });
 console.log(`${passed} phase D behavior scenarios passed`);
}finally{await db.close();}
