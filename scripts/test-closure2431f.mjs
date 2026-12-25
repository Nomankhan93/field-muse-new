import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const migration=readFileSync('supabase/migrations/20261013000690_all_currency_closure_concurrency.sql','utf8');
const types=readFileSync('src/lib/supabase/database.types.ts','utf8');
const pkg=JSON.parse(readFileSync('package.json','utf8'));
let passed=0;
const test=(name,fn)=>{fn();passed++;console.log(`PASS ${name}`);};

test('2.43.1-F release and additive migration head are registered',()=>{
  assert.match(pkg.version,/^(?:2\.43\.1-(?:F|G|H(?:-r1)?|I)|2\.44\.0|2\.45\.0)$/);
  assert.match(migration,/20261013000690/);
  assert.equal(pkg.scripts['test:closure-concurrency-2431f'],'node scripts/test-closure-concurrency2431f.mjs');
});
test('closure is explicitly versioned and legacy financial-final states require reviewed certification',()=>{
  assert.match(migration,/add column closure_version integer not null default 1/);
  assert.match(migration,/closure_financial_review_required boolean not null default false/);
  assert.match(migration,/project_closure_state in \('financially_reconciled','fully_closed'\)/);
  assert.match(migration,/upgrade_review_required/);
});
test('currency universe is derived from every authoritative funding and payable source',()=>{
  for(const source of ['work_contract_reservations','project_recruitment_envelopes','work_amendment_funding_holds','work_payable_units','finance_payable_event_links','finance_accounts','finance_journals','financial_reservation_events','project_funding_commitments','work_opportunities']) assert.match(migration,new RegExp(source));
  assert.doesNotMatch(migration,/project_payable_finance_reconciliation\s*\(\s*p\.id\s*,\s*'PKR'/i);
});
test('financial closure returns structured currency-specific blockers without netting currencies',()=>{
  for(const key of ["'category'","'currency'","'count'","'amount'","'blocks'","'navigation'"]) assert.match(migration,new RegExp(key));
  for(const blocker of ['unbridged_payable_events','finance_reconciliation_mismatch','funding_shortfall','funded_unpaid_liability','residual_free_reserve','unclaimed_fixed_entitlement','unresolved_attendance','pending_contract_amendment','unresolved_survey_evidence','unresolved_recruitment_items']) assert.match(migration,new RegExp(blocker));
  assert.match(migration,/foreach currency_code in array currencies loop/);
});
test('reconciled and fully-closed gates distinguish funded unpaid liability and residual disposition',()=>{
  assert.match(migration,/funded_unpaid_liability[\s\S]*jsonb_build_array\('fully_closed'\)/);
  assert.match(migration,/residual_free_reserve[\s\S]*jsonb_build_array\('fully_closed'\)/);
  assert.match(migration,/financially_reconciled[\s\S]*fully_closed_ready/);
});
test('project-global closure lock precedes deterministic per-currency financial locks',()=>{
  const one=migration.match(/create or replace function app_private\.lock_project_financial_scope[\s\S]*?\$\$;/)?.[0]||'';
  assert.ok(one.indexOf('lock_project_closure_scope')>=0 && one.indexOf('pg_advisory_xact_lock')>one.indexOf('lock_project_closure_scope'));
  const many=migration.match(/create or replace function app_private\.lock_project_financial_scopes[\s\S]*?\$\$;/)?.[0]||'';
  assert.match(many,/lock_project_closure_scope/);assert.match(many,/order by 1/);
});
test('all financial mutations invalidate stale closure readiness under the global lock',()=>{
  assert.match(migration,/project_closure_finalization_guards/);
  assert.match(migration,/revoke all on app_private\.project_closure_finalization_guards from public,anon,authenticated/);
  assert.doesNotMatch(migration,/current_setting\('fieldlance\.closure_finalization'/);
  assert.match(migration,/invalidate_project_closure\(p_project,'financial'/);
  assert.match(migration,/finance_journal_closure_touch/);
  assert.match(migration,/legacy_commitment_closure_touch/);
  assert.match(migration,/closure_version=next_version/);
});
test('operational evidence participates in the same closure serialization boundary',()=>{
  for(const trigger of ['work_assignment_closure_touch','survey_response_closure_touch','attendance_closure_touch']) assert.match(migration,new RegExp(trigger));
  assert.match(migration,/touch_operational_closure/);
});
test('fully closed projects fail closed until the audited correction route reopens them',()=>{
  assert.match(migration,/PROJECT_FULLY_CLOSED: audited financial reopening is required/);
  assert.match(migration,/create function public\.reopen_project_closure/);
  assert.match(migration,/IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD/);
  assert.match(migration,/correction_route','audited_reopen'/);
});
test('closure history is append-only and retains version transitions',()=>{
  assert.match(migration,/create table public\.project_closure_events/);
  assert.match(migration,/new_version integer not null check\(new_version>prior_version\)/);
  assert.match(migration,/project_closure_events_append_only before update or delete/);
  assert.match(migration,/Project closure events are append-only/);
});
test('financial read permission and financial-finalization authority are distinct from project management',()=>{
  assert.match(migration,/financial_details_available/);
  assert.match(migration,/can_read_finance/);
  assert.match(migration,/can_manage_project_funding/);
  assert.match(migration,/can_operational_close/);
  assert.match(migration,/can_financial_finalize/);
});
test('legacy p_version zero cannot bypass stale-write protection',()=>{
  assert.match(migration,/p_version is null or p_version<=0 then raise exception 'STALE_CLOSURE_VERSION/);
  assert.match(migration,/p\.closure_version is distinct from p_version/);
});
test('final closure rediscovers currencies and rechecks state while transaction locks are held',()=>{
  const advance=migration.match(/create or replace function public\.advance_project_closure[\s\S]*?\$\$;/)?.[0]||'';
  const lock=advance.indexOf('lock_project_closure_scope');
  const discover=advance.indexOf('project_closure_currencies');
  const scopes=advance.indexOf('lock_project_financial_scopes');
  const recheck=advance.indexOf('project_closure_status');
  assert.ok(lock>=0 && discover>lock && scopes>discover && recheck>scopes);
});
test('generated declarations expose F closure state and correction RPC',()=>{
  assert.match(types,/closure_version: number;/);
  assert.match(types,/closure_financial_review_required: boolean;/);
  assert.match(types,/project_closure_events: \{/);
  assert.match(types,/reopen_project_closure: \{ Args:/);
});
test('private lock and reconciliation helpers are not granted to authenticated clients',()=>{
  assert.match(migration,/revoke all on function app_private\.lock_project_closure_scope/);
  assert.match(migration,/grant execute on function public\.project_closure_status[\s\S]*public\.reopen_project_closure/);
});
console.log(`\n${passed} FieldLance 2.43.1-F closure source-contract scenarios passed.`);
