// Disposable PostgreSQL authorization certification for 2.43.1 financial surfaces.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {schemaBootstrapSql} from './schema-test-db.mjs';
const container=`fieldlance-h-auth-${process.pid}-${Date.now()}`;let created=false;
const docker=(args,input)=>{const p=spawnSync('docker',args,{input,encoding:'utf8',maxBuffer:64*1024*1024});if(p.error||p.status!==0)throw Error(p.error?.message||p.stderr||p.stdout);return p.stdout.trim()};
try{
 // Probe TCP so the entrypoint’s temporary socket-only server does not count as ready.
 docker(['run','--detach','--rm','--name',container,'--env','POSTGRES_HOST_AUTH_METHOD=trust','postgres:17']);created=true;
 let ready=false;for(let i=0;i<80;i++){const p=spawnSync('docker',['exec',container,'pg_isready','-h','127.0.0.1','-U','postgres'],{encoding:'utf8'});if(p.status===0){ready=true;break}await new Promise(r=>setTimeout(r,250))}assert.ok(ready);
 const psql=['exec','-i',container,'psql','-U','postgres','-d','postgres','-qAt','-v','ON_ERROR_STOP=1'];
 docker(psql,schemaBootstrapSql);docker(psql,readdirSync('supabase/migrations').filter(n=>n.endsWith('.sql')).sort()
    .map(file=>readFileSync('supabase/migrations/'+file,'utf8')).join('\n'));
 const query=q=>docker(psql,q);
 for(const sig of [
  'public.project_closure_status(uuid)','public.advance_project_closure(uuid,text,text,integer)','public.reopen_project_closure(uuid,integer,text,uuid)','public.project_funding_sweep_status(uuid)'
 ]){
  assert.equal(query(`select has_function_privilege('anon','${sig}','EXECUTE');`),'f',sig+' anon');
  assert.equal(query(`select has_function_privilege('authenticated','${sig}','EXECUTE');`),'t',sig+' authenticated');
 }
 for(const table of ['project_recruitment_envelopes','work_contract_reservations','work_amendment_funding_holds','financial_reservation_events','project_closure_events']){
  assert.equal(query(`select has_table_privilege('authenticated','public.${table}','INSERT');`),'f',table+' direct insert');
  assert.equal(query(`select has_table_privilege('authenticated','public.${table}','UPDATE');`),'f',table+' direct update');
  assert.equal(query(`select has_table_privilege('authenticated','public.${table}','DELETE');`),'f',table+' direct delete');
 }
 const missing=query(`select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef and has_function_privilege('authenticated',p.oid,'EXECUTE') and not exists(select 1 from unnest(coalesce(p.proconfig,array[]::text[])) s(v) where v like 'search_path=%');`);
 assert.equal(missing,'0','security-definer RPC search_path');
 console.log('PASS real PostgreSQL finance RPC grants, direct-mutation denial and SECURITY DEFINER search_path certification');
}finally{if(created)docker(['rm','--force',container])}
