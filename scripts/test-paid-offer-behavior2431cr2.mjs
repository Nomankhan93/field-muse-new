import assert from 'node:assert/strict';
import { schemaDb } from './schema-test-db.mjs';
import { paidFixture } from './fixtures/paid-offer2431cr2.mjs';
let passed=0;const ok=async(n,f)=>{await f();passed++;console.log(`PASS ${n}`);};
const db=await schemaDb();
try {
  const f=await paidFixture(db);
  const project=await f.project();
  await f.compensate(project);
  await ok('unfunded paid offer is rejected and creates no assignment or request residue',async()=>{
    const args=f.offerArgs(project);
    await assert.rejects(()=>f.call('create_work_assignment',args),/INSUFFICIENT_CONTRACT_COVERAGE/);
    await f.as(null);
    assert.equal(Number((await f.rows('select count(*) n from public.work_assignments where survey_project_id=$1',[project]))[0].n),0);
    assert.equal(Number((await f.rows('select count(*) n from public.financial_mutation_requests where request_id=$1',[args[14]]))[0].n),0);
  });
  await f.fund(project,600);
  await f.as('ngo');
  const args=f.offerArgs(project);
  let assignment;
  await ok('direct shortlist reserves exactly the contract maximum and omitted expiry replays stably',async()=>{
    assignment=await f.call('create_work_assignment',args);
    assert.equal(await f.call('create_work_assignment',args),assignment);
    await f.as(null);
    const r=(await f.rows('select * from public.work_contract_reservations where assignment_id=$1',[assignment]))[0];
    assert.equal(Number(r.remaining_amount),300);assert.equal(r.source_envelope_id,null);
    assert.equal(Number((await f.rows('select count(*) n from public.work_contract_reservations where assignment_id=$1',[assignment]))[0].n),1);
  });
  await ok('changed financial intent and a different actor cannot reuse the request',async()=>{
    await f.as('ngo');
    const changed=[...args];changed[12]=2;
    await assert.rejects(()=>f.call('create_work_assignment',changed),/IDEMPOTENCY_PAYLOAD_MISMATCH/);
    await f.as('super');
    await assert.rejects(()=>f.call('create_work_assignment',args),/IDEMPOTENCY_PAYLOAD_MISMATCH/);
    await f.as('outsider');
    await assert.rejects(()=>f.call('create_work_assignment',args),/permission/);
  });
  await ok('acceptance activates the same reservation and replay after source rollover returns the original offer',async()=>{
    await f.as(null);
    const w=(await f.rows('select version from public.work_assignments where id=$1',[assignment]))[0];
    await f.as('worker');
    const response=crypto.randomUUID();
    await f.call('respond_work_assignment',[assignment,'accepted',w.version,response]);
    await f.call('respond_work_assignment',[assignment,'accepted',w.version,response]);
    await f.as(null);
    const r=(await f.rows('select status,remaining_amount from public.work_contract_reservations where assignment_id=$1',[assignment]))[0];
    assert.equal(r.status,'active');assert.equal(Number(r.remaining_amount),300);
    await f.compensate(project,'daily_rate',2);
    await f.as('ngo');
    assert.equal(await f.call('create_work_assignment',args),assignment);
  });
  await ok('contract identity and backwards state transitions remain denied after trigger repair',async()=>{
    await f.as(null);
    await assert.rejects(()=>db.query('update public.work_contract_reservations set base_rate=200 where assignment_id=$1',[assignment]),/identity is immutable/);
    await assert.rejects(()=>db.query("update public.work_contract_reservations set status='offered' where assignment_id=$1",[assignment]),/Invalid financial reservation state transition/);
    await assert.rejects(()=>db.query("update public.project_recruitment_envelopes set worker_capacity=worker_capacity+1 where project_id=$1",[project]),/identity is immutable/);
  });
  await ok('authoritative amendment hold keeps immutable terms and releases on cancellation',async()=>{
    await f.as('ngo');
    const quote=await f.call('preview_work_amendment',[assignment,110,3,f.dates.start]);
    const amendment=await f.call('offer_work_amendment',[assignment,110,f.dates.start,'Future amendment test',3,null,crypto.randomUUID(),quote.reservation_version]);
    await f.as(null);
    const hold=(await f.rows('select id from public.work_amendment_funding_holds where amendment_id=$1',[amendment]))[0].id;
    await assert.rejects(()=>db.query('update public.work_amendment_funding_holds set proposed_rate=120 where id=$1',[hold]),/identity is immutable/);
    await f.as('ngo');await f.call('respond_work_amendment',[amendment,'cancelled',crypto.randomUUID()]);
  });
  // Separate projects avoid operational scheduling conflicts and isolate envelope accounting.
  for(const kind of ['application','invitation']) {
    const p=await f.project();await f.compensate(p);await f.fund(p,300);
    await f.as(null);
    const opportunity=(await f.rows("select id from public.work_opportunities where survey_project_id=$1 and marketplace_current",[p]))[0].id;
    const worker=kind==='application'?'second':'third';
    let source;
    if(kind==='application') {
      await f.as(worker);source=await f.call('apply_work_opportunity',[opportunity,'Available full time','Please review my application',true]);
      await f.as('ngo');await f.call('review_work_application',[source,'selected','Selected for a formal offer',1]);
    } else {
      await f.as('ngo');source=await f.call('send_work_invitation',[opportunity,f.ids[worker]]);
      await f.as(worker);await f.call('respond_work_invitation',[source,'accepted',1]);
    }
    let offered;
    await ok(`${kind} offer transfers exact envelope protection without moving ledger money`,async()=>{
      await f.as(null);
      const before=Number((await f.rows('select count(*) n from public.finance_journals'))[0].n);
      await f.as('ngo');offered=await f.call('create_work_assignment',f.offerArgs(p,worker,kind,source));
      await f.as(null);
      const r=(await f.rows('select * from public.work_contract_reservations where assignment_id=$1',[offered]))[0];
      assert.ok(r.source_envelope_id);assert.equal(Number(r.remaining_amount),300);
      const e=(await f.rows('select * from public.project_recruitment_envelopes where id=$1',[r.source_envelope_id]))[0];
      assert.equal(Number(e.remaining_amount)+Number(r.remaining_amount),300);assert.equal(Number(e.allocated_amount),300);
      assert.equal(Number((await f.rows('select count(*) n from public.finance_journals'))[0].n),before);
    });
    await ok(`${kind} declined/withdrawn offer releases only its reservation and is retry-safe`,async()=>{
      const w=(await f.rows('select version from public.work_assignments where id=$1',[offered]))[0];
      const request=crypto.randomUUID();
      if(kind==='application') {
        await f.as(worker);await f.call('respond_work_assignment',[offered,'declined',w.version,request]);
        await f.call('respond_work_assignment',[offered,'declined',w.version,request]);
      } else {
        await f.as('ngo');await f.call('cancel_work_assignment',[offered,'Withdraw unaccepted offer',w.version,request]);
        await f.call('cancel_work_assignment',[offered,'Withdraw unaccepted offer',w.version,request]);
      }
      await f.as(null);
      const r=(await f.rows('select * from public.work_contract_reservations where assignment_id=$1',[offered]))[0];
      assert.equal(r.status,'released');assert.equal(Number(r.remaining_amount),0);assert.equal(Number(r.released_amount),300);
      assert.equal(Number((await f.rows("select count(*) n from public.financial_reservation_events where contract_reservation_id=$1 and event_kind='contract_released'",[r.id]))[0].n),1);
    });
  }
  await ok('expiry releases once; replay survives elapsed expiry; active cancellation retains protection',async()=>{
    const p=await f.project();await f.compensate(p);await f.fund(p,600);
    await f.as('ngo');
    const expiry=new Date(Date.now()+1500).toISOString();
    const expiring=f.offerArgs(p,'third','shortlist',null,crypto.randomUUID(),expiry);
    const id=await f.call('create_work_assignment',expiring);
    const expiryRequest=crypto.randomUUID();
    await assert.rejects(()=>f.call('expire_work_assignment_offer',[id,expiryRequest]),/not expired/);
    await new Promise(resolve=>setTimeout(resolve,Math.max(0,new Date(expiry).getTime()-Date.now()+80)));
    assert.equal(await f.call('create_work_assignment',expiring),id);
    await f.call('expire_work_assignment_offer',[id,expiryRequest]);
    await f.call('expire_work_assignment_offer',[id,expiryRequest]);
    await f.as(null);
    const expired=(await f.rows('select status,remaining_amount from public.work_contract_reservations where assignment_id=$1',[id]))[0];
    assert.equal(expired.status,'released');assert.equal(Number(expired.remaining_amount),0);
    const version=(await f.rows('select version from public.work_assignments where id=$1',[assignment]))[0].version;
    await f.as('ngo');await f.call('cancel_work_assignment',[assignment,'Stop future work pending assessment',version,crypto.randomUUID()]);
    await f.as(null);
    const cancelled=(await f.rows('select status,remaining_amount from public.work_contract_reservations where assignment_id=$1',[assignment]))[0];
    assert.equal(cancelled.status,'terminal_protected');assert.equal(Number(cancelled.remaining_amount),300);
  });
  await ok('volunteer call still accepts the cached signature with no paid expiry fields',async()=>{
    const p=await f.project();await f.as('ngo');
    const legacyArgs=f.offerArgs(p,'second').slice(0,12);
    const result=await f.call('create_work_assignment',legacyArgs);
    assert.ok(result);
  });
  console.log(`\n${passed} C-r2 paid offer behavior scenarios passed.`);
} finally {await db.close();}
