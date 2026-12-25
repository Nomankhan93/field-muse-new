// FIN-01 generic-reversal-bypass regression (migration 00750).
// Production-path fixtures adapted from the investigation harness
// (test-phase2182 shape): funded project, approved payable, manual
// withdrawal settled by a second finance admin. The allocation
// reversal_request_id is read back as table owner to simulate a leaked UUID;
// knowledge of it must NOT authorize a generic reversal.
import assert from 'node:assert/strict';
import {schemaDb} from './schema-test-db.mjs';

let passed=0;
const ok=async(name,fn)=>{await fn();passed+=1;console.log(`PASS ${name}`);};
const db=await schemaDb();
await db.exec("update app_private.wallet_capabilities set sandbox_enabled=true where singleton");
await db.exec(`create or replace function extensions.gen_salt(kind text,cost integer) returns text language sql volatile as $$ select '$mock$'||substr(md5(random()::text||clock_timestamp()::text),1,16) $$;
create or replace function extensions.crypt(secret text,salt text) returns text language sql immutable as $$ select '$mock$'||split_part(salt,'$',3)||'$'||md5(secret||split_part(salt,'$',3)) $$;`);
const ids=Object.fromEntries(['super','admin2','ngo','worker','outsider'].map((n,i)=>[n,`b1820000-0000-4000-8000-${String(i+1).padStart(12,'0')}`]));
const rows=async(q,p=[])=>(await db.query(q,p)).rows;
const one=async(q,p=[])=>(await rows(q,p))[0];
async function as(name){await db.exec('RESET ROLE');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[name?ids[name]:'']);await db.exec(`SET ROLE ${name?'authenticated':'anon'}`)}
async function root(){await db.exec('RESET ROLE');await db.query("select set_config('request.jwt.claim.sub','',false)");}
async function call(name,args=[]){return (await rows(`select public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) result`,args))[0].result}

for(const [name,id] of Object.entries(ids))await db.query('insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3::jsonb)',[id,`${name}@example.test`,JSON.stringify({full_name:name})]);
await db.query("update public.accounts set platform_role='super_admin' where id=$1",[ids.super]);
await db.query("update public.accounts set platform_role='admin' where id=$1",[ids.admin2]);
await as('super');
const org=await call('save_organization',[null,{name:'Fin01 NGO',status:'active'}]);
await call('set_membership',[org,ids.ngo,'ngo_admin','active']);
const province=await call('save_geography',[null,null,'province','Fin01 Province','F1P','Fixture',true]);
const division=await call('save_geography',[null,province,'division','Fin01 Division','F1D','Fixture',true]);
const district=await call('save_geography',[null,division,'district','Fin01 District','F1X','Fixture',true]);
const taluka=await call('save_geography',[null,district,'taluka','Fin01 Taluka','F1T','Fixture',true]);
await root();
await db.query("update public.volunteer_profiles set status='verified',geography_id=$1,details=jsonb_build_object('full_name','worker','skills','Survey','languages','Urdu','availability','Full-time'),version=version+1 where user_id=$2",[taluka,ids.worker]);
await as('super');
const template=await call('publish_survey_template',['Fin01 Template',[{id:'q',label:'Question',type:'text',required:true}]]);
const dates=(await rows("select ((now() at time zone 'UTC')::date-1)::text start,((now() at time zone 'UTC')::date+30)::text finish,current_date::text today"))[0];
const project=await call('create_survey_project',[org,'Fin01 Paid Project',template,district,20,dates.start,dates.finish,'Validate reversal','v1','Explain and obtain consent.']);
await as('ngo');
let recruitment=await call('project_recruitment_status',[project]);
await call('set_project_recruitment_plan',[project,20,1,'open','Configure recruitment',recruitment.version]);
let compensation=await call('project_compensation_status',[project]);
await call('set_project_compensation_defaults',[project,'paid','daily_rate','PKR',10000,'PKR 10000 daily rate','Enable paid work',compensation.version,1]);
await as('super');
const source=await call('create_finance_funding_source',[org,'grant','Fin01 Grant','EWALLET-F1-1','PKR','Verified funding']);
await call('record_organization_funding',[source,100000,crypto.randomUUID(),'Record funding']);
await as('ngo');
await call('reserve_project_funding',[project,'PKR',50000,crypto.randomUUID(),'Reserve earnings']);
await as('worker');
const marketplace=await call('available_work_opportunities',[0,org,null,'paid','',null,null]);
const opp=marketplace.rows.find(r=>r.survey_project_id===project&&r.marketplace_origin==='project_auto');
const application=await call('apply_work_opportunity',[opp.id,'Available','Fin01 application',true]);
await as('ngo');
const appRow=(await rows('select version from public.work_applications where id=$1',[application]))[0];
await call('review_work_application',[application,'selected','Selected',appRow.version]);
const assignment=await call('create_work_assignment',[project,ids.worker,'application',application,'volunteer','none','USD',null,10,dates.start,dates.finish,'Perform field work.',1,null,crypto.randomUUID()]);
await as('worker');
const offered=(await rows('select version from public.work_assignments where id=$1',[assignment]))[0];
await call('respond_work_assignment',[assignment,'accepted',offered.version,crypto.randomUUID()]);
const times=(await rows("select now()::text start,(now()+interval '1 second')::text finish"))[0];
const started=await call('start_assignment_work_session',[assignment,times.start,24.8607,67.0011,20,'granted','',crypto.randomUUID()]);
const submitted=await call('checkout_assignment_work_session',[started.id,times.finish,24.8610,67.0020,25,'granted','','Completed field work.',crypto.randomUUID(),started.version]);
await as('ngo');
const approvedAtt=await call('review_attendance_session',[started.id,'approve','Verified attendance.',submitted.version]);
const unit=approvedAtt.payable_unit_id;
const unitRow=(await rows('select version from public.work_payable_units where id=$1',[unit]))[0];
await call('act_work_payable',[unit,'approve',null,'Approve entitlement',null,null,null,unitRow.version,crypto.randomUUID(),null]);
await as('worker');
const wallet=await call('save_my_e_wallet',['jazzcash','worker','03001234567']);
await as('super');
await call('simulate_mock_e_wallet_verification',[wallet,'verified',crypto.randomUUID()]);
await call('simulate_mock_e_wallet_activation',[wallet,crypto.randomUUID()]);
await root();await db.exec('update app_private.wallet_capabilities set sandbox_enabled=false');
await as('worker');
await call('configure_withdrawal_pin_secure',[null,'654321']);
await as('super');
await call('configure_e_wallet_payout_policy',[100,5000,100000,150,true]);

let seq=0;
async function settled(amount=100){
  seq+=1;
  await as('worker');
  const w=await call('request_e_wallet_withdrawal',[wallet,amount,'654321',crypto.randomUUID()]);
  await as('super');
  let row=(await call('admin_e_wallet_operations_queue',[null,null,500])).rows.find(r=>r.id===w);
  await call('approve_manual_e_wallet_withdrawal',[w,row.version,'Approve manual payout',crypto.randomUUID()]);
  row=(await call('admin_e_wallet_operations_queue',[null,null,500])).rows.find(r=>r.id===w);
  await call('start_manual_e_wallet_withdrawal',[w,row.version,crypto.randomUUID()]);
  await as('admin2');
  await call('settle_manual_e_wallet_withdrawal',[w,'JC-F1-'+seq,dates.today,'Manual payout confirmed',crypto.randomUUID()]);
  await root();
  const alloc=await one('select id,unit_id,assignment_id,amount,payment_event_id,reversal_request_id,reversal_event_id from public.e_wallet_withdrawal_allocations where withdrawal_id=$1',[w]);
  const u=await one('select version from public.work_payable_units where id=$1',[alloc.unit_id]);
  return {withdrawal:w,alloc:alloc.id,unit:alloc.unit_id,assignment:alloc.assignment_id,amount:alloc.amount,payment:alloc.payment_event_id,reversalRequest:alloc.reversal_request_id,unitVersion:u.version};
}
async function state(f){await root();return one(`select
 (select status from public.e_wallet_withdrawals where id=$1) w_status,
 (select reversal_event_id from public.e_wallet_withdrawal_allocations where id=$2) alloc_reversal_event,
 (select version from public.work_payable_units where id=$3) unit_version,
 (select coalesce(sum(case when kind in ('accrual','adjustment') then amount when kind='payment' then -amount when kind='payment_reversal' then amount else 0 end),0)::text from public.work_payable_events where unit_id=$3) balance,
 (select count(*)::int from public.work_payable_events where reverses=$4) reversal_events`,[f.withdrawal,f.alloc,f.unit,f.payment]);}
const freshVersion=async()=>{await root();return (await one('select version from public.work_payable_units where id=$1',[unit])).version;};
const generic=async(f,req,over={})=>{const version=over.version??await freshVersion();await as(over.actor??'ngo');return call('act_work_payable',[over.unit??f.unit,'reverse_payment',over.amount??null,over.note??'generic reversal attempt',null,null,over.reverses??f.payment,version,req,null]);};
const ALLOCATED=/Withdrawal-allocated payment cannot be reversed directly/;

await ok('S1 generic reversal with random request UUID refused',async()=>{
  const f=await settled();const before=await state(f);
  await assert.rejects(generic(f,crypto.randomUUID()),ALLOCATED);
  assert.deepEqual(await state(f),before);
});
await ok('S2 generic reversal with actual reversal_request_id as NGO admin refused',async()=>{
  const f=await settled();const before=await state(f);
  await assert.rejects(generic(f,f.reversalRequest),ALLOCATED);
  const after=await state(f);
  assert.deepEqual(after,before);
  assert.equal(after.w_status,'succeeded');assert.equal(after.alloc_reversal_event,null);assert.equal(after.reversal_events,0);
});
await ok('S2b generic with actual request as finance admin only refused',async()=>{
  const f=await settled();
  await assert.rejects(generic(f,f.reversalRequest,{actor:'super'}),/Payable access required/);
});
await ok('S6 amount mismatch and cross-allocation generic attempts refused',async()=>{
  const a=await settled();const b=await settled();const beforeA=await state(a);const beforeB=await state(b);
  await assert.rejects(generic(b,b.reversalRequest,{amount:1}),ALLOCATED);
  await assert.rejects(generic(b,a.reversalRequest),ALLOCATED);
  await assert.rejects(generic(b,b.reversalRequest),ALLOCATED);
  assert.deepEqual(await state(a),beforeA);assert.deepEqual(await state(b),beforeB);
});
await ok('S3/S4 dedicated reversal works; S8 retry idempotent, duplicate refused',async()=>{
  const f=await settled();const before=await state(f);const req=crypto.randomUUID();
  await as('super');
  const res=await call('reverse_manual_e_wallet_withdrawal',[f.withdrawal,'JC-REV-F1-'+seq,'Provider reversed',req]);
  assert.equal(res.status,'reversed');assert.equal(res.idempotent,false);
  const after=await state(f);
  assert.equal(after.w_status,'reversed');assert.ok(after.alloc_reversal_event);
  assert.equal(after.reversal_events,1);
  assert.equal(Number(after.balance),Number(before.balance)+100);
  assert.equal(after.unit_version,before.unit_version+1);
  await as('super');
  const retry=await call('reverse_manual_e_wallet_withdrawal',[f.withdrawal,'JC-REV-F1-'+seq,'Provider reversed',req]);
  assert.equal(retry.idempotent,true);
  await as('super');
  await assert.rejects(call('reverse_manual_e_wallet_withdrawal',[f.withdrawal,'JC-REV2-F1-'+seq,'Second reversal',crypto.randomUUID()]),/Only a succeeded manual withdrawal can be reversed/);
  assert.deepEqual(await state(f),after);
});
await ok('S5 worker/outsider/NGO-admin unauthorized on both paths',async()=>{
  const f=await settled();const before=await state(f);
  await assert.rejects(generic(f,f.reversalRequest,{actor:'worker'}),ALLOCATED);
  await assert.rejects(generic(f,f.reversalRequest,{actor:'outsider'}),/Payable access required/);
  await as('ngo');
  await assert.rejects(call('reverse_manual_e_wallet_withdrawal',[f.withdrawal,'EXT-M-1','manager attempt',crypto.randomUUID()]),/POEM finance administration required/);
  await as('worker');
  await assert.rejects(call('reverse_manual_e_wallet_withdrawal',[f.withdrawal,'EXT-W-1','worker attempt',crypto.randomUUID()]),/POEM finance administration required/);
  assert.deepEqual(await state(f),before);
});
await ok('dedicated heals already-reversed-externally allocation, no double restore',async()=>{
  const f=await settled();
  // Simulate a pre-00750 bypass row: reversal inserted as table owner
  // (operator allowance) with the NGO admin as actor/claim, withdrawal
  // left succeeded. Post-00750 the NGO admin cannot create this row.
  await root();await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids.ngo]);
  const ext=await one(`insert into public.work_payable_events(unit_id,assignment_id,kind,amount,note,reverses,actor_id,request_id)
    values($1,$2,'payment_reversal',100,'external reversal',$3,$4,$5) returning id`,[f.unit,f.assignment,f.payment,ids.ngo,f.reversalRequest]);
  const mid=await state(f);
  assert.equal(mid.w_status,'succeeded');assert.equal(mid.alloc_reversal_event,null);assert.equal(mid.reversal_events,1);
  await as('super');
  const res=await call('reverse_manual_e_wallet_withdrawal',[f.withdrawal,'JC-HEAL-F1-'+seq,'Provider reversed, adopting existing reversal',crypto.randomUUID()]);
  assert.equal(res.status,'reversed');
  const after=await state(f);
  assert.equal(after.w_status,'reversed');
  assert.equal(after.alloc_reversal_event,ext.id);
  assert.equal(after.reversal_events,1);
  assert.equal(after.balance,mid.balance);
  assert.equal(after.unit_version,mid.unit_version);
});
await ok('trigger: finance admin without marker, wrong amount, wrong marker all refused; internal service_role allowed',async()=>{
  const f=await settled();const before=await state(f);
  const insert=(amount,req,actor=ids.super)=>db.query(`insert into public.work_payable_events(unit_id,assignment_id,kind,amount,note,reverses,actor_id,request_id)
    values($1,$2,'payment_reversal',$3,'direct attempt',$4,$5,$6)`,[f.unit,f.assignment,amount,f.payment,actor,req]);
  // Simulate an API caller reaching the insert (grant added only inside a
  // rolled-back transaction; authenticated has no such grant in production).
  const attempt=async({sub,marker=null,amount=100})=>{
    await root();await db.exec('BEGIN');
    await db.exec('grant insert on public.work_payable_events to authenticated');
    await db.exec('create policy fin01_test_insert on public.work_payable_events for insert to authenticated with check(true)');
    await db.query("select set_config('request.jwt.claim.sub',$1,true)",[sub]);
    if(marker)await db.query("select set_config('app.withdrawal_reversal_id',$1,true)",[marker]);
    await db.exec('SET ROLE authenticated');
    try{await insert(amount,f.reversalRequest,sub);return null;}
    catch(e){return e;}
    finally{await db.exec('ROLLBACK');await db.exec('RESET ROLE');}
  };
  // Finance admin identity, full match, but no dedicated-operation marker.
  assert.match((await attempt({sub:ids.super})).message,ALLOCATED);
  // Marker naming a different withdrawal.
  assert.match((await attempt({sub:ids.super,marker:crypto.randomUUID()})).message,ALLOCATED);
  // Correct marker but amount mismatch.
  assert.match((await attempt({sub:ids.super,marker:f.withdrawal,amount:1})).message,ALLOCATED);
  // NGO admin with correct marker and full match: still not finance admin.
  assert.match((await attempt({sub:ids.ngo,marker:f.withdrawal})).message,ALLOCATED);
  // Finance admin + correct marker + full match: the dedicated context.
  assert.equal(await attempt({sub:ids.super,marker:f.withdrawal}),null);
  // Authenticated NGO admin has no direct insert path at all.
  await as('ngo');
  await assert.rejects(insert(100,f.reversalRequest,ids.ngo),/permission denied/);
  // service_role internal path still works (claim set for finance bridge).
  await root();await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids.super]);
  await db.exec('BEGIN');await db.exec('grant insert,select on public.work_payable_events to service_role');await db.exec('SET ROLE service_role');
  const r=await one(`insert into public.work_payable_events(unit_id,assignment_id,kind,amount,note,reverses,actor_id,request_id)
    values($1,$2,'payment_reversal',100,'service repair',$3,$4,$5) returning id`,[f.unit,f.assignment,f.payment,ids.super,f.reversalRequest]);
  assert.ok(r.id);
  await db.exec('ROLLBACK');
  assert.deepEqual(await state(f),before);
});
await ok('mock provider reversal works and heals external reversal',async()=>{
  await root();await db.exec('update app_private.wallet_capabilities set sandbox_enabled=true');
  const mkMock=async()=>{
    const f=await settled();
    await root();
    await db.query("update public.e_wallet_withdrawals set provider_mode='mock' where id=$1",[f.withdrawal]);
    return f;
  };
  const f1=await mkMock();
  await as('super');
  const r1=await call('simulate_mock_e_wallet_provider',[f1.withdrawal,'reversed',crypto.randomUUID()]);
  assert.equal(r1.status,'reversed');
  assert.ok((await state(f1)).alloc_reversal_event);
  const f2=await mkMock();
  await root();await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids.ngo]);
  const ext=await one(`insert into public.work_payable_events(unit_id,assignment_id,kind,amount,note,reverses,actor_id,request_id)
    values($1,$2,'payment_reversal',100,'external reversal',$3,$4,$5) returning id`,[f2.unit,f2.assignment,f2.payment,ids.ngo,f2.reversalRequest]);
  const mid=await state(f2);
  await as('super');
  const r2=await call('simulate_mock_e_wallet_provider',[f2.withdrawal,'reversed',crypto.randomUUID()]);
  assert.equal(r2.status,'reversed');
  const after=await state(f2);
  assert.equal(after.alloc_reversal_event,ext.id);
  assert.equal(after.reversal_events,1);assert.equal(after.balance,mid.balance);
  await root();await db.exec('update app_private.wallet_capabilities set sandbox_enabled=false');
});
await ok('S7 non-withdrawal direct payment reversal still works',async()=>{
  let v=await freshVersion();await as('ngo');
  const pay=await call('act_work_payable',[unit,'pay',100,'direct payment','DIRECT-F1-1',dates.today,null,v,crypto.randomUUID(),null]);
  v=await freshVersion();await as('ngo');
  const ev=await call('act_work_payable',[unit,'reverse_payment',null,'reverse direct payment',null,null,pay,v,crypto.randomUUID(),null]);
  assert.ok(ev);
});
await ok('S8 generic idempotency and duplicate handling unchanged (non-allocated)',async()=>{
  let v0=await freshVersion();await as('ngo');
  const pay=await call('act_work_payable',[unit,'pay',100,'direct payment 2','DIRECT-F1-2',dates.today,null,v0,crypto.randomUUID(),null]);
  const v=await freshVersion();const req=crypto.randomUUID();
  await as('ngo');
  const first=await call('act_work_payable',[unit,'reverse_payment',null,'reverse direct 2',null,null,pay,v,req,null]);
  await as('ngo');
  const retry=await call('act_work_payable',[unit,'reverse_payment',null,'reverse direct 2',null,null,pay,v,req,null]);
  assert.equal(retry,first);
  const vDup=await freshVersion();await as('ngo');
  await assert.rejects(call('act_work_payable',[unit,'reverse_payment',null,'duplicate reversal',null,null,pay,vDup,crypto.randomUUID(),null]),/Unreversed payment required/);
  await as('ngo');
  await assert.rejects(call('act_work_payable',[unit,'reverse_payment',null,'different note text',null,null,pay,v,req,null]),/Request ID reused with different details/);
});

console.log(`\n${passed} FIN-01 (00750) scenarios passed.`);
await db.close();
