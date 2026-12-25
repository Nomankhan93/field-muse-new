import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const read=(p)=>readFileSync(p,'utf8');
const pkg=JSON.parse(read('package.json'));
const lock=JSON.parse(read('package-lock.json'));
const migrations=readdirSync('supabase/migrations').filter(n=>n.endsWith('.sql')).sort();
const name='20261013000650_paid_rpc_signature_unification.sql';
const sql=read(`supabase/migrations/${name}`);
const types=read('src/lib/supabase/database.types.ts');
const ui=read('src/features/workforce/WorkforceMarketplace.tsx');
let passed=0; async function ok(n,f){await f();passed++;console.log(`PASS ${n}`)}
const occurrences=(text,needle)=>text.split(needle).length-1;
await ok('2.43.1-C-r1 release and forward signature migration are registered',async()=>{
 assert.match(pkg.version,/^(?:2\.43\.1-(?:C-r[1-9]\d*|[D-I](?:-r\d+)?)|2\.44\.0|2\.45\.0)$/);assert.equal(lock.version,pkg.version);assert.equal(lock.packages?.['']?.version,pkg.version);
 assert.ok(migrations.includes(name));assert.equal(pkg.scripts['test:paid-rpc-signatures-db-2431cr1'],'node scripts/test-paid-rpc-signatures-db2431cr1.mjs');
});
await ok('all four overloaded public RPC surfaces are collapsed by forward migration',async()=>{
 for(const token of [
  'drop function if exists public.set_project_compensation_defaults(uuid,text,text,text,numeric,text,text,integer)',
  'drop function if exists public.set_project_compensation_defaults(uuid,text,text,text,numeric,integer,text,text,integer)',
  'drop function if exists public.create_work_assignment(uuid,uuid,text,uuid,text,text,text,numeric,integer,date,date,text)',
  'drop function if exists public.create_work_assignment(uuid,uuid,text,uuid,text,text,text,numeric,integer,date,date,text,integer,timestamptz,uuid)',
  'drop function if exists public.respond_work_assignment(uuid,text,integer)',
  'drop function if exists public.respond_work_assignment(uuid,text,integer,uuid)',
  'drop function if exists public.cancel_work_assignment(uuid,text,integer)',
  'drop function if exists public.cancel_work_assignment(uuid,text,integer,uuid)']) assert.match(sql,new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'i'));
});
await ok('canonical compensation signature preserves old prefix and moves cap to optional trailing argument',async()=>{
 assert.match(sql,/create function public\.set_project_compensation_defaults\([\s\S]*p_rate numeric,[\s\S]*p_note text,p_reason text,p_version integer,p_max_payable_units integer default null[\s\S]*\) returns integer/i);
 assert.match(sql,/FINITE_PAYABLE_CAP_REQUIRED/i);
});
await ok('canonical assignment signature uses trailing defaults and preserves paid fail-closed checks',async()=>{
 assert.match(sql,/p_max_payable_units integer default null,p_offer_expires_at timestamptz default null,p_request uuid default null/i);
 assert.match(sql,/offer_expiry:=coalesce\(p_offer_expires_at,least\(now\(\)\+interval '48 hours'/i);
 assert.match(sql,/if p_request is null then raise exception 'Financial mutation request key required'/i);
 assert.match(sql,/FINITE_PAYABLE_CAP_REQUIRED/i);
});
await ok('respond and cancel expose one defaulted request identity each while paid calls remain guarded',async()=>{
 assert.match(sql,/create function public\.respond_work_assignment\(p_id uuid,p_status text,p_version integer,p_request uuid default null\)/i);
 assert.match(sql,/create function public\.cancel_work_assignment\(p_id uuid,p_note text,p_version integer,p_request uuid default null\)/i);
 const requestChecks=(sql.match(/Financial mutation request key required/g)||[]).length; assert.ok(requestChecks>=3);
});
await ok('generated function map contains each affected RPC exactly once',async()=>{
 for(const name of ['cancel_work_assignment','create_work_assignment','respond_work_assignment','set_project_compensation_defaults'])
   assert.equal(occurrences(types,`${name}: { Args: {`),1,name);
});
await ok('generated Args mark defaulted canonical parameters optional',async()=>{
 assert.match(types,/create_work_assignment: \{ Args: \{[\s\S]*p_max_payable_units\?: number \| null;[\s\S]*p_offer_expires_at\?: string \| null;[\s\S]*p_request\?: string \| null;/i);
 assert.match(types,/respond_work_assignment: \{ Args: \{[\s\S]*p_request\?: string \| null;/i);
 assert.match(types,/cancel_work_assignment: \{ Args: \{[\s\S]*p_request\?: string \| null;/i);
 assert.match(types,/set_project_compensation_defaults: \{ Args: \{[\s\S]*p_version: number \| null;[\s\S]*p_max_payable_units\?: number \| null;/i);
});
await ok('workforce UI keeps the C paid cap and request arguments instead of weakening the contract',async()=>{
 assert.match(ui,/p_max_payable_units:/);assert.match(ui,/p_offer_expires_at:/);assert.match(ui,/p_request:/);
 assert.match(ui,/cancel_work_assignment[\s\S]*p_request/);
});
await ok('canonical grants target only the surviving function identities',async()=>{
 assert.match(sql,/grant execute on function public\.set_project_compensation_defaults\(uuid,text,text,text,numeric,text,text,integer,integer\)[\s\S]*to authenticated/i);
 assert.match(sql,/grant execute on function public\.create_work_assignment\(uuid,uuid,text,uuid,text,text,text,numeric,integer,date,date,text,integer,timestamptz,uuid\),[\s\S]*public\.respond_work_assignment\(uuid,text,integer,uuid\),[\s\S]*public\.cancel_work_assignment\(uuid,text,integer,uuid\)[\s\S]*to authenticated/i);
});
console.log(`\n${passed} FieldLance 2.43.1-C-r1 RPC signature scenarios passed.`);
