-- FieldLance 2.43.1-C1 — Paid Publication Envelope
-- Activates recruitment envelopes for new paid publication only. Paid assignment creation remains
-- blocked until C2 in the coordinated 2.43.1-C activation sequence.

alter table public.survey_projects
  add column compensation_max_payable_units integer,
  add constraint survey_project_compensation_max_units_valid
    check(compensation_max_payable_units is null or compensation_max_payable_units between 1 and 1000000),
  add constraint survey_project_fixed_compensation_cap_valid
    check(compensation_type<>'fixed_assignment' or compensation_max_payable_units is null or compensation_max_payable_units=1);

-- Fixed assignments have one intrinsic payable unit. Daily/per-survey legacy projects remain
-- uncapped until an authorized manager explicitly supplies a forward-looking finite cap.
update public.survey_projects
set compensation_max_payable_units=1
where work_mode='paid' and compensation_type='fixed_assignment' and compensation_max_payable_units is null;

alter table public.work_opportunities
  add column max_payable_units_per_contract integer,
  add column max_contract_amount numeric(20,4),
  add column funding_state text not null default 'not_required'
    check(funding_state in ('not_required','awaiting_cap','awaiting_funding','funded','legacy_review_required')),
  add constraint work_opportunity_max_units_valid
    check(max_payable_units_per_contract is null or max_payable_units_per_contract between 1 and 1000000),
  add constraint work_opportunity_max_contract_amount_valid
    check(max_contract_amount is null or (max_contract_amount>0 and max_contract_amount::text not in ('NaN','Infinity','-Infinity'))),
  add constraint work_opportunity_paid_cap_snapshot_valid check(
    work_mode is distinct from 'paid'
    or compensation_snapshot_version is null
    or funding_state='legacy_review_required'
    or (
      funding_state='awaiting_cap'
      and max_payable_units_per_contract is null
      and max_contract_amount is null
    )
    or (
      funding_state in ('awaiting_funding','funded')
      and max_payable_units_per_contract is not null
      and max_contract_amount is not null
      and rate is not null
      and round(rate::numeric*max_payable_units_per_contract,4)=max_contract_amount
      and (compensation_type<>'fixed_assignment' or max_payable_units_per_contract=1)
    )
  );

update public.work_opportunities
set funding_state=case when payment_type='paid' then 'legacy_review_required' else 'not_required' end;

create index work_opportunities_funding_state
on public.work_opportunities(survey_project_id,funding_state,publication_state,marketplace_current,created_at desc);

create function app_private.compensation_unit_kind(p_type text)
returns text
language plpgsql
immutable
set search_path=''
as $$
begin
  if p_type='per_verified_survey' then return 'survey';end if;
  if p_type='daily_rate' then return 'day';end if;
  if p_type='fixed_assignment' then return 'fixed';end if;
  raise exception 'Finite paid compensation basis required';
end;
$$;

create function app_private.max_contract_liability(p_rate numeric,p_type text,p_max_units integer)
returns numeric
language plpgsql
immutable
set search_path=''
as $$
begin
  if p_rate is null or p_rate<=0 or p_rate::text in ('NaN','Infinity','-Infinity') or round(p_rate,2)<>p_rate then
    raise exception 'Positive compensation rate with two-decimal precision required';
  end if;
  if p_max_units is null or p_max_units not between 1 and 1000000 then
    raise exception 'FINITE_PAYABLE_CAP_REQUIRED: maximum payable units are required for paid work';
  end if;
  if p_type='fixed_assignment' and p_max_units<>1 then
    raise exception 'Fixed assignment maximum payable units must equal 1';
  end if;
  perform app_private.compensation_unit_kind(p_type);
  return round(p_rate::numeric*p_max_units,4);
end;
$$;

-- Some existing survey-project AFTER triggers already hold the project row when marketplace funding
-- needs to synchronize. Never wait on the financial advisory lock from that inverted position:
-- fail the whole statement quickly so the caller can reload/retry instead of deadlocking with a
-- canonical finance mutation that already holds project/currency and is waiting for the project row.
create function app_private.try_lock_project_financial_scope(p_project uuid,p_currency text)
returns void
language plpgsql
security definer
set search_path=''
as $$
declare currency_code text:=app_private.financial_currency(p_currency); locked boolean;
begin
  if p_project is null or not exists(select 1 from public.survey_projects where id=p_project) then raise exception 'Survey project not found';end if;
  locked:=pg_try_advisory_xact_lock(hashtextextended('fieldlance:financial:'||p_project::text||':'||currency_code,0));
  if not locked then raise exception 'FINANCIAL_CONCURRENCY_RETRY: project funding changed concurrently; reload and retry';end if;
end;
$$;

create function app_private.project_unprotected_legacy_paid_count(p_project uuid)
returns integer
language sql
stable
security definer
set search_path=''
as $$
  select count(*)::integer
  from public.work_assignments w
  where w.survey_project_id=p_project
    and w.work_mode='paid'
    and w.status in ('offered','active','completed','cancelled')
    and not exists(
      select 1 from public.work_contract_reservations r
      where r.assignment_id=w.id and r.activation_state='authoritative'
    );
$$;

create function app_private.project_authoritative_free_reserve(p_project uuid,p_currency text)
returns numeric
language plpgsql
stable
security definer
set search_path=''
as $$
declare
  currency_code text:=app_private.financial_currency(p_currency);
  reserved_id uuid;
  reserved_balance numeric(30,4):=0;
  envelopes numeric(30,4):=0;
  contracts numeric(30,4):=0;
  amendments numeric(30,4):=0;
begin
  select id into reserved_id
  from public.finance_accounts
  where code=upper('PROJECT:'||p_project::text||':RESERVED:'||currency_code);
  if reserved_id is not null then reserved_balance:=coalesce(app_private.finance_account_balance_raw(reserved_id),0);end if;

  select coalesce(sum(remaining_amount),0) into envelopes
  from public.project_recruitment_envelopes
  where project_id=p_project and currency=currency_code and activation_state='authoritative'
    and status in ('funded','active','exhausted');
  select coalesce(sum(remaining_amount),0) into contracts
  from public.work_contract_reservations
  where project_id=p_project and currency=currency_code and activation_state='authoritative'
    and status in ('offered','active','terminal_protected');
  select coalesce(sum(remaining_amount),0) into amendments
  from public.work_amendment_funding_holds
  where project_id=p_project and currency=currency_code and activation_state='authoritative' and status='offered';

  return round(reserved_balance-envelopes-contracts-amendments,4);
end;
$$;

create function app_private.project_paid_recruitment_requirement(p_project uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $$
declare
  p public.survey_projects;
  committed integer:=0;
  remaining_capacity integer:=0;
  max_amount numeric(20,4):=null;
  required_amount numeric(20,4):=0;
  free_reserve numeric(20,4):=0;
  current_envelope_remaining numeric(20,4):=0;
  shortfall numeric(20,4):=0;
  legacy_count integer:=0;
  state text:='not_required';
begin
  select * into p from public.survey_projects where id=p_project;
  if not found then raise exception 'Survey project not found';end if;
  committed:=app_private.project_committed_volunteer_count(p.id);
  remaining_capacity:=greatest(coalesce(p.required_volunteers,1)-committed,0);

  if p.work_mode<>'paid' then
    return jsonb_build_object(
      'funding_state','not_required','max_payable_units',null,'unit_kind',null,'max_contract_amount',null,
      'remaining_capacity',remaining_capacity,'required_amount',0,'free_reserve',null,'shortfall',0,'legacy_unprotected_contracts',0
    );
  end if;
  if p.compensation_max_payable_units is null then
    return jsonb_build_object(
      'funding_state','awaiting_cap','max_payable_units',null,'unit_kind',app_private.compensation_unit_kind(p.compensation_type),
      'max_contract_amount',null,'remaining_capacity',remaining_capacity,'required_amount',null,'free_reserve',null,'shortfall',null,
      'legacy_unprotected_contracts',app_private.project_unprotected_legacy_paid_count(p.id)
    );
  end if;

  max_amount:=app_private.max_contract_liability(p.compensation_rate,p.compensation_type,p.compensation_max_payable_units);
  required_amount:=round(max_amount*remaining_capacity,4);
  legacy_count:=app_private.project_unprotected_legacy_paid_count(p.id);
  free_reserve:=app_private.project_authoritative_free_reserve(p.id,p.compensation_currency);
  -- A current compatible envelope is already protected inside RESERVED and must count toward the
  -- publication requirement; demanding the same amount again from free reserve would double-reserve.
  select coalesce(sum(e.remaining_amount),0) into current_envelope_remaining
  from public.project_recruitment_envelopes e
  join public.work_opportunities o on o.id=e.opportunity_id
  where e.project_id=p.id and e.currency=p.compensation_currency and e.activation_state='authoritative'
    and e.status in ('funded','active','exhausted') and o.marketplace_current
    and o.compensation_snapshot_version=p.compensation_version
    and e.compensation_type=p.compensation_type and e.rate=p.compensation_rate
    and e.max_payable_units_per_contract=p.compensation_max_payable_units;
  shortfall:=greatest(required_amount-(free_reserve+current_envelope_remaining),0);
  state:=case
    when legacy_count>0 then 'legacy_review_required'
    when shortfall>0 then 'awaiting_funding'
    else 'funded'
  end;
  return jsonb_build_object(
    'funding_state',state,'max_payable_units',p.compensation_max_payable_units,
    'unit_kind',app_private.compensation_unit_kind(p.compensation_type),'max_contract_amount',max_amount,
    'remaining_capacity',remaining_capacity,'required_amount',required_amount,'free_reserve',free_reserve,
    'shortfall',shortfall,'current_envelope_remaining',current_envelope_remaining,'legacy_unprotected_contracts',legacy_count
  );
end;
$$;

-- Compatibility helper now uses the authoritative project cap rather than rate x worker count only.
create or replace function app_private.project_offer_exposure(p_project uuid,p_rate numeric,p_type text,p_required integer)
returns numeric
language plpgsql
stable
security definer
set search_path=''
as $$
declare max_units integer; contract_amount numeric(20,4);
begin
  select compensation_max_payable_units into max_units from public.survey_projects where id=p_project;
  contract_amount:=app_private.max_contract_liability(p_rate,p_type,max_units);
  return round(contract_amount*greatest(coalesce(p_required,0),1),4);
end;
$$;

create or replace function app_private.project_funding_coverage(p_project uuid,p_currency text)
returns numeric
language sql
stable
security definer
set search_path=''
as $$
  select app_private.project_authoritative_free_reserve(p_project,p_currency);
$$;

-- C1 activates recruitment envelopes; contract/amendment rows remain shadow-only until their phases.
drop trigger if exists enforce_project_recruitment_envelope_shadow_phase on public.project_recruitment_envelopes;

-- Retire the aggregate opportunity commitment authority for new publication. Historical rows remain
-- auditable until later migration/closure work resolves them.
drop trigger if exists guard_paid_opportunity_funding on public.work_opportunities;
drop trigger if exists create_paid_opportunity_commitment on public.work_opportunities;

create or replace function app_private.guard_paid_opportunity_funding()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
declare
  required_amount numeric(20,4);
  free_reserve numeric(20,4);
  matching_envelope uuid;
begin
  if coalesce(new.payment_type,'unpaid')<>'paid' or new.survey_project_id is null or coalesce(new.publication_state,'published')<>'published' then
    return new;
  end if;
  if new.work_mode is distinct from 'paid' or new.currency is null or new.rate is null
     or new.max_payable_units_per_contract is null or new.max_contract_amount is null then
    raise exception 'FINITE_PAYABLE_CAP_REQUIRED: structured paid rate and maximum payable units are required before publication';
  end if;
  if round(new.rate::numeric*new.max_payable_units_per_contract,4)<>new.max_contract_amount then
    raise exception 'Paid opportunity maximum contract amount does not match rate x maximum payable units';
  end if;
  if new.compensation_type='fixed_assignment' and new.max_payable_units_per_contract<>1 then
    raise exception 'Fixed assignment maximum payable units must equal 1';
  end if;
  if app_private.project_unprotected_legacy_paid_count(new.survey_project_id)>0 then
    raise exception 'FUNDING_REVIEW_REQUIRED: unresolved legacy paid contracts block new paid publication';
  end if;

  perform app_private.try_lock_project_financial_scope(new.survey_project_id,new.currency);
  select id into matching_envelope
  from public.project_recruitment_envelopes
  where opportunity_id=new.id and activation_state='authoritative' and status in ('funded','active','exhausted')
    and currency=new.currency and rate=new.rate
    and max_payable_units_per_contract=new.max_payable_units_per_contract
    and max_contract_amount=new.max_contract_amount
    -- An existing envelope may conservatively protect more original positions than a later
    -- remaining-capacity refresh displays. That is safe. Increasing beyond its snapshotted
    -- worker capacity requires the explicit rollover path rather than silently expanding it.
    and worker_capacity>=new.required_volunteers
  order by created_at desc limit 1 for update;
  if matching_envelope is not null then return new;end if;

  required_amount:=round(new.max_contract_amount*new.required_volunteers,4);
  free_reserve:=app_private.project_authoritative_free_reserve(new.survey_project_id,new.currency);
  if free_reserve<required_amount then
    raise exception 'INSUFFICIENT_PAID_PUBLICATION_FUNDING: required %, available %, shortfall %',required_amount,greatest(free_reserve,0),round(required_amount-free_reserve,4);
  end if;
  return new;
end;
$$;

create trigger guard_paid_opportunity_funding
before insert or update of publication_state,required_volunteers,max_payable_units_per_contract,max_contract_amount
on public.work_opportunities
for each row execute function app_private.guard_paid_opportunity_funding();

create function app_private.create_paid_opportunity_envelope()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
declare
  envelope_id uuid;
  required_amount numeric(20,4);
  source_key_value text;
begin
  if coalesce(new.payment_type,'unpaid')<>'paid' or new.survey_project_id is null or new.publication_state<>'published' then return new;end if;
  if exists(
    select 1 from public.project_recruitment_envelopes e
    where e.opportunity_id=new.id and e.activation_state='authoritative' and e.status in ('funded','active','exhausted')
  ) then return new;end if;

  perform app_private.lock_project_financial_scope(new.survey_project_id,new.currency);
  required_amount:=round(new.max_contract_amount*new.required_volunteers,4);
  if app_private.project_authoritative_free_reserve(new.survey_project_id,new.currency)<required_amount then
    raise exception 'INSUFFICIENT_PAID_PUBLICATION_FUNDING: funding changed before envelope creation';
  end if;
  source_key_value:='opportunity:'||new.id::text||':listing:'||new.version::text;
  insert into public.project_recruitment_envelopes(
    project_id,organization_id,opportunity_id,source_kind,source_key,source_version,currency,
    compensation_type,unit_kind,rate,max_payable_units_per_contract,max_contract_amount,worker_capacity,
    authorized_amount,remaining_amount,allocated_amount,released_amount,status,activation_state,terms_snapshot,created_by
  ) values(
    new.survey_project_id,new.organization_id,new.id,'opportunity',source_key_value,new.compensation_snapshot_version,new.currency,
    new.compensation_type,app_private.compensation_unit_kind(new.compensation_type),new.rate,new.max_payable_units_per_contract,
    new.max_contract_amount,new.required_volunteers,required_amount,required_amount,0,0,'active','authoritative',
    jsonb_build_object(
      'opportunity_id',new.id,'project_id',new.survey_project_id,'compensation_snapshot_version',new.compensation_snapshot_version,
      'compensation_type',new.compensation_type,'currency',new.currency,'rate',new.rate,
      'max_payable_units_per_contract',new.max_payable_units_per_contract,'max_contract_amount',new.max_contract_amount,
      'worker_capacity',new.required_volunteers
    ),coalesce(auth.uid(),new.created_by)
  ) returning id into envelope_id;

  insert into public.financial_reservation_events(
    event_key,project_id,organization_id,currency,event_kind,amount,from_bucket,to_bucket,envelope_id,
    source_kind,source_id,actor_id,actor_kind,detail
  ) values(
    'envelope-created:'||envelope_id::text,new.survey_project_id,new.organization_id,new.currency,'envelope_created',required_amount,
    'free_reserve','recruitment_envelope',envelope_id,'work_opportunity',new.id,auth.uid(),case when auth.uid() is null then 'system' else 'user' end,
    jsonb_build_object('opportunity',new.id,'worker_capacity',new.required_volunteers,'max_contract_amount',new.max_contract_amount)
  );

  update public.work_opportunities set funding_state='funded' where id=new.id and funding_state<>'funded';
  return new;
end;
$$;

create trigger create_paid_opportunity_envelope
after insert or update of publication_state on public.work_opportunities
for each row execute function app_private.create_paid_opportunity_envelope();

create function app_private.rollover_recruitment_envelope(p_opportunity uuid)
returns void
language plpgsql
security definer
set search_path=''
as $$
declare e public.project_recruitment_envelopes; release_amount numeric(20,4);
begin
  for e in
    select * from public.project_recruitment_envelopes
    where opportunity_id=p_opportunity and activation_state='authoritative' and status in ('funded','active','exhausted')
    order by created_at,id for update
  loop
    release_amount:=e.remaining_amount;
    update public.project_recruitment_envelopes
    set released_amount=released_amount+remaining_amount,remaining_amount=0,status='rolled_over'
    where id=e.id;
    if release_amount>0 then
      insert into public.financial_reservation_events(
        event_key,project_id,organization_id,currency,event_kind,amount,from_bucket,to_bucket,envelope_id,
        source_kind,source_id,actor_id,actor_kind,detail
      ) values(
        'envelope-rollover:'||e.id::text,e.project_id,e.organization_id,e.currency,'envelope_rolled_over',release_amount,
        'recruitment_envelope','free_reserve',e.id,'work_opportunity',p_opportunity,auth.uid(),case when auth.uid() is null then 'system' else 'user' end,
        jsonb_build_object('unallocated_released',release_amount)
      ) on conflict(event_key) do nothing;
    else
      insert into public.financial_reservation_events(
        event_key,project_id,organization_id,currency,event_kind,amount,envelope_id,source_kind,source_id,actor_id,actor_kind,detail
      ) values(
        'envelope-rollover:'||e.id::text,e.project_id,e.organization_id,e.currency,'envelope_rolled_over',0,e.id,
        'work_opportunity',p_opportunity,auth.uid(),case when auth.uid() is null then 'system' else 'user' end,
        jsonb_build_object('unallocated_released',0)
      ) on conflict(event_key) do nothing;
    end if;
  end loop;
end;
$$;

create or replace function app_private.ensure_project_marketplace_opportunity(
  p_project uuid,
  p_rollover boolean default false
) returns uuid
language plpgsql
security definer
set search_path=''
as $$
declare
  p public.survey_projects;
  current_row public.work_opportunities;
  result uuid;
  recruitment_open boolean:=false;
  legacy_payment text;
  display_note text;
  deadline timestamptz;
  funding jsonb;
  funding_state_value text:='not_required';
  remaining_capacity integer:=0;
  max_units integer:=null;
  max_amount numeric(20,4):=null;
  current_mode text;
  current_currency text;
begin
  select work_mode,compensation_currency into current_mode,current_currency from public.survey_projects where id=p_project;
  if not found then raise exception 'Survey project not found';end if;
  if current_mode='paid' then perform app_private.try_lock_project_financial_scope(p_project,current_currency);end if;
  select * into p from public.survey_projects where id=p_project for update;
  if not found then raise exception 'Survey project not found';end if;

  select * into current_row
  from public.work_opportunities
  where survey_project_id=p.id and marketplace_origin='project_auto' and marketplace_current
  order by created_at desc limit 1 for update;

  if p_rollover and current_row.id is not null then
    perform app_private.rollover_recruitment_envelope(current_row.id);
    update public.project_funding_commitments c
    set status='released',released_at=coalesce(released_at,now()),released_by=coalesce(released_by,auth.uid()),
        release_reason=case when release_reason='' then 'Replaced by 2.43.1 recruitment envelope' else release_reason end,version=version+1
    where c.opportunity_id=current_row.id and c.status in ('pending','active')
      and not exists(select 1 from public.work_assignments w where w.opportunity_id=current_row.id and w.status in ('offered','active','completed','cancelled'));
    update public.work_opportunities
    set marketplace_current=false,applications_open=false,status='closed',version=version+1
    where id=current_row.id;
    current_row.id:=null;
  end if;

  if p.status<>'active' then
    if current_row.id is not null then
      update public.work_opportunities
      set applications_open=false,status='closed',version=version+1
      where id=current_row.id and (applications_open or status<>'closed');
      return current_row.id;
    end if;
    return null;
  end if;

  if not app_private.valid_compensation_terms(p.work_mode,p.compensation_type,p.compensation_currency,p.compensation_rate) then
    raise exception 'Valid project compensation defaults required for marketplace publication';
  end if;

  recruitment_open:=app_private.project_recruitment_effective_open(p.id);
  legacy_payment:=case when p.work_mode='paid' then 'paid' else 'unpaid' end;
  display_note:=case when p.work_mode='paid'
    then p.compensation_currency||' '||p.compensation_rate::text||' · '||replace(p.compensation_type,'_',' ')||' — '||p.compensation_note
    else p.compensation_note end;
  deadline:=((p.end_date+1)::timestamp at time zone 'UTC');
  remaining_capacity:=greatest(coalesce(p.required_volunteers,1)-app_private.project_committed_volunteer_count(p.id),0);

  if p.work_mode='paid' then
    funding:=app_private.project_paid_recruitment_requirement(p.id);
    funding_state_value:=funding->>'funding_state';
    max_units:=p.compensation_max_payable_units;
    if max_units is not null then max_amount:=app_private.max_contract_liability(p.compensation_rate,p.compensation_type,max_units);end if;
    recruitment_open:=recruitment_open and funding_state_value='funded' and remaining_capacity>0;
  else
    funding_state_value:='not_required';
  end if;

  if current_row.id is null then
    insert into public.work_opportunities(
      organization_id,title,description,geography_id,start_date,end_date,reply_by,
      payment_type,payment_note,status,created_by,survey_project_id,required_volunteers,
      required_skill,required_language,visibility,publication_state,applications_open,
      eligibility_note,published_at,work_mode,compensation_type,currency,rate,
      compensation_note,compensation_snapshot_version,marketplace_origin,marketplace_current,
      max_payable_units_per_contract,max_contract_amount,funding_state
    ) values(
      p.organization_id,p.title,p.purpose,p.geography_id,p.start_date,p.end_date,deadline,
      legacy_payment,display_note,case when recruitment_open then 'open' else 'closed' end,
      coalesce(auth.uid(),p.created_by),p.id,greatest(remaining_capacity,1),'','',
      'all',case when recruitment_open or p.work_mode='volunteer' then 'published' else 'draft' end,recruitment_open,
      case when p.work_mode='paid' and funding_state_value<>'funded'
        then 'Paid recruitment is hidden until finite contract liability and funding coverage are ready.'
        else 'Published project — open to all Field Workers. Apply if you are available for the project area and dates.' end,
      case when recruitment_open or p.work_mode='volunteer' then now() else null end,
      p.work_mode,p.compensation_type,p.compensation_currency,p.compensation_rate,p.compensation_note,p.compensation_version,
      'project_auto',true,max_units,max_amount,funding_state_value
    ) returning id into result;

    insert into public.audit_events(actor_id,organization_id,action,detail)
    values(coalesce(auth.uid(),p.created_by),p.organization_id,'project_marketplace_auto_published',jsonb_build_object(
      'project',p.id,'opportunity',result,'visibility','all','compensation_snapshot_version',p.compensation_version,
      'funding_state',funding_state_value,'max_payable_units',max_units,'max_contract_amount',max_amount
    ));
    return result;
  end if;

  update public.work_opportunities
  set title=p.title,description=p.purpose,geography_id=p.geography_id,start_date=p.start_date,end_date=p.end_date,
      reply_by=deadline,required_volunteers=greatest(remaining_capacity,1),visibility='all',
      publication_state=case when recruitment_open or p.work_mode='volunteer' then 'published' else 'draft' end,
      applications_open=recruitment_open,status=case when recruitment_open then 'open' else 'closed' end,
      eligibility_note=case when p.work_mode='paid' and funding_state_value<>'funded'
        then 'Paid recruitment is hidden until finite contract liability and funding coverage are ready.'
        else 'Published project — open to all Field Workers. Apply if you are available for the project area and dates.' end,
      published_at=case when recruitment_open or p.work_mode='volunteer' then coalesce(published_at,now()) else published_at end,
      max_payable_units_per_contract=max_units,max_contract_amount=max_amount,funding_state=funding_state_value,
      version=version+1
  where id=current_row.id returning id into result;
  return result;
end;
$$;

create or replace function app_private.sync_project_marketplace_state()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
  perform app_private.ensure_project_marketplace_opportunity(
    new.id,
    new.compensation_version is distinct from old.compensation_version
      or new.required_volunteers is distinct from old.required_volunteers
  );
  return new;
end;
$$;

create or replace function public.project_compensation_status(p_project uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $$
declare p public.survey_projects; funding jsonb; finance_visible boolean;
begin
  if not app_private.can_manage_project(p_project) then raise exception 'Project management permission required';end if;
  select * into p from public.survey_projects where id=p_project;
  if not found then raise exception 'Survey project not found';end if;
  funding:=app_private.project_paid_recruitment_requirement(p.id);
  finance_visible:=app_private.can_read_finance(p.organization_id);
  return jsonb_build_object(
    'project_id',p.id,'work_mode',p.work_mode,'compensation_type',p.compensation_type,
    'currency',p.compensation_currency,'rate',p.compensation_rate,'note',p.compensation_note,
    'version',p.compensation_version,'can_change',app_private.can_manage_project_team(p.id),
    'max_payable_units',p.compensation_max_payable_units,'unit_kind',funding->'unit_kind',
    'max_contract_amount',funding->'max_contract_amount','funding_state',funding->>'funding_state',
    'remaining_recruitment_capacity',funding->'remaining_capacity','funding_details_visible',finance_visible,
    'recruitment_required_amount',case when finance_visible then funding->'required_amount' else 'null'::jsonb end,
    'free_reserve',case when finance_visible then funding->'free_reserve' else 'null'::jsonb end,
    'funding_shortfall',case when finance_visible then funding->'shortfall' else 'null'::jsonb end,
    'legacy_unprotected_contracts',funding->'legacy_unprotected_contracts'
  );
end;
$$;

-- New signature with an explicit finite payable-unit cap.
create function public.set_project_compensation_defaults(
  p_project uuid,p_work_mode text,p_compensation_type text,p_currency text,p_rate numeric,p_max_payable_units integer,
  p_note text,p_reason text,p_version integer
) returns integer
language plpgsql
security definer
set search_path=''
as $$
declare p public.survey_projects;next_version integer;note text:=trim(coalesce(p_note,''));reason text:=trim(coalesce(p_reason,''));currency text:=upper(trim(coalesce(p_currency,'')));max_units integer:=p_max_payable_units;
begin
  if not app_private.can_manage_project_team(p_project) then raise exception 'NGO Admin or POEM survey-management permission required';end if;
  select * into p from public.survey_projects where id=p_project for update;
  if not found then raise exception 'Survey project not found';end if;
  if p.status<>'active' then raise exception 'Active project required';end if;
  if p.compensation_version is distinct from p_version then raise exception 'Compensation defaults changed. Reload';end if;
  if not app_private.valid_compensation_terms(p_work_mode,p_compensation_type,currency,p_rate) then raise exception 'Valid project compensation terms required';end if;
  if p_work_mode='paid' then
    if max_units is null or max_units not between 1 and 1000000 then raise exception 'FINITE_PAYABLE_CAP_REQUIRED: maximum payable units are required for paid work';end if;
    if p_compensation_type='fixed_assignment' and max_units<>1 then raise exception 'Fixed assignment maximum payable units must equal 1';end if;
    perform app_private.max_contract_liability(p_rate,p_compensation_type,max_units);
  else
    max_units:=null;
  end if;
  if length(note) not between 3 and 1000 then raise exception 'Compensation note is required';end if;
  if length(reason) not between 3 and 1000 then raise exception 'Reason is required';end if;

  update public.survey_projects
  set work_mode=p_work_mode,compensation_type=p_compensation_type,compensation_currency=currency,
      compensation_rate=p_rate,compensation_max_payable_units=max_units,compensation_note=note,
      compensation_version=compensation_version+1
  where id=p.id returning compensation_version into next_version;

  insert into public.audit_events(actor_id,organization_id,action,detail)
  values(auth.uid(),p.organization_id,'project_compensation_defaults_changed',jsonb_build_object(
    'project',p.id,'previous_work_mode',p.work_mode,'work_mode',p_work_mode,
    'previous_compensation_type',p.compensation_type,'compensation_type',p_compensation_type,
    'previous_currency',p.compensation_currency,'currency',currency,'previous_rate',p.compensation_rate,'rate',p_rate,
    'previous_max_payable_units',p.compensation_max_payable_units,'max_payable_units',max_units,
    'previous_note',p.compensation_note,'note',note,'reason',reason,'previous_version',p_version,'version',next_version
  ));
  return next_version;
end;
$$;

-- Cached pre-C1 clients may still update volunteer terms, but cannot create uncapped paid liability.
create or replace function public.set_project_compensation_defaults(
  p_project uuid,p_work_mode text,p_compensation_type text,p_currency text,p_rate numeric,p_note text,p_reason text,p_version integer
) returns integer
language plpgsql
security definer
set search_path=''
as $$
begin
  if p_work_mode='paid' then raise exception 'FINITE_PAYABLE_CAP_REQUIRED: refresh FieldLance and configure maximum payable units';end if;
  return public.set_project_compensation_defaults(p_project,p_work_mode,p_compensation_type,p_currency,p_rate,null,p_note,p_reason,p_version);
end;
$$;

-- Manual recruitment RPCs snapshot the same finite cap. Publishing still passes through the table guard.
create or replace function public.create_recruitment_opportunity(
  p_project uuid,p_title text,p_description text,p_geography uuid,p_start date,p_end date,
  p_reply_by timestamptz,p_payment text,p_payment_note text,p_required_volunteers integer,
  p_required_skill text,p_required_language text,p_visibility text,p_eligibility_note text,p_publish boolean
) returns uuid
language plpgsql
security definer
set search_path=''
as $$
declare p public.survey_projects;new_id uuid;legacy_payment text;display_note text;max_amount numeric(20,4):=null;funding_state_value text:='not_required';
begin
 select * into p from public.survey_projects where id=p_project for update;
 if not found or not app_private.can_review_survey(p_project) then raise exception 'Project recruitment management permission required';end if;
 if p.status<>'active' then raise exception 'Active survey project required';end if;
 if not app_private.valid_compensation_terms(p.work_mode,p.compensation_type,p.compensation_currency,p.compensation_rate) then raise exception 'Configure valid project compensation defaults before recruiting';end if;
 if p.work_mode='paid' then
   if p.compensation_max_payable_units is null then raise exception 'FINITE_PAYABLE_CAP_REQUIRED: configure maximum payable units before paid recruitment';end if;
   max_amount:=app_private.max_contract_liability(p.compensation_rate,p.compensation_type,p.compensation_max_payable_units);
   funding_state_value:=case when p_publish then 'funded' else 'awaiting_funding' end;
 end if;
 if p_title is null or length(trim(p_title)) not between 3 and 150 or p_description is null or length(trim(p_description)) not between 10 and 4000 then raise exception 'Valid title and expected tasks required';end if;
 if p_start is null or p_end is null or p_start<p.start_date or p_end>p.end_date or p_end<p_start then raise exception 'Opportunity dates must stay within project dates';end if;
 if p_reply_by is null or p_reply_by<=now() or p_reply_by>((p_start+1)::timestamp at time zone 'UTC') then raise exception 'Valid application deadline required';end if;
 if p_required_volunteers is null or p_required_volunteers not between 1 and 5000 or p_required_skill is null or length(p_required_skill)>100 or p_required_language is null or length(p_required_language)>100 then raise exception 'Valid positions and optional criteria required';end if;
 if p_visibility not in ('all','area','invite_only') then raise exception 'Valid recruitment visibility required';end if;
 if p_eligibility_note is null or length(p_eligibility_note)>1000 then raise exception 'Eligibility note is too long';end if;
 if p_publish is null then raise exception 'Publication decision required';end if;
 if not app_private.geo_active(p_geography) then raise exception 'Active geography required';end if;
 if not exists(with recursive areas as (select id from public.geographies where id=p.geography_id union all select g.id from public.geographies g join areas a on g.parent_id=a.id) select 1 from areas where id=p_geography) then raise exception 'Recruitment work area must be within the survey project area';end if;
 legacy_payment:=case when p.work_mode='paid' then 'paid' else 'unpaid' end;
 display_note:=case when p.work_mode='paid' then p.compensation_currency||' '||p.compensation_rate::text||' · '||replace(p.compensation_type,'_',' ')||' — '||p.compensation_note else p.compensation_note end;
 insert into public.work_opportunities(
   organization_id,title,description,geography_id,start_date,end_date,reply_by,payment_type,payment_note,created_by,
   survey_project_id,required_volunteers,required_skill,required_language,visibility,eligibility_note,publication_state,applications_open,published_at,
   work_mode,compensation_type,currency,rate,compensation_note,compensation_snapshot_version,
   max_payable_units_per_contract,max_contract_amount,funding_state
 ) values(
   p.organization_id,trim(p_title),trim(p_description),p_geography,p_start,p_end,p_reply_by,legacy_payment,display_note,auth.uid(),
   p_project,p_required_volunteers,trim(p_required_skill),trim(p_required_language),p_visibility,trim(p_eligibility_note),
   case when p_publish then 'published' else 'draft' end,p_publish,case when p_publish then now() else null end,
   p.work_mode,p.compensation_type,p.compensation_currency,p.compensation_rate,p.compensation_note,p.compensation_version,
   p.compensation_max_payable_units,max_amount,funding_state_value
 ) returning id into new_id;
 insert into public.audit_events(actor_id,organization_id,action,detail)
 values(auth.uid(),p.organization_id,'recruitment_opportunity_created',jsonb_build_object(
   'id',new_id,'project',p_project,'positions',p_required_volunteers,'visibility',p_visibility,'published',p_publish,
   'work_mode',p.work_mode,'compensation_type',p.compensation_type,'currency',p.compensation_currency,'rate',p.compensation_rate,
   'max_payable_units',p.compensation_max_payable_units,'max_contract_amount',max_amount,'compensation_snapshot_version',p.compensation_version
 ));
 return new_id;
end;
$$;

create or replace function public.create_project_opportunity(
  p_project uuid,p_title text,p_description text,p_geography uuid,p_start date,p_end date,
  p_reply_by timestamptz,p_payment text,p_payment_note text,p_required_volunteers integer,
  p_required_skill text,p_required_language text
) returns uuid
language plpgsql
security definer
set search_path=''
as $$
declare
  p public.survey_projects;
  new_id uuid;
  legacy_payment text;
  display_note text;
  max_amount numeric(20,4):=null;
  funding_state_value text:='not_required';
begin
  select * into p from public.survey_projects where id=p_project for update;
  if not found or not app_private.ngo_admin(p.organization_id) then raise exception 'Active NGO Admin for this project required';end if;
  if p.status<>'active' then raise exception 'Active survey project required';end if;
  if not app_private.valid_compensation_terms(p.work_mode,p.compensation_type,p.compensation_currency,p.compensation_rate) then raise exception 'Configure valid project compensation defaults before recruiting';end if;
  if p.work_mode='paid' then
    if p.compensation_max_payable_units is null then raise exception 'FINITE_PAYABLE_CAP_REQUIRED: configure maximum payable units before paid recruitment';end if;
    max_amount:=app_private.max_contract_liability(p.compensation_rate,p.compensation_type,p.compensation_max_payable_units);
    -- This retained compatibility RPC has no explicit draft/funding-review UI. Do not let an old client
    -- publish a paid listing that bypasses the 2.43.1 envelope contract.
    raise exception 'PAID_RECRUITMENT_CLIENT_UPDATE_REQUIRED: refresh FieldLance and use the current recruitment workspace to publish funded paid work';
  end if;
  if p_title is null or length(trim(p_title)) not between 3 and 150 or p_description is null or length(trim(p_description)) not between 10 and 4000 then raise exception 'Valid title and expected tasks required';end if;
  if p_start is null or p_end is null or p_start<p.start_date or p_end>p.end_date or p_end<p_start then raise exception 'Opportunity dates must stay within project dates';end if;
  if p_reply_by is null or p_reply_by<=now() or p_reply_by>((p_start+1)::timestamp at time zone 'UTC') then raise exception 'Valid reply deadline required';end if;
  if p_required_volunteers is null or p_required_volunteers not between 1 and 5000 or p_required_skill is null or length(p_required_skill)>100 or p_required_language is null or length(p_required_language)>100 then raise exception 'Valid positions and optional criteria required';end if;
  if not app_private.geo_active(p_geography) then raise exception 'Active geography required';end if;
  if not exists(with recursive areas as (select id from public.geographies where id=p.geography_id union all select g.id from public.geographies g join areas a on g.parent_id=a.id) select 1 from areas where id=p_geography) then raise exception 'Recruitment area must be within the survey project area';end if;
  legacy_payment:='unpaid';
  display_note:=p.compensation_note;
  insert into public.work_opportunities(
    organization_id,title,description,geography_id,start_date,end_date,reply_by,payment_type,payment_note,created_by,
    survey_project_id,required_volunteers,required_skill,required_language,
    work_mode,compensation_type,currency,rate,compensation_note,compensation_snapshot_version,
    max_payable_units_per_contract,max_contract_amount,funding_state
  ) values(
    p.organization_id,trim(p_title),trim(p_description),p_geography,p_start,p_end,p_reply_by,legacy_payment,display_note,auth.uid(),
    p_project,p_required_volunteers,trim(p_required_skill),trim(p_required_language),
    p.work_mode,p.compensation_type,p.compensation_currency,p.compensation_rate,p.compensation_note,p.compensation_version,
    null,null,funding_state_value
  ) returning id into new_id;
  insert into public.audit_events(actor_id,organization_id,action,detail)
  values(auth.uid(),p.organization_id,'project_opportunity_created',jsonb_build_object('id',new_id,'project',p_project,'positions',p_required_volunteers,'compensation_snapshot_version',p.compensation_version));
  return new_id;
end;
$$;

-- Refresh paid automatic publication after successful project funding. D will later extend the
-- funding reservation lifecycle for post-collection resolution top-ups.
create or replace function public.reserve_project_funding(
  p_project uuid,p_currency text,p_amount numeric,p_idempotency_key uuid,p_reason text
) returns uuid
language plpgsql
security definer
set search_path=''
as $$
declare
  p public.survey_projects;currency_code text:=upper(trim(coalesce(p_currency,'')));amount numeric(20,4):=p_amount;
  reason text:=trim(coalesce(p_reason,''));available uuid;reserved uuid;committed uuid;spent uuid;available_balance numeric(30,4);journal_id uuid;
begin
  if currency_code !~ '^[A-Z]{3}$' then raise exception 'ISO-style three-letter currency required';end if;
  perform app_private.lock_project_financial_scope(p_project,currency_code);
  if not app_private.can_manage_project_funding(p_project) then raise exception 'NGO Admin or POEM finance permission required';end if;
  select * into p from public.survey_projects where id=p_project for update;
  if not found then raise exception 'Survey project not found';end if;
  if p.status<>'active' then raise exception 'Active project required for new funding reservations';end if;
  if amount is null or amount<=0 or amount>9999999999999999.9999 then raise exception 'Positive reservation amount required';end if;
  if round(amount,4)<>amount then raise exception 'Reservation amount supports at most four decimal places';end if;
  if p_idempotency_key is null then raise exception 'Finance idempotency key required';end if;
  if length(reason) not between 3 and 1000 then raise exception 'Reservation reason is required';end if;

  available:=app_private.ensure_standard_finance_account(p.organization_id,null,'ORG:'||p.organization_id::text||':AVAILABLE:'||currency_code,'Organization available funds · '||currency_code,'asset','organization_available',currency_code);
  reserved:=app_private.ensure_standard_finance_account(p.organization_id,p.id,'PROJECT:'||p.id::text||':RESERVED:'||currency_code,'Project reserved funds · '||currency_code,'asset','project_reserved',currency_code);
  committed:=app_private.ensure_standard_finance_account(p.organization_id,p.id,'PROJECT:'||p.id::text||':COMMITTED:'||currency_code,'Project committed funds · '||currency_code,'asset','project_committed',currency_code);
  spent:=app_private.ensure_standard_finance_account(p.organization_id,p.id,'PROJECT:'||p.id::text||':SPENT:'||currency_code,'Project recognized spend · '||currency_code,'expense','project_spent',currency_code);
  perform app_private.lock_finance_accounts_ordered(array[available,reserved,committed,spent]);
  available_balance:=coalesce(app_private.finance_account_balance_raw(available),0);
  if available_balance<amount then raise exception 'Insufficient organization available funds';end if;

  journal_id:=app_private.post_finance_journal_core(
    p.organization_id,p.id,'project_funding_reserved',currency_code,'project_funding_action',p_idempotency_key::text,p_idempotency_key,reason,
    jsonb_build_array(
      jsonb_build_object('account_id',reserved,'direction','debit','amount',amount,'memo','Increase project reserved funding'),
      jsonb_build_object('account_id',available,'direction','credit','amount',amount,'memo','Reduce organization available funding')
    )
  );
  if p.status='active' and p.work_mode='paid' and currency_code=p.compensation_currency then
    perform app_private.ensure_project_marketplace_opportunity(p.id,false);
  end if;
  return journal_id;
end;
$$;

create or replace function public.project_funding_assurance(p_project uuid,p_currency text default 'PKR')
returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $$
declare
  p public.survey_projects;currency_code text:=app_private.financial_currency(p_currency);reserved_id uuid;reserved_balance numeric(20,4):=0;
  envelope_remaining numeric(20,4):=0;contract_remaining numeric(20,4):=0;amendment_remaining numeric(20,4):=0;
  free_reserve numeric(20,4):=0;requirement jsonb;shortfall numeric(20,4):=0;state text:='not_required';
begin
  select * into p from public.survey_projects where id=p_project;if not found then raise exception 'Survey project not found';end if;
  if not app_private.can_read_finance(p.organization_id) then raise exception 'Organization finance access required';end if;
  select id into reserved_id from public.finance_accounts where code=upper('PROJECT:'||p.id::text||':RESERVED:'||currency_code);
  if reserved_id is not null then reserved_balance:=coalesce(app_private.finance_account_balance_raw(reserved_id),0);end if;
  select coalesce(sum(remaining_amount),0) into envelope_remaining from public.project_recruitment_envelopes where project_id=p.id and currency=currency_code and activation_state='authoritative' and status in ('funded','active','exhausted');
  select coalesce(sum(remaining_amount),0) into contract_remaining from public.work_contract_reservations where project_id=p.id and currency=currency_code and activation_state='authoritative' and status in ('offered','active','terminal_protected');
  select coalesce(sum(remaining_amount),0) into amendment_remaining from public.work_amendment_funding_holds where project_id=p.id and currency=currency_code and activation_state='authoritative' and status='offered';
  free_reserve:=round(reserved_balance-envelope_remaining-contract_remaining-amendment_remaining,4);
  if p.work_mode='paid' and p.compensation_currency=currency_code then
    requirement:=app_private.project_paid_recruitment_requirement(p.id);
    state:=requirement->>'funding_state';shortfall:=coalesce((requirement->>'shortfall')::numeric,0);
  end if;
  return jsonb_build_object(
    'project_id',p.id,'currency',currency_code,'reserved_balance',reserved_balance,
    'recruitment_envelope_remaining',envelope_remaining,'contract_reservation_remaining',contract_remaining,
    'amendment_hold_remaining',amendment_remaining,'coverage_available',greatest(free_reserve,0),'shortfall',shortfall,
    'paid_offer_gate',free_reserve>=0 and state not in ('awaiting_cap','awaiting_funding','legacy_review_required'),
    'funding_state',state,'project_closure_state',p.project_closure_state,
    -- Compatibility keys retained while UI/client caches roll forward.
    'pending_offer_commitment',envelope_remaining,'active_assignment_commitment',contract_remaining,'released_commitment',0
  );
end;
$$;

-- Intermediate C1 safety: publication may activate, but no paid formal offer may be created until
-- C2 contract reservations are active. C2 deliberately removes this trigger.
create function app_private.block_paid_assignment_until_contract_reservations()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
  if new.work_mode='paid' then raise exception 'PAID_OFFER_RESERVATION_ACTIVATION_REQUIRED: refresh after the coordinated C2 activation';end if;
  return new;
end;
$$;
create trigger block_paid_assignment_until_contract_reservations
before insert on public.work_assignments
for each row execute function app_private.block_paid_assignment_until_contract_reservations();

-- Existing paid automatic listings are not allowed to keep advertising uncapped liability. Roll
-- them forward through the new state machine. Volunteer listings remain untouched.
do $$
declare r record;
begin
  for r in select id from public.survey_projects where status='active' and work_mode='paid' order by created_at,id loop
    perform app_private.ensure_project_marketplace_opportunity(r.id,true);
  end loop;
end;
$$;

revoke all on function app_private.compensation_unit_kind(text),app_private.max_contract_liability(numeric,text,integer),
  app_private.try_lock_project_financial_scope(uuid,text),
  app_private.project_unprotected_legacy_paid_count(uuid),app_private.project_authoritative_free_reserve(uuid,text),
  app_private.project_paid_recruitment_requirement(uuid),app_private.project_offer_exposure(uuid,numeric,text,integer),
  app_private.project_funding_coverage(uuid,text),app_private.guard_paid_opportunity_funding(),
  app_private.create_paid_opportunity_envelope(),app_private.rollover_recruitment_envelope(uuid),
  app_private.ensure_project_marketplace_opportunity(uuid,boolean),app_private.sync_project_marketplace_state(),
  app_private.block_paid_assignment_until_contract_reservations() from public,anon,authenticated;

revoke all on function public.set_project_compensation_defaults(uuid,text,text,text,numeric,integer,text,text,integer) from public,anon,authenticated;
grant execute on function public.set_project_compensation_defaults(uuid,text,text,text,numeric,integer,text,text,integer) to authenticated;
