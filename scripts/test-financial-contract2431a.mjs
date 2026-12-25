import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const enforce = process.argv.includes('--enforce');
const read = (path) => readFileSync(path, 'utf8');
const pkg = JSON.parse(read('package.json'));
const lock = JSON.parse(read('package-lock.json'));
const spec = JSON.parse(read('scripts/fixtures/financial-contract-spec2431a.json'));
const matrix = JSON.parse(read('scripts/fixtures/financial-contract-failure-matrix2431a.json'));
const migrationNames = readdirSync('supabase/migrations').filter((name) => name.endsWith('.sql')).sort();
const migrationText = new Map(migrationNames.map((name) => [name, read(`supabase/migrations/${name}`)]));

let passed = 0;
async function ok(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function latestDefinition(schema, name) {
  const pattern = new RegExp(`create\\s+(?:or\\s+replace\\s+)?function\\s+${escapeRegex(schema)}\\.${escapeRegex(name)}\\s*\\(`, 'ig');
  let winner = null;
  for (const migration of migrationNames) {
    const text = migrationText.get(migration);
    let match;
    while ((match = pattern.exec(text)) !== null) {
      const end = text.indexOf('$$;', match.index);
      if (end === -1) throw new Error(`Could not parse ${schema}.${name} in ${migration}`);
      winner = { migration, text: text.slice(match.index, end + 3) };
    }
  }
  assert.ok(winner, `Missing function ${schema}.${name}`);
  return winner;
}

function latestTableDefinition(schema, name) {
  const pattern = new RegExp(`create\\s+table\\s+${escapeRegex(schema)}\\.${escapeRegex(name)}\\s*\\(`, 'ig');
  let winner = null;
  for (const migration of migrationNames) {
    const text = migrationText.get(migration);
    let match;
    while ((match = pattern.exec(text)) !== null) {
      const end = text.indexOf(');', match.index);
      if (end === -1) throw new Error(`Could not parse table ${schema}.${name} in ${migration}`);
      winner = { migration, text: text.slice(match.index, end + 2) };
    }
  }
  assert.ok(winner, `Missing table ${schema}.${name}`);
  return winner;
}

const defs = {
  guard: latestDefinition('app_private', 'guard_paid_opportunity_funding').text,
  exposure: latestDefinition('app_private', 'project_offer_exposure').text,
  syncCommitment: latestDefinition('app_private', 'sync_project_funding_commitment_assignment').text,
  createAssignment: latestDefinition('public', 'create_work_assignment').text,
  respondAssignment: latestDefinition('public', 'respond_work_assignment').text,
  reserveFunding: latestDefinition('public', 'reserve_project_funding').text,
  releaseFunding: latestDefinition('public', 'release_project_funding').text,
  offerAmendment: latestDefinition('public', 'offer_work_amendment').text,
  respondAmendment: latestDefinition('public', 'respond_work_amendment').text,
  payableBridge: latestDefinition('app_private', 'reconcile_payable_finance_unit').text,
  claimPayable: latestDefinition('public', 'claim_work_payable').text,
  closureStatus: latestDefinition('public', 'project_closure_status').text,
  advanceClosure: latestDefinition('public', 'advance_project_closure').text,
  closureFinancialSnapshot: latestDefinition('app_private', 'project_closure_financial_snapshot').text,
  sweep: latestDefinition('public', 'sweep_expired_project_funding_commitments').text,
  commitmentTable: latestTableDefinition('public', 'project_funding_commitments').text,
  amendmentTable: latestTableDefinition('public', 'work_contract_amendments').text,
};

const allMigrations = migrationNames.map((name) => migrationText.get(name)).join('\n');
const countToken = (text, token) => (text.match(new RegExp(escapeRegex(token), 'gi')) ?? []).length;

const detectors = {
  publication_missing_account_bypass: () => /if\s+not\s+exists[\s\S]*PROJECT:[\s\S]*:RESERVED:[\s\S]*then\s+return\s+new/i.test(defs.guard),
  publication_exposure_ignores_unit_caps: () => /p_rate[\s\S]*p_required/i.test(defs.exposure) && !/max_payable|max_units|payable_units/i.test(defs.exposure),
  opportunity_commitment_is_single_aggregate_bucket: () => !(/project_recruitment_envelopes/i.test(allMigrations) && /work_contract_reservations/i.test(allMigrations) && /drop trigger if exists sync_project_funding_commitment_assignment on public\.work_assignments/i.test(allMigrations) && /create_paid_contract_reservation/i.test(allMigrations)),
  offer_path_has_no_contract_reservation: () => !(/create_paid_contract_reservation/i.test(allMigrations) && /create function public\.create_work_assignment\([\s\S]*p_max_payable_units integer[\s\S]*p_request uuid/i.test(allMigrations)),
  acceptance_has_no_hold_verification: () => !(/create function public\.respond_work_assignment\(p_id uuid,p_status text,p_version integer,p_request uuid\)/i.test(allMigrations) && /work_contract_reservations[\s\S]*assignment_offer_version/i.test(allMigrations)),
  release_checks_raw_reserved_balance_only: () => /reserved_balance\s*<\s*amount/i.test(defs.releaseFunding) && !/free[_ ]?reserve|project_funding_commitments|contract[_ ]?reservation|amendment[_ ]?hold/i.test(defs.releaseFunding),
  amendment_has_no_cap_or_incremental_hold: () => !/max_payable|max_units|funding|reservation|hold/i.test(defs.amendmentTable + '\n' + defs.offerAmendment + '\n' + defs.respondAmendment),
  closed_project_resolution_topup_blocked: () => /p\.status\s*<>\s*'active'[\s\S]*Active project required for new funding reservations/i.test(defs.reserveFunding),
  payable_bridge_not_linked_to_contract_protection: () => !/contract[_ ]?reservation|funding[_ ]?hold|reservation[_ ]?event|amendment[_ ]?hold/i.test(defs.payableBridge),
  fixed_entitlement_is_manual_and_not_closure_blocking: () => /when\s+'fixed_assignment'\s+then\s+'fixed'/i.test(defs.claimPayable) && !/fixed_assignment|unclaimed_fixed|fixed_entitlement/i.test(defs.closureStatus + '\n' + defs.advanceClosure + '\n' + defs.closureFinancialSnapshot),
  closure_is_pkr_only_and_version_unenforced: () => /project_payable_finance_reconciliation\s*\(\s*p\.id\s*,\s*'PKR'\s*\)/i.test(defs.closureStatus + '\n' + defs.advanceClosure) && countToken(defs.advanceClosure, 'p_version') === 1,
  sweep_limits_pending_before_release_eligibility: () => /c\.id\s+in\s*\(\s*select\s+id\s+from\s+public\.project_funding_commitments[\s\S]*status\s*=\s*'pending'[\s\S]*order\s+by\s+created_at[\s\S]*limit/i.test(defs.sweep),
  no_explicit_contract_liability_cap: () => !(/alter table public\.work_assignments[\s\S]*add column max_payable_units/i.test(allMigrations) && /FINITE_PAYABLE_CAP_REQUIRED/i.test(allMigrations)),
  offer_and_amendment_lack_payload_bound_request_identity: () => !/p_request|p_idempotency|request_id/i.test(defs.createAssignment) || !/p_request|p_idempotency|request_id/i.test(defs.offerAmendment),
};

await ok('2.43.1 financial contract specification remains registered across implementation phases', async () => {
  assert.match(pkg.version, /^(?:2\.43\.1(?:-[A-I])?(?:-r\d+)?|2\.44\.0|2\.45\.0)$/);
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages?.['']?.version, pkg.version);
  assert.equal(pkg.scripts['test:financial-contract-2431a'], 'node scripts/test-financial-contract2431a.mjs');
  assert.equal(pkg.scripts['test:financial-contract-enforce-2431a'], 'node scripts/test-financial-contract2431a.mjs --enforce');
  assert.ok(migrationNames.length >= spec.baseline.migration_count);
  assert.ok(migrationNames.includes(spec.baseline.migration_head));
});

await ok('financial specification freezes mandatory principles, rounding and compensation semantics', async () => {
  for (const key of [
    'finite_paid_liability', 'one_owner_per_protected_amount', 'no_double_money_move', 'currency_isolation',
    'exact_server_math', 'unknown_is_not_zero', 'evidence_survives_finance_failure', 'release_requires_proof',
    'idempotent_mutations', 'coordinated_activation'
  ]) assert.ok(spec.principles[key], `missing principle ${key}`);
  assert.equal(spec.rounding.accepted_compensation_rate_precision, 2);
  assert.equal(spec.rounding.ledger_amount_precision, 4);
  assert.equal(spec.compensation.fixed_assignment.maximum_units, 1);
  assert.equal(spec.compensation.per_verified_survey.operational_target_is_not_cap, true);
  assert.equal(spec.compensation.daily_rate.maximum_units_field, 'max_payable_days');
  assert.equal(spec.compensation.per_verified_survey.maximum_units_field, 'max_payable_survey_units');
});

await ok('financial specification freezes release, concurrency, idempotency and activation boundaries', async () => {
  assert.match(spec.release_conditions.payable_reversal, /does not imply release/i);
  assert.equal(spec.lock_protocol.target_order[0], 'project-and-currency serialization boundary');
  assert.match(spec.lock_protocol.compatibility_rule, /inventory existing source-row lock paths/i);
  assert.match(spec.idempotency.same_request_different_payload, /reject/i);
  assert.match(spec.activation.c1_c2_d_e_f, /must not be independently production-enabled/i);
  assert.ok(spec.legacy_states.includes('unknown_review_required'));
});

await ok('phase documentation is present and explicitly non-authoritative for production behavior', async () => {
  for (const path of [
    'docs/PHASE-2.43.1-A.md',
    'docs/FINANCIAL-CONTRACT-SPEC-2.43.1.md',
    'docs/FAILURE-MATRIX-2.43.1-A.md',
    'docs/UPGRADE-2.43.1-A.md',
    'docs/VALIDATION-2.43.1-A.md'
  ]) assert.equal(existsSync(path), true, `missing ${path}`);
  const phase = read('docs/PHASE-2.43.1-A.md');
  const contract = read('docs/FINANCIAL-CONTRACT-SPEC-2.43.1.md');
  assert.match(phase, /no database migration/i);
  assert.match(phase, /not production-certified/i);
  assert.match(contract, /unknown[^\n]*not[^\n]*zero/i);
  assert.match(contract, /Development phases[^\n]*production activation/i);
  assert.match(contract, /target_surveys[^\n]*not[^\n]*payment cap/i);
});

await ok('failure matrix is complete, unique and linked to frozen invariants', async () => {
  assert.ok(matrix.scenarios.length >= 14);
  assert.equal(new Set(matrix.scenarios.map((scenario) => scenario.id)).size, matrix.scenarios.length);
  for (const scenario of matrix.scenarios) {
    assert.ok(scenario.phase);
    assert.ok(Array.isArray(scenario.invariants) && scenario.invariants.length > 0);
    assert.equal(typeof detectors[scenario.detector], 'function', `${scenario.id} has unknown detector ${scenario.detector}`);
    for (const invariant of scenario.invariants) assert.ok(spec.principles[invariant], `${scenario.id} references unknown invariant ${invariant}`);
  }
});

const outcomes = [];
for (const scenario of matrix.scenarios) {
  const gap = Boolean(detectors[scenario.detector]());
  outcomes.push({ ...scenario, gap });
  console.log(`${gap ? 'GAP ' : 'CLOSED'} ${scenario.id} ${scenario.title} [${scenario.phase}]`);
}

const gaps = outcomes.filter((scenario) => scenario.gap);
const closed = outcomes.filter((scenario) => !scenario.gap);
console.log(`\nFinancial contract matrix: ${gaps.length} documented gap(s), ${closed.length} closed scenario(s).`);

if (enforce && gaps.length > 0) {
  console.error('\nENFORCEMENT FAILED: the following 2.43.1 acceptance scenarios are still open:');
  for (const scenario of gaps) console.error(`- ${scenario.id}: ${scenario.title}`);
  process.exit(1);
}

if (!enforce) {
  console.log('Characterization mode passes by design; use npm run test:financial-contract-enforce-2431a only when implementation phases are expected to close every scenario.');
}

console.log(`\n${passed} FieldLance 2.43.1-A specification scenarios passed.`);
