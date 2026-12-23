import assert from 'node:assert/strict';
import { literal, query } from './hosted-release-guards2431h.mjs';
import { reconciliationSql as legacySql, reconcileUpgrade as legacyCheck } from './release-reconciliation2431hr1.mjs';
import { cloneBaselines } from './release-clone-target2431hr1.mjs';
const common = ['finance_accounts','finance_journals','finance_postings','finance_payable_event_links','work_payable_units','work_payable_events','work_payable_receipts','work_opportunities','project_funding_commitments','work_assignments','work_amendment_funding_holds','project_recruitment_envelopes','financial_legacy_exposures','financial_mutation_requests'];
const later = ['work_contract_finance_state','work_payable_authorizations','work_payable_finance_exceptions','project_closure_events'];
const fp = sql => `(select jsonb_build_object('count',count(*),'sha256',encode(sha256(convert_to(coalesce(jsonb_agg(item order by item),'[]'::jsonb)::text,'UTF8')),'hex')) from (${sql}) census)`;
const table = (name, projection='to_jsonb(r)', where='true') => `select ${projection} item from public.${name} r where ${where}`;
const obj = pairs => 'jsonb_build_object('+pairs.map(([k,v])=>literal(k)+','+v).join(',')+')';
const closure = "r.project_closure_state in ('financially_reconciled','fully_closed')";
// Only the documented E adoption may change an authoritative 00650 reservation.
// All pre-existing monetary journals, identity, terms and unrelated rows must remain exact.
const adoption = `with candidates as (select r.*, w.status as assignment_status,
 (select coalesce(sum(greatest(x.approved_after,x.paid_after)),0)::numeric(20,4) from (
 select distinct on(l.unit_id) l.* from public.finance_payable_event_links l join public.work_payable_events e on e.id=l.event_id
 where l.assignment_id=r.assignment_id order by l.unit_id,e.created_at desc,e.id desc) x) amount,
 (select count(*) from public.work_payable_units u where u.assignment_id=r.assignment_id and exists(select 1 from public.work_payable_events e where e.unit_id=u.id and e.kind='accrual')) units
 from public.work_contract_reservations r join public.work_assignments w on w.id=r.assignment_id where r.activation_state='authoritative'),
 decisions as (select *, amount>remaining_amount or realized_amount<>0 or (amount>0 and status not in ('active','terminal_protected')) as review from candidates),
 expected as (select *, not review and amount>0 as move, not review and status='active' and assignment_status in ('completed','cancelled') as terminal from decisions) `;
const adoptionRows = sql => adoption + sql;
const closureEvents = `select jsonb_build_object('project_id',r.id,'organization_id',r.organization_id,'request_id',null,'event_type','upgrade_review_required','from_state',r.project_closure_state,'to_state',r.project_closure_state,'prior_version',1,'new_version',2,'reason','Pre-2.43.1-F financial closure requires all-currency reviewed certification','actor_id',null,'detail',jsonb_build_object('migration','20261013000690','historical_state_preserved',true)) item from public.survey_projects r where ${closure}`;
const noRows = "select '{}'::jsonb item where false";
const reservationProjection = `(case when coalesce(e.move,false) or coalesce(e.terminal,false) then to_jsonb(r)-'updated_at' else to_jsonb(r) end) || case when coalesce(e.move,false) then jsonb_build_object('remaining_amount',(r.remaining_amount-e.amount)::numeric(20,4),'realized_amount',e.amount) else '{}'::jsonb end || case when coalesce(e.terminal,false) then jsonb_build_object('status','terminal_protected') else '{}'::jsonb end || jsonb_build_object('version',r.version+coalesce(e.move::int,0)+coalesce(e.terminal::int,0))`;
const eventProjection = "to_jsonb(r) - 'id' - 'occurred_at'";
const expectedAdoptionEvents = adoptionRows(`select jsonb_build_object('event_key','payable-adoption:'||e.id,'project_id',e.project_id,'organization_id',e.organization_id,'currency',e.currency,'event_kind','contract_realized','amount',e.amount,'from_bucket','contract_reservation','to_bucket','realized_payable','envelope_id',null,'contract_reservation_id',e.id,'amendment_hold_id',null,'request_id',null,'source_kind',null,'source_id',null,'actor_id',null,'actor_kind','migration','legacy_exposure_id',null,'detail',jsonb_build_object('reason','Adopt verified pre-E bridge links without moving money')) item from expected e where e.move`);
const expectedState = adoptionRows(`select jsonb_build_object('assignment_id',e.assignment_id,'revision',1,'acknowledged_revision',null,'acknowledged_by',null,'acknowledged_at',null,'needs_review',e.review or e.units>e.max_payable_units,'reason',case when e.review then 'Existing bridge exposure requires reviewed adoption' when e.units>e.max_payable_units then 'Pre-E payable units exceed documented cap' end,'review_code',case when e.review or e.units>e.max_payable_units then 'legacy' end) item from expected e`);
const expectedAuth = adoptionRows(`select jsonb_build_object('unit_id',u.id,'contract_reservation_id',e.id,'cap',coalesce((u.terms_snapshot->>'max_payable_units')::integer,e.max_payable_units)) item from expected e join public.work_payable_units u on u.assignment_id=e.assignment_id where not e.review and exists(select 1 from public.work_payable_events v where v.unit_id=u.id and v.kind='accrual')`);
const mismatchChecks = `(select count(*) from public.work_contract_reservations where remaining_amount+realized_amount+released_amount<>authorized_amount) + (select count(*) from public.work_payable_units u join public.work_assignments w on w.id=u.assignment_id where u.currency<>w.currency) + (select count(*) from public.finance_postings p join public.finance_accounts a on a.id=p.account_id join public.finance_journals j on j.id=p.journal_id where a.currency<>j.currency)`;
export function reconciliationSql(baseline, upgraded, before) {
 assert.ok(Object.hasOwn(cloneBaselines,baseline),'Unsupported reconciliation baseline');
 if (baseline==='20261013000600') {
  const sql=legacySql(upgraded,before).replace(/;$/,'');
  return upgraded ? sql+" || jsonb_build_object('receipt_count',(select count(*) from app_private.project_closure_reopen_receipts)) ;" : sql+';';
 }
 const is650=baseline==='20261013000650';
 const pairs=common.map(name=>[name,fp(table(name))]);
 pairs.push(['amendments',fp(table('work_contract_amendments',is650&&!upgraded?"to_jsonb(r) || jsonb_build_object('max_payable_units',null,'expires_at',null,'financial_snapshot',null)":'to_jsonb(r)'))]);
 if (is650) {
  pairs.push(['projects',fp(table('survey_projects',upgraded?'to_jsonb(r)':`to_jsonb(r) || jsonb_build_object('closure_version',case when ${closure} then 2 else 1 end,'closure_financial_review_required',${closure})`))]);
  pairs.push(['reservations',fp(upgraded?table('work_contract_reservations',`case when ${literal(JSON.stringify(before.changed_reservations))}::jsonb ? r.id::text then to_jsonb(r)-'updated_at' else to_jsonb(r) end`):adoptionRows(`select ${reservationProjection} item from public.work_contract_reservations r left join expected e on e.id=r.id`))]);
  pairs.push(['reservation_events',fp(table('financial_reservation_events','to_jsonb(r)',upgraded?"event_key not like 'payable-adoption:%'":'true'))]);
  pairs.push(['adoption_events',fp(upgraded?table('financial_reservation_events',eventProjection,"event_key like 'payable-adoption:%'"):expectedAdoptionEvents)]);
  pairs.push(['finance_state',fp(upgraded?table('work_contract_finance_state',"to_jsonb(r) - 'updated_at'"):expectedState)]);
  pairs.push(['authorizations',fp(upgraded?table('work_payable_authorizations',"to_jsonb(r) - 'created_at'"):expectedAuth)]);
  pairs.push(['closure_events',fp(upgraded?table('project_closure_events',eventProjection):closureEvents)]);
  pairs.push(['exceptions',fp(upgraded?table('work_payable_finance_exceptions'):noRows)]);
 } else {
  pairs.push(['projects',fp(table('survey_projects'))]);
  for(const name of ['work_contract_reservations','financial_reservation_events',...later]) pairs.push([name,fp(table(name))]);
 }
 const result=[['historical',obj(pairs)],['inconsistent_currencies',mismatchChecks],['receipt_count',upgraded?'(select count(*) from app_private.project_closure_reopen_receipts)':'0']];
 if (is650&&!upgraded) result.push(['raw_baseline',obj(['survey_projects','work_contract_reservations','work_contract_amendments'].map(name=>[name,fp(table(name))]))],['changed_reservations','('+adoptionRows("select coalesce(jsonb_agg(id order by id),'[]'::jsonb) from expected where move or terminal")+')']);
 return 'select '+obj(result)+';';
}
export function reconcileUpgrade(baseline,before,after) {
 assert.ok(Object.hasOwn(cloneBaselines,baseline));
 if(baseline==='20261013000600') legacyCheck(before,after);
 else {
  assert.deepEqual(after.historical,before.historical,'Baseline-specific financial reconciliation differs');
  assert.equal(before.inconsistent_currencies,0,'Baseline financial inconsistency requires review');
  assert.equal(after.inconsistent_currencies,0,'Post-upgrade financial inconsistency');
 }
 assert.equal(after.receipt_count,0,'Upgrade must not invent replay receipts');
}
export function reconciliation(target,baseline,upgraded,before) {
 return JSON.parse(query(target,reconciliationSql(baseline,upgraded,before)));
}
export function reconciliationGuard(baseline,before) {
 const sql=reconciliationSql(baseline,true,before).replace(/;$/,'');
 let predicate;
 if(baseline==='20261013000600') predicate=`actual->'historical' is distinct from ${literal(JSON.stringify(before.historical))}::jsonb or actual->'actual_review_ids' is distinct from ${literal(JSON.stringify(before.expected_review_ids))}::jsonb or (actual->>'invalid_replacements')::int is distinct from 0 or (actual->>'invalid_fixed_caps')::int is distinct from 0 or (actual->>'invalid_versions')::int is distinct from 0 or (actual->>'inconsistent_currencies')::int is distinct from 0 or exists (select from jsonb_each(actual->'new_records') x where x.key in ('work_contract_reservations','work_amendment_funding_holds','work_payable_authorizations') and (x.value->>'count')::int is distinct from 0)`;
 else predicate=`actual->'historical' is distinct from ${literal(JSON.stringify(before.historical))}::jsonb or (actual->>'inconsistent_currencies')::int is distinct from 0`;
 return `do $clone$ declare actual jsonb := (${sql}); begin if ${predicate} or (actual->>'receipt_count')::int is distinct from 0 then raise exception 'Baseline-specific clone reconciliation failed'; end if; end $clone$;`;
}
