// Dedicated disposable PostgreSQL container only. Never connects to the application DB.
import assert from 'node:assert/strict';
import {spawnSync,spawn} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {schemaBootstrapSql} from './schema-test-db.mjs';
import {paidFixture} from './fixtures/paid-offer2431cr2.mjs';
const container=`fieldlance-e-race-${process.pid}-${Date.now()}`;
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
const rpcSql=(name,args)=>`select public.${name}(${args.map(literal).join(',')});`;
const asyncSql=text=>new Promise(resolve=>{const p=spawn('docker',psql);let out='',err='';p.stdout.on('data',d=>out+=d);p.stderr.on('data',d=>err+=d);p.on('error',e=>resolve({code:-1,err:e.message,out}));p.on('close',code=>resolve({code,err,out}));p.stdin.end(text);});
async function race(project,first,second,expectedError,failFast=false){
 const auth=context();
 // First transaction owns the shared financial scope before the contender starts.
 const firstProcess=spawn('docker',psql);let firstOut='',firstErr='';
 const firstRun=new Promise(resolve=>{firstProcess.stdout.on('data',d=>firstOut+=d);firstProcess.stderr.on('data',d=>firstErr+=d);firstProcess.on('error',e=>resolve({code:-1,err:e.message}));firstProcess.on('close',code=>resolve({code,err:firstErr,out:firstOut}));});
 firstProcess.stdin.write(`begin;set application_name='fieldlance_e_first';set statement_timeout='15s';set request.jwt.claim.sub=${literal(actor)};select app_private.lock_project_financial_scope(${literal(project)},'PKR');\n`);
 let secondRun;let one,two;
 try {
  let locked=false;
  for(let i=0;i<100;i++) {if(sql("select count(*) from pg_locks l join pg_stat_activity a on a.pid=l.pid where a.application_name='fieldlance_e_first' and l.locktype='advisory' and l.granted;")!=='0'){locked=true;break;}await new Promise(r=>setTimeout(r,10));}
  assert.ok(locked,'first transaction acquired shared scope');
  secondRun=asyncSql(`begin;set application_name='fieldlance_e_second';set statement_timeout='15s';${auth}${second}commit;`);
  if (!failFast) {
  let waiting=false;
  for(let i=0;i<100;i++) {if(sql("select count(*) from pg_locks l join pg_stat_activity a on a.pid=l.pid where a.application_name='fieldlance_e_second' and l.locktype='advisory' and not l.granted;")!=='0'){waiting=true;break;}await new Promise(r=>setTimeout(r,10));}
  assert.ok(waiting,'contender actually waits on shared financial scope');
  } else { const early=await secondRun; assert.notEqual(early.code,0); assert.match(early.err,expectedError); }
  firstProcess.stdin.end(`set role authenticated;${first}commit;`);
  [one,two]=await Promise.all([firstRun,secondRun]);
 } catch(error) {firstProcess.stdin.end('rollback;');await firstRun;if(secondRun)await secondRun;throw error;}
 assert.equal(one.code,0,one.err);if(expectedError){assert.notEqual(two.code,0,'competing unsafe mutation must fail');assert.match(two.err,expectedError);}else assert.equal(two.code,0,two.err);
 await f.as(null);const balance=(await f.rows('select app_private.project_authoritative_free_reserve($1,\'PKR\') free',[project]))[0].free;assert.ok(Number(balance)>=0);
 await f.as('ngo');
}
let f;
try {
 // Probe TCP so the entrypoint’s temporary socket-only server does not count as ready.
 docker(['run','--detach','--rm','--name',container,'--env','POSTGRES_HOST_AUTH_METHOD=trust','postgres:17']);created=true;
 let ready=false;for(let i=0;i<60;i++){const probe=spawnSync('docker',['exec',container,'pg_isready','-h','127.0.0.1','-U','postgres'],{encoding:'utf8'});if(probe.status===0){ready=true;break;}await new Promise(r=>setTimeout(r,250));}assert.ok(ready,'PostgreSQL container readiness');
 sql(schemaBootstrapSql);
 sql(readdirSync('supabase/migrations').filter(n=>n.endsWith('.sql')).sort()
    .map(file=>readFileSync('supabase/migrations/'+file,'utf8')).join('\n'));
 f=await paidFixture(db);f.dates.start=(await f.rows('select current_date::text d'))[0].d;
 const project=await f.project();await f.compensate(project,'daily_rate',1);await f.fund(project,500);await f.as('ngo');const args=f.offerArgs(project);args[12]=1;
 const w=await f.call('create_work_assignment',args);await f.as('worker');await f.call('respond_work_assignment',[w,'accepted',1,crypto.randomUUID()]);
 async function unit(offset){await f.as(null);return (await f.rows("insert into public.work_payable_units(assignment_id,source_kind,work_date,rate,currency,terms_snapshot,note,created_by) select id,'day',current_date+$2::integer,rate,currency,app_private.payable_effective_terms(w,current_date+$2::integer),'Concurrency attendance fixture',user_id from public.work_assignments w where id=$1 returning id",[w,offset]))[0].id;}
 const u=await unit(0),other=await unit(1);await f.as('ngo');
 const act=(id,action,amount=null,reverses=null,version=1)=>rpcSql('act_work_payable',[id,action,amount,'Independent session review',action==='pay'?crypto.randomUUID():null,action==='pay'?f.dates.start:null,reverses,version,crypto.randomUUID(),null]);
 await race(project,act(u,'approve'),act(other,'approve'),/PAYABLE_CAP_EXCEEDED/);
 console.log('PASS independent approvals serialize at the final authorization slot');
 const v=(await f.rows('select version from public.work_payable_units where id=$1',[u]))[0].version;
 await race(project,act(u,'pay',100,null,v),rpcSql('release_project_funding',[project,'PKR',300,crypto.randomUUID(),'Release only authoritative free reserve']),null);
 console.log('PASS payment and free release both succeed without consuming protection twice');
 // Rejected unused evidence remains auditable but no longer blocks terminal review.
 await f.call('act_work_payable',[other,'reject',null,'No additional authorized work',null,null,null,1,crypto.randomUUID(),null]);
 let version=(await f.rows('select version from public.work_assignments where id=$1',[w]))[0].version;
 await f.call('complete_work_assignment',[w,{professionalism:5,communication:5,field_discipline:5,data_quality:5,task_completion:5},'Completed concurrency fixture',version]);
 await f.as('worker');let state=await f.call('work_contract_settlement_status',[w]);await f.call('acknowledge_contract_evidence',[w,state.version,'All evidence submitted for terminal review',crypto.randomUUID()]);await f.as('ngo');
 const settle=()=>rpcSql('settle_work_contract',[w,state.version,'Independent terminal settlement review',crypto.randomUUID()]);
 await race(project,settle(),settle(),/UNRESOLVED_CONTRACT_OBLIGATIONS/);
 console.log('PASS competing settlement requests release residual at most once');
 // Hold the financial scope while a source-like row update already owns its row.
 // It must fail fast, never deadlock; retry must persist and reopen settlement.
 const evidence=`update public.work_payable_units set status='pending',version=version+1 where id=${literal(other)};`;
 const authOwner='reset role;';
 await race(project,'select 1;',authOwner+evidence,/FINANCIAL_SCOPE_BUSY|FINANCIAL_MUTATION_BUSY|CONCURRENT|retry/i,true);
 await f.as(null);sql(evidence);await f.as('ngo');state=await f.call('work_contract_settlement_status',[w]);assert.equal(state.needs_review,true);assert.equal(state.reservation_status,'terminal_protected');
 console.log('PASS source evidence collision fails fast and retry reopens settled protection');
 {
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

 const late=await unit(dates.later), early=await unit(dates.earlier);
 await f.as('ngo');
 await race(project,act(late.id,'approve'),act(early.id,'approve'),null);
 await f.as(null);
 const [result]=await f.rows("select realized_amount,remaining_amount,authorized_amount from public.work_contract_reservations where assignment_id=$1",[assignment]);
 assert.equal(Number(result.realized_amount),225);
 assert.equal(Number(result.remaining_amount)+225,Number(result.authorized_amount));
 const [links]=await f.rows("select count(distinct journal_id)::int n from public.finance_payable_event_links where assignment_id=$1",[assignment]);
 assert.equal(links.n,2);
 console.log('PASS overlapping late-first approvals realize two separate journals exactly once');
 }
}finally{if(created)docker(['rm','--force',container]);}
