// FL-F01 extended acceptance batch 2: disposable PostgreSQL only.
import assert from 'node:assert/strict';
import {spawnSync,spawn} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const mode=process.argv[2];
assert.ok(['survey-priority','effective-date-race','last-slot-race','populated-upgrade','snapshot-mismatch'].includes(mode),'Unknown scenario');
const root=process.cwd();
const {schemaBootstrapSql}=await import(pathToFileURL(resolve(root,'scripts/schema-test-db.mjs')).href);
const {paidFixture}=await import(pathToFileURL(resolve(root,'scripts/fixtures/paid-offer2431cr2.mjs')).href);
const container=`fieldlance-f01-batch2-${process.pid}-${Date.now()}`;
const docker=(args,input)=>{const p=spawnSync('docker',args,{input,encoding:'utf8',maxBuffer:32*1024*1024});if(p.error||p.status!==0)throw Error(p.error?.message||p.stderr||p.stdout);return p.stdout.trim();};
const psql=['exec','-i',container,'psql','-U','postgres','-d','postgres','-qAt','-v','ON_ERROR_STOP=1'];
const sql=text=>docker(psql,text);
const literal=value=>value==null?'NULL':"'"+String(typeof value==='object'?JSON.stringify(value):value).replaceAll("'","''")+"'";
let actor='',role=false,created=false;
const context=()=>`set request.jwt.claim.sub=${literal(actor)};${role?'set role authenticated;':''}`;
const db={
 async exec(text){if(text==='reset role'){role=false;return;}if(text==='set role authenticated'){role=true;return;}sql(context()+text);},
 async query(text,args=[]){
  if(text.startsWith("select set_config('request.jwt.claim.sub'")){actor=args[0];return {rows:[]};}
  const bound=text.replace(/\$(\d+)/g,(_,n)=>literal(args[Number(n)-1]));
  if(/^\s*select\b/i.test(bound))return {rows:JSON.parse(sql(context()+`select coalesce(json_agg(q),'[]'::json) from (${bound}) q;`))};
  if(/\breturning\b/i.test(bound))return {rows:JSON.parse(sql(context()+`with q as (${bound}) select coalesce(json_agg(q),'[]'::json) from q;`))};
  sql(context()+bound);return {rows:[]};
 }
};

try {
 // No published ports, no network, no existing volumes, no application credentials.
 docker(['run','--detach','--rm','--pull','never','--network','none','--name',container,'--label','fieldlance.audit=hr2-f01-batch2','--env','POSTGRES_HOST_AUTH_METHOD=trust','postgres:17']);created=true;
 console.log('Disposable container:',container);
 let ready=false;
 for(let i=0;i<120;i++){
  const probe=spawnSync('docker',['exec',container,'pg_isready','-h','127.0.0.1','-U','postgres'],{encoding:'utf8'});
  if(probe.status===0){ready=true;break;}
  await new Promise(r=>setTimeout(r,250));
 }
 assert.ok(ready,'PostgreSQL container readiness');
 console.log('PostgreSQL:',sql('show server_version;'));
 sql(schemaBootstrapSql);
 const migrations=readdirSync('supabase/migrations').filter(n=>n.endsWith('.sql')).sort();
 assert.equal(migrations.length,103);
 assert.deepEqual(migrations.slice(-2),['20261013000730_attendance_workspace_row_scope.sql','20261013000740_withdrawal_allocation_reversal_guard.sql']);
 // Populated-upgrade rehearses the FL-F01 forward pair by name, not by
 // position: slice(-2) silently changed meaning when 00730/00740 landed,
 // putting the F01 policy (00710) into the "before" state.
 const upgradeFrom='20261013000700_operational_sweep_integration.sql';
 const upgradePair=['20261013000710_dated_payable_limits.sql','20261013000720_serialized_closure_replay.sql'];
 const upgradeIndex=migrations.indexOf(upgradeFrom);
 assert.ok(upgradeIndex>=0&&migrations[upgradeIndex+1]===upgradePair[0]&&migrations[upgradeIndex+2]===upgradePair[1],'FL-F01 upgrade boundary migrations present in order');
 const initial=mode==='populated-upgrade'?migrations.slice(0,upgradeIndex+1):migrations;
 for(const file of initial)sql(readFileSync('supabase/migrations/'+file,'utf8'));
 console.log('Initial migrations applied:',initial.length);
 function verifyHelpers(){
 for(const name of ['payable_prefix_fits_f01(integer[],integer[])','payable_interval_f01(date[],date)','payable_terms_match_f01(public.work_payable_units,public.work_assignments,integer,boolean)','validate_payable_admission_f01(uuid,uuid,numeric)']){
  for(const role of ['anon','authenticated','service_role']) assert.equal(sql(`select has_function_privilege(${literal(role)},${literal('app_private.'+name)},'EXECUTE');`),'f');
 }
 assert.equal(sql("select count(*) from (select a,b,c,x,y,z from generate_series(1,3) a cross join generate_series(1,3) b cross join generate_series(1,3) c cross join generate_series(0,3) x cross join generate_series(0,3) y cross join generate_series(0,3) z) t where app_private.payable_prefix_fits_f01(array[a,b,c],array[x,y,z]) is distinct from ((x=0 or x<=a) and (y=0 or x+y<=b) and (z=0 or x+y+z<=c));"),'0');

 }
 if(mode!=='populated-upgrade')verifyHelpers();

 const f=await paidFixture(db);
 const [dates]=await f.rows("select current_date::text d0,(current_date+1)::text d1,(current_date+2)::text d2,(current_date+3)::text d3,(current_date+4)::text d4");
 f.dates.start=dates.d0;
 const baseCap=1;
 const type=mode==='survey-priority'?'per_verified_survey':'daily_rate';
 const project=await f.project();
 await f.compensate(project,type,baseCap);await f.fund(project,1500);await f.as('ngo');
 const args=f.offerArgs(project);args[5]=type;args[12]=baseCap;
 const assignment=await f.call('create_work_assignment',args);
 await f.as('worker');await f.call('respond_work_assignment',[assignment,'accepted',1,crypto.randomUUID()]);
 async function amend(rate,cap,day){
  await f.as('ngo');
  const q=await f.call('preview_work_amendment',[assignment,rate,cap,day]);
  const id=await f.call('offer_work_amendment',[assignment,rate,day,'Extended audit fixture amendment',cap,null,crypto.randomUUID(),q.reservation_version]);
  await f.as('worker');await f.call('respond_work_amendment',[id,'accepted',crypto.randomUUID()]);
  console.log('Accepted amendment:',JSON.stringify(q));
 }
 if(['effective-date-race','last-slot-race','populated-upgrade'].includes(mode))await amend(125,2,dates.d1);
 // Synthetic payable rows intentionally isolate finance admission from source workflow.
 async function unit(day,bad=false){
  await f.as(null);
  const [u]=await f.rows("insert into public.work_payable_units(assignment_id,source_kind,work_date,rate,currency,terms_snapshot,note,created_by) select id,'day',$2::date,(app_private.payable_effective_terms(w,$2::date)->>'rate')::numeric,currency,case when $3::boolean then app_private.payable_effective_terms(w,$2::date)||jsonb_build_object('max_payable_units',99) else app_private.payable_effective_terms(w,$2::date) end,'Independent audit attendance fixture',user_id from public.work_assignments w where id=$1 returning id,work_date,rate,terms_snapshot",[assignment,day,bad]);
  return u;
 }
 async function approve(u){
  await f.as('ngo');
  const [{version}]=await f.rows('select version from public.work_payable_units where id=$1',[u.id]);
  return f.call('act_work_payable',[u.id,'approve',null,'Audit approval of attendance',null,null,null,version,crypto.randomUUID(),null]);
 }
 async function snapshot(){
  await f.as(null);
  const [r]=await f.rows('select id,authorized_amount,remaining_amount,realized_amount,released_amount,status,version from public.work_contract_reservations where assignment_id=$1',[assignment]);
  assert.ok(r);
  assert.equal(Math.round(Number(r.authorized_amount)*10000),Math.round((Number(r.remaining_amount)+Number(r.realized_amount)+Number(r.released_amount))*10000),'Reservation conservation');
  const units=await f.rows('select id,work_date,rate,status,version,terms_snapshot from public.work_payable_units where assignment_id=$1 order by work_date,id',[assignment]);
  const admitted=await f.rows('select a.unit_id,a.cap from public.work_payable_authorizations a where a.contract_reservation_id=$1 order by a.unit_id',[r.id]);
  const [counts]=await f.rows('select (select count(*)::int from public.finance_journals where project_id=$1) journals,(select count(*)::int from public.work_payable_events where assignment_id=$2) payable_events,(select count(*)::int from public.finance_payable_event_links where assignment_id=$2) bridge_links',[project,assignment]);
  const [free]=await f.rows("select app_private.project_authoritative_free_reserve($1,'PKR') free",[project]);
  assert.ok(Number(free.free)>=0,'Free reserve nonnegative');
  return {reservation:r,units,admitted,counts,free:free.free};
 }
 async function refused(u,pattern){
  const before=await snapshot();await assert.rejects(()=>approve(u),pattern);
  assert.deepEqual(await snapshot(),before,'Rejected approval changed evidence or finances');
 }
 async function expectState(amount,count){
  const state=await snapshot();assert.equal(Number(state.reservation.realized_amount),amount);
  assert.equal(state.admitted.length,count);assert.equal(state.counts.payable_events,count);
  assert.equal(state.counts.bridge_links,count);assert.equal(Number(state.reservation.released_amount),0);
  assert.equal(state.units.filter(x=>x.status==='approved').length,count);
  console.log('Verified state:',JSON.stringify(state));return state;
 }
 // Two independent psql connections; prove the contender actually waits.
 const rpc=(name,args)=>`select public.${name}(${args.map(literal).join(',')});`;
 const approvalSql=u=>rpc('act_work_payable',[u.id,'approve',null,'Independent concurrent audit approval',null,null,null,1,crypto.randomUUID(),null]);
 function session(){
  const p=spawn('docker',psql);let out='',err='';
  const done=new Promise(resolve=>{p.stdout.on('data',d=>out+=d);p.stderr.on('data',d=>err+=d);p.on('error',e=>resolve({code:-1,err:e.message,out}));p.on('close',code=>resolve({code,err,out}));});
  return {p,done};
 }
 async function awaitLock(name,granted){
  for(let i=0;i<120;i++){
   if(sql(`select count(*) from pg_locks l join pg_stat_activity a on a.pid=l.pid where a.application_name=${literal(name)} and l.locktype='advisory' and l.granted=${granted};`)!=='0')return;
   await new Promise(r=>setTimeout(r,25));
  }
  throw Error('Expected advisory lock state not observed: '+name);
 }
 async function race(first,second,expectedError){
  const a=session();let b;const auth=`set request.jwt.claim.sub=${literal(f.ids.ngo)};`;
  try{
   a.p.stdin.write(`begin;set application_name='f01_batch2_first';set statement_timeout='30s';${auth}select app_private.lock_project_financial_scope(${literal(project)},'PKR');\n`);
   await awaitLock('f01_batch2_first',true);
   b=session();b.p.stdin.end(`begin;set application_name='f01_batch2_second';set statement_timeout='30s';${auth}set role authenticated;${approvalSql(second)}commit;`);
   await awaitLock('f01_batch2_second',false);
   console.log('Observed independent contender waiting on advisory lock');
   a.p.stdin.end(`set role authenticated;${approvalSql(first)}commit;`);
   const [one,two]=await Promise.all([a.done,b.done]);
   assert.equal(one.code,0,one.err);
   if(expectedError){assert.notEqual(two.code,0,'Competing admission must fail');assert.match(two.err,expectedError);}
   else assert.equal(two.code,0,two.err);
  }finally{
   if(!a.p.stdin.writableEnded)a.p.stdin.end('rollback;');
   if(b&&!b.p.stdin.writableEnded)b.p.stdin.end('rollback;');
   await a.done;if(b)await b.done;
  }
 }
 async function survey(name,day){
  await f.as('worker');
  const consent={agreed:true,method:'verbal',representative:'',relationship:''};
  const id=await f.call('save_survey_response',[null,project,null,null,'Synthetic adult '+name,'1990-01-01','Synthetic household '+name,{q:'Synthetic answer '+name},consent,true,0,crypto.randomUUID()]);
  // A disposable-only fixture clock adjustment before review, not a supported application path.
  // Both response submission and verification still go through real public RPCs.
  if(day!==dates.d0){
   await f.as(null);actor=f.ids.worker;
   await db.query("update public.survey_responses set created_at=$2::date+interval '12 hours',version=version+1 where id=$1",[id,day]);
   await f.as(null);
  }
  await f.as('ngo');const [r]=await f.rows('select version from public.survey_responses where id=$1',[id]);
  await f.call('review_survey_response',[id,'approved','Independent survey verification',r.version]);
  await f.as(null);const [u]=await f.rows('select id,work_date,source_kind,status,eligible from public.work_payable_units where response_id=$1',[id]);
  assert.ok(u,'Verified survey produced a payable');assert.equal(u.source_kind,'survey');assert.equal(u.work_date,day);assert.equal(u.status,'pending');assert.equal(u.eligible,true);
  await f.as('ngo');assert.equal(await f.call('reconcile_survey_payable',[id]),u.id,'Source reconciliation must reuse identity');
  return u;
 }
 if(mode==='survey-priority'){
  const early=await survey('Earlier',dates.d0),late=await survey('Later',dates.d1);
  await refused(late,/PAYABLE_CAP_PRIORITY/);await expectState(0,0);
  await approve(early);await expectState(100,1);await refused(late,/PAYABLE_CAP_EXCEEDED/);
 }else if(mode==='effective-date-race'){
  const early=await unit(dates.d0),late=await unit(dates.d1);
  await race(late,early);const state=await expectState(225,2);assert.equal(Number(state.reservation.remaining_amount),25);
 }else if(mode==='last-slot-race'){
  const early=await unit(dates.d0),late=await unit(dates.d1),other=await unit(dates.d2);
  await approve(early);await race(late,other,/PAYABLE_CAP_EXCEEDED/);const state=await expectState(225,2);
  assert.equal(state.units.find(x=>x.id===other.id).status,'pending');assert.equal(Number(state.reservation.remaining_amount),25);
 }else if(mode==='populated-upgrade'){
  const early=await unit(dates.d0),late=await unit(dates.d1);await approve(late);await expectState(125,1);
  await refused(early,/PAYABLE_CAP_EXCEEDED/);
  const before=await snapshot();
  for(const file of upgradePair)sql(readFileSync('supabase/migrations/'+file,'utf8'));
  verifyHelpers();assert.deepEqual(await snapshot(),before,'Forward migration changed populated financial state');
  console.log('Populated 99-to-101 migration preserved historical state');
  for(const file of migrations.slice(upgradeIndex+3))sql(readFileSync('supabase/migrations/'+file,'utf8'));
  assert.deepEqual(await snapshot(),before,'Forward migration to head changed populated financial state');
  console.log('Populated upgrade to head ('+migrations.length+' migrations) preserved historical state');
  await approve(early);const state=await expectState(225,2);assert.equal(Number(state.reservation.remaining_amount),25);
  assert.ok(state.admitted.some(x=>x.unit_id===late.id&&Number(x.cap)===2),'Prior authorization preserved');
 }else if(mode==='snapshot-mismatch'){
  const bad=await unit(dates.d0,true);await refused(bad,/PAYABLE_CAP_REVIEW_REQUIRED/);await expectState(0,0);
 }
 console.log('PASS BATCH2 '+mode);
}finally{if(created)docker(['rm','--force',container]);}
