import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const read = (p) => readFileSync(p, 'utf8');
const pkg = JSON.parse(read('package.json'));
const lock = JSON.parse(read('package-lock.json'));
const migrations = readdirSync('supabase/migrations').filter((n) => n.endsWith('.sql')).sort();
const foundationName = '20261013000610_financial_reservation_foundation.sql';
const legacyName = '20261013000620_financial_reservation_legacy_classification.sql';
const foundation = read(`supabase/migrations/${foundationName}`);
const legacy = read(`supabase/migrations/${legacyName}`);
const combined = foundation + '\n' + legacy;
let passed = 0;
async function ok(name, fn) { await fn(); passed++; console.log(`PASS ${name}`); }

await ok('2.43.1-B release and additive migration head are registered', async () => {
  assert.match(pkg.version, /^(?:2\.43\.1-[B-I](?:-r\d+)?|2\.44\.0|2\.45\.0)$/);
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages?.['']?.version, pkg.version);
  assert.equal(pkg.scripts['test:financial-reservation-2431b'], 'node scripts/test-financial-reservation2431b.mjs');
  assert.equal(pkg.scripts['test:financial-reservation-db-2431b'], 'node scripts/test-financial-reservation-db2431b.mjs');
  assert.ok(migrations.length >= 91);
  assert.ok(migrations.includes(foundationName));
  assert.ok(migrations.includes(legacyName));
  assert.ok(migrations.indexOf(foundationName) < migrations.indexOf(legacyName));
});

await ok('reservation foundation creates the required shadow ownership buckets', async () => {
  for (const table of [
    'financial_mutation_requests', 'project_recruitment_envelopes', 'work_contract_reservations',
    'work_amendment_funding_holds', 'financial_reservation_events'
  ]) assert.match(foundation, new RegExp(`create table public\\.${table}\\s*\\(`, 'i'));
  assert.match(foundation, /activation_state text not null default 'shadow'/i);
  assert.match(foundation, /2\.43\.1-B reservation foundation is shadow-only/i);
  assert.match(foundation, /enforce_financial_reservation_shadow_phase/i);
  assert.match(foundation, /remaining_amount\+allocated_amount\+released_amount=authorized_amount/i);
  assert.match(foundation, /remaining_amount\+realized_amount\+released_amount=authorized_amount/i);
  assert.match(foundation, /round\(base_rate::numeric\*max_payable_units,4\)=original_authorized_amount/i);
  assert.match(foundation, /status not in \('provisional','offered'\) or authorized_amount=original_authorized_amount/i);
  assert.match(foundation, /remaining_amount\+incorporated_amount\+released_amount=authorized_amount/i);
  assert.match(legacy, /target_surveys/i, 'legacy classification must keep operational target distinct from financial caps');
});

await ok('phase-B migration itself is shadow-only and does not replace production RPCs', async () => {
  assert.match(legacy, /reservation foundation must remain shadow-only/i);
  for (const fn of [
    'guard_paid_opportunity_funding', 'create_paid_opportunity_commitment', 'sync_project_funding_commitment_assignment',
    'create_work_assignment', 'respond_work_assignment', 'reserve_project_funding', 'release_project_funding',
    'offer_work_amendment', 'respond_work_amendment', 'reconcile_payable_finance_unit',
    'project_closure_status', 'advance_project_closure'
  ]) {
    assert.doesNotMatch(combined, new RegExp(`create\\s+(?:or\\s+replace\\s+)?function\\s+(?:public|app_private)\\.${fn}\\s*\\(`, 'i'), `${fn} must remain unchanged in B`);
  }
});

await ok('RLS and grants deny direct authenticated mutation of financial reservation state', async () => {
  for (const table of [
    'financial_mutation_requests', 'project_recruitment_envelopes', 'work_contract_reservations',
    'work_amendment_funding_holds', 'financial_reservation_events'
  ]) {
    assert.match(foundation, new RegExp(`alter table public\\.${table} enable row level security`, 'i'));
    assert.match(foundation, new RegExp(`revoke all on public\\.${table} from public,anon,authenticated`, 'i'));
  }
  assert.match(legacy, /alter table public\.financial_legacy_exposures enable row level security/i);
  assert.match(legacy, /revoke all on public\.financial_legacy_exposures from public,anon,authenticated/i);
  assert.doesNotMatch(foundation, /grant\s+(?:insert|update|delete|all)\s+on\s+public\.(?:project_recruitment_envelopes|work_contract_reservations|work_amendment_funding_holds|financial_reservation_events)\s+to\s+authenticated/i);
  assert.match(foundation, /can_read_finance\(organization_id\)/i);
});

await ok('append-only events and immutable legacy source identity are enforced', async () => {
  assert.match(foundation, /raise exception 'Financial reservation events are append-only'/i);
  assert.match(foundation, /before update or delete on public\.financial_reservation_events/i);
  assert.match(foundation, /Financial reservation event (?:envelope|contract|amendment|request) scope mismatch/i);
  assert.match(legacy, /Financial reservation event legacy scope mismatch/i);
  assert.match(legacy, /Legacy-linked financial reservation event kind mismatch/i);
  assert.match(legacy, /raise exception 'Legacy financial classification identity is immutable'/i);
  assert.match(legacy, /before update on public\.financial_legacy_exposures/i);
});

await ok('payload-bound idempotency is implemented as a private foundation primitive', async () => {
  assert.match(foundation, /create function app_private\.begin_financial_mutation_request/i);
  assert.match(foundation, /canonical_payload<>payload/i);
  assert.match(foundation, /IDEMPOTENCY_PAYLOAD_MISMATCH/i);
  assert.match(foundation, /create function app_private\.complete_financial_mutation_request/i);
  assert.match(foundation, /v_result_kind/i, 'PL/pgSQL result variables must not shadow request-table columns');
  assert.match(foundation, /Committed financial mutation request is immutable/i);
  assert.match(foundation, /Financial mutation request identity\/payload is immutable/i);
  assert.match(foundation, /status='committed'/i);
  assert.match(foundation, /revoke all on function[\s\S]*begin_financial_mutation_request[\s\S]*from public,anon,authenticated/i);
});

await ok('canonical concurrency helpers implement project/currency-first and deterministic account locking', async () => {
  assert.match(foundation, /pg_advisory_xact_lock\(hashtextextended\('fieldlance:financial:'/i);
  assert.match(foundation, /select distinct app_private\.financial_currency\(currency_value\)[\s\S]*order by 1/i);
  assert.match(foundation, /create function app_private\.lock_finance_accounts_ordered/i);
  assert.match(foundation, /select distinct account_value from unnest\(p_accounts\) as u\(account_value\)[\s\S]*order by account_value/i);
  assert.match(foundation, /for update/i);
});

await ok('ownership triggers prevent cross-project, cross-organization and cross-currency reservation links', async () => {
  assert.match(foundation, /Financial reservation project\/organization mismatch/i);
  assert.match(foundation, /Contract reservation assignment ownership\/currency mismatch/i);
  assert.match(foundation, /Contract reservation envelope ownership\/currency mismatch/i);
  assert.match(foundation, /Amendment funding hold ownership\/currency mismatch/i);
  assert.match(foundation, /validate_financial_reservation_ownership/i);
});

await ok('reservation lifecycle transitions and activation direction are guarded', async () => {
  assert.match(foundation, /Authoritative reservation cannot return to shadow/i);
  assert.match(foundation, /Retired reservation cannot be reactivated/i);
  assert.match(foundation, /Invalid financial reservation state transition/i);
  assert.match(foundation, /new\.version:=old\.version\+1/i);
});

await ok('legacy classification stores provenance without inventing daily or survey caps', async () => {
  assert.match(legacy, /create table public\.financial_legacy_exposures/i);
  for (const state of ['known_covered','known_underfunded','unknown_review_required','eligible_terminal']) assert.match(legacy, new RegExp(state));
  assert.match(legacy, /classification_reason text not null/i);
  assert.match(legacy, /evidence jsonb not null/i);
  assert.match(legacy, /resolution_status text not null default 'open'/i);
  assert.match(legacy, /do not infer one from dates or target_surveys/i);
  assert.doesNotMatch(legacy, /max_payable_days\s*:=|max_payable_survey_units\s*:=/i);
});

await ok('legacy backfill is deterministic, bounded and rerunnable', async () => {
  assert.match(legacy, /backfill_financial_legacy_exposures\(p_after_key text default null,p_limit integer default 500\)/i);
  assert.match(legacy, /least\(greatest\(coalesce\(p_limit,500\),1\),5000\)/i);
  assert.match(legacy, /'assignment:'\|\|w\.id::text/i);
  assert.match(legacy, /'commitment:'\|\|c\.id::text/i);
  assert.match(legacy, /'opportunity:'\|\|o\.id::text/i);
  assert.match(legacy, /on conflict\(source_key\) do nothing/i);
  assert.match(legacy, /on conflict\(event_key\) do nothing/i);
  assert.match(legacy, /order by source_key[\s\S]*limit batch_limit/i);
});

await ok('legacy backfill is operator-driven, auditable and creates no reservation authority', async () => {
  assert.match(legacy, /Backfill is intentionally operator-driven in Phase B/i);
  assert.doesNotMatch(legacy, /page:=app_private\.backfill_financial_legacy_exposures/i, 'schema migration must not run an unbounded all-data loop');
  assert.match(legacy, /'legacy-classified:'\|\|x\.source_key/i);
  assert.match(legacy, /'legacy_classified'/i);
  assert.doesNotMatch(legacy, /insert into public\.project_recruitment_envelopes/i);
  assert.doesNotMatch(legacy, /insert into public\.work_contract_reservations/i);
  assert.doesNotMatch(legacy, /insert into public\.work_amendment_funding_holds/i);
});

await ok('shadow foundation never presents a spendable/free reserve before controlled activation', async () => {
  assert.match(legacy, /classification='unknown_review_required' and resolution_status='open'/i);
  assert.match(legacy, /project_id=p_project and resolution_status='open' and \(currency is null or currency=currency_code\)/i);
  assert.match(legacy, /'foundation_authoritative',false/i);
  assert.match(legacy, /'legacy_backfill_required',true/i);
  assert.match(legacy, /'free_reserve_if_activated',null/i);
  assert.match(legacy, /'free_reserve_calculable',false/i);
});

await ok('phase-B documentation and database types are registered', async () => {
  for (const path of [
    'docs/PHASE-2.43.1-B.md','docs/RESERVATION-CONCURRENCY-PROTOCOL-2.43.1-B.md',
    'docs/UPGRADE-2.43.1-B.md','docs/VALIDATION-2.43.1-B.md','docs/VALIDATION-RESULTS-2.43.1-B.md'
  ]) assert.ok(read(path).length > 100, `missing/empty ${path}`);
  const types = read('src/lib/supabase/database.types.ts');
  for (const table of [
    'financial_mutation_requests','project_recruitment_envelopes','work_contract_reservations',
    'work_amendment_funding_holds','financial_reservation_events','financial_legacy_exposures'
  ]) assert.match(types, new RegExp(`${table}: \\{`));
  assert.match(types, /project_financial_reservation_foundation_status:/);
});

console.log(`\n${passed} FieldLance 2.43.1-B reservation foundation scenarios passed.`);
