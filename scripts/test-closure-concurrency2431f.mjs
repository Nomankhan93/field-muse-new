// Dedicated disposable PostgreSQL container only. Never connects to the application DB.
import assert from 'node:assert/strict';
import {spawnSync,spawn} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {schemaBootstrapSql} from './schema-test-db.mjs';
import {paidFixture} from './fixtures/paid-offer2431cr2.mjs';

const container=`fieldlance-f-race-${process.pid}-${Date.now()}`;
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
const asyncSql=text=>new Promise(resolve=>{const p=spawn('docker',psql);let out='',err='';p.stdout.on('data',d=>out+=d);p.stderr.on('data',d=>err+=d);p.on('error',e=>resolve({code:-1,err:e.message,out}));p.on('close',code=>resolve({code,err,out}));p.stdin.end(text);});
const waitFor=async(predicate,label)=>{for(let i=0;i<150;i++){if(predicate())return;await new Promise(r=>setTimeout(r,10));}assert.fail(label);};

let f;
try{
  // Probe TCP so the entrypoint’s temporary socket-only server does not count as ready.
  docker(['run','--detach','--rm','--pull','never','--network','none','--name',container,'--env','POSTGRES_HOST_AUTH_METHOD=trust','postgres:17']);created=true;
  let ready=false;for(let i=0;i<60;i++){const probe=spawnSync('docker',['exec',container,'pg_isready','-h','127.0.0.1','-U','postgres'],{encoding:'utf8'});if(probe.status===0){ready=true;break;}await new Promise(r=>setTimeout(r,250));}assert.ok(ready,'PostgreSQL container readiness');
  sql(schemaBootstrapSql);
  for(const file of readdirSync('supabase/migrations').filter(n=>n.endsWith('.sql')).sort())sql(readFileSync('supabase/migrations/'+file,'utf8'));
  f=await paidFixture(db);
  const project=await f.project();await f.as('ngo');

  // Race 1: a financial scope begins from the version the UI saw. Closure must wait for the
  // project-global lock, then reject its stale version instead of finalizing through the change.
  const before=await f.call('project_closure_status',[project]);
  const first=spawn('docker',psql);let firstOut='',firstErr='';
  const firstRun=new Promise(resolve=>{first.stdout.on('data',d=>firstOut+=d);first.stderr.on('data',d=>firstErr+=d);first.on('close',code=>resolve({code,out:firstOut,err:firstErr}));});
  first.stdin.write(`begin;set application_name='fieldlance_f_finance';set statement_timeout='15s';select app_private.lock_project_financial_scope(${literal(project)},'PKR');\n`);
  await waitFor(()=>sql("select count(*) from pg_locks l join pg_stat_activity a on a.pid=l.pid where a.application_name='fieldlance_f_finance' and l.locktype='advisory' and l.granted;")!=='0','financial transaction did not acquire closure/financial advisory locks');
  const closureRun=asyncSql(`begin;set application_name='fieldlance_f_close';set statement_timeout='15s';${context()}select public.advance_project_closure(${literal(project)},'collection_closed','Concurrent closure attempt',${before.closure_version});commit;`);
  await waitFor(()=>sql("select count(*) from pg_locks l join pg_stat_activity a on a.pid=l.pid where a.application_name='fieldlance_f_close' and l.locktype='advisory' and not l.granted;")!=='0','closure contender did not wait on project-global lock');
  first.stdin.end('commit;');
  const [one,two]=await Promise.all([firstRun,closureRun]);assert.equal(one.code,0,one.err);assert.notEqual(two.code,0);assert.match(two.err,/STALE_CLOSURE_VERSION/);
  console.log('PASS financial mutation and project closure serialize; stale closure cannot commit');

  // Race 2: reversed input arrays still lock currencies in canonical order, so the second session
  // waits instead of deadlocking.
  const a=spawn('docker',psql);let aErr='';const aRun=new Promise(resolve=>{a.stderr.on('data',d=>aErr+=d);a.on('close',code=>resolve({code,err:aErr}));});
  a.stdin.write(`begin;set application_name='fieldlance_f_multi_a';set statement_timeout='15s';select app_private.lock_project_financial_scopes(${literal(project)},array['USD','PKR']);\n`);
  await waitFor(()=>sql("select count(*) from pg_locks l join pg_stat_activity a on a.pid=l.pid where a.application_name='fieldlance_f_multi_a' and l.locktype='advisory' and l.granted;")!=='0','first multi-currency transaction did not lock');
  const bRun=asyncSql(`begin;set application_name='fieldlance_f_multi_b';set statement_timeout='15s';select app_private.lock_project_financial_scopes(${literal(project)},array['PKR','USD']);commit;`);
  await waitFor(()=>sql("select count(*) from pg_locks l join pg_stat_activity a on a.pid=l.pid where a.application_name='fieldlance_f_multi_b' and l.locktype='advisory' and not l.granted;")!=='0','second multi-currency transaction did not wait');
  a.stdin.end('commit;');const [ar,br]=await Promise.all([aRun,bRun]);assert.equal(ar.code,0,ar.err);assert.equal(br.code,0,br.err);
  console.log('PASS reversed multi-currency requests serialize in deterministic lock order');

  // Force a historical final state as a fixture. Any new authoritative finance scope must fail
  // closed until the explicit audited correction RPC reopens it.
  await f.as(null);
  await f.rows("update public.survey_projects set status='closed' where id=$1 returning id",[project]);
  await f.rows("update public.survey_projects set project_closure_state='fully_closed',collection_closed_at=coalesce(collection_closed_at,now()),operational_completed_at=coalesce(operational_completed_at,now()),financially_reconciled_at=coalesce(financially_reconciled_at,now()),fully_closed_at=now(),closure_version=closure_version+1 where id=$1 returning closure_version",[project]);
  await assert.rejects(()=>f.rows("select app_private.lock_project_financial_scope($1,'PKR')",[project]),/PROJECT_FULLY_CLOSED/);
  console.log('PASS fully closed project rejects new finance mutation before audited reopening');

  // Race 3: two distinct correction requests with the same observed version cannot both reopen.
  await f.as('ngo');const closed=await f.call('project_closure_status',[project]);const auth=context();
  const req1=crypto.randomUUID(),req2=crypto.randomUUID();
  const reopen1=asyncSql(`begin;set statement_timeout='15s';${auth}select public.reopen_project_closure(${literal(project)},${closed.closure_version},'Late evidence correction race',${literal(req1)});commit;`);
  const reopen2=asyncSql(`begin;set statement_timeout='15s';${auth}select public.reopen_project_closure(${literal(project)},${closed.closure_version},'Late evidence correction race',${literal(req2)});commit;`);
  const results=await Promise.all([reopen1,reopen2]);assert.equal(results.filter(x=>x.code===0).length,1);const loser=results.find(x=>x.code!==0);assert.ok(loser);assert.match(loser.err,/STALE_CLOSURE_VERSION/);
  await f.as('ngo');assert.equal((await f.call('project_closure_status',[project])).state,'collection_closed');
  console.log('PASS competing correction/reopen requests create one winner and one stale loser');


  const replayProject=await f.project();
  await f.as(null);
  await f.rows("update public.survey_projects set status='closed' where id=$1 returning id",[replayProject]);
  await f.rows("update public.survey_projects set project_closure_state='fully_closed',operational_completed_at=now(),financially_reconciled_at=now(),fully_closed_at=now() where id=$1 returning id",[replayProject]);
  await f.as('ngo');
  const version=(await f.call('project_closure_status',[replayProject])).closure_version;
  const replayKey=crypto.randomUUID(), reason='Identical reopening retry audit';
  const replayArgs=[replayProject,version,reason,replayKey];
  const statement='select public.reopen_project_closure('+replayArgs.map(literal).join(',')+');';
  const holder=spawn('docker',psql);
  let holderError='',holderOutput='';
  holder.stdout.on('data',data=>holderOutput+=data);
  holder.stderr.on('data',data=>holderError+=data);
  const holderExit=new Promise(resolve=>holder.on('close',resolve));
  holder.stdin.write("begin;set application_name='fieldlance_f_same_key';set statement_timeout='30s';"+context()+statement+"\n");
  let overlapping;
  try {
    await waitFor(()=>sql("select count(*) from pg_stat_activity where application_name='fieldlance_f_same_key' and state='idle in transaction';")==='1','first reopen did not complete before overlap');
    overlapping=asyncSql("begin;set application_name='fieldlance_f_same_key_retry';set statement_timeout='30s';"+context()+statement+'commit;');
    await waitFor(()=>sql("select count(*) from pg_locks l join pg_stat_activity a on a.pid=l.pid where a.application_name='fieldlance_f_same_key_retry' and l.locktype='advisory' and not l.granted;")!=='0','identical retry did not overlap the first transaction');
  } finally {
    holder.stdin.end('commit;');
  }
  assert.equal(await holderExit,0,holderError);
  const duplicate=await overlapping;
  assert.equal(duplicate.code,0,duplicate.err);
  const original=JSON.parse(holderOutput.trim());
  assert.deepEqual(JSON.parse(duplicate.out.trim()),original);
  const sequential=await f.call('reopen_project_closure',replayArgs);
  assert.deepEqual(sequential,original);
  assert.equal(sequential.state,'collection_closed');
  assert.equal(sequential.closure_version,version+1);
  await assert.rejects(()=>f.call('reopen_project_closure',[replayProject,version,'Different audit payload',replayKey]),/DIFFERENT_PAYLOAD/);
  await assert.rejects(()=>f.call('reopen_project_closure',[replayProject,version,reason,crypto.randomUUID()]),/STALE_CLOSURE_VERSION/);
  await f.as('outsider');
  await assert.rejects(()=>f.call('reopen_project_closure',replayArgs),/permission required/);
  await f.as('worker');
  await assert.rejects(()=>f.call('reopen_project_closure',replayArgs),/permission required/);
  await f.as('super');
  await assert.rejects(()=>f.call('reopen_project_closure',replayArgs),/DIFFERENT_PAYLOAD/);
  await f.as('ngo');
  await assert.rejects(()=>f.rows('select response from app_private.project_closure_reopen_receipts'),/permission denied/);
  await f.as(null);
  assert.equal(sql("select count(*) from public.project_closure_events where request_id="+literal(replayKey)), '1');
  assert.equal(sql("select count(*) from public.audit_events where action='project_closure_reopened' and detail->>'request'="+literal(replayKey)), '1');
  assert.equal(sql("select count(*) from app_private.project_closure_reopen_receipts where request_id="+literal(replayKey)), '1');
  // A later version change must not mutate or replace the original receipt.
  await f.rows('update public.survey_projects set closure_version=closure_version+1 where id=$1 returning id',[replayProject]);
  await f.as('ngo');
  assert.notEqual((await f.call('project_closure_status',[replayProject])).closure_version,original.closure_version);
  assert.deepEqual(await f.call('reopen_project_closure',replayArgs),original);
  console.log('PASS FL-F02 identical overlapping and sequential retries return the same private receipt; exactly one transition and audit event');

  // A rolled-back reopening must leave no event, audit record or receipt.
  const rollbackProject=await f.project();
  await f.as(null);
  // Separate status closure from the final-state fixture because the
  // historical status trigger converts open projects to collection_closed.
  await f.rows("update public.survey_projects set status='closed' where id=$1 returning id",[rollbackProject]);
  await f.rows("update public.survey_projects set project_closure_state='fully_closed',collection_closed_at=coalesce(collection_closed_at,now()),operational_completed_at=now(),financially_reconciled_at=now(),fully_closed_at=now() where id=$1 returning id",[rollbackProject]);
  await f.as('ngo');
  const rollbackBefore=await f.call('project_closure_status',[rollbackProject]);
  assert.equal(rollbackBefore.state,'fully_closed','Rollback fixture must start fully closed');
  const rollbackVersion=rollbackBefore.closure_version;
  const rollbackKey=crypto.randomUUID();
  const rollbackArgs=[rollbackProject,rollbackVersion,'Rollback reopening regression',rollbackKey];
  const rolled=await asyncSql('begin;'+context()+'select public.reopen_project_closure('+rollbackArgs.map(literal).join(',')+');rollback;');
  assert.equal(rolled.code,0,rolled.err);
  await f.as(null);
  assert.equal(sql('select count(*) from public.project_closure_events where request_id='+literal(rollbackKey)),'0');
  assert.equal(sql("select count(*) from public.audit_events where action='project_closure_reopened' and detail->>'request'="+literal(rollbackKey)),'0');
  assert.equal(sql('select count(*) from app_private.project_closure_reopen_receipts where request_id='+literal(rollbackKey)),'0');
  await f.as('ngo');
  const rollbackAfter=await f.call('project_closure_status',[rollbackProject]);
  assert.deepEqual(rollbackAfter,rollbackBefore,'Rollback must restore the complete closure response');
  assert.equal(rollbackAfter.state,'fully_closed');
  assert.equal(rollbackAfter.closure_version,rollbackVersion);
  const retried=await f.call('reopen_project_closure',rollbackArgs);
  assert.equal(retried.closure_version,rollbackVersion+1);
  assert.equal(retried.state,'collection_closed');
  assert.deepEqual(await f.call('reopen_project_closure',rollbackArgs),retried);
  await f.as(null);
  assert.equal(sql('select count(*) from public.project_closure_events where request_id='+literal(rollbackKey)),'1');
  assert.equal(sql("select count(*) from public.audit_events where action='project_closure_reopened' and detail->>'request'="+literal(rollbackKey)),'1');
  assert.equal(sql('select count(*) from app_private.project_closure_reopen_receipts where request_id='+literal(rollbackKey)),'1');
  console.log('PASS rollback leaves no replay receipt and the same key can retry successfully');

  // SEC-01: Permission is revoked while an identical replay
  // waits for the project-global transaction lock.
  await f.as('ngo');
  const revokedContext=context();
  const permissionHolder=spawn('docker',psql);
  let permissionHolderError='';
  permissionHolder.stderr.on('data',d=>permissionHolderError+=d);
  const permissionHolderExit=new Promise(resolve=>
    permissionHolder.on('close',resolve));

  permissionHolder.stdin.write(
    "begin;set application_name='fieldlance_f_permission_holder';"+
    "set statement_timeout='30s';"+
    "select app_private.lock_project_closure_scope("+
    literal(replayProject)+");\n"
  );

  let revokedReplay;
  try {
    await waitFor(()=>sql(
      "select count(*) from pg_stat_activity "+
      "where application_name='fieldlance_f_permission_holder' "+
      "and state='idle in transaction';"
    )==='1','Permission holder did not acquire lock');

    revokedReplay=asyncSql(
      "begin;set application_name='fieldlance_f_revoked_retry';"+
      "set statement_timeout='30s';"+
      revokedContext+statement+'commit;'
    );

    await waitFor(()=>sql(
      "select count(*) from pg_locks l "+
      "join pg_stat_activity a on a.pid=l.pid "+
      "where a.application_name='fieldlance_f_revoked_retry' "+
      "and l.locktype='advisory' and not l.granted;"
    )!=='0','Replay did not wait for closure lock');

    await f.as('super');
    await f.call('set_membership',[
      f.org,f.ids.ngo,'ngo_admin','suspended'
    ]);
  } finally {
    permissionHolder.stdin.end('commit;');
  }

  assert.equal(
    await permissionHolderExit,0,permissionHolderError
  );

  const deniedReplay=await revokedReplay;
  assert.notEqual(deniedReplay.code,0);
  assert.match(deniedReplay.err,/permission required/);

  await f.as('super');
  await f.call('set_membership',[
    f.org,f.ids.ngo,'ngo_admin','active'
  ]);

  await f.as('ngo');
  assert.deepEqual(
    await f.call('reopen_project_closure',replayArgs),
    original
  );

  console.log(
    'PASS SEC-01 permission revoked during lock wait denies replay'
  );

  // SEC-02: Synthetic historical reopening without a receipt.
  const legacyProject=await f.project();

  await f.as(null);
  await f.rows(
    "update public.survey_projects set status='closed' "+
    "where id=$1 returning id",[legacyProject]
  );

  await f.rows(
    "update public.survey_projects "+
    "set project_closure_state='collection_closed',"+
    "closure_version=closure_version+1 "+
    "where id=$1 returning id",[legacyProject]
  );

  await f.as('ngo');
  const legacyState=await f.call(
    'project_closure_status',[legacyProject]
  );

  const legacyKey=crypto.randomUUID();
  const legacyReason='Historical reopening fixture';

  const legacyArgs=[
    legacyProject,
    legacyState.closure_version-1,
    legacyReason,
    legacyKey
  ];

  await f.as(null);

  sql(
    "insert into public.project_closure_events "+
    "(project_id,organization_id,request_id,event_type,"+
    "from_state,to_state,prior_version,new_version,reason,actor_id) "+
    "values ("+[
      legacyProject,
      f.org,
      legacyKey,
      'reopened',
      'fully_closed',
      'collection_closed',
      legacyState.closure_version-1,
      legacyState.closure_version,
      legacyReason,
      f.ids.ngo
    ].map(literal).join(',')+");"
  );

  assert.equal(sql(
    "select count(*) from "+
    "app_private.project_closure_reopen_receipts "+
    "where request_id="+literal(legacyKey)
  ),'0');

  const legacyAuditBefore=sql(
    "select count(*) from public.audit_events "+
    "where action='project_closure_reopened' "+
    "and detail->>'request'="+literal(legacyKey)
  );

  await f.as('ngo');

  const legacyBefore=await f.call(
    'project_closure_status',[legacyProject]
  );

  const legacyReplay=await f.call(
    'reopen_project_closure',legacyArgs
  );

  assert.deepEqual(legacyReplay,legacyBefore);

  await assert.rejects(
    ()=>f.call('reopen_project_closure',[
      legacyProject,
      legacyState.closure_version-1,
      'Changed historical payload',
      legacyKey
    ]),
    /DIFFERENT_PAYLOAD/
  );

  await f.as(null);

  assert.equal(sql(
    "select count(*) from public.project_closure_events "+
    "where request_id="+literal(legacyKey)
  ),'1');

  assert.equal(sql(
    "select count(*) from public.audit_events "+
    "where action='project_closure_reopened' "+
    "and detail->>'request'="+literal(legacyKey)
  ),legacyAuditBefore);

  assert.equal(sql(
    "select count(*) from "+
    "app_private.project_closure_reopen_receipts "+
    "where request_id="+literal(legacyKey)
  ),'0');

  console.log(
    'PASS SEC-02 historical replay returns current authorized state without mutation'
  );

  // SEC-03: Reuse of an existing request key on another project.
  await f.as('ngo');

  const crossProjectBefore=await f.call(
    'project_closure_status',[rollbackProject]
  );

  await assert.rejects(
    ()=>f.call('reopen_project_closure',[
      rollbackProject,
      version,
      reason,
      replayKey
    ]),
    /DIFFERENT_PAYLOAD/
  );

  assert.deepEqual(
    await f.call('project_closure_status',[rollbackProject]),
    crossProjectBefore
  );

  await f.as(null);

  assert.equal(sql(
    "select count(*) from public.project_closure_events "+
    "where request_id="+literal(replayKey)
  ),'1');

  console.log(
    'PASS SEC-03 cross-project request-key reuse cannot mutate another project'
  );

  // SEC-04: Effective privileges and append-only receipt trigger.
  await f.as(null);

  for(const roleName of [
    'anon','authenticated','service_role'
  ]) {
    for(const privilege of [
      'SELECT','INSERT','UPDATE','DELETE',
      'TRUNCATE','REFERENCES','TRIGGER'
    ]) {
      assert.equal(sql(
        "select has_table_privilege("+
        literal(roleName)+","+
        "'app_private.project_closure_reopen_receipts',"+
        literal(privilege)+");"
      ),'f',roleName+' must not have '+privilege);
    }
  }

  assert.equal(sql(
    "select relrowsecurity "+
    "from pg_class "+
    "where oid='app_private.project_closure_reopen_receipts'::regclass;"
  ),'t');

  assert.equal(sql(
    "select count(*) from pg_policies "+
    "where schemaname='app_private' "+
    "and tablename='project_closure_reopen_receipts';"
  ),'0');

  assert.throws(
    ()=>sql(
      "update app_private.project_closure_reopen_receipts "+
      "set response=response where request_id="+
      literal(replayKey)
    ),
    /append-only/
  );

  assert.throws(
    ()=>sql(
      "delete from app_private.project_closure_reopen_receipts "+
      "where request_id="+literal(replayKey)
    ),
    /append-only/
  );

  assert.deepEqual(
    JSON.parse(sql(
      "select response from "+
      "app_private.project_closure_reopen_receipts "+
      "where request_id="+literal(replayKey)
    )),
    original
  );

  assert.equal(sql(
    "select has_function_privilege("+
    "'anon',"+
    "'public.reopen_project_closure(uuid,integer,text,uuid)',"+
    "'EXECUTE');"
  ),'f');

  assert.equal(sql(
    "select has_function_privilege("+
    "'authenticated',"+
    "'public.reopen_project_closure(uuid,integer,text,uuid)',"+
    "'EXECUTE');"
  ),'t');

  console.log(
    'PASS SEC-04 private receipt grants, RLS and append-only enforcement'
  );

  console.log(
    '10 PostgreSQL F concurrency/serialization scenarios passed'
  );

}finally{if(created)docker(['rm','--force',container]);}
