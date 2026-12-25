// Diagnostic only: investigate the known historical 00630 ordering defect in a disposable PostgreSQL container. Never produces release acceptance evidence.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const fromRoot=name=>import(pathToFileURL(resolve(process.cwd(),'scripts',name)).href);
const {guardedMigrationSql,historyHash,historyJson,migrationSnapshot,snapshotPlan,inventoryQuery,inventorySearchPathSql}=await fromRoot('hosted-release-guards2431h.mjs');
const {reconciliationSql,reconciliationGuard}=await fromRoot('release-reconciliation-j1.mjs');
const {repairPendingPublicationMigration}=await fromRoot('prepare-paid-upgrade2431cr2.mjs');
const {cloneBaselines}=await fromRoot('release-clone-target2431hr1.mjs');
assert.equal(process.argv.length,2,'Run without arguments from the R1-C candidate root');
await run('20261013000600');
async function run(baseline){
const root=process.cwd();
const {schemaBootstrapSql}=await import(pathToFileURL(resolve(root,'scripts/schema-test-db.mjs')).href);
const {paidFixture}=await import(pathToFileURL(resolve(root,'scripts/fixtures/paid-offer2431cr2.mjs')).href);
const container=`fieldlance-j1-00630-diagnostic-${process.pid}-${Date.now()}`;
const docker=(args,input)=>{const p=spawnSync('docker',args,{input,encoding:'utf8',maxBuffer:64*1024*1024});if(p.error||p.status!==0)throw Error(p.error?.message||p.stderr||p.stdout);return p.stdout.trim();};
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
 docker(['run','--detach','--rm','--pull','never','--network','none','--name',container,'--label','fieldlance.audit=j1-00630-diagnostic','--env','POSTGRES_HOST_AUTH_METHOD=trust','postgres:17']);created=true;
 let ready=false;
 for(let i=0;i<120;i++){const probe=spawnSync('docker',['exec',container,'pg_isready','-h','127.0.0.1','-U','postgres']);if(probe.status===0){ready=true;break}await new Promise(r=>setTimeout(r,250));}
 assert.ok(ready,'PostgreSQL readiness');
 console.log('Disposable PostgreSQL',container,sql('show server_version;'));
 sql(schemaBootstrapSql);
 sql('create schema supabase_migrations; create table supabase_migrations.schema_migrations(version text primary key,name text,statements text[]);');
 const migrations=migrationSnapshot();assert.equal(migrations.length,108);
 const history=()=>JSON.parse(sql("select jsonb_build_object('rows',"+historyJson+",'sha256',"+historyHash+");"));
 const applyThrough=last=>{const prior=history();const next=migrations.slice(prior.rows.length).filter(m=>m.version<=last);for(const m of next)sql('begin;'+m.sql+"\ninsert into supabase_migrations.schema_migrations values("+[literal(m.version),literal(m.name.slice(15,-4)),'array['+literal(m.sql)+']'].join(',')+");commit;");};
 applyThrough('20261013000600');
 const f=await paidFixture(db);f.dates.start=(await f.rows('select current_date::text d'))[0].d;
 // Real legacy paid contract and accrual; the dated unit is a synthetic evidence fixture.
 const project=await f.project();await f.as('ngo');
 const compensation=await f.call('project_compensation_status',[project]);
 await f.call('set_project_compensation_defaults',[project,'paid','daily_rate','PKR',100,'Agreed legacy paid terms','Upgrade fixture',compensation.version]);
 await f.fund(project,900);await f.as('ngo');
 const assignment=await f.call('create_work_assignment',f.offerArgs(project).slice(0,12));
 await f.as('worker');await f.call('respond_work_assignment',[assignment,'accepted',1]);
 await f.as(null);
 const [unit]=await f.rows("insert into public.work_payable_units(assignment_id,source_kind,work_date,rate,currency,terms_snapshot,note,created_by) select id,'day',current_date,rate,currency,app_private.payable_effective_terms(w,current_date),'Synthetic pre-E attendance fixture',user_id from public.work_assignments w where id=$1 returning id",[assignment]);
 await f.as('ngo');await f.call('act_work_payable',[unit.id,'approve',null,'Legacy accrual for upgrade test',null,null,null,1,crypto.randomUUID(),null]);
 await f.as(null);
 assert.equal(sql('select count(*) from public.finance_payable_event_links where assignment_id='+literal(assignment)), '1','Fixture must have a real bridge link');
 const original=history();assert.equal(original.rows.at(-1).version,baseline);assert.equal(original.rows.length,cloneBaselines[baseline]);
 const plan=snapshotPlan(original.rows,migrations);assert.equal(plan.pending.length,108-original.rows.length);
 const before=JSON.parse(sql(reconciliationSql(baseline,false)));assert.ok(before.historical.projects.count>0);
 assert.ok(before.historical.work_payable_events.count>0);assert.ok(before.historical.finance_journals.count>0);
 // Actual pg_dump/pg_restore on two databases inside this isolated container.
 const inventory=()=>JSON.parse(sql('begin read only;'+inventorySearchPathSql+inventoryQuery+'commit;'));
 const beforeInventory=inventory();
 docker(['exec',container,'pg_dump','-U','postgres','-d','postgres','--format=custom','--file=/tmp/j1-baseline.dump']);
 docker(['exec',container,'createdb','-U','postgres','-T','template0','j1_restored']);
 docker(['exec',container,'pg_restore','-U','postgres','-d','j1_restored','--exit-on-error','--single-transaction','/tmp/j1-baseline.dump']);
 const restoredSql=text=>docker(['exec','-i',container,'psql','-U','postgres','-d','j1_restored','-qAt','-v','ON_ERROR_STOP=1'],text);
 assert.deepEqual(JSON.parse(restoredSql('begin read only;'+inventorySearchPathSql+inventoryQuery+'commit;')),beforeInventory,'Restored inventory differs');
 assert.deepEqual(JSON.parse(restoredSql(reconciliationSql(baseline,false))),before,'Restored financial state differs');
 console.log('DIAGNOSTIC: backup restored and compared '+baseline);
 const pending=migrations.slice(original.rows.length);
 const canonical=pending.find(m=>m.version==='20261013000630');
 assert.ok(canonical);
 const digest=text=>createHash('sha256').update(text).digest('hex');
 assert.equal(digest(canonical.sql),'4c99017e75c879d6b417347aef4e3dac49a22918ed8e8e9ca0cbf207e08014db');
 assert.equal(canonical.sha256,digest(canonical.sql));
 const count=Number(sql("select count(*) from public.work_opportunities where work_mode='paid' and compensation_snapshot_version is not null;"));
 assert.ok(count>0,'Fixture must contain pre-00630 paid snapshots');
 console.log('Legacy paid snapshots that violate the initial default-state constraint: '+count);
 const verify=reconciliationGuard(baseline,before);
 // psql exits at the expected mid-stream error without consuming the rest
 // of the large input; spawnSync surfaces that as an EPIPE error instead of
 // the child's exit status/stderr. Feed stdin asynchronously and ignore
 // EPIPE so the assertions below judge the actual psql result.
 const attempt=entries=>new Promise((resolveAttempt,rejectAttempt)=>{
  const child=spawn('docker',psql);
  let stdout='',stderr='';
  child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
  child.stdout.on('data',chunk=>{stdout+=chunk});child.stderr.on('data',chunk=>{stderr+=chunk});
  child.on('error',rejectAttempt);
  child.stdin.on('error',error=>{if(error.code!=='EPIPE')rejectAttempt(error)});
  child.on('close',(status,signal)=>resolveAttempt({status,signal,stdout,stderr,error:undefined}));
  child.stdin.end('begin;\n'+guardedMigrationSql(original.sha256,entries)+'\n'+verify+'\nselect 1/0;\nrollback;');
 });
 const unchanged=()=>{
   assert.deepEqual(history(),original,'Migration history changed');
   assert.deepEqual(inventory(),beforeInventory,'Baseline inventory changed');
   assert.deepEqual(JSON.parse(sql(reconciliationSql(baseline,false))),before,'Financial state changed');
 };
 const rejected=await attempt(pending);
 assert.ifError(rejected.error);assert.equal(rejected.signal,null);assert.notEqual(rejected.status,0);
 unchanged();
 console.log('Canonical attempt stderr: '+rejected.stderr.trim());
 assert.match(rejected.stderr,/work_opportunity_paid_cap_snapshot_valid/);
 console.log('PASS DIAGNOSTIC canonical-00630-blocker-reproduced-and-rollback-verified');
 const repaired=repairPendingPublicationMigration(canonical.sql);
 assert.notEqual(repaired,canonical.sql);
 const variant={...canonical,sql:repaired,sha256:digest(repaired)};
 console.log('Canonical 00630 SHA256: '+canonical.sha256);
 console.log('Noncanonical diagnostic variant SHA256: '+variant.sha256);
 // Only a transaction that MUST fail at the final sentinel is attempted. The existing
 // repair helper supplies the bytes; the guarded executor records those exact bytes
 // inside the uncommitted transaction. No historical migration file is changed.
 const trial=await attempt(pending.map(m=>m.version===canonical.version?variant:m));
 assert.ifError(trial.error);assert.equal(trial.signal,null);assert.notEqual(trial.status,0);
 unchanged();
 console.log('Diagnostic variant stderr: '+trial.stderr.trim());
 if(!/division by zero/.test(trial.stderr)){
   console.error('DIAGNOSTIC BLOCKED: repaired ordering did not reach the injected interruption. Baseline rollback verified; inspect error above.');
   process.exitCode=1;
 }else{
   console.log('PASS DIAGNOSTIC repaired-ordering-full-suffix-and-reconciliation-rollback');
 }
 console.log('DIAGNOSTIC ONLY: canonical 00600 path remains blocked for legacy paid rows. No migration variant approved, committed or certified.');
}finally{if(created)docker(['rm','--force',container])}
}
