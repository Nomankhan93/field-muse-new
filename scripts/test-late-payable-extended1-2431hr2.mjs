// FL-F01 extended acceptance batch 1: disposable PostgreSQL only.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const mode=process.argv[2];
assert.ok(['multi-amendment','reduction','reduction-increase','attendance-priority','unverified-attendance'].includes(mode),'Unknown scenario');
const root=process.cwd();
const {schemaBootstrapSql}=await import(pathToFileURL(resolve(root,'scripts/schema-test-db.mjs')).href);
const {paidFixture}=await import(pathToFileURL(resolve(root,'scripts/fixtures/paid-offer2431cr2.mjs')).href);
const container=`fieldlance-f01-extended-${process.pid}-${Date.now()}`;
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
 docker(['run','--detach','--rm','--pull','never','--network','none','--name',container,'--label','fieldlance.audit=hr2-f01-extended','--env','POSTGRES_HOST_AUTH_METHOD=trust','postgres:17']);created=true;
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
 for(const file of migrations)sql(readFileSync('supabase/migrations/'+file,'utf8'));
 console.log('Candidate migrations applied:',migrations.length);
 for(const name of ['payable_prefix_fits_f01(integer[],integer[])','payable_interval_f01(date[],date)','payable_terms_match_f01(public.work_payable_units,public.work_assignments,integer,boolean)','validate_payable_admission_f01(uuid,uuid,numeric)']){
  for(const role of ['anon','authenticated','service_role']) assert.equal(sql(`select has_function_privilege(${literal(role)},${literal('app_private.'+name)},'EXECUTE');`),'f');
 }
 assert.equal(sql("select count(*) from (select a,b,c,x,y,z from generate_series(1,3) a cross join generate_series(1,3) b cross join generate_series(1,3) c cross join generate_series(0,3) x cross join generate_series(0,3) y cross join generate_series(0,3) z) t where app_private.payable_prefix_fits_f01(array[a,b,c],array[x,y,z]) is distinct from ((x=0 or x<=a) and (y=0 or x+y<=b) and (z=0 or x+y+z<=c));"),'0');

 const f=await paidFixture(db);
 const [dates]=await f.rows("select current_date::text d0,(current_date+1)::text d1,(current_date+2)::text d2,(current_date+3)::text d3,(current_date+4)::text d4");
 f.dates.start=dates.d0;
 const baseCap=['reduction','reduction-increase'].includes(mode)?3:1;
 const project=await f.project();
 await f.compensate(project,'daily_rate',baseCap);await f.fund(project,1500);await f.as('ngo');
 const args=f.offerArgs(project);args[12]=baseCap;
 const assignment=await f.call('create_work_assignment',args);
 await f.as('worker');await f.call('respond_work_assignment',[assignment,'accepted',1,crypto.randomUUID()]);
 async function amend(rate,cap,day){
  await f.as('ngo');
  const q=await f.call('preview_work_amendment',[assignment,rate,cap,day]);
  const id=await f.call('offer_work_amendment',[assignment,rate,day,'Extended audit fixture amendment',cap,null,crypto.randomUUID(),q.reservation_version]);
  await f.as('worker');await f.call('respond_work_amendment',[id,'accepted',crypto.randomUUID()]);
  console.log('Accepted amendment:',JSON.stringify(q));
 }
 if(mode==='multi-amendment'){await amend(125,2,dates.d1);await amend(150,3,dates.d2);}
 if(['reduction','reduction-increase'].includes(mode))await amend(125,1,dates.d3);
 if(mode==='reduction-increase')await amend(150,4,dates.d4);
 // Synthetic payable rows intentionally isolate finance admission from source workflow.
 async function unit(day){
  await f.as(null);
  const [u]=await f.rows("insert into public.work_payable_units(assignment_id,source_kind,work_date,rate,currency,terms_snapshot,note,created_by) select id,'day',$2::date,(app_private.payable_effective_terms(w,$2::date)->>'rate')::numeric,currency,app_private.payable_effective_terms(w,$2::date),'Independent audit attendance fixture',user_id from public.work_assignments w where id=$1 returning id,work_date,rate,terms_snapshot",[assignment,day]);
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
 async function attendance(review){
  await f.as(null);await db.query("update public.project_attendance_policies set timezone='UTC' where project_id=$1",[project]);
  await f.as('worker');const [{t:captured}]=await f.rows('select now()::text t');
  const started=await f.call('start_assignment_work_session',[assignment,captured,24.86,67.00,20,'granted','',crypto.randomUUID()]);
  const submitted=await f.call('checkout_assignment_work_session',[started.id,captured,24.86,67.00,20,'granted','','Completed fieldwork evidence',crypto.randomUUID(),started.version]);
  if(review){await f.as('ngo');await f.call('review_attendance_session',[started.id,'approve','Attendance independently verified',submitted.version]);}
  await f.as(null);const [row]=await f.rows('select status,work_date,payable_unit_id,reviewed_by from public.assignment_work_sessions where id=$1',[started.id]);
  assert.equal(row.work_date,dates.d0);
  if(review){assert.equal(row.status,'approved');assert.ok(row.payable_unit_id);assert.equal(row.reviewed_by,f.ids.ngo);}
  else {assert.notEqual(row.status,'approved');assert.equal(row.payable_unit_id,null);}
  return {id:row.payable_unit_id};
 }
 if(mode==='multi-amendment'){
  const a=await unit(dates.d0),b=await unit(dates.d1),c=await unit(dates.d2),extra=await unit(dates.d3);
  await approve(c);await approve(b);await approve(a);await expectState(375,3);
  await refused(extra,/PAYABLE_CAP_EXCEEDED/);
 }else if(mode==='reduction'||mode==='reduction-increase'){
  const a=await unit(dates.d0),b=await unit(dates.d1),c=await unit(dates.d2),reduced=await unit(dates.d3);
  await approve(c);await approve(b);await approve(a);await expectState(300,3);
  await refused(reduced,/PAYABLE_CAP_EXCEEDED/);
  if(mode==='reduction-increase'){const restored=await unit(dates.d4);await approve(restored);await expectState(450,4);}
 }else if(mode==='attendance-priority'){
  const early=await attendance(true);const late=await unit(dates.d1);
  await refused(late,/PAYABLE_CAP_PRIORITY/);await expectState(0,0);
  await approve(early);await expectState(100,1);await refused(late,/PAYABLE_CAP_EXCEEDED/);
 }else if(mode==='unverified-attendance'){
  await attendance(false);const late=await unit(dates.d1);
  await approve(late);await expectState(100,1);
 }
 console.log('PASS EXTENDED '+mode);
}finally{if(created)docker(['rm','--force',container]);}
