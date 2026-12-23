-- Phase E: the existing finance journal remains the monetary authority.
create table public.work_contract_finance_state (
 assignment_id uuid primary key references public.work_assignments(id),
 revision integer not null default 1, acknowledged_revision integer, acknowledged_by uuid references public.accounts(id),
 acknowledged_at timestamptz, needs_review boolean not null default false, reason text,
 review_code text, updated_at timestamptz not null default now()
);
create table public.work_payable_authorizations (
 unit_id uuid primary key references public.work_payable_units(id),
 contract_reservation_id uuid not null references public.work_contract_reservations(id),
 cap integer not null check(cap>0),created_at timestamptz not null default now()
);
create index work_payable_authorizations_contract_idx on public.work_payable_authorizations(contract_reservation_id);
alter table public.work_contract_finance_state enable row level security;
alter table public.work_payable_authorizations enable row level security;
create policy contract_finance_read on public.work_contract_finance_state for select to authenticated using(app_private.can_read_payables(assignment_id));
create policy payable_authorization_read on public.work_payable_authorizations for select to authenticated using(exists(select 1 from public.work_payable_units u where u.id=unit_id and app_private.can_read_payables(u.assignment_id)));
revoke all on public.work_contract_finance_state,public.work_payable_authorizations from public,anon,authenticated;
grant select on public.work_contract_finance_state,public.work_payable_authorizations to authenticated;
grant all on public.work_contract_finance_state,public.work_payable_authorizations to service_role;

create table public.work_payable_finance_exceptions (
 event_id uuid primary key references public.work_payable_events(id),
 assignment_id uuid not null references public.work_assignments(id),
 reason text not null,created_at timestamptz not null default now(),resolved_at timestamptz
);
create index work_payable_finance_exceptions_open_idx on public.work_payable_finance_exceptions(assignment_id) where resolved_at is null;
alter table public.work_payable_finance_exceptions enable row level security;
create policy payable_exception_read on public.work_payable_finance_exceptions for select to authenticated using(app_private.can_read_payables(assignment_id));
revoke all on public.work_payable_finance_exceptions from public,anon,authenticated;
grant select on public.work_payable_finance_exceptions to authenticated;
grant all on public.work_payable_finance_exceptions to service_role;

create function app_private.touch_contract_finance(p_assignment uuid,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare w public.work_assignments;r public.work_contract_reservations;
begin
 select * into w from public.work_assignments where id=p_assignment;
 if w.work_mode<>'paid' then return;end if;
 -- Source triggers may already own source/unit rows. Never wait for a scope lock
 -- while holding them: retry rather than introducing an inverted blocking lock.
 perform app_private.try_lock_project_financial_scope(w.survey_project_id,w.currency);
 select * into r from public.work_contract_reservations where assignment_id=w.id and activation_state='authoritative' for update;
 if r.id is null then return;end if;
 insert into public.work_contract_finance_state(assignment_id) values(w.id) on conflict do nothing;
 update public.work_contract_finance_state set revision=revision+1,acknowledged_revision=null,
 needs_review=needs_review or r.status='settled',review_code=case when r.status='settled' then 'late_evidence' else review_code end,reason=case when r.status='settled' then 'Late evidence or correction requires restored protection' else reason end,updated_at=now() where assignment_id=w.id;
 if r.status='settled' then
 update public.work_contract_reservations set status='terminal_protected' where id=r.id;
 insert into public.financial_reservation_events(event_key,project_id,organization_id,currency,event_kind,contract_reservation_id,source_kind,source_id,actor_id,detail)
 values('contract-reopen:'||gen_random_uuid(),r.project_id,r.organization_id,r.currency,'correction',r.id,'work_assignment',w.id,auth.uid(),jsonb_build_object('reason',p_reason,'released_protection',r.released_amount));
 end if;
end;$$;

create function app_private.restore_contract_protection(p_assignment uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.work_contract_reservations;amount numeric;
begin
 select * into r from public.work_contract_reservations where assignment_id=p_assignment and activation_state='authoritative' for update;
 if r.id is null then return;end if;
 if not exists(select 1 from public.work_contract_finance_state where assignment_id=p_assignment and needs_review) then return;end if;
 if exists(select 1 from public.survey_projects where id=r.project_id and project_closure_state='fully_closed') then raise exception 'PROJECT_FULLY_CLOSED: audited correction required';end if;
 if exists(select 1 from public.work_contract_finance_state where assignment_id=p_assignment and review_code is distinct from 'late_evidence') then raise exception 'LEGACY_REALIZATION_REVIEW_REQUIRED';end if;
 amount:=r.released_amount;
 perform id from public.finance_accounts where project_id=r.project_id and currency=r.currency order by id for update;
 if app_private.project_authoritative_free_reserve(r.project_id,r.currency)<amount then raise exception 'INSUFFICIENT_RESTORATION_FUNDING: top up before resolving late evidence';end if;
 update public.work_contract_reservations set remaining_amount=remaining_amount+amount,released_amount=0 where id=r.id;
 update public.work_contract_finance_state set needs_review=false,reason=null,review_code=null,updated_at=now() where assignment_id=p_assignment;
 insert into public.financial_reservation_events(event_key,project_id,organization_id,currency,event_kind,amount,from_bucket,to_bucket,contract_reservation_id,actor_id,detail)
 values('contract-restored:'||gen_random_uuid(),r.project_id,r.organization_id,r.currency,'correction',amount,case when amount>0 then 'free_reserve' end,case when amount>0 then 'contract_reservation' end,r.id,auth.uid(),jsonb_build_object('reason','Restore protection for audited late evidence'));
end;$$;

create or replace function app_private.validate_financial_reservation_transition()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
declare allowed boolean:=false;
begin
  if new.project_id<>old.project_id or new.organization_id<>old.organization_id or new.currency<>old.currency or new.source_key<>old.source_key then
    raise exception 'Financial reservation identity is immutable';
  end if;
  if tg_table_name='project_recruitment_envelopes' then
    if (
       new.opportunity_id is distinct from old.opportunity_id or new.source_kind<>old.source_kind or new.source_version is distinct from old.source_version
       or new.compensation_type<>old.compensation_type or new.unit_kind<>old.unit_kind or new.rate<>old.rate
       or new.max_payable_units_per_contract<>old.max_payable_units_per_contract or new.max_contract_amount<>old.max_contract_amount
       or new.worker_capacity<>old.worker_capacity or new.terms_snapshot<>old.terms_snapshot
     ) then raise exception 'Recruitment envelope source/terms identity is immutable';end if;
  end if;
  if tg_table_name='work_contract_reservations' then
    if (
       new.assignment_id<>old.assignment_id or new.source_envelope_id is distinct from old.source_envelope_id
       or new.compensation_type<>old.compensation_type or new.unit_kind<>old.unit_kind or new.base_rate<>old.base_rate
       or new.max_payable_units<>old.max_payable_units or new.original_authorized_amount<>old.original_authorized_amount
       or new.terms_version<>old.terms_version or new.terms_snapshot<>old.terms_snapshot
     ) then raise exception 'Contract reservation source/base terms identity is immutable';end if;
  end if;
  if tg_table_name='work_amendment_funding_holds' then
    if (
       new.assignment_id<>old.assignment_id or new.amendment_id<>old.amendment_id or new.contract_reservation_id<>old.contract_reservation_id
       or new.proposed_rate is distinct from old.proposed_rate or new.proposed_max_payable_units is distinct from old.proposed_max_payable_units
       or new.terms_snapshot<>old.terms_snapshot
     ) then raise exception 'Amendment funding hold source/terms identity is immutable';end if;
  end if;
  if old.activation_state='authoritative' and new.activation_state='shadow' then raise exception 'Authoritative reservation cannot return to shadow';end if;
  if old.activation_state='retired' and new.activation_state<>'retired' then raise exception 'Retired reservation cannot be reactivated';end if;

  if new.status=old.status then allowed:=true;
  elsif tg_table_name='project_recruitment_envelopes' then
    allowed:=(old.status='provisional' and new.status in ('funded','cancelled'))
      or (old.status='funded' and new.status in ('active','released','cancelled'))
      or (old.status='active' and new.status in ('exhausted','rolled_over','released','cancelled'))
      or (old.status='exhausted' and new.status in ('rolled_over','released'));
  elsif tg_table_name='work_contract_reservations' then
    allowed:=(old.status='provisional' and new.status in ('offered','released'))
      or (old.status='offered' and new.status in ('active','released'))
      or (old.status='active' and new.status in ('terminal_protected','settled'))
      or (old.status='terminal_protected' and new.status in ('settled','released'))
      or (old.status='settled' and new.status='terminal_protected');
  elsif tg_table_name='work_amendment_funding_holds' then
    allowed:=(old.status='provisional' and new.status in ('offered','released'))
      or (old.status='offered' and new.status in ('incorporated','released'));
  end if;
  if not allowed then raise exception 'Invalid financial reservation state transition % -> %',old.status,new.status;end if;
  new.version:=old.version+1;
  new.updated_at:=now();
  return new;
end;
$$;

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
  reservation public.work_contract_reservations; unit_cap integer; admitted integer;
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
        unit_cap:=coalesce((u.terms_snapshot->>'max_payable_units')::integer,w.max_payable_units);
        select count(*) into admitted from public.work_payable_authorizations where contract_reservation_id=reservation.id;
        if unit_cap is null or admitted>=unit_cap then raise exception 'PAYABLE_CAP_EXCEEDED: evidence retained; explicit authorization review required';end if;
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


alter function public.act_work_payable(uuid,text,numeric,text,text,date,uuid,integer,uuid,uuid) rename to act_work_payable_before_e;
alter function public.act_work_payable_before_e(uuid,text,numeric,text,text,date,uuid,integer,uuid,uuid) set schema app_private;
revoke all on function app_private.act_work_payable_before_e(uuid,text,numeric,text,text,date,uuid,integer,uuid,uuid) from public,anon,authenticated;
create function public.act_work_payable(p_unit uuid,p_action text,p_amount numeric,p_note text,p_reference text,p_date date,p_reverses uuid,p_version integer,p_request uuid,p_receipt uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare w public.work_assignments;result uuid;issue text;
begin
 select a.* into w from public.work_assignments a join public.work_payable_units u on u.assignment_id=a.id where u.id=p_unit;
 if not found or not app_private.can_read_payables(w.id) then raise exception 'Payable access required';end if;
 perform app_private.lock_project_financial_scope(w.survey_project_id,w.currency);
 result:=app_private.act_work_payable_before_e(p_unit,p_action,p_amount,p_note,p_reference,p_date,p_reverses,p_version,p_request,p_receipt);
 select reason into issue from public.work_payable_finance_exceptions where event_id=result and resolved_at is null;
 if found then raise exception '%',issue;end if;
 return result;
end;$$;
revoke all on function public.act_work_payable(uuid,text,numeric,text,text,date,uuid,integer,uuid,uuid) from public,anon,authenticated;
grant execute on function public.act_work_payable(uuid,text,numeric,text,text,date,uuid,integer,uuid,uuid) to authenticated;

create function app_private.contract_unit_finance_touch() returns trigger language plpgsql security definer set search_path='' as $$
begin perform app_private.touch_contract_finance(new.assignment_id,'Payable evidence or status changed');return new;end;$$;
create trigger contract_unit_finance_touch before insert or update on public.work_payable_units for each row execute function app_private.contract_unit_finance_touch();
create function app_private.contract_event_finance_touch() returns trigger language plpgsql security definer set search_path='' as $$
begin perform app_private.touch_contract_finance(new.assignment_id,'Payable accounting correction');return new;end;$$;
create trigger contract_event_finance_touch before insert on public.work_payable_events for each row execute function app_private.contract_event_finance_touch();

create function app_private.contract_attendance_finance_touch() returns trigger language plpgsql security definer set search_path='' as $$
begin perform app_private.touch_contract_finance(new.assignment_id,'Attendance evidence changed');return new;end;$$;
create trigger contract_attendance_finance_touch before insert or update on public.assignment_work_sessions for each row execute function app_private.contract_attendance_finance_touch();
create function app_private.contract_response_finance_touch() returns trigger language plpgsql security definer set search_path='' as $$
declare w record;
begin
 for w in select id from public.work_assignments where survey_project_id=new.project_id and user_id=new.collector_id and work_mode='paid' and compensation_type='per_verified_survey' and responded_at is not null and (new.created_at at time zone 'UTC')::date between start_date and end_date order by id loop
 perform app_private.touch_contract_finance(w.id,'Survey evidence changed');end loop;
 return new;
end;$$;
create trigger contract_response_finance_touch before insert or update on public.survey_responses for each row execute function app_private.contract_response_finance_touch();

create function app_private.contract_terminal_finance() returns trigger language plpgsql security definer set search_path='' as $$
declare day date;
begin
 if new.work_mode<>'paid' or new.status=old.status or new.status not in ('completed','cancelled') then return new;end if;
 perform app_private.touch_contract_finance(new.id,'Assignment terminal transition');
 if new.status='completed' then
 update public.work_contract_reservations set status='terminal_protected' where assignment_id=new.id and activation_state='authoritative' and status='active';
 if new.compensation_type='fixed_assignment' then
 day:=least((new.completed_at at time zone 'UTC')::date,new.end_date);
 if day>=new.start_date then
 insert into public.work_payable_units(assignment_id,source_kind,work_date,rate,currency,terms_snapshot,note,created_by)
 values(new.id,'fixed',day,(app_private.payable_effective_terms(new,day)->>'rate')::numeric,new.currency,app_private.payable_effective_terms(new,day),'Completed fixed contract: entitlement review required',auth.uid()) on conflict do nothing;
 end if;end if;
 end if;return new;
end;$$;
create trigger contract_terminal_finance after update of status on public.work_assignments for each row execute function app_private.contract_terminal_finance();


create function app_private.contract_amendment_finance_touch() returns trigger language plpgsql security definer set search_path='' as $$
begin perform app_private.touch_contract_finance(new.assignment_id,'Amendment terms changed');return new;end;$$;
create trigger contract_amendment_finance_touch before insert or update on public.work_contract_amendments for each row execute function app_private.contract_amendment_finance_touch();

-- Adopt only exposure proven by immutable bridge links. No journal is reposted.
do $$
declare r public.work_contract_reservations;amount numeric;units integer;
begin
 for r in select * from public.work_contract_reservations where activation_state='authoritative' order by project_id,currency,id loop
  select coalesce(sum(greatest(x.approved_after,x.paid_after)),0) into amount from (
   select distinct on (l.unit_id) l.* from public.finance_payable_event_links l join public.work_payable_events e on e.id=l.event_id
   where l.assignment_id=r.assignment_id order by l.unit_id,e.created_at desc,e.id desc
  ) x;
  insert into public.work_contract_finance_state(assignment_id) values(r.assignment_id) on conflict do nothing;
  if amount>r.remaining_amount or r.realized_amount<>0 or (amount>0 and r.status not in ('active','terminal_protected')) then
   update public.work_contract_finance_state set needs_review=true,review_code='legacy',reason='Existing bridge exposure requires reviewed adoption' where assignment_id=r.assignment_id;
   continue;
  end if;
  if amount>0 then
   update public.work_contract_reservations set remaining_amount=remaining_amount-amount,realized_amount=amount where id=r.id;
   insert into public.financial_reservation_events(event_key,project_id,organization_id,currency,event_kind,amount,from_bucket,to_bucket,contract_reservation_id,actor_kind,detail)
   values('payable-adoption:'||r.id,r.project_id,r.organization_id,r.currency,'contract_realized',amount,'contract_reservation','realized_payable',r.id,'migration',jsonb_build_object('reason','Adopt verified pre-E bridge links without moving money'));
  end if;
  insert into public.work_payable_authorizations(unit_id,contract_reservation_id,cap)
  select u.id,r.id,coalesce((u.terms_snapshot->>'max_payable_units')::integer,r.max_payable_units) from public.work_payable_units u
  where u.assignment_id=r.assignment_id and exists(select 1 from public.work_payable_events e where e.unit_id=u.id and e.kind='accrual') on conflict do nothing;
  select count(*) into units from public.work_payable_authorizations where contract_reservation_id=r.id;
  if units>coalesce((select max(coalesce(a.max_payable_units,0)) from public.work_contract_amendments a where a.assignment_id=r.assignment_id and a.status='accepted'),0) and units>r.max_payable_units then
   update public.work_contract_finance_state set needs_review=true,review_code='legacy',reason='Pre-E payable units exceed documented cap' where assignment_id=r.assignment_id;
  end if;
  update public.work_contract_reservations set status='terminal_protected' where id=r.id and status='active' and exists(select 1 from public.work_assignments w where w.id=r.assignment_id and w.status in ('completed','cancelled'));
 end loop;
end;$$;

create function public.work_contract_settlement_status(p_assignment uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare w public.work_assignments;r public.work_contract_reservations;s public.work_contract_finance_state;blockers jsonb:='[]';n integer;balance numeric;
begin
 select * into w from public.work_assignments where id=p_assignment;
 if not found or not app_private.can_read_payables(w.id) then raise exception 'Assignment payable access required';end if;
 select * into r from public.work_contract_reservations where assignment_id=w.id and activation_state='authoritative';
 select * into s from public.work_contract_finance_state where assignment_id=w.id;
 if r.id is null then blockers:=blockers||'"legacy_funding_review"'::jsonb;end if;
 if w.status not in ('completed','cancelled') then blockers:=blockers||'"assignment_not_terminal"'::jsonb;end if;
 if s.needs_review then blockers:=blockers||to_jsonb(coalesce(s.reason,'funding_review_required'));end if;
 if exists(select 1 from public.work_contract_amendments where assignment_id=w.id and status='offered') then blockers:=blockers||'"pending_amendment"'::jsonb;end if;
 select count(*) into n from public.work_payable_units where assignment_id=w.id and status in ('pending','disputed');
 if n>0 then blockers:=blockers||'"pending_or_disputed_payables"'::jsonb;end if;
 select count(*) into n from (select u.id,sum(case when e.kind in ('accrual','adjustment') then e.amount when e.kind='payment' then -e.amount when e.kind='payment_reversal' then e.amount else 0 end) net from public.work_payable_units u left join public.work_payable_events e on e.unit_id=u.id where u.assignment_id=w.id group by u.id) q where net<>0;
 if n>0 then blockers:=blockers||'"unpaid_or_overpaid_balance"'::jsonb;end if;
 if exists(select 1 from public.work_payable_events e where e.assignment_id=w.id and e.kind in ('accrual','adjustment','payment','payment_reversal') and not exists(select 1 from public.finance_payable_event_links l where l.event_id=e.id)) then blockers:=blockers||'"unbridged_payable_events"'::jsonb;end if;
 if exists(select 1 from public.assignment_work_sessions where assignment_id=w.id and (status in ('open','submitted','correction_required') or status='approved' and payable_unit_id is null)) then blockers:=blockers||'"unresolved_attendance"'::jsonb;end if;
 if w.compensation_type='per_verified_survey' and exists(select 1 from public.survey_responses x where x.project_id=w.survey_project_id and x.collector_id=w.user_id and (x.created_at at time zone 'UTC')::date between w.start_date and w.end_date and (x.status in ('draft','submitted','correction_required') or x.status='approved' and not exists(select 1 from public.work_payable_units u where u.response_id=x.id))) then blockers:=blockers||'"unresolved_survey_evidence"'::jsonb;end if;
 if w.compensation_type='fixed_assignment' and (w.status='completed' or w.status='cancelled' and (w.cancelled_at at time zone 'UTC')::date>=w.start_date) and not exists(select 1 from public.work_payable_units where assignment_id=w.id and source_kind='fixed') then blockers:=blockers||'"unclaimed_fixed_entitlement"'::jsonb;end if;
 select coalesce(sum(greatest(x.approved_after,x.paid_after)),0) into balance from (select distinct on (l.unit_id) l.* from public.finance_payable_event_links l join public.work_payable_events e on e.id=l.event_id where l.assignment_id=w.id order by l.unit_id,e.created_at desc,e.id desc) x;
 if r.realized_amount is distinct from balance then blockers:=blockers||'"realization_drift"'::jsonb;end if;
 if exists(select 1 from public.survey_projects where id=w.survey_project_id and project_closure_state='fully_closed') then blockers:=blockers||'"project_fully_closed_correction_required"'::jsonb;end if;
 if s.acknowledged_revision is distinct from s.revision or s.acknowledged_by is distinct from w.user_id then blockers:=blockers||'"worker_evidence_acknowledgment_required"'::jsonb;end if;
 return jsonb_build_object('assignment_id',w.id,'currency',w.currency,'reservation_status',r.status,'remaining_protection',r.remaining_amount,'realized_amount',r.realized_amount,'released_amount',r.released_amount,
 'version',coalesce(s.revision,0),'reservation_version',r.version,'needs_review',coalesce(s.needs_review,false),'review_code',s.review_code,'blockers',blockers,'can_settle',jsonb_array_length(blockers)=0 and r.status='terminal_protected','can_manage',app_private.ngo_admin(w.organization_id) and w.user_id<>auth.uid());
end;$$;

create function public.acknowledge_contract_evidence(p_assignment uuid,p_version integer,p_note text,p_request uuid) returns void
language plpgsql security definer set search_path='' as $$
declare w public.work_assignments;s public.work_contract_finance_state;req jsonb;
begin
 select * into w from public.work_assignments where id=p_assignment;
 if not found or w.user_id<>auth.uid() or not app_private.can_read_payables(w.id) then raise exception 'Assigned worker required';end if;
 req:=app_private.begin_financial_mutation_request(p_request,'acknowledge_contract_evidence',w.survey_project_id,w.organization_id,w.currency,jsonb_build_object('assignment',w.id,'version',p_version,'note',trim(p_note)));
 if (req->>'replay')::boolean then return;end if;
 select * into w from public.work_assignments where id=w.id for update;
 if w.status not in ('completed','cancelled') or p_note is null or length(trim(p_note)) not between 5 and 2000 then raise exception 'Terminal assignment and evidence acknowledgment required';end if;
 insert into public.work_contract_finance_state(assignment_id) values(w.id) on conflict do nothing;
 select * into s from public.work_contract_finance_state where assignment_id=w.id for update;
 if s.revision is distinct from p_version then raise exception 'STALE_VERSION: review the evidence again';end if;
 update public.work_contract_finance_state set acknowledged_revision=revision,acknowledged_by=auth.uid(),acknowledged_at=now() where assignment_id=w.id;
 insert into public.audit_events(actor_id,subject_id,organization_id,action,detail) values(auth.uid(),w.user_id,w.organization_id,'contract_evidence_acknowledged',jsonb_build_object('assignment',w.id,'version',p_version,'note',trim(p_note),'request',p_request));
 perform app_private.complete_financial_mutation_request(p_request,'work_assignment',w.id,'{}');
end;$$;

create function public.settle_work_contract(p_assignment uuid,p_version integer,p_note text,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare w public.work_assignments;r public.work_contract_reservations;state jsonb;req jsonb;
begin
 select * into w from public.work_assignments where id=p_assignment;
 if not found or not app_private.ngo_admin(w.organization_id) or w.user_id=auth.uid() then raise exception 'Independent NGO Admin required';end if;
 req:=app_private.begin_financial_mutation_request(p_request,'settle_work_contract',w.survey_project_id,w.organization_id,w.currency,jsonb_build_object('assignment',w.id,'version',p_version,'note',trim(p_note)));
 if (req->>'replay')::boolean then return req->'result';end if;
 select * into w from public.work_assignments where id=w.id for update;
 select * into r from public.work_contract_reservations where assignment_id=w.id and activation_state='authoritative' for update;
 state:=public.work_contract_settlement_status(w.id);
 if (state->>'version')::integer is distinct from p_version then raise exception 'STALE_VERSION: refresh settlement status';end if;
 if not coalesce((state->>'can_settle')::boolean,false) then raise exception 'UNRESOLVED_CONTRACT_OBLIGATIONS: %',state->'blockers';end if;
 if p_note is null or length(trim(p_note)) not between 5 and 2000 then raise exception 'Settlement review reason required';end if;
 perform id from public.finance_accounts where project_id=w.survey_project_id and currency=w.currency order by id for update;
 perform app_private.funding_mutation_free(w.survey_project_id,w.currency);
 update public.work_contract_reservations set remaining_amount=0,released_amount=released_amount+r.remaining_amount,status='settled' where id=r.id;
 insert into public.financial_reservation_events(event_key,project_id,organization_id,currency,event_kind,amount,from_bucket,to_bucket,contract_reservation_id,request_id,actor_id,detail)
 values('contract-settled:'||p_request,w.survey_project_id,w.organization_id,w.currency,'contract_settled',r.remaining_amount,case when r.remaining_amount>0 then 'contract_reservation' end,case when r.remaining_amount>0 then 'free_reserve' end,r.id,p_request,auth.uid(),jsonb_build_object('reason',trim(p_note),'evidence_version',p_version));
 state:=public.work_contract_settlement_status(w.id);
 perform app_private.complete_financial_mutation_request(p_request,'work_assignment',w.id,state);
 return state;
end;$$;

create function public.restore_work_contract_protection(p_assignment uuid,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare w public.work_assignments;req jsonb;state jsonb;
begin
 select * into w from public.work_assignments where id=p_assignment;
 if not found or not app_private.ngo_admin(w.organization_id) or w.user_id=auth.uid() then raise exception 'Independent NGO Admin required';end if;
 req:=app_private.begin_financial_mutation_request(p_request,'restore_contract_protection',w.survey_project_id,w.organization_id,w.currency,jsonb_build_object('assignment',w.id));
 if (req->>'replay')::boolean then return req->'result';end if;
 perform app_private.restore_contract_protection(w.id);
 state:=public.work_contract_settlement_status(w.id);
 perform app_private.complete_financial_mutation_request(p_request,'work_assignment',w.id,state);return state;
end;$$;

create or replace function app_private.project_unprotected_legacy_paid_count(p_project uuid)
returns integer language sql stable security definer set search_path='' as $$
 select count(*)::integer from public.work_assignments w where w.survey_project_id=p_project and w.work_mode='paid'
 and (w.status in ('offered','active','completed','cancelled') and not exists(select 1 from public.work_contract_reservations r where r.assignment_id=w.id and r.activation_state='authoritative')
 or exists(select 1 from public.work_contract_amendments a where a.assignment_id=w.id and a.status in ('offered','accepted') and a.financial_snapshot is null)
 or exists(select 1 from public.work_contract_finance_state s where s.assignment_id=w.id and s.needs_review)
 or exists(select 1 from public.work_payable_finance_exceptions x where x.assignment_id=w.id and x.resolved_at is null));
$$;
create or replace function public.claim_work_payable(p_assignment uuid,p_day date,p_note text)
returns uuid language plpgsql security definer set search_path='' as $$
declare w public.work_assignments;u uuid;k text;s public.assignment_work_sessions;
begin
  select * into w from public.work_assignments where id=p_assignment for update;
  if not found or not app_private.is_active() or not (auth.uid()=w.user_id or app_private.ngo_admin(w.organization_id)) then raise exception 'Assignment access required';end if;
  if not exists(select 1 from public.organizations where id=w.organization_id and status='active') then raise exception 'Active organization required';end if;
  if w.work_mode<>'paid' or w.responded_at is null or w.status not in ('active','completed','cancelled') then raise exception 'Accepted paid assignment required';end if;
  if p_note is null or length(trim(p_note)) not between 5 and 2000 then raise exception 'Work evidence note required (5–2000 characters)';end if;
  k:=case w.compensation_type when 'daily_rate' then 'day' when 'fixed_assignment' then 'fixed' else null end;
  if k is null then raise exception 'Surveys generate units from approval';end if;

  if k='fixed' then
    if w.status not in ('completed','cancelled') or coalesce(w.completed_at,w.cancelled_at) is null or p_day is distinct from least((coalesce(w.completed_at,w.cancelled_at) at time zone 'UTC')::date,w.end_date) then raise exception 'Completed or cancelled assignment required for fixed claim review';end if;
    if p_day is null or p_day not between w.start_date and w.end_date or p_day>(now() at time zone 'UTC')::date or p_day<(w.responded_at at time zone 'UTC')::date or (w.cancelled_at is not null and p_day>(w.cancelled_at at time zone 'UTC')::date) then raise exception 'Eligible work date required';end if;
  else
    if p_day is null or p_day not between w.start_date and w.end_date then raise exception 'Eligible work date required';end if;
    select * into s from public.assignment_work_sessions where assignment_id=w.id and work_date=p_day and status='approved';
    if not found then raise exception 'Approved attendance required for daily-rate payable';end if;
    if s.check_in_captured_at<w.responded_at or (w.cancelled_at is not null and s.check_in_captured_at>w.cancelled_at) then raise exception 'Eligible work date required';end if;
  end if;

  select id into u from public.work_payable_units where assignment_id=w.id and source_kind=k and (k='fixed' or work_date=p_day);
  if u is null then
    insert into public.work_payable_units(assignment_id,source_kind,work_date,rate,currency,terms_snapshot,note,created_by)
    values(w.id,k,p_day,(app_private.payable_effective_terms(w,p_day)->>'rate')::numeric,w.currency,app_private.payable_effective_terms(w,p_day),trim(p_note),auth.uid()) returning id into u;
    insert into public.audit_events(actor_id,subject_id,organization_id,action,detail)
    values(auth.uid(),w.user_id,w.organization_id,'work_payable_claimed',jsonb_build_object('unit',u,'kind',k,'day',p_day));
  end if;
  if k='day' and s.payable_unit_id is distinct from u then
    update public.assignment_work_sessions set payable_unit_id=u,updated_at=now() where id=s.id;
    insert into public.attendance_events(session_id,event_type,actor_id,detail) values(s.id,'payable_linked',auth.uid(),jsonb_build_object('unit',u));
  end if;
  return u;
end;
$$;

revoke all on function app_private.touch_contract_finance(uuid,text),app_private.restore_contract_protection(uuid),app_private.contract_unit_finance_touch(),app_private.contract_event_finance_touch(),app_private.contract_attendance_finance_touch(),app_private.contract_response_finance_touch(),app_private.contract_terminal_finance(),app_private.contract_amendment_finance_touch() from public,anon,authenticated;
revoke all on function public.work_contract_settlement_status(uuid),public.acknowledge_contract_evidence(uuid,integer,text,uuid),public.settle_work_contract(uuid,integer,text,uuid),public.restore_work_contract_protection(uuid,uuid) from public,anon,authenticated;
grant execute on function public.work_contract_settlement_status(uuid),public.acknowledge_contract_evidence(uuid,integer,text,uuid),public.settle_work_contract(uuid,integer,text,uuid),public.restore_work_contract_protection(uuid,uuid) to authenticated;

-- Operational evidence corrections must survive an unresolved financial bridge.
-- Direct accounting commands below still fail atomically when their bridge fails.
create or replace function app_private.work_payable_finance_bridge_trigger() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.kind in ('accrual','adjustment','payment','payment_reversal') then
  begin
   perform app_private.reconcile_payable_finance_unit(new.unit_id);
  exception when raise_exception then
   if sqlerrm !~ 'INSUFFICIENT_|Insufficient project|FUNDING_REVIEW|LEGACY_REALIZATION|PAYABLE_CAP|PROJECT_FULLY_CLOSED|RESERVATION_REALIZATION_DRIFT' then raise;end if;
   insert into public.work_payable_finance_exceptions(event_id,assignment_id,reason) values(new.id,new.assignment_id,sqlerrm) on conflict do nothing;
  end;
 end if;
 return new;
end;$$;

-- Realization changes balance/version but not agreed authorization. A live funded
-- pending amendment remains acceptable after ordinary payable activity.
create or replace function public.respond_work_amendment(p_amendment uuid,p_status text,p_request uuid default null)
returns void language plpgsql security definer set search_path='' as $$
declare a public.work_contract_amendments;w public.work_assignments;r public.work_contract_reservations;h public.work_amendment_funding_holds;req jsonb;amount numeric:=0;disposition text:=p_status;
begin
 select * into a from public.work_contract_amendments where id=p_amendment;
 select * into w from public.work_assignments where id=a.assignment_id;
 if w.id is null or not app_private.can_read_payables(w.id) then raise exception 'Amendment access required';end if;
 if not ((auth.uid()=w.user_id and p_status in ('accepted','declined','expired')) or (app_private.ngo_admin(w.organization_id) and w.user_id<>auth.uid() and p_status in ('cancelled','expired'))) or p_status is null then raise exception 'Authorized amendment response required';end if;
 req:=app_private.begin_financial_mutation_request(p_request,'respond_work_amendment',w.survey_project_id,w.organization_id,w.currency,jsonb_build_object('amendment',a.id,'status',p_status));
 if (req->>'replay')::boolean then return;end if;
 perform 1 from public.survey_projects where id=w.survey_project_id for update;
 select * into w from public.work_assignments where id=w.id for update;
 select * into a from public.work_contract_amendments where id=a.id for update;
 select * into r from public.work_contract_reservations where assignment_id=w.id and activation_state='authoritative' for update;
 select * into h from public.work_amendment_funding_holds where amendment_id=a.id and activation_state='authoritative' for update;
 if a.status<>'offered' then raise exception 'AMENDMENT_CHANGED: refresh terms';end if;
 if p_status='expired' then
 if now()<coalesce(a.expires_at,a.effective_on::timestamp at time zone 'UTC') then raise exception 'Amendment has not expired';end if;disposition:='cancelled';
 end if;
 if p_status='accepted' then
 if a.financial_snapshot is null or r.id is null then raise exception 'FUNDING_REVIEW_REQUIRED: legacy amendment cannot be accepted';end if;
 if not exists(select 1 from public.survey_projects where id=w.survey_project_id and status='active' and project_closure_state='open') then raise exception 'COLLECTION_CLOSED: amendment acceptance unavailable';end if;
 if w.status<>'active' or r.status<>'active' or now()>=a.expires_at or a.effective_on<=(now() at time zone 'UTC')::date
 or not exists(select 1 from public.organizations where id=w.organization_id and status='active') then raise exception 'AMENDMENT_EXPIRED_OR_INACTIVE';end if;
 if r.authorized_amount is distinct from (a.financial_snapshot->>'protected_authorization')::numeric then raise exception 'STALE_VERSION: cancel and reissue amendment';end if;
 perform app_private.funding_mutation_free(w.survey_project_id,w.currency);
 end if;
 amount:=coalesce(h.remaining_amount,0);
 if a.financial_snapshot is not null and (a.financial_snapshot->>'additional_hold')::numeric<>amount then raise exception 'FUNDING_REVIEW_REQUIRED: amendment hold mismatch';end if;
 if h.id is not null then
 if h.status<>'offered' then raise exception 'Amendment hold no longer available';end if;
 update public.work_amendment_funding_holds set remaining_amount=0,incorporated_amount=case when p_status='accepted' then amount else 0 end,
 released_amount=case when p_status='accepted' then 0 else amount end,status=case when p_status='accepted' then 'incorporated' else 'released' end where id=h.id;
 end if;
 if p_status='accepted' then
 update public.work_contract_reservations set authorized_amount=authorized_amount+amount,remaining_amount=remaining_amount+amount where id=r.id;
 end if;
 update public.work_contract_amendments set status=disposition,responded_at=now() where id=a.id;
 insert into public.financial_reservation_events(event_key,project_id,organization_id,currency,event_kind,amount,from_bucket,to_bucket,contract_reservation_id,amendment_hold_id,request_id,source_kind,source_id,actor_id,detail)
 values('amendment-response:'||a.id,w.survey_project_id,w.organization_id,w.currency,case when p_status='accepted' then 'amendment_incorporated' else 'amendment_released' end,
 amount,case when amount>0 then 'amendment_hold' end,case when amount>0 then case when p_status='accepted' then 'contract_reservation' else 'free_reserve' end end,
 r.id,h.id,p_request,'work_contract_amendment',a.id,auth.uid(),jsonb_build_object('disposition',p_status));
 insert into public.audit_events(actor_id,subject_id,organization_id,action,detail) values(auth.uid(),w.user_id,w.organization_id,'contract_amendment_'||p_status,jsonb_build_object('amendment',a.id,'incremental_hold',amount));
 perform app_private.complete_financial_mutation_request(p_request,'work_contract_amendment',a.id,jsonb_build_object('status',p_status));
end;$$;