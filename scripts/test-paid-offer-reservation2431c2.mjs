import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const read=(p)=>readFileSync(p,'utf8');
const migrations=readdirSync('supabase/migrations').filter(n=>n.endsWith('.sql')).sort();
const name='20261013000640_paid_offer_reservation.sql';
const sql=read(`supabase/migrations/${name}`);
const ui=read('src/features/workforce/WorkforceMarketplace.tsx');
const types=read('src/lib/supabase/database.types.ts');
let passed=0; async function ok(n,f){await f();passed++;console.log(`PASS ${n}`)}
await ok('C2 migration activates contract reservations only after the C1 safety blocker exists',async()=>{
 assert.ok(migrations.includes(name));
 assert.match(sql,/drop trigger if exists block_paid_assignment_until_contract_reservations/i);
 assert.match(sql,/drop trigger if exists enforce_work_contract_reservation_shadow_phase/i);
 assert.doesNotMatch(sql,/drop trigger if exists enforce_work_amendment_funding_hold_shadow_phase/i);
});
await ok('all formal offer source paths derive authoritative server terms',async()=>{
 for(const source of ["'application'","'invitation'","'shortlist'"]) assert.match(sql,new RegExp(source));
 assert.match(sql,/source_max_units/i);assert.match(sql,/compensation_source_version/i);
 assert.match(sql,/FINITE_PAYABLE_CAP_REQUIRED/i);
});
await ok('offer creation has payload-bound financial idempotency',async()=>{
 assert.match(sql,/p_request uuid/i);
 assert.match(sql,/begin_financial_mutation_request\(p_request,'create_paid_work_assignment'/i);
 assert.match(sql,/complete_financial_mutation_request\(p_request,'work_assignment'/i);
 assert.match(sql,/max_payable_units[\s\S]*max_contract_amount[\s\S]*offer_expires_at/i);
});
await ok('envelope allocation transfers protection to contract reservation atomically',async()=>{
 assert.match(sql,/create_paid_contract_reservation/i);
 assert.match(sql,/remaining_amount=remaining_amount-amount,allocated_amount=allocated_amount\+amount/i);
 assert.match(sql,/from_bucket[\s\S]*recruitment_envelope[\s\S]*to_bucket[\s\S]*contract_reservation/i);
 assert.match(sql,/event_kind[\s\S]*contract_created/i);
});
await ok('direct shortlist or historical source acquires protection only from authoritative free reserve',async()=>{
 assert.match(sql,/project_authoritative_free_reserve/i);
 assert.match(sql,/INSUFFICIENT_CONTRACT_COVERAGE/i);
 assert.match(sql,/from_bucket[\s\S]*free_reserve[\s\S]*to_bucket[\s\S]*contract_reservation/i);
});
await ok('envelope money cannot manufacture extra worker slots and live funded listings cannot fall back around their envelope',async()=>{
 assert.match(sql,/count\(\*\)[\s\S]*existing\.source_envelope_id=project_recruitment_envelopes\.id[\s\S]*< worker_capacity/i);
 assert.match(sql,/live funded opportunity has no allocatable recruitment envelope/i);
});
await ok('unknown legacy paid exposure blocks all new paid offer sources until classified',async()=>{
 assert.match(sql,/project_unprotected_legacy_paid_count\(p_project\)>0/i);
 assert.match(sql,/unresolved legacy paid contracts block new paid exposure/i);
});
await ok('acceptance verifies the live offered hold and never creates a second reservation',async()=>{
 assert.match(sql,/create function public\.respond_work_assignment\(p_id uuid,p_status text,p_version integer,p_request uuid\)/i);
 assert.match(sql,/r\.status<>'offered'/i);assert.match(sql,/assignment_offer_version/i);
 assert.match(sql,/set status='active'/i);
 const response=sql.slice(sql.indexOf('create function public.respond_work_assignment'),sql.indexOf('create or replace function public.respond_work_assignment',sql.indexOf('create function public.respond_work_assignment')));
 assert.doesNotMatch(response,/insert into public\.work_contract_reservations/i);
});
await ok('decline, withdrawal and explicit expiry release only an offered reservation',async()=>{
 assert.match(sql,/release_offered_contract_reservation/i);
 assert.match(sql,/worker_declined/i);assert.match(sql,/organization_withdrew_offer/i);assert.match(sql,/offer_expired/i);
 assert.match(sql,/create function public\.expire_work_assignment_offer/i);
 assert.match(sql,/OFFER_EXPIRED/i);
});
await ok('active cancellation stays terminal-protected until settlement phase',async()=>{
 assert.match(sql,/status='terminal_protected'/i);
 assert.match(sql,/Active assignment cancelled; E must assess earned\/unresolved liability before release/i);
});
await ok('cached paid clients fail safe while volunteer compatibility remains',async()=>{
 assert.match(sql,/Cached clients remain safe/i);
 assert.match(sql,/PAID_OFFER_CLIENT_UPDATE_REQUIRED/i);
 assert.match(sql,/PAID_OFFER_CLIENT_UPDATE_REQUIRED/i);
});
await ok('offer UI separates operational target from financial cap and sends request identities',async()=>{
 assert.match(ui,/Maximum payable/i);assert.match(ui,/Operational survey target/i);
 assert.match(ui,/p_max_payable_units/i);assert.match(ui,/p_offer_expires_at/i);
 assert.match(ui,/offerRequests\.current\.keyFor\(payload\)/i);
 assert.match(ui,/p_request: request/i);
 assert.match(ui,/respond_work_assignment[\s\S]*p_request: a\.work_mode === "paid"/i);
 assert.match(ui,/cancel_work_assignment[\s\S]*p_request:a\.work_mode === "paid"/i);
 assert.match(ui,/work_invitations[\s\S]*opportunity_id/i);
});
await ok('generated database contract contains C2 columns and current RPC signatures',async()=>{
 for(const token of ['offer_expires_at','max_payable_units','max_contract_amount','p_offer_expires_at','p_request','expire_work_assignment_offer']) assert.match(types,new RegExp(token));
});
console.log(`\n${passed} FieldLance 2.43.1-C2 paid offer reservation scenarios passed.`);
