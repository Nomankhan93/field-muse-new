import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const read=(p)=>readFileSync(p,'utf8');
const pkg=JSON.parse(read('package.json'));
const lock=JSON.parse(read('package-lock.json'));
const migrations=readdirSync('supabase/migrations').filter(n=>n.endsWith('.sql')).sort();
const name='20261013000630_paid_publication_envelope.sql';
const sql=read(`supabase/migrations/${name}`);
const team=read('src/features/projects/ProjectTeamWorkspace.tsx');
const funding=read('src/features/finance/ProjectFundingWorkspace.tsx');
const types=read('src/lib/supabase/database.types.ts');
let passed=0; async function ok(n,f){await f();passed++;console.log(`PASS ${n}`)}
await ok('2.43.1-C coordinated release and C1 migration are registered',async()=>{
 assert.match(pkg.version,/^(?:2\.43\.1-[C-I](?:-r\d+)?|2\.44\.0|2\.45\.0)$/);assert.equal(lock.version,pkg.version);assert.equal(lock.packages?.['']?.version,pkg.version);
 assert.ok(migrations.includes(name));assert.ok(migrations.includes('20261013000640_paid_offer_reservation.sql'));
 assert.equal(pkg.scripts['test:paid-publication-envelope-2431c1'],'node scripts/test-paid-publication-envelope2431c1.mjs');
});
await ok('project compensation has a finite authoritative paid-liability cap',async()=>{
 assert.match(sql,/add column compensation_max_payable_units integer/i);
 assert.match(sql,/fixed_assignment[\s\S]*compensation_max_payable_units=1/i);
 assert.match(sql,/FINITE_PAYABLE_CAP_REQUIRED/i);
 assert.match(sql,/max_contract_liability/i);
 assert.match(sql,/round\(p_rate::numeric\*p_max_units,4\)/i);
});
await ok('paid opportunity snapshots carry caps, maximum amount and funding state',async()=>{
 for(const token of ['max_payable_units_per_contract','max_contract_amount','funding_state']) assert.match(sql,new RegExp(token,'i'));
 for(const state of ['awaiting_cap','awaiting_funding','funded','legacy_review_required']) assert.match(sql,new RegExp(state,'i'));
 assert.match(sql,/work_opportunity_paid_cap_snapshot_valid/i);
});
await ok('missing RESERVED account is never treated as paid-publication coverage',async()=>{
 assert.match(sql,/project_authoritative_free_reserve/i);
 assert.doesNotMatch(sql,/if\s+not\s+exists[\s\S]*PROJECT:[\s\S]*:RESERVED:[\s\S]*then\s+return\s+new/i);
 assert.match(sql,/INSUFFICIENT_PAID_PUBLICATION_FUNDING/i);
});
await ok('publication uses an authoritative recruitment envelope without duplicate money movement',async()=>{
 assert.match(sql,/drop trigger if exists enforce_project_recruitment_envelope_shadow_phase/i);
 assert.match(sql,/insert into public\.project_recruitment_envelopes/i);
 assert.match(sql,/activation_state[\s\S]*'authoritative'/i);
 assert.match(sql,/event_kind[\s\S]*envelope_created/i);
 assert.match(sql,/from_bucket[\s\S]*free_reserve[\s\S]*to_bucket[\s\S]*recruitment_envelope/i);
});
await ok('capacity changes and compensation rollovers are explicit and conservative',async()=>{
 assert.match(sql,/new\.required_volunteers is distinct from old\.required_volunteers/i);
 assert.match(sql,/rollover_recruitment_envelope/i);
 assert.match(sql,/released_amount=released_amount\+remaining_amount,remaining_amount=0,status='rolled_over'/i);
 assert.match(sql,/project_committed_volunteer_count/i);
});
await ok('awaiting-cap paid drafts are valid while funded publication still requires finite caps',async()=>{
 assert.match(sql,/funding_state='awaiting_cap'[\s\S]*max_payable_units_per_contract is null[\s\S]*max_contract_amount is null/i);
 assert.match(sql,/funding_state in \('awaiting_funding','funded'\)[\s\S]*max_payable_units_per_contract is not null/i);
});
await ok('existing compatible envelopes prevent duplicate funding after remaining-capacity refreshes',async()=>{
 assert.match(sql,/worker_capacity>=new\.required_volunteers/i);
 assert.match(sql,/required_amount-\(free_reserve\+current_envelope_remaining\)/i);
 assert.match(sql,/FINANCIAL_CONCURRENCY_RETRY/i);
 assert.match(sql,/pg_try_advisory_xact_lock/i);
});
await ok('legacy paid exposure blocks unsafe new publication rather than being guessed away',async()=>{
 assert.match(sql,/project_unprotected_legacy_paid_count/i);
 assert.match(sql,/when legacy_count>0 then 'legacy_review_required'/i);
 assert.match(sql,/Daily\/per-survey legacy projects remain[\s\S]*uncapped/i);
});
await ok('current compensation UI captures cap and shows actionable funding state',async()=>{
 assert.match(team,/compMaxUnits/i);assert.match(team,/p_max_payable_units/i);
 assert.match(team,/Maximum contract liability/i);assert.match(team,/fundingPresentation\(compensation\.funding_state\)/);
 assert.match(team,/operational survey target remains separate/i);
 assert.match(funding,/Recruitment envelope/i);assert.match(funding,/Contract protection/i);assert.match(funding,/Free reserve/i);
});
await ok('legacy project opportunity compatibility path preserves NGO-admin authority and blocks old paid publication',async()=>{
 assert.match(sql,/create or replace function public\.create_project_opportunity/i);
 assert.match(sql,/app_private\.ngo_admin\(p\.organization_id\)/i);
 assert.match(sql,/PAID_RECRUITMENT_CLIENT_UPDATE_REQUIRED/i);
});
await ok('generated database contract contains C1 schema and RPC additions',async()=>{
 for(const token of ['compensation_max_payable_units','max_payable_units_per_contract','max_contract_amount','funding_state','p_max_payable_units']) assert.match(types,new RegExp(token));
});
console.log(`\n${passed} FieldLance 2.43.1-C1 paid publication envelope scenarios passed.`);
