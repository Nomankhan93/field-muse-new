import assert from 'node:assert/strict';
import {schemaDb} from './schema-test-db.mjs';
import {paidFixture} from './fixtures/paid-offer2431cr2.mjs';
const db=await schemaDb();let passed=0;const test=async(n,fn)=>{await fn();console.log('PASS '+n);passed++;};
try{
  const f=await paidFixture(db);
  const project=await f.project();
  await f.as('super');await f.call('set_membership',[f.org,f.ids.worker,'member','active']);
  await f.as('ngo');await f.call('assign_project_staff',[project,f.ids.worker,'project_manager',[],f.dates.start,f.dates.finish]);
  await f.as(null);await f.rows("update public.project_staff_assignments set starts_at=current_date where project_id=$1 and user_id=$2 returning id",[project,f.ids.worker]);
  await test('project managers can see operational closure without finance disclosure',async()=>{
    await f.as('worker');const state=await f.call('project_closure_status',[project]);
    assert.equal(state.financial_details_available,false);assert.equal(state.financial,null);assert.equal(state.can_operational_close,true);assert.equal(state.can_financial_finalize,false);
    assert.ok(state.blockers.some(x=>x.category==='finance_permission_required_for_financial_details'));
  });
  let firstVersion;
  await test('closure transitions require a fresh explicit version',async()=>{
    await f.as('ngo');let state=await f.call('project_closure_status',[project]);firstVersion=state.closure_version;
    await assert.rejects(()=>f.call('advance_project_closure',[project,'collection_closed','Close field collection',0]),/STALE_CLOSURE_VERSION/);
    state=await f.call('advance_project_closure',[project,'collection_closed','Close field collection',firstVersion]);
    await assert.rejects(()=>f.call('advance_project_closure',[project,'operational_completed','Complete operations',firstVersion]),/STALE_CLOSURE_VERSION/);
    assert.ok(state.closure_version>firstVersion);
  });
  await test('unpaid project can traverse operational, reconciled and final gates with locked rechecks',async()=>{
    await f.as('ngo');let state=await f.call('project_closure_status',[project]);
    state=await f.call('advance_project_closure',[project,'operational_completed','No active field obligations',state.closure_version]);
    state=await f.call('advance_project_closure',[project,'financially_reconciled','All currency reconciliation reviewed',state.closure_version]);
    state=await f.call('advance_project_closure',[project,'fully_closed','Final closure after all checks',state.closure_version]);
    assert.equal(state.state,'fully_closed');assert.equal(state.fully_closed_ready,true);
  });
  await test('fully closed project rejects obligation mutation until audited reopening',async()=>{
    await f.as(null);await assert.rejects(()=>f.call('reopen_project_closure',[project,999,'Wrong role/version',crypto.randomUUID()]));
    await assert.rejects(()=>f.rows("select app_private.invalidate_project_closure($1,'financial','Late evidence arrived',false)",[project]),/PROJECT_FULLY_CLOSED/);
    await f.as('ngo');let state=await f.call('project_closure_status',[project]);const request=crypto.randomUUID();
    state=await f.call('reopen_project_closure',[project,state.closure_version,'Late offline evidence requires reviewed correction',request]);
    assert.equal(state.state,'collection_closed');assert.equal((await f.rows('select count(*)::int n from public.project_closure_events where request_id=$1',[request]))[0].n,1);
    const replay=await f.call('reopen_project_closure',[project,state.closure_version-1,'Late offline evidence requires reviewed correction',request]);assert.equal(replay.state,'collection_closed');
  });
  const paid=await f.project();await f.compensate(paid);await f.fund(paid,500);
  await f.as('super');const usd=await f.call('create_finance_funding_source',[f.org,'grant','USD closure fixture',crypto.randomUUID(),'USD','Verified USD funding']);await f.call('record_organization_funding',[usd,75,crypto.randomUUID(),'Fund USD closure fixture']);
  await f.as('ngo');await f.call('reserve_project_funding',[paid,'USD',75,crypto.randomUUID(),'Reserve USD independently']);
  await test('closure currency universe includes finance-only currency and never nets it into PKR',async()=>{
    const state=await f.call('project_closure_status',[paid]);const currencies=state.financial.currencies.map(x=>x.currency).sort();
    assert.ok(currencies.includes('PKR'));assert.ok(currencies.includes('USD'));
    const blockers=state.blockers.filter(x=>x.category==='residual_free_reserve');assert.ok(blockers.some(x=>x.currency==='PKR'));assert.ok(blockers.some(x=>x.currency==='USD'));
  });
  console.log(`\n${passed} FieldLance 2.43.1-F database scenarios passed.`);
}finally{await db.close()}
