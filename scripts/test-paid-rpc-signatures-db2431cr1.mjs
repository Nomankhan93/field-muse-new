import assert from 'node:assert/strict';
import { schemaDb } from './schema-test-db.mjs';
let passed=0; async function ok(n,f){await f();passed++;console.log(`PASS ${n}`)}
const db=await schemaDb(); const rows=async(q,p=[]) => (await db.query(q,p)).rows;
try {
 await ok('migration chain exposes one catalog function per corrected RPC name',async()=>{
  const r=await rows(`select p.proname,count(*)::int n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('set_project_compensation_defaults','create_work_assignment','respond_work_assignment','cancel_work_assignment') group by p.proname order by p.proname`);
  assert.deepEqual(r.map(x=>[x.proname,x.n]),[
   ['cancel_work_assignment',1],['create_work_assignment',1],['respond_work_assignment',1],['set_project_compensation_defaults',1]
  ]);
 });
 await ok('catalog defaults match the cached-client-compatible canonical signatures',async()=>{
  const r=await rows(`select p.proname,p.pronargdefaults::int defaults,pg_get_function_identity_arguments(p.oid) identity from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('set_project_compensation_defaults','create_work_assignment','respond_work_assignment','cancel_work_assignment') order by p.proname`);
  const by=Object.fromEntries(r.map(x=>[x.proname,x]));
  assert.equal(by.cancel_work_assignment.defaults,1);
  assert.equal(by.create_work_assignment.defaults,3);
  assert.equal(by.respond_work_assignment.defaults,1);
  assert.equal(by.set_project_compensation_defaults.defaults,1);
  assert.match(by.create_work_assignment.identity,/p_max_payable_units integer, p_offer_expires_at timestamp with time zone, p_request uuid/i);
  assert.match(by.set_project_compensation_defaults.identity,/p_note text, p_reason text, p_version integer, p_max_payable_units integer/i);
 });
 await ok('obsolete overload identities are absent from the catalog',async()=>{
  const r=(await rows(`select
    to_regprocedure('public.respond_work_assignment(uuid,text,integer)') is null old_respond,
    to_regprocedure('public.cancel_work_assignment(uuid,text,integer)') is null old_cancel,
    to_regprocedure('public.create_work_assignment(uuid,uuid,text,uuid,text,text,text,numeric,integer,date,date,text)') is null old_create,
    to_regprocedure('public.set_project_compensation_defaults(uuid,text,text,text,numeric,text,text,integer)') is null old_comp`))[0];
  assert.deepEqual(r,{old_respond:true,old_cancel:true,old_create:true,old_comp:true});
 });
 await ok('authenticated retains execute and anon remains denied on canonical corrected RPCs',async()=>{
  for(const signature of [
   'public.set_project_compensation_defaults(uuid,text,text,text,numeric,text,text,integer,integer)',
   'public.create_work_assignment(uuid,uuid,text,uuid,text,text,text,numeric,integer,date,date,text,integer,timestamp with time zone,uuid)',
   'public.respond_work_assignment(uuid,text,integer,uuid)',
   'public.cancel_work_assignment(uuid,text,integer,uuid)']){
    const r=(await rows(`select has_function_privilege('authenticated',$1,'EXECUTE') authenticated,has_function_privilege('anon',$1,'EXECUTE') anon`,[signature]))[0];
    assert.equal(r.authenticated,true,signature);assert.equal(r.anon,false,signature);
  }
 });
 console.log(`\n${passed} FieldLance 2.43.1-C-r1 database RPC signature scenarios passed.`);
} finally { await db.close(); }
