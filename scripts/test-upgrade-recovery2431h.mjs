// Disposable PostgreSQL only. Simulates transaction failure for each 2.43.1 financial migration, then resumes.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {schemaBootstrapSql} from './schema-test-db.mjs';
const container=`fieldlance-h-upgrade-${process.pid}-${Date.now()}`;
const docker=(args,input)=>{const p=spawnSync('docker',args,{input,encoding:'utf8',maxBuffer:64*1024*1024});if(p.error||p.status!==0)throw Error(p.error?.message||p.stderr||p.stdout);return p.stdout.trim()};
let created=false;
try{
  // Probe TCP so the entrypoint’s temporary socket-only server does not count as ready.
  docker(['run','--detach','--rm','--pull','never','--network','none','--name',container,'--env','POSTGRES_HOST_AUTH_METHOD=trust','postgres:17']);created=true;
  let ready=false;for(let i=0;i<80;i++){const p=spawnSync('docker',['exec',container,'pg_isready','-h','127.0.0.1','-U','postgres'],{encoding:'utf8'});if(p.status===0){ready=true;break}await new Promise(r=>setTimeout(r,250))}assert.ok(ready,'PostgreSQL readiness');
  const psql=['exec','-i',container,'psql','-U','postgres','-d','postgres','-qAt','-v','ON_ERROR_STOP=1'];
  const exec=(sql,expectFail=false)=>{const p=spawnSync('docker',psql,{input:sql,encoding:'utf8',maxBuffer:64*1024*1024});if(expectFail){assert.notEqual(p.status,0,'expected injected migration failure');assert.match(p.stderr,/division by zero/,'Migration failed before the injected interruption');return}if(p.error||p.status!==0)throw Error(p.error?.message||p.stderr||p.stdout)};
  exec(schemaBootstrapSql);
  const migrations=readdirSync('supabase/migrations').filter(n=>n.endsWith('.sql')).sort();
  const financial=migrations.filter(n=>n>='20261013000610_'&&n<='20261013000720_serialized_closure_replay.sql');
  exec(migrations.filter(n=>n<'20261013000610_')
    .map(name=>readFileSync('supabase/migrations/'+name,'utf8')).join('\n'));
  for(const name of financial){
    const sql=readFileSync('supabase/migrations/'+name,'utf8');
    exec(`begin;\n${sql}\nselect 1/0;\ncommit;`,true);
    exec(sql);
    console.log(`PASS rollback + resume ${name}`);
  }
  const checks=docker(psql,`select json_build_object(
    'head',to_regprocedure('public.project_funding_sweep_status(uuid)') is not null,
    'closure_version',exists(select 1 from information_schema.columns where table_schema='public' and table_name='survey_projects' and column_name='closure_version'),
    'reopen',to_regprocedure('public.reopen_project_closure(uuid,integer,text,uuid)') is not null,
    'paid_offer',to_regprocedure('public.respond_work_assignment(uuid,text,integer,uuid)') is not null
  );`);
  const state=JSON.parse(checks);assert.deepEqual(state,{head:true,closure_version:true,reopen:true,paid_offer:true});
  console.log(`PASS ${financial.length} financial migrations recover cleanly after injected transactional interruption`);
}finally{if(created)docker(['rm','--force',container])}
