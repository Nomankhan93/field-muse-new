// R1-C-D2: canonical baseline-first synthetic rehearsal. No project file or migration is modified.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const fromProject = name => import(pathToFileURL(resolve(process.cwd(), 'scripts', name)).href);
const {guardedMigrationSql,historyHash,historyJson,migrationSnapshot,snapshotPlan,inventoryQuery,inventorySearchPathSql}=await fromProject('hosted-release-guards2431h.mjs');
const {reconciliationSql,reconciliationGuard,reconcileUpgrade}=await fromProject('release-reconciliation-j1.mjs');
const {cloneBaselines}=await fromProject('release-clone-target2431hr1.mjs');
const requested=process.argv[2];
if(requested) assert.ok(Object.hasOwn(cloneBaselines,'20261013000'+requested),'Expected 600, 650 or 700');
const baselines=Object.keys(cloneBaselines).filter(v=>!requested||v.endsWith(requested));
const failures=[];
for(const baseline of baselines){try{await run(baseline);}catch(error){failures.push(baseline);console.error('FAIL D2 BASELINE '+baseline, error);}}
console.log(`D2 BASELINE SUMMARY ${baselines.length-failures.length}/${baselines.length} passed; failures=${failures.join(',')||'none'}`);
if(failures.length)process.exitCode=1;
async function run(baseline){
const root=process.cwd();
const {schemaBootstrapSql}=await import(pathToFileURL(resolve(root,'scripts/schema-test-db.mjs')).href);
const {paidFixture}=await import(pathToFileURL(resolve(root,'scripts/fixtures/paid-offer2431cr2.mjs')).href);
const container=`fieldlance-j1-d2-${process.pid}-${Date.now()}`;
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
 docker(['run','--detach','--rm','--pull','never','--network','none','--name',container,'--label','fieldlance.audit=j1-r1-c-d2','--env','POSTGRES_HOST_AUTH_METHOD=trust','postgres:17']);created=true;
 let ready=false;
 for(let i=0;i<120;i++){const probe=spawnSync('docker',['exec',container,'pg_isready','-h','127.0.0.1','-U','postgres']);if(probe.status===0){ready=true;break}await new Promise(r=>setTimeout(r,250));}
 assert.ok(ready,'PostgreSQL readiness');
 console.log('Disposable PostgreSQL',container,sql('show server_version;'));
 sql(schemaBootstrapSql);
 sql('create schema supabase_migrations; create table supabase_migrations.schema_migrations(version text primary key,name text,statements text[]);');
 const migrations=migrationSnapshot();assert.equal(migrations.length,103);
 const history=()=>JSON.parse(sql("select jsonb_build_object('rows',"+historyJson+",'sha256',"+historyHash+");"));
 const applyThrough=last=>{const prior=history();const next=migrations.slice(prior.rows.length).filter(m=>m.version<=last);for(const m of next)sql('begin;'+m.sql+"\ninsert into supabase_migrations.schema_migrations values("+[literal(m.version),literal(m.name.slice(15,-4)),'array['+literal(m.sql)+']'].join(',')+");commit;");};
 // Apply only exact canonical migration bytes BEFORE introducing data.
 applyThrough(baseline);
 const f=await paidFixture(db);f.dates.start=(await f.rows('select current_date::text d'))[0].d;
 const project=await f.project();
 let assignment=null,unit=null;
 if(baseline==='20261013000700'){
   // Existing 00700 paid workflow, with a synthetic dated unit and real approval RPC.
   await f.compensate(project,'daily_rate',3);await f.fund(project,900);await f.as('ngo');
   assignment=await f.call('create_work_assignment',f.offerArgs(project));
   await f.as('worker');await f.call('respond_work_assignment',[assignment,'accepted',1,crypto.randomUUID()]);
   await f.as(null);
   [unit]=await f.rows("insert into public.work_payable_units(assignment_id,source_kind,work_date,rate,currency,terms_snapshot,note,created_by) select id,'day',current_date,rate,currency,app_private.payable_effective_terms(w,current_date),'Synthetic D2 attendance fixture',user_id from public.work_assignments w where id=$1 returning id",[assignment]);
   await f.as('ngo');await f.call('act_work_payable',[unit.id,'approve',null,'D2 existing accrual for upgrade test',null,null,null,1,crypto.randomUUID(),null]);
   await f.as(null);
   assert.equal(sql('select count(*) from public.finance_payable_event_links where assignment_id='+literal(assignment)), '1');
   console.log('D2 FIXTURE 00700: paid contract and real accrual; synthetic dated evidence');
 }else{
   // A compatible 00600 and a hosted-like 00650 fixture: volunteer project and real funding journals.
   // No claim of coverage for paid pre-E exposure or the known incompatible 00600 population.
   await f.fund(project,900);await f.as(null);
   assert.equal(sql("select work_mode from public.survey_projects where id="+literal(project)), 'volunteer');
   assert.equal(sql("select count(*) from public.work_opportunities where work_mode='paid' and compensation_snapshot_version is not null"),'0');
   console.log('D2 FIXTURE '+baseline+': volunteer project and funding journals; no legacy paid snapshot');
 }
 const original=history();assert.equal(original.rows.at(-1).version,baseline);assert.equal(original.rows.length,cloneBaselines[baseline]);
 const plan=snapshotPlan(original.rows,migrations);assert.equal(plan.pending.length,103-original.rows.length);
 const before=JSON.parse(sql(reconciliationSql(baseline,false)));assert.ok(before.historical.projects.count>0);
 assert.ok(before.historical.finance_journals.count>0);
 assert.equal(before.historical.work_payable_events.count>0,baseline==='20261013000700');
 // Actual pg_dump/pg_restore on two databases inside this isolated container.
 const inventory=()=>JSON.parse(sql('begin read only;'+inventorySearchPathSql+inventoryQuery+'commit;'));
 const beforeInventory=inventory();
 docker(['exec',container,'pg_dump','-U','postgres','-d','postgres','--format=custom','--file=/tmp/j1-baseline.dump']);
 docker(['exec',container,'createdb','-U','postgres','-T','template0','j1_restored']);
 docker(['exec',container,'pg_restore','-U','postgres','-d','j1_restored','--exit-on-error','--single-transaction','/tmp/j1-baseline.dump']);
 const restoredSql=text=>docker(['exec','-i',container,'psql','-U','postgres','-d','j1_restored','-qAt','-v','ON_ERROR_STOP=1'],text);
 assert.deepEqual(JSON.parse(restoredSql('begin read only;'+inventorySearchPathSql+inventoryQuery+'commit;')),beforeInventory,'Restored inventory differs');
 assert.deepEqual(JSON.parse(restoredSql(reconciliationSql(baseline,false))),before,'Restored financial state differs');
 console.log('PASS D2 BACKUP RESTORE '+baseline);
 const suffix=guardedMigrationSql(original.sha256,migrations.slice(original.rows.length));
 const verify=reconciliationGuard(baseline,before);
 const rollback=spawnSync('docker',psql,{input:'begin;\n'+suffix+'\n'+verify+'\nselect 1/0;\ncommit;',encoding:'utf8',maxBuffer:64*1024*1024});
 assert.equal(rollback.signal,null);assert.notEqual(rollback.status,0);assert.match(rollback.stderr,/division by zero/,'Upgrade failed before the injected interruption');
 assert.deepEqual(history(),original,'Migration history survived rollback');assert.deepEqual(inventory(),beforeInventory,'Rollback changed the baseline inventory');
 assert.deepEqual(JSON.parse(sql(reconciliationSql(baseline,false))),before,'Rollback changed financial state');
 console.log('PASS D2 ROLLBACK '+baseline);
 sql('begin;\n'+suffix+'\n'+verify+'\ncommit;');
 const after=JSON.parse(sql(reconciliationSql(baseline,true,before)));reconcileUpgrade(baseline,before,after);
 const finalHistory=history();
 assert.deepEqual(finalHistory.rows.map(r=>r.version),migrations.map(m=>m.version));
 assert.deepEqual(finalHistory.rows.slice(0,original.rows.length),original.rows,'Prior recorded history changed');
 if(baseline==='20261013000700'){
  const r=JSON.parse(sql("select to_jsonb(r) from public.work_contract_reservations r where assignment_id="+literal(assignment)));
  assert.equal(Number(r.realized_amount),100);assert.equal(Number(r.remaining_amount),200);assert.equal(Number(r.authorized_amount),300);
  assert.equal(sql('select count(*) from public.work_payable_authorizations where unit_id='+literal(unit.id)),'1');
 }
 assert.equal(sql('select count(*) from app_private.project_closure_reopen_receipts'),'0');
 console.log('PASS D2 UPGRADE '+baseline+' -> 20261013000740 ('+plan.pending.length+' migrations)');
}finally{if(created)docker(['rm','--force',container])}
}
