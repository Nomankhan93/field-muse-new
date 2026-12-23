
import assert from 'node:assert/strict';
import { literal, query } from './hosted-release-guards2431h.mjs';

const immutable = [
  'finance_accounts', 'finance_journals', 'finance_postings', 'finance_payable_event_links',
  'work_payable_units', 'work_payable_events', 'work_payable_receipts',
];
const protection = [
  'work_contract_reservations', 'work_amendment_funding_holds', 'project_recruitment_envelopes',
  'work_payable_authorizations', 'work_payable_finance_exceptions', 'financial_reservation_events',
  'work_contract_finance_state', 'financial_legacy_exposures', 'project_closure_events',
];
const digest = expression => "encode(sha256(convert_to((" + expression + ")::text, 'UTF8')), 'hex')";
const fingerprint = (relation, projection = 'to_jsonb(r)') =>
  '(select jsonb_build_object(\'count\',count(*),\'sha256\',' + digest("coalesce(jsonb_agg(item order by item), '[]'::jsonb)")
  + ') from (select ' + projection + ' item from ' + relation + ' r) rows)';
const values = rows => rows.map(([key, value]) => literal(key) + ', ' + value).join(',\n');

const projectFields = "to_jsonb(r) - 'compensation_max_payable_units' - 'closure_version' - 'closure_financial_review_required'";
const opportunityFields = "to_jsonb(r) - 'max_payable_units_per_contract' - 'max_contract_amount' - 'funding_state'";
const assignmentFields = "to_jsonb(r) - 'max_payable_units' - 'max_contract_amount' - 'offer_expires_at'";
const amendmentFields = "to_jsonb(r) - 'max_payable_units' - 'expires_at' - 'financial_snapshot'";
const legacyClosure = "project_closure_state in ('financially_reconciled','fully_closed')";
const identities = predicate => "(select coalesce(jsonb_agg(id order by id),'[]'::jsonb) from public.survey_projects where " + predicate + ')';

// C1 retires existing automatic paid listings, creates one current replacement
// for each active paid project, and releases eligible legacy commitment metadata.
const activePaid = "select id from public.survey_projects where status='active' and work_mode='paid'";
const autoListing = "marketplace_origin='project_auto' and marketplace_current and survey_project_id in (" + activePaid + ")";
const releasesCommitment = `r.status in ('pending','active') and r.opportunity_id in (
  select id from public.work_opportunities where ${autoListing})
  and not exists (select from public.work_assignments w where w.opportunity_id=r.opportunity_id
    and w.status in ('offered','active','completed','cancelled'))`;
const expectedOpportunity = opportunityFields + ` || case when ${autoListing}
  then jsonb_build_object('marketplace_current',false,'applications_open',false,'status','closed','version',r.version+1)
  else '{}'::jsonb end`;
const expectedCommitment = `to_jsonb(r) || case when ${releasesCommitment}
  then jsonb_build_object('status','released','version',r.version+1,
    'release_reason',coalesce(nullif(r.release_reason,''),'Replaced by 2.43.1 recruitment envelope'))
    || case when r.released_at is null then jsonb_build_object('released_at',true) else '{}'::jsonb end
  else '{}'::jsonb end`;

const replacementIssues = `(select count(*) from public.survey_projects p where p.id in (${activePaid}) and
  (select count(*) from public.work_opportunities o where o.survey_project_id=p.id
    and o.marketplace_origin='project_auto' and o.marketplace_current)<>1)
  + (select count(*) from public.work_opportunities o join public.survey_projects p on p.id=o.survey_project_id
    where o.marketplace_origin='project_auto' and o.marketplace_current and p.id in (${activePaid}) and (
      o.organization_id is distinct from p.organization_id or o.work_mode is distinct from p.work_mode
      or o.payment_type is distinct from 'paid'
      or o.currency is distinct from p.compensation_currency or o.rate is distinct from p.compensation_rate
      or o.compensation_type is distinct from p.compensation_type
      or o.compensation_snapshot_version is distinct from p.compensation_version
      or o.max_payable_units_per_contract is distinct from p.compensation_max_payable_units
      or o.max_contract_amount is distinct from round(p.compensation_rate*p.compensation_max_payable_units,4)
      or (o.funding_state <> 'funded' and (o.status <> 'closed' or o.applications_open or o.publication_state <> 'draft'))))`;

const accountBalances = fingerprint(`(
  select a.organization_id,a.project_id,a.currency,a.id as account_id,
    coalesce(sum(p.amount) filter (where p.direction='debit'),0) as debit,
    coalesce(sum(p.amount) filter (where p.direction='credit'),0) as credit
  from public.finance_accounts a left join public.finance_postings p on p.account_id=a.id
  group by a.organization_id,a.project_id,a.currency,a.id
)`);

const liabilityBalances = fingerprint(`(
  select w.organization_id,w.survey_project_id as project_id,u.currency,w.id as assignment_id,
    sum(coalesce(t.entitlement,0)) as entitlement,sum(coalesce(t.paid,0)) as paid,
    sum(greatest(coalesce(t.entitlement,0)-coalesce(t.paid,0),0)) as outstanding
  from public.work_payable_units u join public.work_assignments w on w.id=u.assignment_id
  left join lateral (
    select sum(case when e.kind in ('accrual','adjustment') then e.amount else 0 end) as entitlement,
      sum(case when e.kind='payment' then e.amount when e.kind='payment_reversal' then -e.amount else 0 end) as paid
    from public.work_payable_events e where e.unit_id=u.id
  ) t on true
  group by w.organization_id,w.survey_project_id,u.currency,w.id
)`);

export function reconciliationSql(upgraded, baseline) {
  const opportunities = upgraded ? '(select * from public.work_opportunities where (' + autoListing + ') is not true)' : 'public.work_opportunities';
  const commitments = upgraded ? "to_jsonb(r) || case when " + literal(JSON.stringify(baseline.expected_release_timestamp_ids))
    + "::jsonb ? r.id::text then jsonb_build_object('released_at', r.released_at is not null) else '{}'::jsonb end" : expectedCommitment;
  const historical = immutable.map(name => [name, fingerprint('public.' + name)]);
  historical.push(['projects', fingerprint('public.survey_projects', projectFields)],
    ['opportunities', fingerprint(opportunities, upgraded ? opportunityFields : expectedOpportunity)],
    ['project_funding_commitments', fingerprint('public.project_funding_commitments', commitments)],
    ['assignments', fingerprint('public.work_assignments', assignmentFields)],
    ['amendments', fingerprint('public.work_contract_amendments', amendmentFields)],
    ['account_balances', accountBalances], ['liability_balances', liabilityBalances]);
  const pairs = [
    ['historical', 'jsonb_build_object(' + values(historical) + ')'],
    ['expected_review_ids', identities(legacyClosure)],
  ];
  if (!upgraded) pairs.push(
    ['raw_opportunities', fingerprint('public.work_opportunities')],
    ['raw_funding_commitments', fingerprint('public.project_funding_commitments')],
    ['expected_release_timestamp_ids',
      "(select coalesce(jsonb_agg(id order by id),'[]'::jsonb) from public.project_funding_commitments r where r.released_at is null and " + releasesCommitment + ')'],
  );
  if (upgraded) pairs.push(
    ['invalid_replacements', replacementIssues],
    ['actual_review_ids', identities('closure_financial_review_required')],
    ['invalid_fixed_caps', "(select count(*) from public.survey_projects where work_mode='paid' and compensation_type='fixed_assignment' and compensation_max_payable_units is distinct from 1)"],
    ['invalid_versions', '(select count(*) from public.survey_projects where closure_version < 1)'],
    ['new_records', 'jsonb_build_object(' + values(protection.map(name => [name, fingerprint('public.' + name)])) + ')'],
    ['inconsistent_currencies', `(select count(*) from public.work_payable_units u join public.work_assignments w on w.id=u.assignment_id where u.currency<>w.currency)
      + (select count(*) from public.finance_postings p join public.finance_accounts a on a.id=p.account_id
         join public.finance_journals j on j.id=p.journal_id where a.currency<>j.currency)`],
  );
  return 'select jsonb_build_object(' + values(pairs) + ');';
}

export function reconcileUpgrade(before, after) {
  assert.deepEqual(after.historical, before.historical, 'Historical account, ledger, payable, settlement or ownership evidence changed');
  assert.deepEqual(after.actual_review_ids, before.expected_review_ids, 'Closure review flags differ by project identity');
  assert.equal(after.invalid_replacements, 0, 'Paid marketplace rollover differs from the approved project scope');
  assert.equal(after.invalid_fixed_caps, 0);
  assert.equal(after.invalid_versions, 0);
  assert.equal(after.inconsistent_currencies, 0, 'Currency-specific liabilities are inconsistent');
  // The supported 00600 baseline has no authoritative post-B protection.
  for (const name of ['work_contract_reservations', 'work_amendment_funding_holds', 'work_payable_authorizations']) {
    assert.equal(after.new_records[name].count, 0, 'Upgrade fabricated authoritative protection: ' + name);
  }
}

export function reconciliation(target, upgraded, baseline) {
  return JSON.parse(query(target, reconciliationSql(upgraded, baseline)));
}
