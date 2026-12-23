// Dedicated disposable PostgreSQL container only. Never connects to the application DB.
import assert from 'node:assert/strict';
import {spawnSync,spawn} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {schemaBootstrapSql} from './schema-test-db.mjs';
import {paidFixture} from './fixtures/paid-offer2431cr2.mjs';
const container=`fieldlance-d-race-${process.pid}-${Date.now()}`;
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
async function race(project,first,second,expectedError){
 const auth=context();
 // First transaction owns the shared financial scope before the contender starts.
 const firstProcess=spawn('docker',psql);let firstOut='',firstErr='';
 const firstRun=new Promise(resolve=>{firstProcess.stdout.on('data',d=>firstOut+=d);firstProcess.stderr.on('data',d=>firstErr+=d);firstProcess.on('error',e=>resolve({code:-1,err:e.message}));firstProcess.on('close',code=>resolve({code,err:firstErr,out:firstOut}));});
 firstProcess.stdin.write(`begin;set application_name='fieldlance_d_first';set statement_timeout='15s';set request.jwt.claim.sub=${literal(actor)};select app_private.lock_project_financial_scope(${literal(project)},'PKR');\n`);
 let secondRun;let one,two;
 try {
  let locked=false;
  for(let i=0;i<100;i++) {if(sql("select count(*) from pg_locks l join pg_stat_activity a on a.pid=l.pid where a.application_name='fieldlance_d_first' and l.locktype='advisory' and l.granted;")!=='0'){locked=true;break;}await new Promise(r=>setTimeout(r,10));}
  assert.ok(locked,'first transaction acquired shared scope');
  secondRun=asyncSql(`begin;set application_name='fieldlance_d_second';set statement_timeout='15s';${auth}${second}commit;`);
  let waiting=false;
  for(let i=0;i<100;i++) {if(sql("select count(*) from pg_locks l join pg_stat_activity a on a.pid=l.pid where a.application_name='fieldlance_d_second' and l.locktype='advisory' and not l.granted;")!=='0'){waiting=true;break;}await new Promise(r=>setTimeout(r,10));}
  assert.ok(waiting,'contender actually waits on shared financial scope');
  firstProcess.stdin.end(`set role authenticated;${first}commit;`);
  [one,two]=await Promise.all([firstRun,secondRun]);
 } catch(error) {firstProcess.stdin.end('rollback;');await firstRun;if(secondRun)await secondRun;throw error;}
 assert.equal(one.code,0,one.err);assert.notEqual(two.code,0,'competing unfunded mutation must fail');assert.match(two.err,expectedError);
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
 f=await paidFixture(db);
 let count=0;
 for(const order of ['amendment-first','release-first']) {
  const project=await f.project();await f.compensate(project);await f.fund(project,900);await f.as('ngo');
  const worker=order==='amendment-first'?'worker':'second';const w=await f.call('create_work_assignment',f.offerArgs(project,worker));await f.as(worker);await f.call('respond_work_assignment',[w,'accepted',1,crypto.randomUUID()]);await f.as('ngo');
  const q=await f.call('preview_work_amendment',[w,200,3,f.dates.start]);
  const amendment=rpcSql('offer_work_amendment',[w,200,f.dates.start,'Concurrent amendment terms',3,null,crypto.randomUUID(),q.reservation_version]);
  const release=rpcSql('release_project_funding',[project,'PKR',300,crypto.randomUUID(),'Concurrent free release']);
  await race(project,order==='amendment-first'?amendment:release,order==='amendment-first'?release:amendment,/INSUFFICIENT_FREE_RESERVE|INSUFFICIENT_FUNDING/);console.log('PASS '+order+' serializes without oversubscription');count++;
 }
 const project=await f.project();await f.compensate(project);await f.fund(project,600);await f.as('ngo');
 const offer=rpcSql('create_work_assignment',f.offerArgs(project,'third'));
 const release=rpcSql('release_project_funding',[project,'PKR',300,crypto.randomUUID(),'Offer release race']);
 await race(project,offer,release,/INSUFFICIENT_FREE_RESERVE/);console.log('PASS offer versus release serializes');count++;
 // Same assignment, two independent amendment requests: one pending hold only.
 const w=(await f.rows('select id from public.work_assignments where survey_project_id=$1',[project]))[0].id;
 await f.as('third');await f.call('respond_work_assignment',[w,'accepted',1,crypto.randomUUID()]);await f.fund(project,600);await f.as('ngo');
 const q=await f.call('preview_work_amendment',[w,200,3,f.dates.start]);
 const amend=()=>rpcSql('offer_work_amendment',[w,200,f.dates.start,'Competing pending amendments',3,null,crypto.randomUUID(),q.reservation_version]);
 await race(project,amend(),amend(),/AMENDMENT_PENDING/);await f.as(null);assert.equal((await f.rows("select count(*)::int n from public.work_contract_amendments where assignment_id=$1 and status='offered'",[w]))[0].n,1);console.log('PASS two amendment offers create only one pending hold');count++;
 console.log(`${count} independent PostgreSQL session races passed`);
}finally{if(created)docker(['rm','--force',container]);}
