-- H-r2.2 FL-F01 draft: only first admission changes. Monetary realization remains Phase E.
-- Invoker-only private helpers: called inside the existing locked SECURITY DEFINER bridge.
create function app_private.payable_prefix_fits_f01(p_caps integer[],p_counts integer[])
returns boolean language plpgsql immutable set search_path='' as $$
declare i integer; running bigint:=0;
begin
 if cardinality(p_caps) is null or cardinality(p_caps)=0 or cardinality(p_caps) is distinct from cardinality(p_counts) then return false; end if;
 for i in 1..cardinality(p_caps) loop
  if p_caps[i] is null or p_caps[i]<=0 or p_counts[i] is null or p_counts[i]<0 then return false; end if;
  running:=running+p_counts[i];
  -- A prospective reduction binds occupied intervals only.
  if p_counts[i]>0 and running>p_caps[i] then return false; end if;
 end loop;
 return true;
end;$$;

create function app_private.payable_interval_f01(p_starts date[],p_day date)
returns integer language sql immutable set search_path='' as $$
 select max(i) from generate_subscripts(p_starts,1) i where p_starts[i]<=p_day;
$$;

-- Verify source shape and historical snapshots, without rewriting them. Missing legacy
-- cap is accepted only for an existing durable admission with matching stored cap.
create function app_private.payable_terms_match_f01(u public.work_payable_units,w public.work_assignments,p_cap integer,p_existing boolean)
returns boolean language plpgsql stable set search_path='' as $$
declare expected jsonb;
begin
 if u.assignment_id is distinct from w.id or u.work_date is null or u.work_date not between w.start_date and w.end_date
   or u.currency is distinct from w.currency or u.source_kind is distinct from (case w.compensation_type when 'daily_rate' then 'day' when 'per_verified_survey' then 'survey' when 'fixed_assignment' then 'fixed' end)
   or w.responded_at is null or w.work_mode is distinct from 'paid' then return false; end if;
 expected:=app_private.payable_effective_terms(w,u.work_date);
 return coalesce(
  u.terms_snapshot->'assignment_id'=to_jsonb(w.id)
  and u.terms_snapshot->'organization_id'=to_jsonb(w.organization_id)
  and u.terms_snapshot->'project_id'=to_jsonb(w.survey_project_id)
  and u.terms_snapshot->'user_id'=to_jsonb(w.user_id)
  and u.terms_snapshot->>'compensation_type'=w.compensation_type
  and u.terms_snapshot->>'currency'=w.currency
  and u.terms_snapshot->'rate'=to_jsonb(u.rate)
  and expected->'rate'=to_jsonb(u.rate)
  and expected->'max_payable_units'=to_jsonb(p_cap)
  and ((u.terms_snapshot->'max_payable_units'=to_jsonb(p_cap)) or (p_existing and (u.terms_snapshot->>'max_payable_units') is null))
  and (u.terms_snapshot->>'amendment_id') is not distinct from (expected->>'amendment_id')
  and (u.terms_snapshot->>'effective_on') is not distinct from (expected->>'effective_on'),false);
end;$$;

create function app_private.validate_payable_admission_f01(p_unit uuid,p_reservation uuid,p_required numeric)
returns integer language plpgsql set search_path='' as $$
declare
 u public.work_payable_units; w public.work_assignments; r public.work_contract_reservations;
 x record; pending public.work_payable_units;
 starts date[]; caps integer[]; counts integer[]; proposed integer[]; priority integer[]; trial integer[];
 i integer; candidate_interval integer; earlier_amount numeric:=0;
begin
 select * into u from public.work_payable_units where id=p_unit;
 select * into w from public.work_assignments where id=u.assignment_id;
 select * into r from public.work_contract_reservations where id=p_reservation;
 if u.id is null or w.id is null or r.id is null or r.assignment_id is distinct from w.id
   or r.project_id is distinct from w.survey_project_id or r.organization_id is distinct from w.organization_id
   or r.currency is distinct from w.currency or r.compensation_type is distinct from w.compensation_type
   or r.activation_state is distinct from 'authoritative' or w.max_payable_units is null or w.max_payable_units<=0
   or r.max_payable_units is distinct from w.max_payable_units or p_required is null or p_required<0
 then raise exception 'PAYABLE_CAP_REVIEW_REQUIRED: inconsistent contract scope or base terms';end if;
 -- Private helper: the only caller is the existing bridge after its project-global,
 -- currency, unit and reservation locks. Do not call the lock/invalidation helper again.
 if exists(select 1 from public.work_contract_amendments a where a.assignment_id=w.id and a.status='accepted'
   and (a.effective_on<w.start_date or a.effective_on>w.end_date or a.responded_at is null))
 then raise exception 'PAYABLE_CAP_REVIEW_REQUIRED: ambiguous amendment timeline';end if;
 select array_agg(d order by d),array_agg(cap order by d) into starts,caps from (
  select w.start_date d,w.max_payable_units cap where not exists(select 1 from public.work_contract_amendments a where a.assignment_id=w.id and a.status='accepted' and a.effective_on=w.start_date)
  union all select a.effective_on,coalesce(a.max_payable_units,w.max_payable_units) from public.work_contract_amendments a where a.assignment_id=w.id and a.status='accepted'
 ) t;
 if w.compensation_type='fixed_assignment' and exists(select 1 from unnest(caps) c where c<>1) then
  raise exception 'PAYABLE_CAP_REVIEW_REQUIRED: fixed contract must authorize one entitlement';end if;
 counts:=array_fill(0,array[cardinality(caps)]);
 -- Verify durable admission scope, including misplaced authorization rows.
 if exists(select 1 from public.work_payable_authorizations a join public.work_payable_units v on v.id=a.unit_id
   where v.assignment_id=w.id and a.contract_reservation_id<>r.id) then
  raise exception 'PAYABLE_CAP_REVIEW_REQUIRED: admission scope drift';end if;
 for x in select a.unit_id,a.cap from public.work_payable_authorizations a where a.contract_reservation_id=r.id loop
  select * into pending from public.work_payable_units where id=x.unit_id;
  i:=app_private.payable_interval_f01(starts,pending.work_date);
  if i is null or x.cap is distinct from caps[i] or not app_private.payable_terms_match_f01(pending,w,caps[i],true) then
   raise exception 'PAYABLE_CAP_REVIEW_REQUIRED: historical admission terms require review';end if;
  counts[i]:=counts[i]+1;
 end loop;
 if not app_private.payable_prefix_fits_f01(caps,counts) then raise exception 'PAYABLE_CAP_REVIEW_REQUIRED: historical authorization exceeds terms';end if;
 candidate_interval:=app_private.payable_interval_f01(starts,u.work_date);
 if candidate_interval is null or not app_private.payable_terms_match_f01(u,w,caps[candidate_interval],false) then
  raise exception 'PAYABLE_CAP_REVIEW_REQUIRED: candidate snapshot does not match accepted terms';end if;
 proposed:=counts; proposed[candidate_interval]:=proposed[candidate_interval]+1;
 if not app_private.payable_prefix_fits_f01(caps,proposed) then
  raise exception 'PAYABLE_CAP_EXCEEDED: evidence retained; explicit authorization review required';end if;
 -- Fixed work has one entitlement. For dated work, protect earlier known verified
 -- pending evidence only; never approve it or create speculative reservations.
 if w.compensation_type<>'fixed_assignment' then
  priority:=counts;
  for pending in select v.* from public.work_payable_units v
   where v.assignment_id=w.id and v.work_date<u.work_date and v.eligible and v.status='pending'
   and not exists(select 1 from public.work_payable_authorizations a where a.unit_id=v.id)
   and not exists(select 1 from public.work_payable_events e where e.unit_id=v.id and e.kind in ('accrual','adjustment','payment','payment_reversal'))
   and ((v.source_kind='day' and exists(select 1 from public.assignment_work_sessions s
     where s.payable_unit_id=v.id and s.assignment_id=w.id and s.project_id=w.survey_project_id and s.organization_id=w.organization_id
      and s.worker_id=w.user_id and s.work_date=v.work_date and s.status='approved' and s.reviewed_by is not null and s.reviewed_by<>w.user_id
      and s.check_in_captured_at>=w.responded_at and (w.cancelled_at is null or s.check_in_captured_at<=w.cancelled_at)))
    or (v.source_kind='survey' and exists(select 1 from public.survey_responses s
     where s.id=v.response_id and s.project_id=w.survey_project_id and s.collector_id=w.user_id and s.status='approved'
      and s.reviewed_by is not null and s.reviewed_by<>s.collector_id and s.created_at>=w.responded_at
      and (w.cancelled_at is null or s.created_at<w.cancelled_at) and (s.created_at at time zone 'UTC')::date=v.work_date)))
   order by v.work_date
  loop
   i:=app_private.payable_interval_f01(starts,pending.work_date);
   if i is null or not app_private.payable_terms_match_f01(pending,w,caps[i],false) then
    raise exception 'PAYABLE_CAP_REVIEW_REQUIRED: earlier verified evidence terms require review';end if;
   trial:=priority; trial[i]:=trial[i]+1;
   -- Earlier evidence already beyond a contractual boundary does not invent capacity.
   if not app_private.payable_prefix_fits_f01(caps,trial) then continue;end if;
   priority:=trial; earlier_amount:=earlier_amount+pending.rate;
  end loop;
  priority[candidate_interval]:=priority[candidate_interval]+1;
  if not app_private.payable_prefix_fits_f01(caps,priority) then
   raise exception 'PAYABLE_CAP_PRIORITY: earlier verified evidence requires authorization review';end if;
  if earlier_amount>0 and earlier_amount+p_required>r.remaining_amount then
   raise exception 'INSUFFICIENT_CONTRACT_PROTECTION: earlier verified evidence requires funding review';end if;
 end if;
 return caps[candidate_interval];
end;$$;

revoke all on function app_private.payable_prefix_fits_f01(integer[],integer[]),app_private.payable_interval_f01(date[],date),app_private.payable_terms_match_f01(public.work_payable_units,public.work_assignments,integer,boolean),app_private.validate_payable_admission_f01(uuid,uuid,numeric) from public,anon,authenticated,service_role;

create or replace function app_private.reconcile_payable_finance_unit(p_unit uuid)
returns integer
language plpgsql
security definer
set search_path=''
as $$
declare
  u public.work_payable_units;
  w public.work_assignments;
  p public.survey_projects;
  e public.work_payable_events;
  existing public.finance_payable_event_links;
  approved numeric(20,4):=0;
  paid numeric(20,4):=0;
  approved_before numeric(20,4);
  paid_before numeric(20,4);
  committed_before numeric(20,4);
  committed_after numeric(20,4);
  spent_before numeric(20,4);
  spent_after numeric(20,4);
  delta_committed numeric(20,4);
  delta_spent numeric(20,4);
  delta_reserved numeric(20,4);
  reserved uuid;
  committed uuid;
  spent uuid;
  reserved_balance numeric(30,4);
  committed_balance numeric(30,4);
  spent_balance numeric(30,4);
  postings jsonb;
  journal uuid;
  processed integer:=0;
  reservation public.work_contract_reservations; unit_cap integer;
begin
  select * into u from public.work_payable_units where id=p_unit;
  select * into w from public.work_assignments where id=u.assignment_id;
  perform app_private.try_lock_project_financial_scope(w.survey_project_id,w.currency);
  select * into u from public.work_payable_units where id=p_unit for update;
  if not found then raise exception 'Payable unit not found';end if;

  select * into w from public.work_assignments where id=u.assignment_id;
  if not found or w.work_mode<>'paid' then raise exception 'Paid assignment required for finance bridge';end if;
  if upper(w.currency)<>upper(u.currency) then raise exception 'Payable unit and assignment currency mismatch';end if;

  select * into p from public.survey_projects where id=w.survey_project_id;
  if not found or p.organization_id<>w.organization_id then raise exception 'Payable project scope mismatch';end if;

  select * into reservation from public.work_contract_reservations where assignment_id=w.id and activation_state='authoritative' for update;
  if reservation.id is not null then
    perform app_private.restore_contract_protection(w.id);
    select * into reservation from public.work_contract_reservations where id=reservation.id;
  end if;

  reserved:=app_private.ensure_standard_finance_account(
    p.organization_id,p.id,'PROJECT:'||p.id::text||':RESERVED:'||upper(u.currency),
    'Project reserved funds · '||upper(u.currency),'asset','project_reserved',upper(u.currency)
  );
  committed:=app_private.ensure_standard_finance_account(
    p.organization_id,p.id,'PROJECT:'||p.id::text||':COMMITTED:'||upper(u.currency),
    'Project committed funds · '||upper(u.currency),'asset','project_committed',upper(u.currency)
  );
  spent:=app_private.ensure_standard_finance_account(
    p.organization_id,p.id,'PROJECT:'||p.id::text||':SPENT:'||upper(u.currency),
    'Project recognized spend · '||upper(u.currency),'expense','project_spent',upper(u.currency)
  );

  for e in
    select * from public.work_payable_events
    where unit_id=u.id
      and kind in ('accrual','adjustment','payment','payment_reversal')
    order by created_at,id
  loop
    approved_before:=approved;
    paid_before:=paid;
    committed_before:=greatest(approved_before-paid_before,0);
    spent_before:=paid_before;

    if e.kind in ('accrual','adjustment') then
      approved:=approved+e.amount;
    elsif e.kind='payment' then
      paid:=paid+e.amount;
    elsif e.kind='payment_reversal' then
      paid:=paid-e.amount;
    end if;

    if approved<0 or paid<0 then raise exception 'Payable event history produced an invalid negative balance';end if;
    committed_after:=greatest(approved-paid,0);
    spent_after:=paid;

    select * into existing from public.finance_payable_event_links where event_id=e.id;
    if found then
      if existing.unit_id<>u.id
        or existing.assignment_id<>u.assignment_id
        or existing.organization_id<>p.organization_id
        or existing.project_id<>p.id
        or existing.currency<>upper(u.currency)
        or existing.event_kind<>e.kind
        or existing.approved_before<>approved_before
        or existing.approved_after<>approved
        or existing.paid_before<>paid_before
        or existing.paid_after<>paid
        or existing.committed_before<>committed_before
        or existing.committed_after<>committed_after
        or existing.spent_before<>spent_before
        or existing.spent_after<>spent_after
      then raise exception 'Payable-finance reconciliation history drift detected';end if;
      continue;
    end if;

    delta_committed:=committed_after-committed_before;
    delta_spent:=spent_after-spent_before;
    delta_reserved:=-(delta_committed+delta_spent);

    if reservation.id is not null then
      if exists(select 1 from public.survey_projects where id=p.id and project_closure_state='fully_closed') then raise exception 'PROJECT_FULLY_CLOSED: financial correction required';end if;
      if reservation.status not in ('active','terminal_protected') then raise exception 'CONTRACT_PROTECTION_NOT_ACTIVE';end if;
      if approved>0 and not exists(select 1 from public.work_payable_authorizations where unit_id=u.id) then
        unit_cap:=app_private.validate_payable_admission_f01(u.id,reservation.id,greatest(-delta_reserved,0));
        insert into public.work_payable_authorizations(unit_id,contract_reservation_id,cap) values(u.id,reservation.id,unit_cap);
      end if;
      if delta_reserved<0 and reservation.remaining_amount < -delta_reserved then raise exception 'INSUFFICIENT_CONTRACT_PROTECTION: resolve authorized funding before approval';end if;
      if reservation.realized_amount-delta_reserved<0 then raise exception 'RESERVATION_REALIZATION_DRIFT';end if;
    end if;

    if delta_reserved=0 and delta_committed=0 and delta_spent=0 then
      insert into public.finance_payable_event_links(
        event_id,unit_id,assignment_id,organization_id,project_id,currency,event_kind,journal_id,bridge_status,
        approved_before,approved_after,paid_before,paid_after,committed_before,committed_after,spent_before,spent_after
      ) values(
        e.id,u.id,u.assignment_id,p.organization_id,p.id,upper(u.currency),e.kind,null,'no_movement',
        approved_before,approved,paid_before,paid,committed_before,committed_after,spent_before,spent_after
      );
      processed:=processed+1;
      continue;
    end if;

    perform id from public.finance_accounts where id in (reserved,committed,spent) order by id for update;
    reserved_balance:=coalesce(app_private.finance_account_balance_raw(reserved),0);
    committed_balance:=coalesce(app_private.finance_account_balance_raw(committed),0);
    spent_balance:=coalesce(app_private.finance_account_balance_raw(spent),0);

    if reserved_balance+delta_reserved<0 then raise exception 'Insufficient project reserved funds for payable commitment';end if;
    if committed_balance+delta_committed<0 then raise exception 'Project committed funding is below payable reconciliation requirement';end if;
    if spent_balance+delta_spent<0 then raise exception 'Project spent funding is below payable reversal requirement';end if;

    postings:='[]'::jsonb;
    if delta_reserved<>0 then
      postings:=postings||jsonb_build_array(jsonb_build_object(
        'account_id',reserved,
        'direction',case when delta_reserved>0 then 'debit' else 'credit' end,
        'amount',abs(delta_reserved),
        'memo',case when delta_reserved>0 then 'Return unused payable commitment to project reserve' else 'Consume project reserve for approved payable' end
      ));
    end if;
    if delta_committed<>0 then
      postings:=postings||jsonb_build_array(jsonb_build_object(
        'account_id',committed,
        'direction',case when delta_committed>0 then 'debit' else 'credit' end,
        'amount',abs(delta_committed),
        'memo',case when delta_committed>0 then 'Increase aggregate approved payable commitment' else 'Reduce aggregate approved payable commitment' end
      ));
    end if;
    if delta_spent<>0 then
      postings:=postings||jsonb_build_array(jsonb_build_object(
        'account_id',spent,
        'direction',case when delta_spent>0 then 'debit' else 'credit' end,
        'amount',abs(delta_spent),
        'memo',case when delta_spent>0 then 'Recognize recorded payable settlement as project spend' else 'Reverse recorded payable settlement from project spend' end
      ));
    end if;

    journal:=app_private.post_finance_journal_core(
      p.organization_id,p.id,'payable_finance_bridge',upper(u.currency),'work_payable_event',e.id::text,app_private.payable_finance_idempotency(e.id),
      'Bridge payable event '||e.kind||' for unit '||u.id::text,
      postings
    );

    insert into public.finance_payable_event_links(
      event_id,unit_id,assignment_id,organization_id,project_id,currency,event_kind,journal_id,bridge_status,
      approved_before,approved_after,paid_before,paid_after,committed_before,committed_after,spent_before,spent_after
    ) values(
      e.id,u.id,u.assignment_id,p.organization_id,p.id,upper(u.currency),e.kind,journal,'posted',
      approved_before,approved,paid_before,paid,committed_before,committed_after,spent_before,spent_after
    );
    if reservation.id is not null then
      update public.work_contract_reservations set remaining_amount=remaining_amount+delta_reserved,realized_amount=realized_amount-delta_reserved where id=reservation.id returning * into reservation;
      insert into public.financial_reservation_events(event_key,project_id,organization_id,currency,event_kind,amount,from_bucket,to_bucket,contract_reservation_id,source_kind,source_id,actor_id,detail)
      values('payable-realization:'||e.id,p.id,p.organization_id,u.currency,case when delta_reserved<0 then 'contract_realized' else 'correction' end,abs(delta_reserved),
       case when delta_reserved<0 then 'contract_reservation' when delta_reserved>0 then 'realized_payable' end,
       case when delta_reserved<0 then 'realized_payable' when delta_reserved>0 then 'contract_reservation' end,
       reservation.id,'work_payable_event',e.id,e.actor_id,jsonb_build_object('journal',journal,'unit',u.id,'reserve_delta',delta_reserved));
    end if;
    processed:=processed+1;
  end loop;

  update public.work_payable_finance_exceptions x set resolved_at=now() where x.assignment_id=w.id and x.resolved_at is null and exists(select 1 from public.finance_payable_event_links l where l.event_id=x.event_id);
  return processed;
end;
$$;
