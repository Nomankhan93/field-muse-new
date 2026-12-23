-- FieldLance 2.43.1-F — All-Currency Closure & Concurrency Completion
-- Makes project financial closure currency-complete, versioned, permission-separated and
-- serialized with the authoritative reservation/payable mutation protocol.

alter table public.survey_projects
  add column closure_version integer not null default 1 check(closure_version>0),
  add column closure_financial_review_required boolean not null default false;

-- Pre-F financial closure was PKR-only. Preserve the historical state/timestamps but require
-- an explicit reviewed reopen/re-close before any existing financially-final state is certified.
update public.survey_projects
set closure_financial_review_required=true,
    closure_version=closure_version+1
where project_closure_state in ('financially_reconciled','fully_closed');

create table public.project_closure_events (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.survey_projects(id),
  organization_id uuid not null references public.organizations(id),
  request_id uuid unique,
  event_type text not null check(event_type in ('advanced','reopened','invalidated','upgrade_review_required')),
  from_state text not null check(from_state in ('open','collection_closed','operational_completed','financially_reconciled','fully_closed')),
  to_state text not null check(to_state in ('open','collection_closed','operational_completed','financially_reconciled','fully_closed')),
  prior_version integer not null check(prior_version>0),
  new_version integer not null check(new_version>prior_version),
  reason text not null check(length(reason) between 3 and 2000),
  actor_id uuid references public.accounts(id),
  detail jsonb not null default '{}'::jsonb check(jsonb_typeof(detail)='object'),
  occurred_at timestamptz not null default now()
);
create index project_closure_events_project on public.project_closure_events(project_id,occurred_at desc,id);
alter table public.project_closure_events enable row level security;
create policy project_closure_event_read on public.project_closure_events
  for select to authenticated using(app_private.can_read_project(project_id) or app_private.can_read_finance(organization_id));
revoke all on public.project_closure_events from public,anon,authenticated;
grant select on public.project_closure_events to authenticated;
grant all on public.project_closure_events to service_role;

create function app_private.protect_project_closure_events()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  raise exception 'Project closure events are append-only';
end;$$;
create trigger project_closure_events_append_only before update or delete on public.project_closure_events
for each row execute function app_private.protect_project_closure_events();

create table app_private.project_closure_finalization_guards (
  transaction_id bigint not null,
  project_id uuid not null references public.survey_projects(id),
  primary key(transaction_id,project_id)
);
revoke all on app_private.project_closure_finalization_guards from public,anon,authenticated;

insert into public.project_closure_events(project_id,organization_id,event_type,from_state,to_state,prior_version,new_version,reason,actor_id,detail)
select p.id,p.organization_id,'upgrade_review_required',p.project_closure_state,p.project_closure_state,
       p.closure_version-1,p.closure_version,
       'Pre-2.43.1-F financial closure requires all-currency reviewed certification',null,
       jsonb_build_object('migration','20261013000690','historical_state_preserved',true)
from public.survey_projects p
where p.closure_financial_review_required;

create function app_private.lock_project_closure_scope(p_project uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if p_project is null or not exists(select 1 from public.survey_projects where id=p_project) then raise exception 'Survey project not found';end if;
  perform pg_advisory_xact_lock(hashtextextended('fieldlance:closure:'||p_project::text,0));
end;$$;

create function app_private.try_lock_project_closure_scope(p_project uuid)
returns void language plpgsql security definer set search_path='' as $$
declare locked boolean;
begin
  if p_project is null or not exists(select 1 from public.survey_projects where id=p_project) then raise exception 'Survey project not found';end if;
  locked:=pg_try_advisory_xact_lock(hashtextextended('fieldlance:closure:'||p_project::text,0));
  if not locked then raise exception 'FINANCIAL_CONCURRENCY_RETRY: project closure or funding changed concurrently; reload and retry';end if;
end;$$;

-- Called only after the project-global closure lock has been acquired. Financial mutations
-- invalidate only financial finalization; operational evidence invalidates operational completion.
create function app_private.invalidate_project_closure(p_project uuid,p_scope text,p_reason text,p_nowait boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare p public.survey_projects;next_state text;next_version integer;reason text:=left(trim(coalesce(p_reason,'')),2000);
begin
  if exists(select 1 from app_private.project_closure_finalization_guards where transaction_id=txid_current() and project_id=p_project) then return;end if;
  if p_scope not in ('financial','operational') then raise exception 'Valid closure invalidation scope required';end if;
  if length(reason)<3 then reason:='Project obligation state changed';end if;
  begin
    if p_nowait then select * into p from public.survey_projects where id=p_project for update nowait;
    else select * into p from public.survey_projects where id=p_project for update;
    end if;
  exception when lock_not_available then
    raise exception 'FINANCIAL_CONCURRENCY_RETRY: project closure changed concurrently; reload and retry';
  end;
  if not found then raise exception 'Survey project not found';end if;
  if p.project_closure_state='fully_closed' then
    raise exception 'PROJECT_FULLY_CLOSED: audited financial reopening is required before changing project obligations';
  end if;
  next_state:=p.project_closure_state;
  if p_scope='financial' and p.project_closure_state='financially_reconciled' then next_state:='operational_completed';end if;
  if p_scope='operational' and p.project_closure_state in ('operational_completed','financially_reconciled') then next_state:='collection_closed';end if;
  next_version:=p.closure_version+1;
  update public.survey_projects set
    project_closure_state=next_state,
    operational_completed_at=case when next_state='collection_closed' then null else operational_completed_at end,
    financially_reconciled_at=case when next_state in ('collection_closed','operational_completed') then null else financially_reconciled_at end,
    fully_closed_at=null,
    closure_version=next_version,
    closure_financial_review_required=false
  where id=p.id;
  if next_state<>p.project_closure_state then
    insert into public.project_closure_events(project_id,organization_id,event_type,from_state,to_state,prior_version,new_version,reason,actor_id,detail)
    values(p.id,p.organization_id,'invalidated',p.project_closure_state,next_state,p.closure_version,next_version,reason,auth.uid(),jsonb_build_object('scope',p_scope));
    insert into public.audit_events(actor_id,organization_id,action,detail)
    values(auth.uid(),p.organization_id,'project_closure_invalidated',jsonb_build_object('project',p.id,'from',p.project_closure_state,'to',next_state,'scope',p_scope,'closure_version',next_version,'reason',reason));
  end if;
end;$$;

-- Every authoritative financial mutation now obtains project-global closure serialization before
-- the existing per-currency lock and bumps the closure version in the same transaction.
create or replace function app_private.lock_project_financial_scope(p_project uuid,p_currency text)
returns void language plpgsql security definer set search_path='' as $$
declare currency_code text:=app_private.financial_currency(p_currency);
begin
  perform app_private.lock_project_closure_scope(p_project);
  perform app_private.invalidate_project_closure(p_project,'financial','Financial obligation state changed',false);
  perform pg_advisory_xact_lock(hashtextextended('fieldlance:financial:'||p_project::text||':'||currency_code,0));
end;$$;

create or replace function app_private.lock_project_financial_scopes(p_project uuid,p_currencies text[])
returns void language plpgsql security definer set search_path='' as $$
declare currency_code text;
begin
  perform app_private.lock_project_closure_scope(p_project);
  perform app_private.invalidate_project_closure(p_project,'financial','Financial obligation state changed',false);
  if p_currencies is null or cardinality(p_currencies)=0 then raise exception 'At least one financial currency required';end if;
  for currency_code in
    select distinct app_private.financial_currency(currency_value) from unnest(p_currencies) as u(currency_value) order by 1
  loop
    perform pg_advisory_xact_lock(hashtextextended('fieldlance:financial:'||p_project::text||':'||currency_code,0));
  end loop;
end;$$;

create or replace function app_private.try_lock_project_financial_scope(p_project uuid,p_currency text)
returns void language plpgsql security definer set search_path='' as $$
declare currency_code text:=app_private.financial_currency(p_currency);locked boolean;
begin
  perform app_private.try_lock_project_closure_scope(p_project);
  perform app_private.invalidate_project_closure(p_project,'financial','Financial evidence or obligation changed',true);
  locked:=pg_try_advisory_xact_lock(hashtextextended('fieldlance:financial:'||p_project::text||':'||currency_code,0));
  if not locked then raise exception 'FINANCIAL_CONCURRENCY_RETRY: project funding changed concurrently; reload and retry';end if;
end;$$;

-- Non-financial project evidence also participates in the project-global closure lock. This keeps
-- operational-completion/final-close races safe without exposing finance data to project managers.
create function app_private.touch_operational_closure(p_project uuid,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from app_private.project_closure_finalization_guards where transaction_id=txid_current() and project_id=p_project) then return;end if;
  perform app_private.try_lock_project_closure_scope(p_project);
  perform app_private.invalidate_project_closure(p_project,'operational',p_reason,true);
end;$$;

create function app_private.work_assignment_closure_touch() returns trigger language plpgsql security definer set search_path='' as $$
begin perform app_private.touch_operational_closure(new.survey_project_id,'Assignment state changed');return new;end;$$;
create trigger work_assignment_closure_touch after insert or update on public.work_assignments for each row execute function app_private.work_assignment_closure_touch();

create function app_private.survey_response_closure_touch() returns trigger language plpgsql security definer set search_path='' as $$
begin perform app_private.touch_operational_closure(new.project_id,'Survey evidence changed');return new;end;$$;
create trigger survey_response_closure_touch after insert or update on public.survey_responses for each row execute function app_private.survey_response_closure_touch();

create function app_private.attendance_closure_touch() returns trigger language plpgsql security definer set search_path='' as $$
declare project_id uuid;
begin select survey_project_id into project_id from public.work_assignments where id=new.assignment_id;perform app_private.touch_operational_closure(project_id,'Attendance evidence changed');return new;end;$$;
create trigger attendance_closure_touch after insert or update on public.assignment_work_sessions for each row execute function app_private.attendance_closure_touch();

-- Direct/general finance journals and legacy commitment changes may bypass the newer reservation
-- RPCs, so they also invalidate readiness under the project-global lock.
create function app_private.finance_journal_closure_touch() returns trigger language plpgsql security definer set search_path='' as $$
begin if new.project_id is not null then perform app_private.try_lock_project_closure_scope(new.project_id);perform app_private.invalidate_project_closure(new.project_id,'financial','Project finance journal posted',true);end if;return new;end;$$;
create trigger finance_journal_closure_touch after insert on public.finance_journals for each row execute function app_private.finance_journal_closure_touch();

create function app_private.legacy_commitment_closure_touch() returns trigger language plpgsql security definer set search_path='' as $$
begin perform app_private.try_lock_project_closure_scope(new.project_id);perform app_private.invalidate_project_closure(new.project_id,'financial','Legacy project funding commitment changed',true);return new;end;$$;
create trigger legacy_commitment_closure_touch after insert or update on public.project_funding_commitments for each row execute function app_private.legacy_commitment_closure_touch();

create function app_private.project_closure_currencies(p_project uuid)
returns text[] language sql stable security definer set search_path='' as $$
  select coalesce(array_agg(currency order by currency),array[]::text[])
  from (
    select distinct upper(trim(currency)) currency from (
      select r.currency from public.work_contract_reservations r where r.project_id=p_project
      union all select e.currency from public.project_recruitment_envelopes e where e.project_id=p_project
      union all select h.currency from public.work_amendment_funding_holds h where h.project_id=p_project
      union all select w.currency from public.work_assignments w where w.survey_project_id=p_project and w.work_mode='paid'
      union all select u.currency from public.work_payable_units u join public.work_assignments w on w.id=u.assignment_id where w.survey_project_id=p_project
      union all select l.currency from public.finance_payable_event_links l where l.project_id=p_project
      union all select a.currency from public.finance_accounts a where a.project_id=p_project
      union all select j.currency from public.finance_journals j where j.project_id=p_project
      union all select x.currency from public.financial_reservation_events x where x.project_id=p_project and x.currency is not null
      union all select c.currency from public.project_funding_commitments c where c.project_id=p_project
      union all select o.currency from public.work_opportunities o where o.survey_project_id=p_project and o.currency is not null
      union all select p.compensation_currency from public.survey_projects p where p.id=p_project and p.work_mode='paid' and p.compensation_currency is not null
    ) raw
    where currency is not null and upper(trim(currency)) ~ '^[A-Z]{3}$'
  ) currencies
$$;

create function app_private.project_closure_financial_snapshot(p_project uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  p public.survey_projects;currencies text[];currency_code text;rec jsonb;snap jsonb;blockers jsonb:='[]'::jsonb;currency_rows jsonb:='[]'::jsonb;
  legacy_count integer:=0;pending_count integer;pending_amount numeric(30,4);envelope_amount numeric(30,4);contract_amount numeric(30,4);amendment_amount numeric(30,4);
  payable_pending_count integer;unpaid_count integer;unpaid_amount numeric(30,4);overpaid_count integer;overpaid_amount numeric(30,4);review_count integer;exception_count integer;
  ack_count integer;unclaimed_fixed integer;unresolved_attendance integer;unresolved_surveys integer;pending_amendment_count integer;started_requests integer;free_reserve numeric(30,4);
  unmatched boolean;unbridged integer;reconciled_ready boolean;fully_ready boolean;
begin
  select * into p from public.survey_projects where id=p_project;
  if not found then raise exception 'Survey project not found';end if;
  if not app_private.can_read_finance(p.organization_id) then raise exception 'Organization finance access required';end if;
  currencies:=app_private.project_closure_currencies(p.id);
  legacy_count:=app_private.project_unprotected_legacy_paid_count(p.id);
  if legacy_count>0 then blockers:=blockers||jsonb_build_array(jsonb_build_object('category','legacy_funding_review','currency',null,'count',legacy_count,'amount',null,'blocks',jsonb_build_array('financially_reconciled','fully_closed'),'navigation',jsonb_build_object('page','Workforce payables','project_id',p.id)));end if;
  if p.closure_financial_review_required then blockers:=blockers||jsonb_build_array(jsonb_build_object('category','pre_f_closure_review_required','currency',null,'count',1,'amount',null,'blocks',jsonb_build_array('financially_reconciled','fully_closed'),'navigation',jsonb_build_object('page','Project funding','project_id',p.id)));end if;

  foreach currency_code in array currencies loop
    rec:=public.project_payable_finance_reconciliation(p.id,currency_code);
    snap:=app_private.financial_reservation_snapshot(p.id,currency_code);
    unmatched:=coalesce((rec->>'matched')::boolean,false) is not true;
    unbridged:=coalesce((rec->>'unbridged_events')::integer,0);

    select count(*)::integer,coalesce(sum(amount),0) into pending_count,pending_amount
    from public.project_funding_commitments where project_id=p.id and currency=currency_code and status in ('pending','active');
    select coalesce(sum(remaining_amount),0) into envelope_amount from public.project_recruitment_envelopes where project_id=p.id and currency=currency_code and activation_state='authoritative' and status in ('funded','active','exhausted');
    select coalesce(sum(remaining_amount),0) into contract_amount from public.work_contract_reservations where project_id=p.id and currency=currency_code and activation_state='authoritative' and status in ('offered','active','terminal_protected');
    select coalesce(sum(remaining_amount),0) into amendment_amount from public.work_amendment_funding_holds where project_id=p.id and currency=currency_code and activation_state='authoritative' and status='offered';
    select count(*)::integer into payable_pending_count from public.work_payable_units u join public.work_assignments w on w.id=u.assignment_id where w.survey_project_id=p.id and upper(u.currency)=currency_code and u.status in ('pending','disputed');
    with unit_totals as (
      select u.id,
        coalesce(sum(e.amount) filter(where e.kind in ('accrual','adjustment')),0)::numeric(30,4) approved,
        coalesce(sum(case when e.kind='payment' then e.amount when e.kind='payment_reversal' then -e.amount else 0 end),0)::numeric(30,4) paid
      from public.work_payable_units u join public.work_assignments w on w.id=u.assignment_id left join public.work_payable_events e on e.unit_id=u.id
      where w.survey_project_id=p.id and upper(u.currency)=currency_code group by u.id
    ) select count(*) filter(where approved>paid)::integer,coalesce(sum(greatest(approved-paid,0)),0),count(*) filter(where paid>approved)::integer,coalesce(sum(greatest(paid-approved,0)),0)
      into unpaid_count,unpaid_amount,overpaid_count,overpaid_amount from unit_totals;
    select count(*)::integer into review_count from public.work_contract_finance_state s join public.work_assignments w on w.id=s.assignment_id where w.survey_project_id=p.id and upper(w.currency)=currency_code and s.needs_review;
    select count(*)::integer into exception_count from public.work_payable_finance_exceptions x join public.work_assignments w on w.id=x.assignment_id where w.survey_project_id=p.id and upper(w.currency)=currency_code and x.resolved_at is null;
    select count(*)::integer into ack_count from public.work_assignments w join public.work_contract_reservations r on r.assignment_id=w.id and r.activation_state='authoritative' left join public.work_contract_finance_state s on s.assignment_id=w.id
      where w.survey_project_id=p.id and upper(r.currency)=currency_code and w.status in ('completed','cancelled') and r.status<>'settled' and (s.acknowledged_revision is distinct from s.revision or s.acknowledged_by is distinct from w.user_id);
    select count(*)::integer into unclaimed_fixed from public.work_assignments w where w.survey_project_id=p.id and w.work_mode='paid' and upper(w.currency)=currency_code and w.compensation_type='fixed_assignment'
      and (w.status='completed' or (w.status='cancelled' and w.cancelled_at is not null and (w.cancelled_at at time zone 'UTC')::date>=w.start_date))
      and not exists(select 1 from public.work_payable_units u where u.assignment_id=w.id and u.source_kind='fixed');
    select count(*)::integer into unresolved_attendance from public.assignment_work_sessions s join public.work_assignments w on w.id=s.assignment_id
      where w.survey_project_id=p.id and w.work_mode='paid' and upper(w.currency)=currency_code and (s.status in ('open','submitted','correction_required') or (s.status='approved' and s.payable_unit_id is null));
    select count(*)::integer into pending_amendment_count from public.work_contract_amendments a join public.work_assignments w on w.id=a.assignment_id where w.survey_project_id=p.id and w.work_mode='paid' and upper(w.currency)=currency_code and a.status='offered';
    select count(*)::integer into unresolved_surveys from public.survey_responses x where x.project_id=p.id and exists(
      select 1 from public.work_assignments w where w.survey_project_id=p.id and w.user_id=x.collector_id and w.work_mode='paid' and w.compensation_type='per_verified_survey' and upper(w.currency)=currency_code and w.responded_at is not null
      and (x.created_at at time zone 'UTC')::date between w.start_date and w.end_date)
      and (x.status in ('draft','submitted','correction_required') or (x.status='approved' and not exists(select 1 from public.work_payable_units u where u.response_id=x.id)));
    select count(*)::integer into started_requests from public.financial_mutation_requests where project_id=p.id and currency=currency_code and status='started';
    free_reserve:=app_private.project_authoritative_free_reserve(p.id,currency_code);

    if unbridged>0 then blockers:=blockers||jsonb_build_array(jsonb_build_object('category','unbridged_payable_events','currency',currency_code,'count',unbridged,'amount',null,'blocks',jsonb_build_array('financially_reconciled','fully_closed'),'navigation',jsonb_build_object('page','Project funding','project_id',p.id,'currency',currency_code)));end if;
    if unmatched then blockers:=blockers||jsonb_build_array(jsonb_build_object('category','finance_reconciliation_mismatch','currency',currency_code,'count',1,'amount',null,'blocks',jsonb_build_array('financially_reconciled','fully_closed'),'navigation',jsonb_build_object('page','Project funding','project_id',p.id,'currency',currency_code)));end if;
    if pending_count>0 then blockers:=blockers||jsonb_build_array(jsonb_build_object('category','legacy_pending_funding_commitments','currency',currency_code,'count',pending_count,'amount',pending_amount,'blocks',jsonb_build_array('financially_reconciled','fully_closed'),'navigation',jsonb_build_object('page','Project funding','project_id',p.id,'currency',currency_code)));end if;
    if envelope_amount>0 then blockers:=blockers||jsonb_build_array(jsonb_build_object('category','recruitment_hold_remaining','currency',currency_code,'count',1,'amount',envelope_amount,'blocks',jsonb_build_array('financially_reconciled','fully_closed'),'navigation',jsonb_build_object('page','Project funding','project_id',p.id,'currency',currency_code)));end if;
    if contract_amount>0 then blockers:=blockers||jsonb_build_array(jsonb_build_object('category','contract_protection_remaining','currency',currency_code,'count',1,'amount',contract_amount,'blocks',jsonb_build_array('financially_reconciled','fully_closed'),'navigation',jsonb_build_object('page','Workforce payables','project_id',p.id,'currency',currency_code)));end if;
    if amendment_amount>0 then blockers:=blockers||jsonb_build_array(jsonb_build_object('category','amendment_hold_remaining','currency',currency_code,'count',1,'amount',amendment_amount,'blocks',jsonb_build_array('financially_reconciled','fully_closed'),'navigation',jsonb_build_object('page','Workforce payables','project_id',p.id,'currency',currency_code)));end if;
    if payable_pending_count>0 then blockers:=blockers||jsonb_build_array(jsonb_build_object('category','pending_or_disputed_payables','currency',currency_code,'count',payable_pending_count,'amount',null,'blocks',jsonb_build_array('financially_reconciled','fully_closed'),'navigation',jsonb_build_object('page','Workforce payables','project_id',p.id,'currency',currency_code)));end if;
    if overpaid_count>0 then blockers:=blockers||jsonb_build_array(jsonb_build_object('category','overpaid_balance_requires_correction','currency',currency_code,'count',overpaid_count,'amount',overpaid_amount,'blocks',jsonb_build_array('financially_reconciled','fully_closed'),'navigation',jsonb_build_object('page','Workforce payables','project_id',p.id,'currency',currency_code)));end if;
    if review_count>0 then blockers:=blockers||jsonb_build_array(jsonb_build_object('category','contract_finance_review_required','currency',currency_code,'count',review_count,'amount',null,'blocks',jsonb_build_array('financially_reconciled','fully_closed'),'navigation',jsonb_build_object('page','Workforce payables','project_id',p.id,'currency',currency_code)));end if;
    if exception_count>0 then blockers:=blockers||jsonb_build_array(jsonb_build_object('category','payable_finance_exception','currency',currency_code,'count',exception_count,'amount',null,'blocks',jsonb_build_array('financially_reconciled','fully_closed'),'navigation',jsonb_build_object('page','Workforce payables','project_id',p.id,'currency',currency_code)));end if;
    if ack_count>0 then blockers:=blockers||jsonb_build_array(jsonb_build_object('category','worker_evidence_acknowledgment_required','currency',currency_code,'count',ack_count,'amount',null,'blocks',jsonb_build_array('financially_reconciled','fully_closed'),'navigation',jsonb_build_object('page','Workforce payables','project_id',p.id,'currency',currency_code)));end if;
    if unclaimed_fixed>0 then blockers:=blockers||jsonb_build_array(jsonb_build_object('category','unclaimed_fixed_entitlement','currency',currency_code,'count',unclaimed_fixed,'amount',null,'blocks',jsonb_build_array('financially_reconciled','fully_closed'),'navigation',jsonb_build_object('page','Workforce payables','project_id',p.id,'currency',currency_code)));end if;
    if unresolved_attendance>0 then blockers:=blockers||jsonb_build_array(jsonb_build_object('category','unresolved_attendance','currency',currency_code,'count',unresolved_attendance,'amount',null,'blocks',jsonb_build_array('financially_reconciled','fully_closed'),'navigation',jsonb_build_object('page','Attendance','project_id',p.id,'currency',currency_code)));end if;
    if pending_amendment_count>0 then blockers:=blockers||jsonb_build_array(jsonb_build_object('category','pending_contract_amendment','currency',currency_code,'count',pending_amendment_count,'amount',null,'blocks',jsonb_build_array('financially_reconciled','fully_closed'),'navigation',jsonb_build_object('page','Workforce payables','project_id',p.id,'currency',currency_code)));end if;
    if unresolved_surveys>0 then blockers:=blockers||jsonb_build_array(jsonb_build_object('category','unresolved_survey_evidence','currency',currency_code,'count',unresolved_surveys,'amount',null,'blocks',jsonb_build_array('financially_reconciled','fully_closed'),'navigation',jsonb_build_object('page','Survey responses','project_id',p.id,'currency',currency_code)));end if;
    if started_requests>0 then blockers:=blockers||jsonb_build_array(jsonb_build_object('category','incomplete_financial_request','currency',currency_code,'count',started_requests,'amount',null,'blocks',jsonb_build_array('financially_reconciled','fully_closed'),'navigation',jsonb_build_object('page','Project funding','project_id',p.id,'currency',currency_code)));end if;
    if free_reserve<0 then blockers:=blockers||jsonb_build_array(jsonb_build_object('category','funding_shortfall','currency',currency_code,'count',1,'amount',abs(free_reserve),'blocks',jsonb_build_array('financially_reconciled','fully_closed'),'navigation',jsonb_build_object('page','Project funding','project_id',p.id,'currency',currency_code)));end if;
    if unpaid_count>0 and unpaid_amount>0 then blockers:=blockers||jsonb_build_array(jsonb_build_object('category','funded_unpaid_liability','currency',currency_code,'count',unpaid_count,'amount',unpaid_amount,'blocks',jsonb_build_array('fully_closed'),'navigation',jsonb_build_object('page','Workforce payables','project_id',p.id,'currency',currency_code)));end if;
    if free_reserve>0 then blockers:=blockers||jsonb_build_array(jsonb_build_object('category','residual_free_reserve','currency',currency_code,'count',1,'amount',free_reserve,'blocks',jsonb_build_array('fully_closed'),'navigation',jsonb_build_object('page','Project funding','project_id',p.id,'currency',currency_code)));end if;

    currency_rows:=currency_rows||jsonb_build_array(jsonb_build_object(
      'currency',currency_code,'matched',not unmatched,'unbridged_events',unbridged,
      'approved_entitlement',(rec->>'approved_entitlement')::numeric,'recorded_payments',(rec->>'recorded_payments')::numeric,
      'finance_reserved',(rec->>'finance_reserved')::numeric,'finance_committed',(rec->>'finance_committed')::numeric,'finance_spent',(rec->>'finance_spent')::numeric,
      'recruitment_hold',envelope_amount,'contract_hold',contract_amount,'amendment_hold',amendment_amount,'free_reserve',free_reserve,
      'unpaid_liability',unpaid_amount,'overpaid_balance',overpaid_amount,'pending_amendments',pending_amendment_count));
  end loop;

  select not exists(select 1 from jsonb_array_elements(blockers) b where (b->'blocks') ? 'financially_reconciled') into reconciled_ready;
  select not exists(select 1 from jsonb_array_elements(blockers) b where (b->'blocks') ? 'fully_closed') into fully_ready;
  return jsonb_build_object('currencies',currency_rows,'blockers',blockers,'financially_reconciled_ready',reconciled_ready,'fully_closed_ready',fully_ready);
end;$$;

create or replace function public.project_closure_status(p_project uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  p public.survey_projects;operational_blockers jsonb:='[]'::jsonb;financial jsonb:=null;all_blockers jsonb:='[]'::jsonb;
  active_assignments integer;unresolved_responses integer;unresolved_attendance integer;pending_recruitment integer;finance_access boolean;reconciled_ready boolean:=false;fully_ready boolean:=false;
begin
  select * into p from public.survey_projects where id=p_project;if not found then raise exception 'Survey project not found';end if;
  if not app_private.can_read_project(p.id) and not app_private.can_read_finance(p.organization_id) then raise exception 'Project access required';end if;
  select count(*)::integer into active_assignments from public.work_assignments where survey_project_id=p.id and status in ('offered','active');
  select count(*)::integer into unresolved_responses from public.survey_responses where project_id=p.id and status in ('draft','submitted','correction_required');
  select count(*)::integer into unresolved_attendance from public.assignment_work_sessions s join public.work_assignments w on w.id=s.assignment_id where w.survey_project_id=p.id and s.status in ('open','submitted','correction_required');
  select (
    (select count(*) from public.work_applications a join public.work_opportunities o on o.id=a.opportunity_id where o.survey_project_id=p.id and a.status in ('pending','shortlisted','selected')) +
    (select count(*) from public.work_invitations i join public.work_opportunities o on o.id=i.opportunity_id where o.survey_project_id=p.id and i.status in ('pending','accepted'))
  )::integer into pending_recruitment;
  if active_assignments>0 then operational_blockers:=operational_blockers||jsonb_build_array(jsonb_build_object('category','active_or_offered_assignments','currency',null,'count',active_assignments,'amount',null,'blocks',jsonb_build_array('operational_completed','financially_reconciled','fully_closed'),'navigation',jsonb_build_object('page','Project team','project_id',p.id)));end if;
  if unresolved_responses>0 then operational_blockers:=operational_blockers||jsonb_build_array(jsonb_build_object('category','unresolved_project_responses','currency',null,'count',unresolved_responses,'amount',null,'blocks',jsonb_build_array('operational_completed','financially_reconciled','fully_closed'),'navigation',jsonb_build_object('page','Survey responses','project_id',p.id)));end if;
  if pending_recruitment>0 then operational_blockers:=operational_blockers||jsonb_build_array(jsonb_build_object('category','unresolved_recruitment_items','currency',null,'count',pending_recruitment,'amount',null,'blocks',jsonb_build_array('operational_completed','financially_reconciled','fully_closed'),'navigation',jsonb_build_object('page','Recruitment','project_id',p.id)));end if;
  if unresolved_attendance>0 then operational_blockers:=operational_blockers||jsonb_build_array(jsonb_build_object('category','unresolved_project_attendance','currency',null,'count',unresolved_attendance,'amount',null,'blocks',jsonb_build_array('operational_completed','financially_reconciled','fully_closed'),'navigation',jsonb_build_object('page','Attendance','project_id',p.id)));end if;
  finance_access:=app_private.can_read_finance(p.organization_id);
  if finance_access then
    financial:=app_private.project_closure_financial_snapshot(p.id);
    all_blockers:=operational_blockers||(financial->'blockers');
    reconciled_ready:=jsonb_array_length(operational_blockers)=0 and coalesce((financial->>'financially_reconciled_ready')::boolean,false);
    fully_ready:=jsonb_array_length(operational_blockers)=0 and coalesce((financial->>'fully_closed_ready')::boolean,false);
  else
    all_blockers:=operational_blockers||jsonb_build_array(jsonb_build_object('category','finance_permission_required_for_financial_details','currency',null,'count',null,'amount',null,'blocks',jsonb_build_array('financially_reconciled','fully_closed'),'navigation',jsonb_build_object('page','Project funding','project_id',p.id)));
  end if;
  return jsonb_build_object(
    'project_id',p.id,'state',p.project_closure_state,'status',p.status,'closure_version',p.closure_version,
    'collection_closed_at',p.collection_closed_at,'operational_completed_at',p.operational_completed_at,'financially_reconciled_at',p.financially_reconciled_at,'fully_closed_at',p.fully_closed_at,
    'closure_financial_review_required',p.closure_financial_review_required,
    'active_assignments',active_assignments,'unresolved_responses',unresolved_responses,'unresolved_attendance',unresolved_attendance,'pending_recruitment',pending_recruitment,
    'financial_details_available',finance_access,'financial',financial,'blockers',all_blockers,
    'operationally_complete_ready',jsonb_array_length(operational_blockers)=0,
    'financially_reconciled',reconciled_ready,'fully_closed_ready',fully_ready,
    'can_operational_close',app_private.can_manage_project(p.id),'can_financial_finalize',app_private.can_manage_project_funding(p.id));
end;$$;

create or replace function public.advance_project_closure(p_project uuid,p_state text,p_note text,p_version integer default 0)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  p public.survey_projects;next_state text:=lower(trim(coalesce(p_state,'')));note text:=trim(coalesce(p_note,''));currencies text[];state jsonb;next_version integer;operational_ok boolean;financial_ok boolean;full_ok boolean;
begin
  if p_version is null or p_version<=0 then raise exception 'STALE_CLOSURE_VERSION: refresh closure status and submit closure_version';end if;
  if length(note) not between 3 and 1000 then raise exception 'Closure note is required';end if;
  if next_state not in ('collection_closed','operational_completed','financially_reconciled','fully_closed') then raise exception 'Valid project closure state required';end if;
  if next_state in ('collection_closed','operational_completed') then
    if not app_private.can_manage_project(p_project) then raise exception 'Project management permission required';end if;
  else
    if not app_private.can_manage_project_funding(p_project) then raise exception 'Project financial-finalization permission required';end if;
  end if;

  perform app_private.lock_project_closure_scope(p_project);
  insert into app_private.project_closure_finalization_guards(transaction_id,project_id) values(txid_current(),p_project) on conflict do nothing;
  select * into p from public.survey_projects where id=p_project for update;if not found then raise exception 'Survey project not found';end if;
  if p.closure_version is distinct from p_version then raise exception 'STALE_CLOSURE_VERSION: project obligations changed; refresh closure status';end if;
  currencies:=app_private.project_closure_currencies(p.id);
  if cardinality(currencies)>0 then perform app_private.lock_project_financial_scopes(p.id,currencies);end if;
  -- Currency discovery happens after the global closure lock; no new financial currency can enter
  -- the project until this transaction commits or rolls back.
  state:=public.project_closure_status(p.id);
  operational_ok:=coalesce((state->>'operationally_complete_ready')::boolean,false);
  financial_ok:=coalesce((state->>'financially_reconciled')::boolean,false);
  full_ok:=coalesce((state->>'fully_closed_ready')::boolean,false);

  if next_state='collection_closed' then
    if p.project_closure_state<>'open' then raise exception 'Collection closure transition is no longer available';end if;
    update public.work_opportunities set applications_open=false,publication_state='draft' where survey_project_id=p.id and publication_state='published';
    next_version:=p.closure_version+1;
    update public.survey_projects set status='closed',project_closure_state='collection_closed',collection_closed_at=coalesce(collection_closed_at,now()),operational_completed_at=null,financially_reconciled_at=null,fully_closed_at=null,closure_note=note,closure_version=next_version,closure_financial_review_required=false where id=p.id;
  elsif next_state='operational_completed' then
    if p.project_closure_state<>'collection_closed' then raise exception 'Collection must be closed first';end if;
    if not operational_ok then raise exception 'UNRESOLVED_OPERATIONAL_OBLIGATIONS: %',state->'blockers';end if;
    next_version:=p.closure_version+1;
    update public.survey_projects set project_closure_state='operational_completed',operational_completed_at=now(),financially_reconciled_at=null,fully_closed_at=null,closure_note=note,closure_version=next_version,closure_financial_review_required=false where id=p.id;
  elsif next_state='financially_reconciled' then
    if p.project_closure_state<>'operational_completed' then raise exception 'Operational completion is required first';end if;
    if not financial_ok then raise exception 'UNRESOLVED_FINANCIAL_OBLIGATIONS: %',state->'blockers';end if;
    next_version:=p.closure_version+1;
    update public.survey_projects set project_closure_state='financially_reconciled',financially_reconciled_at=now(),fully_closed_at=null,closure_note=note,closure_version=next_version,closure_financial_review_required=false where id=p.id;
  else
    if p.project_closure_state<>'financially_reconciled' then raise exception 'Financial reconciliation is required first';end if;
    if not full_ok then raise exception 'UNRESOLVED_FINAL_CLOSURE_OBLIGATIONS: %',state->'blockers';end if;
    next_version:=p.closure_version+1;
    update public.survey_projects set project_closure_state='fully_closed',fully_closed_at=now(),closure_note=note,closure_version=next_version,closure_financial_review_required=false where id=p.id;
  end if;

  insert into public.project_closure_events(project_id,organization_id,event_type,from_state,to_state,prior_version,new_version,reason,actor_id,detail)
  values(p.id,p.organization_id,'advanced',p.project_closure_state,next_state,p.closure_version,next_version,note,auth.uid(),jsonb_build_object('final_locked_recheck',true));
  insert into public.audit_events(actor_id,organization_id,action,detail)
  values(auth.uid(),p.organization_id,'project_closure_advanced',jsonb_build_object('project',p.id,'from',p.project_closure_state,'to',next_state,'note',note,'prior_closure_version',p.closure_version,'closure_version',next_version));
  delete from app_private.project_closure_finalization_guards where transaction_id=txid_current() and project_id=p.id;
  return public.project_closure_status(p.id);
end;$$;

create function public.reopen_project_closure(p_project uuid,p_version integer,p_reason text,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.survey_projects;reason text:=trim(coalesce(p_reason,''));existing public.project_closure_events;next_version integer;result jsonb;
begin
  if p_request is null then raise exception 'Closure correction request key required';end if;
  if p_version is null or p_version<=0 then raise exception 'STALE_CLOSURE_VERSION: refresh closure status and submit closure_version';end if;
  if length(reason) not between 5 and 2000 then raise exception 'Correction/reopening reason required';end if;
  if not app_private.can_manage_project_funding(p_project) then raise exception 'Project financial-finalization permission required';end if;
  select * into existing from public.project_closure_events where request_id=p_request;
  if found then
    if existing.project_id<>p_project or existing.event_type<>'reopened' or existing.prior_version<>p_version or existing.reason<>reason then raise exception 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD';end if;
    return public.project_closure_status(p_project);
  end if;
  perform app_private.lock_project_closure_scope(p_project);
  select * into p from public.survey_projects where id=p_project for update;if not found then raise exception 'Survey project not found';end if;
  if p.closure_version is distinct from p_version then raise exception 'STALE_CLOSURE_VERSION: project closure changed; refresh status';end if;
  if p.project_closure_state not in ('financially_reconciled','fully_closed') and not p.closure_financial_review_required then raise exception 'Financial closure is not in a state that requires reopening';end if;
  next_version:=p.closure_version+1;
  update public.survey_projects set project_closure_state='collection_closed',status='closed',collection_closed_at=coalesce(collection_closed_at,now()),operational_completed_at=null,financially_reconciled_at=null,fully_closed_at=null,closure_note=reason,closure_version=next_version,closure_financial_review_required=false where id=p.id;
  insert into public.project_closure_events(project_id,organization_id,request_id,event_type,from_state,to_state,prior_version,new_version,reason,actor_id,detail)
  values(p.id,p.organization_id,p_request,'reopened',p.project_closure_state,'collection_closed',p.closure_version,next_version,reason,auth.uid(),jsonb_build_object('correction_route','audited_reopen'));
  insert into public.audit_events(actor_id,organization_id,action,detail)
  values(auth.uid(),p.organization_id,'project_closure_reopened',jsonb_build_object('project',p.id,'from',p.project_closure_state,'to','collection_closed','reason',reason,'request',p_request,'prior_closure_version',p.closure_version,'closure_version',next_version));
  result:=public.project_closure_status(p.id);return result;
end;$$;

revoke all on function app_private.lock_project_closure_scope(uuid),app_private.try_lock_project_closure_scope(uuid),app_private.invalidate_project_closure(uuid,text,text,boolean),app_private.touch_operational_closure(uuid,text),
  app_private.work_assignment_closure_touch(),app_private.survey_response_closure_touch(),app_private.attendance_closure_touch(),app_private.finance_journal_closure_touch(),app_private.legacy_commitment_closure_touch(),
  app_private.project_closure_currencies(uuid),app_private.project_closure_financial_snapshot(uuid),app_private.protect_project_closure_events() from public,anon,authenticated;
revoke all on function public.project_closure_status(uuid),public.advance_project_closure(uuid,text,text,integer),public.reopen_project_closure(uuid,integer,text,uuid) from public,anon,authenticated;
grant execute on function public.project_closure_status(uuid),public.advance_project_closure(uuid,text,text,integer),public.reopen_project_closure(uuid,integer,text,uuid) to authenticated;
