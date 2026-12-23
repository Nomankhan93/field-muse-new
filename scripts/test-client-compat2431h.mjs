import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(p,'utf8');
const sig=read('supabase/migrations/20261013000650_paid_rpc_signature_unification.sql');
const retry=read('supabase/migrations/20261013000660_paid_offer_retry_correction.sql');
const closure=read('supabase/migrations/20261013000690_all_currency_closure_concurrency.sql');
const types=read('src/lib/supabase/database.types.ts');
const funding=read('src/features/finance/ProjectFundingWorkspace.tsx');
let passed=0;const ok=(name,fn)=>{fn();passed++;console.log('PASS '+name)};

ok('canonical paid-offer RPC keeps trailing compatibility defaults while request identity stays available',()=>{
  assert.match(sig,/create function public\.create_work_assignment\([\s\S]*p_max_payable_units integer default null[\s\S]*p_offer_expires_at timestamptz default null[\s\S]*p_request uuid default null/i);
  assert.match(sig,/create function public\.respond_work_assignment\(p_id uuid,p_status text,p_version integer,p_request uuid default null\)/i);
  assert.match(retry,/create or replace function public\.create_work_assignment\([\s\S]*p_request uuid default null/i);
});
ok('legacy closure clients fail safe instead of bypassing closure_version',()=>{
  assert.match(closure,/advance_project_closure\(p_project uuid,p_state text,p_note text,p_version integer default 0\)/i);
  assert.match(closure,/p_version is null or p_version<=0 then raise exception 'STALE_CLOSURE_VERSION: refresh closure status and submit closure_version'/i);
  assert.match(closure,/p\.closure_version is distinct from p_version/);
});
ok('current funding caller always submits fresh closure version and stable correction request identity',()=>{
  assert.match(funding,/p_version: snapshot\.version/);
  assert.doesNotMatch(funding,/p_version:\s*0/);
  assert.match(funding,/p_request: request\.request/);
});
ok('generated type catalog exposes one canonical function surface for protected paid and closure RPCs',()=>{
  for(const fn of ['create_work_assignment','respond_work_assignment','project_closure_status','advance_project_closure','reopen_project_closure','project_funding_sweep_status']) assert.match(types,new RegExp(`${fn}: \\{`),fn);
  assert.match(types,/advance_project_closure: \{[\s\S]*p_version\?: number/i);
});
ok('old client omission is compatibility-safe only where server defaults remain safe/fail-closed',()=>{
  assert.match(sig,/p_request uuid default null/i);
  assert.match(closure,/p_version integer default 0/i);
  assert.match(closure,/STALE_CLOSURE_VERSION/);
});
console.log(`\n${passed} FieldLance 2.43.1-H old/new client compatibility scenarios passed.`);
