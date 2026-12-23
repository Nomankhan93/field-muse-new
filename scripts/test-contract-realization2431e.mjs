import assert from 'node:assert/strict';
import {schemaDb} from './schema-test-db.mjs';
import {paidFixture} from './fixtures/paid-offer2431cr2.mjs';
const db=await schemaDb();let passed=0;const test=async(n,fn)=>{await fn();console.log('PASS '+n);passed++;};
try {
 const f=await paidFixture(db);f.dates.start=(await f.rows('select current_date::text d'))[0].d;
 const p=await f.project();await f.compensate(p);await f.fund(p,900);await f.as('ngo');
 const w=await f.call('create_work_assignment',f.offerArgs(p));await f.as('worker');await f.call('respond_work_assignment',[w,'accepted',1,crypto.randomUUID()]);
 async function unit(day=f.dates.start){await f.as(null);return (await f.rows("insert into public.work_payable_units(assignment_id,source_kind,work_date,rate,currency,terms_snapshot,note,created_by) select id,'day',$2::date,rate,currency,app_private.payable_effective_terms(w,$2::date),'Approved attendance fixture',user_id from public.work_assignments w where id=$1 returning id",[w,day]))[0].id;}
 const u=await unit();
 const reservation=async()=>{await f.as(null);return (await f.rows('select * from public.work_contract_reservations where assignment_id=$1',[w]))[0];};
 async function act(action,amount=null,reverses=null,request=crypto.randomUUID(),id=u){await f.as('ngo');const version=(await f.rows('select version from public.work_payable_units where id=$1',[id]))[0].version;const args=[id,action,amount,'Reviewed financial evidence',action==='pay'?crypto.randomUUID():null,action==='pay'?f.dates.start:null,reverses,version,request,null];return {event:await f.call('act_work_payable',args),args};}
 let payment;
 await test('approval consumes contract protection exactly once with its bridge journal',async()=>{
  const result=await act('approve');assert.equal(await f.call('act_work_payable',result.args),result.event);
  const r=await reservation();assert.equal(Number(r.remaining_amount),200);assert.equal(Number(r.realized_amount),100);
  await f.as('ngo');const a=await f.call('project_funding_assurance',[p,'PKR']);assert.equal(a.releasable_amount,300);
 });
 await test('partial payment moves committed to spent without consuming protection again',async()=>{
  payment=(await act('pay',40)).event;const r=await reservation();assert.equal(Number(r.remaining_amount),200);assert.equal(Number(r.realized_amount),100);
 });
 await test('approval reduction below paid amount retains actual paid exposure',async()=>{
  await act('adjust',-100);const r=await reservation();assert.equal(Number(r.realized_amount),40);assert.equal(Number(r.remaining_amount),260);
  await f.as('ngo');assert.equal((await f.call('project_funding_assurance',[p,'PKR'])).releasable_amount,300);
 });
 await test('payment reversal restores protection instead of creating free reserve',async()=>{
  const result=await act('reverse_payment',null,payment);assert.equal(await f.call('act_work_payable',result.args),result.event);
  const r=await reservation();assert.equal(Number(r.realized_amount),0);assert.equal(Number(r.remaining_amount),300);
  await f.as('ngo');assert.equal((await f.call('project_funding_assurance',[p,'PKR'])).releasable_amount,300);
 });
 await test('correction reuses the original authorized unit and repays without double counting',async()=>{
  await act('adjust',100);await act('pay',100);const r=await reservation();assert.equal(Number(r.remaining_amount),200);assert.equal(Number(r.realized_amount),100);
  assert.equal((await f.rows('select count(*)::int n from public.work_payable_authorizations where unit_id=$1',[u]))[0].n,1);
 });
 await test('completion retains residual protection until worker acknowledgment and review',async()=>{
  await f.as('ngo');const v=(await f.rows('select version from public.work_assignments where id=$1',[w]))[0].version;
  await f.call('complete_work_assignment',[w,{professionalism:5,communication:5,field_discipline:5,data_quality:5,task_completion:5},'Completed field assignment',v]);
  const s=await f.call('work_contract_settlement_status',[w]);assert.ok(s.blockers.includes('worker_evidence_acknowledgment_required'));
  await assert.rejects(()=>f.call('settle_work_contract',[w,s.version,'Reviewed terminal obligations',crypto.randomUUID()]),/UNRESOLVED/);
  assert.equal(Number((await reservation()).remaining_amount),200);
 });
 let settleRequest,settleVersion;
 await test('acknowledged paid terminal contract releases only unused residual and replay is stable',async()=>{
  await f.as('worker');const s=await f.call('work_contract_settlement_status',[w]);settleVersion=s.version;
  await f.call('acknowledge_contract_evidence',[w,s.version,'All work evidence has been submitted',crypto.randomUUID()]);await f.as('ngo');settleRequest=crypto.randomUUID();
  const args=[w,settleVersion,'Reviewed all evidence and payment',settleRequest];const result=await f.call('settle_work_contract',args);assert.deepEqual(await f.call('settle_work_contract',args),result);
  const r=await reservation();assert.equal(r.status,'settled');assert.equal(Number(r.remaining_amount),0);assert.equal(Number(r.released_amount),200);assert.equal(Number(r.realized_amount),100);
  await f.as('ngo');assert.equal((await f.call('project_funding_assurance',[p,'PKR'])).releasable_amount,500);
 });
 await test('late evidence reopens financial review even if residual funds were released',async()=>{
  await f.call('release_project_funding',[p,'PKR',500,crypto.randomUUID(),'Release unused settled funds']);
  const day=(await f.rows('select (current_date+1)::text d'))[0].d;await unit(day);
  const r=await reservation();assert.equal(r.status,'terminal_protected');
  await f.as('ngo');const s=await f.call('work_contract_settlement_status',[w]);assert.equal(s.needs_review,true);
  assert.equal((await f.call('project_funding_assurance',[p,'PKR'])).releasable_amount,null);
  await assert.rejects(()=>f.call('restore_work_contract_protection',[w,crypto.randomUUID()]),/INSUFFICIENT_RESTORATION/);
  await f.fund(p,200);await f.as('ngo');await f.call('restore_work_contract_protection',[w,crypto.randomUUID()]);assert.equal(Number((await reservation()).remaining_amount),200);
 });
 await test('unit cap blocks additional approval while retaining submitted payable evidence',async()=>{
  const third=await unit((await f.rows('select (current_date+2)::text d'))[0].d);const fourth=await unit((await f.rows('select (current_date+3)::text d'))[0].d);
  await f.as(null);const second=(await f.rows('select id from public.work_payable_units where assignment_id=$1 order by work_date offset 1 limit 1',[w]))[0].id;
  await act('approve',null,null,crypto.randomUUID(),second);await act('approve',null,null,crypto.randomUUID(),third);
  await assert.rejects(()=>act('approve',null,null,crypto.randomUUID(),fourth),/PAYABLE_CAP_EXCEEDED/);
  await f.as(null);assert.equal((await f.rows('select status from public.work_payable_units where id=$1',[fourth]))[0].status,'pending');
 });
 await test('fixed completion automatically exposes an unreviewed entitlement',async()=>{
  const project=await f.project();await f.compensate(project,'fixed_assignment',1);await f.fund(project,300);await f.as('ngo');const args=f.offerArgs(project,'second');args[5]='fixed_assignment';args[12]=1;const assignment=await f.call('create_work_assignment',args);
  await f.as('second');await f.call('respond_work_assignment',[assignment,'accepted',1,crypto.randomUUID()]);await f.as('ngo');const v=(await f.rows('select version from public.work_assignments where id=$1',[assignment]))[0].version;
  await f.call('complete_work_assignment',[assignment,{professionalism:5,communication:5,field_discipline:5,data_quality:5,task_completion:5},'Completed fixed deliverable',v]);
  const s=await f.call('work_contract_settlement_status',[assignment]);assert.ok(s.blockers.includes('pending_or_disputed_payables'));
  const units=await f.rows("select * from public.work_payable_units where assignment_id=$1 and source_kind='fixed'",[assignment]);assert.equal(units.length,1);assert.equal(units[0].status,'pending');
 });
 await test('cancelled fixed work retains protection and an explicit unclaimed entitlement blocker',async()=>{
  const project=await f.project();await f.compensate(project,'fixed_assignment',1);await f.fund(project,300);await f.as('ngo');const args=f.offerArgs(project,'third');args[5]='fixed_assignment';args[12]=1;const assignment=await f.call('create_work_assignment',args);
  await f.as('third');await f.call('respond_work_assignment',[assignment,'accepted',1,crypto.randomUUID()]);await f.as('ngo');const v=(await f.rows('select version from public.work_assignments where id=$1',[assignment]))[0].version;
  await f.call('cancel_work_assignment',[assignment,'Work stopped; entitlement needs review',v,crypto.randomUUID()]);
  let state=await f.call('work_contract_settlement_status',[assignment]);assert.equal(state.reservation_status,'terminal_protected');assert.equal(state.remaining_protection,100);assert.ok(state.blockers.includes('unclaimed_fixed_entitlement'));
  await f.as('third');await f.call('acknowledge_contract_evidence',[assignment,state.version,'Partial deliverable is disclosed for review',crypto.randomUUID()]);
  await assert.rejects(()=>f.call('settle_work_contract',[assignment,state.version,'Worker cannot self settle',crypto.randomUUID()]),/Independent NGO Admin/);
  const id=await f.call('claim_work_payable',[assignment,f.dates.start,'Partial fixed deliverable evidence']);
  state=await f.call('work_contract_settlement_status',[assignment]);assert.ok(state.blockers.includes('pending_or_disputed_payables'));assert.ok(state.blockers.includes('worker_evidence_acknowledgment_required'));
  await f.as('ngo');await assert.rejects(()=>f.call('settle_work_contract',[assignment,state.version,'Pending evidence cannot settle',crypto.randomUUID()]),/UNRESOLVED/);
  await f.as('outsider');await assert.rejects(()=>f.call('work_contract_settlement_status',[assignment]),/access required/);
  assert.ok(id);
 });
 await test('funded pending amendment survives ordinary realization without changing agreed terms',async()=>{
  const project=await f.project();await f.compensate(project);await f.fund(project,1200);await f.as('ngo');const assignment=await f.call('create_work_assignment',f.offerArgs(project,'worker'));
  await f.as('worker');await f.call('respond_work_assignment',[assignment,'accepted',1,crypto.randomUUID()]);await f.as('ngo');const effective=(await f.rows('select (current_date+1)::text d'))[0].d;
  const quote=await f.call('preview_work_amendment',[assignment,200,3,effective]);const amendment=await f.call('offer_work_amendment',[assignment,200,effective,'Future rate increase consent',3,null,crypto.randomUUID(),quote.reservation_version]);
  await f.as(null);const id=(await f.rows("insert into public.work_payable_units(assignment_id,source_kind,work_date,rate,currency,terms_snapshot,note,created_by) select id,'day',current_date,rate,currency,app_private.payable_effective_terms(w,current_date),'Existing accepted work fixture',user_id from public.work_assignments w where id=$1 returning id",[assignment]))[0].id;
  await act('approve',null,null,crypto.randomUUID(),id);await f.as('worker');await f.call('respond_work_amendment',[amendment,'accepted',crypto.randomUUID()]);
  await f.as(null);assert.equal((await f.rows('select status from public.work_contract_amendments where id=$1',[amendment]))[0].status,'accepted');assert.equal(Number((await f.rows('select rate from public.work_payable_units where id=$1',[id]))[0].rate),100);
 });
 await test('protected attendance source workflow blocks settlement until operational and financial review',async()=>{
  const project=await f.project();await f.compensate(project);await f.fund(project,900);await f.as('ngo');const assignment=await f.call('create_work_assignment',f.offerArgs(project,'second'));
  await f.as('second');await f.call('respond_work_assignment',[assignment,'accepted',1,crypto.randomUUID()]);await f.as(null);await db.query("update public.project_attendance_policies set timezone='UTC' where project_id=$1",[project]);await f.as('second');
  const captured=(await f.rows('select now()::text t'))[0].t;
  const started=await f.call('start_assignment_work_session',[assignment,captured,24.86,67.00,20,'granted','',crypto.randomUUID()]);
  const submitted=await f.call('checkout_assignment_work_session',[started.id,captured,24.86,67.00,20,'granted','','Completed fieldwork evidence',crypto.randomUUID(),started.version]);
  await f.as('ngo');const v=(await f.rows('select version from public.work_assignments where id=$1',[assignment]))[0].version;
  await f.call('complete_work_assignment',[assignment,{professionalism:5,communication:5,field_discipline:5,data_quality:5,task_completion:5},'Fieldwork completed pending review',v]);
  let state=await f.call('work_contract_settlement_status',[assignment]);assert.ok(state.blockers.includes('unresolved_attendance'));
  await f.call('review_attendance_session',[started.id,'approve','Attendance independently verified',submitted.version]);
  const id=(await f.rows('select payable_unit_id from public.assignment_work_sessions where id=$1',[started.id]))[0].payable_unit_id;assert.ok(id);
  state=await f.call('work_contract_settlement_status',[assignment]);assert.ok(!state.blockers.includes('unresolved_attendance'));assert.ok(state.blockers.includes('pending_or_disputed_payables'));
  await act('approve',null,null,crypto.randomUUID(),id);
  state=await f.call('work_contract_settlement_status',[assignment]);assert.equal(state.realized_amount,100);assert.equal(state.remaining_protection,200);assert.ok(state.blockers.includes('unpaid_or_overpaid_balance'));
 });
 console.log(`${passed} E realization and settlement scenarios passed`);
}finally{await db.close();}
