// 2.44.0 WP-1/WP-2 safety regressions.
// DB-01: attendance_workspace must not expose co-worker sessions/GPS/pay.
// FIN-01: withdrawal-allocated payment events must not reverse directly.
import assert from 'node:assert/strict';
import {schemaDb} from './schema-test-db.mjs';

let passed=0;
const ok=async(name,fn)=>{await fn();passed+=1;console.log(`PASS ${name}`)};
const db=await schemaDb();
const rows=async(sql,args=[]) => (await db.query(sql,args)).rows;
const one=async(sql,args=[]) => (await rows(sql,args))[0];
const as=async(uid)=>{await db.exec('RESET ROLE');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid]);await db.exec('SET ROLE authenticated');};
const root=async()=>{await db.exec('RESET ROLE');await db.query("select set_config('request.jwt.claim.sub','',false)");};

const manager=crypto.randomUUID(),workerA=crypto.randomUUID(),workerB=crypto.randomUUID();
for(const [id,email] of [[manager,'mgr@x.test'],[workerA,'a@x.test'],[workerB,'b@x.test']])
  await db.query('insert into auth.users(id,email) values($1,$2)',[id,email]);
const org=(await one("insert into public.organizations(name,status) values('Safety Org','active') returning id")).id;
await db.query("insert into public.organization_memberships(organization_id,user_id,role) values($1,$2,'ngo_admin')",[org,manager]);
const geo=(await one("insert into public.geographies(name,kind,code) values('Safety District','district','SAFE-D1') returning id")).id;
const template=(await one("insert into public.survey_templates(name,version,questions,created_by) values('Safety',1,'[]',$1) returning id",[manager])).id;
const project=(await one(`insert into public.survey_projects(organization_id,title,template_id,geography_id,target,start_date,end_date,purpose,consent_version,consent_notice,created_by,status)
  values($1,'Safety Project',$2,$3,10,current_date-10,current_date+10,'safety','v1','notice',$4,'active') returning id`,[org,template,geo,manager])).id;

async function assignment(user,name,rate){
  return (await one(`insert into public.work_assignments(survey_project_id,organization_id,user_id,volunteer_name,organization_name,project_title,source_kind,work_mode,compensation_type,currency,rate,target_surveys,start_date,end_date,status,offered_by,responded_at,collection_geography_id,max_payable_units,max_contract_amount)
    values($1,$2,$3,$4,'Safety Org','Safety Project','shortlist','paid','daily_rate','PKR',$5,10,current_date-10,current_date+10,'active',$6,now(),$7,10,($5::numeric*10)) returning id`,
    [project,org,user,name,rate,manager,geo])).id;
}
async function session(assign,worker,lat,note){
  const s=(await one(`insert into public.assignment_work_sessions(assignment_id,project_id,organization_id,worker_id,work_date,timezone,location_policy_snapshot,max_accuracy_m_snapshot,check_in_captured_at,effective_check_in_at,status,start_request_id)
    values($1,$2,$3,$4,current_date,'UTC','preferred',100,now(),now(),'submitted',$5) returning id`,
    [assign,project,org,worker,crypto.randomUUID()])).id;
  await db.query(`insert into public.assignment_session_locations(session_id,event_type,latitude,longitude,accuracy_m,permission_state,quality,note,captured_at,request_id)
    values($1,'check_in',$2,67.0011,10,'granted','acceptable',$3,now(),$4)`,[s,lat,note,crypto.randomUUID()]);
  return s;
}
const assignA=await assignment(workerA,'Worker A',100);
const assignB=await assignment(workerB,'Worker B',250);
await session(assignA,workerA,24.8607,'A private note');
await session(assignB,workerB,24.9999,'B private note');

const workspace=async()=> (await one('select public.attendance_workspace($1,current_date-30,current_date,null,0) w',[project])).w;

await ok('DB-01 peer worker sees only own sessions, no co-worker GPS/pay/notes',async()=>{
  await as(workerA);
  const w=await workspace();
  assert.equal(w.can_manage,false);
  assert.equal(w.count,1);
  assert.equal(w.rows.length,1);
  assert.equal(w.rows[0].worker_id,workerA);
  const text=JSON.stringify(w);
  assert.ok(!text.includes('24.9999'),'co-worker latitude leaked');
  assert.ok(!text.includes('B private note'),'co-worker note leaked');
  assert.ok(!text.includes('250'),'co-worker pay rate leaked');
  assert.equal(w.summary.submitted,1);
});
await ok('DB-01 manager keeps project-wide attendance view',async()=>{
  await as(manager);
  const w=await workspace();
  assert.equal(w.can_manage,true);
  assert.equal(w.count,2);
  assert.equal(w.rows.length,2);
});
await ok('DB-01 personal workspace (no project) remains own-only',async()=>{
  await as(workerB);
  const w=(await one('select public.attendance_workspace(null,current_date-30,current_date,null,0) w')).w;
  assert.equal(w.rows.length,1);
  assert.equal(w.rows[0].worker_id,workerB);
});
await root();
await db.query("select set_config('request.jwt.claim.sub',$1,false)",[manager]);

// FIN-01: settled withdrawal allocation payment must not reverse directly.
const unit=(await one(`insert into public.work_payable_units(assignment_id,source_kind,work_date,rate,currency,terms_snapshot,note,created_by,status)
  values($1,'day',current_date,100,'PKR','{}','FIN-01 fixture',$2,'approved') returning id`,[assignA,manager])).id;
const payment=(await one(`insert into public.work_payable_events(unit_id,assignment_id,kind,amount,note,reference,occurred_on,actor_id,request_id)
  values($1,$2,'payment',100,'settled payment','REF-1',current_date,$3,$4) returning id`,[unit,assignA,manager,crypto.randomUUID()])).id;
const wallet=(await one(`insert into public.e_wallets(user_id,provider,account_title,account_number,status)
  values($1,'jazzcash','Worker A','923000000001','verified') returning id`,[workerA])).id;
const withdrawal=(await one(`insert into public.e_wallet_withdrawals(user_id,wallet_id,provider,account_title_snapshot,account_masked_snapshot,currency,amount,status,provider_reference,request_id)
  values($1,$2,'jazzcash','Worker A','0300****01','PKR',100,'succeeded','REF-SETTLED-1',$3) returning id`,[workerA,wallet,crypto.randomUUID()])).id;
const reversalRequest=crypto.randomUUID();
await db.query(`insert into public.e_wallet_withdrawal_allocations(withdrawal_id,unit_id,assignment_id,organization_id,project_id,currency,amount,payment_event_id,reversal_request_id)
  values($1,$2,$3,$4,$5,'PKR',100,$6,$7)`,[withdrawal,unit,assignA,org,project,payment,reversalRequest]);

await ok('FIN-01 direct reversal of withdrawal-allocated payment is refused',async()=>{
  await assert.rejects(
    db.query(`insert into public.work_payable_events(unit_id,assignment_id,kind,amount,note,reverses,actor_id,request_id)
      values($1,$2,'payment_reversal',100,'double dip attempt',$3,$4,$5)`,[unit,assignA,payment,manager,crypto.randomUUID()]),
    /Withdrawal-allocated payment cannot be reversed directly/);
});
await ok('FIN-01 reversal_request_id alone is not authority (00750)',async()=>{
  // Authenticated caller with the exact UUID but no finance-admin identity
  // and no dedicated-operation marker: refused by the trigger. (Grant and
  // policy exist only inside this rolled-back transaction; production
  // authenticated has neither. Full RPC-level scenarios: test-fin01-245.)
  await db.exec('BEGIN');
  await db.exec('grant insert on public.work_payable_events to authenticated');
  await db.exec('create policy fin01_244_insert on public.work_payable_events for insert to authenticated with check(true)');
  await db.query("select set_config('request.jwt.claim.sub',$1,true)",[manager]);
  await db.exec('SET ROLE authenticated');
  await assert.rejects(
    db.query(`insert into public.work_payable_events(unit_id,assignment_id,kind,amount,note,reverses,actor_id,request_id)
      values($1,$2,'payment_reversal',100,'uuid only attempt',$3,$4,$5)`,[unit,assignA,payment,manager,reversalRequest]),
    /Withdrawal-allocated payment cannot be reversed directly/);
  await db.exec('ROLLBACK');await db.exec('RESET ROLE');
});
await ok('FIN-01 legitimate dedicated withdrawal reversal remains allowed',async()=>{
  // Dedicated context: finance admin (can_manage_finance) plus the
  // transaction-local marker naming the withdrawal, full allocation match.
  await db.query("update public.accounts set platform_role='admin' where id=$1",[manager]);
  await db.exec('BEGIN');
  await db.exec('grant insert on public.work_payable_events to authenticated');
  await db.exec('create policy fin01_244_insert on public.work_payable_events for insert to authenticated with check(true)');
  await db.query("select set_config('request.jwt.claim.sub',$1,true)",[manager]);
  await db.query("select set_config('app.withdrawal_reversal_id',$1,true)",[withdrawal]);
  await db.exec('SET ROLE authenticated');
  const r=await one(`insert into public.work_payable_events(unit_id,assignment_id,kind,amount,note,reverses,actor_id,request_id)
    values($1,$2,'payment_reversal',100,'withdrawal reversal',$3,$4,$5) returning id`,[unit,assignA,payment,manager,reversalRequest]);
  assert.ok(r.id);
  await db.exec('ROLLBACK');await db.exec('RESET ROLE');
});
await ok('FIN-01 non-allocated payment reversal remains allowed',async()=>{
  const unit2=(await one(`insert into public.work_payable_units(assignment_id,source_kind,work_date,rate,currency,terms_snapshot,note,created_by,status)
    values($1,'day',current_date-1,100,'PKR','{}','plain fixture',$2,'approved') returning id`,[assignA,manager])).id;
  const pay2=(await one(`insert into public.work_payable_events(unit_id,assignment_id,kind,amount,note,reference,occurred_on,actor_id,request_id)
    values($1,$2,'payment',50,'plain payment','REF-2',current_date,$3,$4) returning id`,[unit2,assignA,manager,crypto.randomUUID()])).id;
  await db.exec('BEGIN');
  const r=await one(`insert into public.work_payable_events(unit_id,assignment_id,kind,amount,note,reverses,actor_id,request_id)
    values($1,$2,'payment_reversal',50,'plain reversal',$3,$4,$5) returning id`,[unit2,assignA,pay2,manager,crypto.randomUUID()]);
  assert.ok(r.id);
  await db.exec('ROLLBACK');
});

console.log(`\n${passed} 2.44.0 safety (DB-01/FIN-01) scenarios passed.`);
