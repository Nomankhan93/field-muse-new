-- FieldLance 2.43.1-B — Reservation Foundation, Security & Concurrency Protocol
-- Additive/shadow-only foundation. Existing funding, offer, payable and closure routines remain authoritative
-- until later coordinated 2.43.1 activation phases explicitly transfer authority.

create table public.financial_mutation_requests (
  request_id uuid primary key,
  project_id uuid not null references public.survey_projects(id),
  organization_id uuid not null references public.organizations(id),
  currency text not null check(currency ~ '^[A-Z]{3}$'),
  operation_type text not null check(operation_type ~ '^[a-z][a-z0-9_]{1,79}$'),
  canonical_payload jsonb not null check(jsonb_typeof(canonical_payload)='object'),
  payload_hash text not null check(payload_hash ~ '^[0-9a-f]{32}$'),
  status text not null default 'started' check(status in ('started','committed')),
  result_kind text,
  result_id uuid,
  result_payload jsonb,
  created_by uuid references public.accounts(id),
  created_at timestamptz not null default now(),
  committed_at timestamptz,
  check(
    (status='started' and committed_at is null and result_kind is null and result_id is null and result_payload is null)
    or
    (status='committed' and committed_at is not null and result_kind is not null and result_payload is not null and jsonb_typeof(result_payload)='object')
  ),
  check(result_kind is null or result_kind ~ '^[a-z][a-z0-9_]{1,79}$')
);

create index financial_mutation_requests_scope
on public.financial_mutation_requests(project_id,currency,created_at,request_id);

create table public.project_recruitment_envelopes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.survey_projects(id),
  organization_id uuid not null references public.organizations(id),
  opportunity_id uuid references public.work_opportunities(id),
  source_kind text not null check(source_kind in ('project_compensation','opportunity','legacy_commitment')),
  source_key text not null unique check(length(source_key) between 8 and 240),
  source_version integer check(source_version is null or source_version>0),
  currency text not null check(currency ~ '^[A-Z]{3}$'),
  compensation_type text not null check(compensation_type in ('per_verified_survey','daily_rate','fixed_assignment')),
  unit_kind text not null check(unit_kind in ('survey','day','fixed')),
  rate numeric(14,2) not null check(rate>0 and rate::text not in ('NaN','Infinity','-Infinity')),
  max_payable_units_per_contract integer not null check(max_payable_units_per_contract>0),
  max_contract_amount numeric(20,4) not null check(max_contract_amount>0 and max_contract_amount::text not in ('NaN','Infinity','-Infinity')),
  worker_capacity integer not null check(worker_capacity>0),
  authorized_amount numeric(20,4) not null check(authorized_amount>0 and authorized_amount::text not in ('NaN','Infinity','-Infinity')),
  remaining_amount numeric(20,4) not null check(remaining_amount>=0 and remaining_amount::text not in ('NaN','Infinity','-Infinity')),
  allocated_amount numeric(20,4) not null default 0 check(allocated_amount>=0 and allocated_amount::text not in ('NaN','Infinity','-Infinity')),
  released_amount numeric(20,4) not null default 0 check(released_amount>=0 and released_amount::text not in ('NaN','Infinity','-Infinity')),
  status text not null default 'provisional' check(status in ('provisional','funded','active','exhausted','rolled_over','released','cancelled')),
  activation_state text not null default 'shadow' check(activation_state in ('shadow','authoritative','retired')),
  terms_snapshot jsonb not null check(jsonb_typeof(terms_snapshot)='object'),
  created_by uuid references public.accounts(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1 check(version>0),
  check(remaining_amount+allocated_amount+released_amount=authorized_amount),
  check(round(rate::numeric*max_payable_units_per_contract,4)=max_contract_amount),
  check(round(max_contract_amount*worker_capacity,4)=authorized_amount),
  check((compensation_type='per_verified_survey' and unit_kind='survey')
     or (compensation_type='daily_rate' and unit_kind='day')
     or (compensation_type='fixed_assignment' and unit_kind='fixed' and max_payable_units_per_contract=1))
);

create index project_recruitment_envelopes_scope
on public.project_recruitment_envelopes(project_id,currency,activation_state,status,created_at,id);
create index project_recruitment_envelopes_opportunity
on public.project_recruitment_envelopes(opportunity_id,status) where opportunity_id is not null;

create table public.work_contract_reservations (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.survey_projects(id),
  organization_id uuid not null references public.organizations(id),
  assignment_id uuid not null unique references public.work_assignments(id),
  source_envelope_id uuid references public.project_recruitment_envelopes(id),
  source_key text not null unique check(length(source_key) between 8 and 240),
  currency text not null check(currency ~ '^[A-Z]{3}$'),
  compensation_type text not null check(compensation_type in ('per_verified_survey','daily_rate','fixed_assignment')),
  unit_kind text not null check(unit_kind in ('survey','day','fixed')),
  base_rate numeric(14,2) not null check(base_rate>0 and base_rate::text not in ('NaN','Infinity','-Infinity')),
  max_payable_units integer not null check(max_payable_units>0),
  original_authorized_amount numeric(20,4) not null check(original_authorized_amount>0 and original_authorized_amount::text not in ('NaN','Infinity','-Infinity')),
  authorized_amount numeric(20,4) not null check(authorized_amount>0 and authorized_amount::text not in ('NaN','Infinity','-Infinity')),
  remaining_amount numeric(20,4) not null check(remaining_amount>=0 and remaining_amount::text not in ('NaN','Infinity','-Infinity')),
  realized_amount numeric(20,4) not null default 0 check(realized_amount>=0 and realized_amount::text not in ('NaN','Infinity','-Infinity')),
  released_amount numeric(20,4) not null default 0 check(released_amount>=0 and released_amount::text not in ('NaN','Infinity','-Infinity')),
  status text not null default 'provisional' check(status in ('provisional','offered','active','terminal_protected','settled','released')),
  activation_state text not null default 'shadow' check(activation_state in ('shadow','authoritative','retired')),
  terms_version integer not null check(terms_version>0),
  terms_snapshot jsonb not null check(jsonb_typeof(terms_snapshot)='object'),
  created_by uuid references public.accounts(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1 check(version>0),
  check(remaining_amount+realized_amount+released_amount=authorized_amount),
  check(round(base_rate::numeric*max_payable_units,4)=original_authorized_amount),
  check(status not in ('provisional','offered') or authorized_amount=original_authorized_amount),
  check((compensation_type='per_verified_survey' and unit_kind='survey')
     or (compensation_type='daily_rate' and unit_kind='day')
     or (compensation_type='fixed_assignment' and unit_kind='fixed' and max_payable_units=1))
);

create index work_contract_reservations_scope
on public.work_contract_reservations(project_id,currency,activation_state,status,created_at,id);
create index work_contract_reservations_envelope
on public.work_contract_reservations(source_envelope_id,status) where source_envelope_id is not null;

create table public.work_amendment_funding_holds (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.survey_projects(id),
  organization_id uuid not null references public.organizations(id),
  assignment_id uuid not null references public.work_assignments(id),
  amendment_id uuid not null unique references public.work_contract_amendments(id),
  contract_reservation_id uuid not null references public.work_contract_reservations(id),
  source_key text not null unique check(length(source_key) between 8 and 240),
  currency text not null check(currency ~ '^[A-Z]{3}$'),
  proposed_rate numeric(14,2) check(proposed_rate is null or (proposed_rate>0 and proposed_rate::text not in ('NaN','Infinity','-Infinity'))),
  proposed_max_payable_units integer check(proposed_max_payable_units is null or proposed_max_payable_units>0),
  authorized_amount numeric(20,4) not null check(authorized_amount>0 and authorized_amount::text not in ('NaN','Infinity','-Infinity')),
  remaining_amount numeric(20,4) not null check(remaining_amount>=0 and remaining_amount::text not in ('NaN','Infinity','-Infinity')),
  incorporated_amount numeric(20,4) not null default 0 check(incorporated_amount>=0 and incorporated_amount::text not in ('NaN','Infinity','-Infinity')),
  released_amount numeric(20,4) not null default 0 check(released_amount>=0 and released_amount::text not in ('NaN','Infinity','-Infinity')),
  status text not null default 'provisional' check(status in ('provisional','offered','incorporated','released')),
  activation_state text not null default 'shadow' check(activation_state in ('shadow','authoritative','retired')),
  terms_snapshot jsonb not null check(jsonb_typeof(terms_snapshot)='object'),
  created_by uuid references public.accounts(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1 check(version>0),
  check(proposed_rate is not null or proposed_max_payable_units is not null),
  check(remaining_amount+incorporated_amount+released_amount=authorized_amount)
);

create index work_amendment_funding_holds_scope
on public.work_amendment_funding_holds(project_id,currency,activation_state,status,created_at,id);
create index work_amendment_funding_holds_contract
on public.work_amendment_funding_holds(contract_reservation_id,status);

create table public.financial_reservation_events (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique check(length(event_key) between 8 and 260),
  project_id uuid not null references public.survey_projects(id),
  organization_id uuid not null references public.organizations(id),
  currency text check(currency is null or currency ~ '^[A-Z]{3}$'),
  event_kind text not null check(event_kind in (
    'envelope_created','envelope_allocated','envelope_released','envelope_rolled_over',
    'contract_created','contract_activated','contract_realized','contract_released','contract_settled',
    'amendment_held','amendment_incorporated','amendment_released',
    'legacy_classified','legacy_resolved','activation_changed','correction'
  )),
  amount numeric(20,4) not null default 0 check(amount>=0 and amount::text not in ('NaN','Infinity','-Infinity')),
  from_bucket text check(from_bucket is null or from_bucket in ('free_reserve','recruitment_envelope','contract_reservation','amendment_hold','realized_payable','legacy_unknown','external')),
  to_bucket text check(to_bucket is null or to_bucket in ('free_reserve','recruitment_envelope','contract_reservation','amendment_hold','realized_payable','legacy_unknown','external')),
  envelope_id uuid references public.project_recruitment_envelopes(id),
  contract_reservation_id uuid references public.work_contract_reservations(id),
  amendment_hold_id uuid references public.work_amendment_funding_holds(id),
  request_id uuid references public.financial_mutation_requests(request_id),
  source_kind text,
  source_id uuid,
  actor_id uuid references public.accounts(id),
  actor_kind text not null default 'user' check(actor_kind in ('user','system','migration','service')),
  detail jsonb not null default '{}'::jsonb check(jsonb_typeof(detail)='object'),
  occurred_at timestamptz not null default now(),
  check((amount=0 and from_bucket is null and to_bucket is null)
     or (amount>0 and from_bucket is not null and to_bucket is not null and from_bucket<>to_bucket))
);

create index financial_reservation_events_scope
on public.financial_reservation_events(project_id,currency,occurred_at,id);
create index financial_reservation_events_contract
on public.financial_reservation_events(contract_reservation_id,occurred_at,id) where contract_reservation_id is not null;

-- Phase-B hard stop: infrastructure may be populated for shadow rehearsal, but cannot become
-- authoritative until a later coordinated activation migration deliberately replaces this guard.
create function app_private.enforce_financial_reservation_shadow_phase()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
  if new.activation_state<>'shadow' then raise exception '2.43.1-B reservation foundation is shadow-only';end if;
  return new;
end;
$$;

create trigger enforce_project_recruitment_envelope_shadow_phase
before insert or update on public.project_recruitment_envelopes
for each row execute function app_private.enforce_financial_reservation_shadow_phase();
create trigger enforce_work_contract_reservation_shadow_phase
before insert or update on public.work_contract_reservations
for each row execute function app_private.enforce_financial_reservation_shadow_phase();
create trigger enforce_work_amendment_funding_hold_shadow_phase
before insert or update on public.work_amendment_funding_holds
for each row execute function app_private.enforce_financial_reservation_shadow_phase();

create function app_private.financial_currency(p_currency text)
returns text
language plpgsql
immutable
set search_path=''
as $$
declare result text:=upper(trim(coalesce(p_currency,'')));
begin
  if result !~ '^[A-Z]{3}$' then raise exception 'CURRENCY_MISMATCH: ISO-style three-letter currency required';end if;
  return result;
end;
$$;

create function app_private.financial_payload_hash(p_payload jsonb)
returns text
language sql
immutable
set search_path=''
as $$
  select md5(coalesce(p_payload,'{}'::jsonb)::text);
$$;

-- Canonical first lock for every later reservation-changing operation. Advisory locks avoid
-- introducing a physical project-row lock after lower-order assignment/payable rows.
create function app_private.lock_project_financial_scope(p_project uuid,p_currency text)
returns void
language plpgsql
security definer
set search_path=''
as $$
declare currency_code text:=app_private.financial_currency(p_currency);
begin
  if p_project is null or not exists(select 1 from public.survey_projects where id=p_project) then raise exception 'Survey project not found';end if;
  perform pg_advisory_xact_lock(hashtextextended('fieldlance:financial:'||p_project::text||':'||currency_code,0));
end;
$$;

create function app_private.lock_project_financial_scopes(p_project uuid,p_currencies text[])
returns void
language plpgsql
security definer
set search_path=''
as $$
declare currency_code text;
begin
  if p_project is null or not exists(select 1 from public.survey_projects where id=p_project) then raise exception 'Survey project not found';end if;
  if p_currencies is null or cardinality(p_currencies)=0 then raise exception 'At least one financial currency required';end if;
  for currency_code in
    select distinct app_private.financial_currency(currency_value) from unnest(p_currencies) as u(currency_value) order by 1
  loop
    perform pg_advisory_xact_lock(hashtextextended('fieldlance:financial:'||p_project::text||':'||currency_code,0));
  end loop;
end;
$$;

-- Finance-account rows are lower-order than project/currency + contract/source rows. Callers pass
-- every account they intend to mutate; IDs are locked in deterministic order.
create function app_private.lock_finance_accounts_ordered(p_accounts uuid[])
returns void
language plpgsql
security definer
set search_path=''
as $$
declare account_id uuid; locked_id uuid;
begin
  if p_accounts is null then return;end if;
  for account_id in select distinct account_value from unnest(p_accounts) as u(account_value) where account_value is not null order by account_value
  loop
    select id into locked_id from public.finance_accounts where id=account_id for update;
    if locked_id is null then raise exception 'Finance account not found';end if;
  end loop;
end;
$$;

create function app_private.begin_financial_mutation_request(
  p_request uuid,p_operation text,p_project uuid,p_organization uuid,p_currency text,p_payload jsonb
) returns jsonb
language plpgsql
security definer
set search_path=''
as $$
declare
  operation_name text:=lower(trim(coalesce(p_operation,'')));
  currency_code text:=app_private.financial_currency(p_currency);
  payload jsonb:=coalesce(p_payload,'{}'::jsonb);
  payload_digest text;
  prior public.financial_mutation_requests;
  inserted_count integer:=0;
begin
  if p_request is null then raise exception 'Financial mutation request key required';end if;
  if operation_name !~ '^[a-z][a-z0-9_]{1,79}$' then raise exception 'Valid financial operation type required';end if;
  if jsonb_typeof(payload)<>'object' then raise exception 'Financial mutation payload must be an object';end if;
  if not exists(select 1 from public.survey_projects p where p.id=p_project and p.organization_id=p_organization) then raise exception 'Project/organization financial scope mismatch';end if;
  payload_digest:=app_private.financial_payload_hash(payload);
  perform app_private.lock_project_financial_scope(p_project,currency_code);

  insert into public.financial_mutation_requests(request_id,project_id,organization_id,currency,operation_type,canonical_payload,payload_hash,created_by)
  values(p_request,p_project,p_organization,currency_code,operation_name,payload,payload_digest,auth.uid())
  on conflict(request_id) do nothing;
  get diagnostics inserted_count=row_count;

  select * into prior from public.financial_mutation_requests where request_id=p_request for update;
  if prior.operation_type<>operation_name
     or prior.project_id<>p_project
     or prior.organization_id<>p_organization
     or prior.currency<>currency_code
     or prior.payload_hash<>payload_digest
     or prior.canonical_payload<>payload
  then
    raise exception 'IDEMPOTENCY_PAYLOAD_MISMATCH: request identity already belongs to different financial intent';
  end if;

  if prior.status='committed' then
    return jsonb_build_object('replay',true,'request_id',prior.request_id,'result_kind',prior.result_kind,'result_id',prior.result_id,'result',prior.result_payload);
  end if;
  if inserted_count=0 then raise exception 'Financial mutation request is incomplete; recovery required';end if;
  return jsonb_build_object('replay',false,'request_id',prior.request_id);
end;
$$;

create function app_private.complete_financial_mutation_request(
  p_request uuid,p_result_kind text,p_result_id uuid,p_result jsonb default '{}'::jsonb
) returns jsonb
language plpgsql
security definer
set search_path=''
as $$
declare prior public.financial_mutation_requests; v_result_kind text:=lower(trim(coalesce(p_result_kind,''))); v_result_payload jsonb:=coalesce(p_result,'{}'::jsonb);
begin
  if v_result_kind !~ '^[a-z][a-z0-9_]{1,79}$' then raise exception 'Valid financial result type required';end if;
  if jsonb_typeof(v_result_payload)<>'object' then raise exception 'Financial result payload must be an object';end if;
  select * into prior from public.financial_mutation_requests where request_id=p_request for update;
  if not found then raise exception 'Financial mutation request not found';end if;
  if prior.status='committed' then
    if prior.result_kind=v_result_kind and prior.result_id is not distinct from p_result_id and prior.result_payload=v_result_payload then
      return jsonb_build_object('request_id',prior.request_id,'result_kind',prior.result_kind,'result_id',prior.result_id,'result',prior.result_payload);
    end if;
    raise exception 'IDEMPOTENCY_PAYLOAD_MISMATCH: committed request result differs';
  end if;
  update public.financial_mutation_requests
  set status='committed',result_kind=v_result_kind,result_id=p_result_id,result_payload=v_result_payload,committed_at=now()
  where request_id=p_request;
  return jsonb_build_object('request_id',p_request,'result_kind',v_result_kind,'result_id',p_result_id,'result',v_result_payload);
end;
$$;

create function app_private.protect_financial_mutation_request()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
  if old.status='committed' then raise exception 'Committed financial mutation request is immutable';end if;
  if new.request_id<>old.request_id or new.project_id<>old.project_id or new.organization_id<>old.organization_id
     or new.currency<>old.currency or new.operation_type<>old.operation_type or new.canonical_payload<>old.canonical_payload
     or new.payload_hash<>old.payload_hash or new.created_by is distinct from old.created_by or new.created_at<>old.created_at
  then raise exception 'Financial mutation request identity/payload is immutable';end if;
  if old.status='started' and new.status<>'committed' then raise exception 'Financial mutation request may only transition started -> committed';end if;
  return new;
end;
$$;

create trigger protect_financial_mutation_request
before update on public.financial_mutation_requests
for each row execute function app_private.protect_financial_mutation_request();

create function app_private.protect_financial_reservation_event()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
  raise exception 'Financial reservation events are append-only';
end;
$$;

create trigger protect_financial_reservation_event
before update or delete on public.financial_reservation_events
for each row execute function app_private.protect_financial_reservation_event();

create function app_private.validate_financial_reservation_ownership()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
declare a public.work_assignments; e public.project_recruitment_envelopes; amend public.work_contract_amendments; c public.work_contract_reservations;
begin
  if not exists(select 1 from public.survey_projects p where p.id=new.project_id and p.organization_id=new.organization_id) then
    raise exception 'Financial reservation project/organization mismatch';
  end if;

  if tg_table_name='project_recruitment_envelopes' then
    if new.opportunity_id is not null and not exists(
      select 1 from public.work_opportunities o
      where o.id=new.opportunity_id and o.survey_project_id=new.project_id and o.organization_id=new.organization_id
        and o.payment_type='paid' and upper(o.currency) is not distinct from new.currency
    ) then raise exception 'Recruitment envelope opportunity ownership/currency mismatch';end if;
  elsif tg_table_name='work_contract_reservations' then
    select * into a from public.work_assignments where id=new.assignment_id;
    if not found or a.survey_project_id is distinct from new.project_id or a.organization_id is distinct from new.organization_id
       or upper(a.currency) is distinct from new.currency then
      raise exception 'Contract reservation assignment ownership/currency mismatch';
    end if;
    if a.work_mode is distinct from 'paid' or a.compensation_type is distinct from new.compensation_type then raise exception 'Contract reservation compensation mismatch';end if;
    if new.source_envelope_id is not null then
      select * into e from public.project_recruitment_envelopes where id=new.source_envelope_id;
      if not found or e.project_id<>new.project_id or e.organization_id<>new.organization_id or e.currency<>new.currency then
        raise exception 'Contract reservation envelope ownership/currency mismatch';
      end if;
    end if;
  elsif tg_table_name='work_amendment_funding_holds' then
    select * into amend from public.work_contract_amendments where id=new.amendment_id;
    select * into c from public.work_contract_reservations where id=new.contract_reservation_id;
    if amend.id is null or c.id is null or amend.assignment_id<>new.assignment_id or c.assignment_id<>new.assignment_id
       or c.project_id<>new.project_id or c.organization_id<>new.organization_id or c.currency<>new.currency
    then raise exception 'Amendment funding hold ownership/currency mismatch';end if;
  end if;
  return new;
end;
$$;

create trigger validate_project_recruitment_envelope_ownership
before insert or update on public.project_recruitment_envelopes
for each row execute function app_private.validate_financial_reservation_ownership();
create trigger validate_work_contract_reservation_ownership
before insert or update on public.work_contract_reservations
for each row execute function app_private.validate_financial_reservation_ownership();
create trigger validate_work_amendment_funding_hold_ownership
before insert or update on public.work_amendment_funding_holds
for each row execute function app_private.validate_financial_reservation_ownership();

create function app_private.validate_financial_reservation_event_ownership()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
declare
  e public.project_recruitment_envelopes;
  c public.work_contract_reservations;
  h public.work_amendment_funding_holds;
  r public.financial_mutation_requests;
begin
  if not exists(select 1 from public.survey_projects p where p.id=new.project_id and p.organization_id=new.organization_id) then
    raise exception 'Financial reservation event project/organization mismatch';
  end if;
  if new.envelope_id is not null then
    select * into e from public.project_recruitment_envelopes where id=new.envelope_id;
    if not found or e.project_id is distinct from new.project_id or e.organization_id is distinct from new.organization_id
       or e.currency is distinct from new.currency then raise exception 'Financial reservation event envelope scope mismatch';end if;
  end if;
  if new.contract_reservation_id is not null then
    select * into c from public.work_contract_reservations where id=new.contract_reservation_id;
    if not found or c.project_id is distinct from new.project_id or c.organization_id is distinct from new.organization_id
       or c.currency is distinct from new.currency then raise exception 'Financial reservation event contract scope mismatch';end if;
  end if;
  if new.amendment_hold_id is not null then
    select * into h from public.work_amendment_funding_holds where id=new.amendment_hold_id;
    if not found or h.project_id is distinct from new.project_id or h.organization_id is distinct from new.organization_id
       or h.currency is distinct from new.currency then raise exception 'Financial reservation event amendment scope mismatch';end if;
  end if;
  if new.request_id is not null then
    select * into r from public.financial_mutation_requests where request_id=new.request_id;
    if not found or r.project_id is distinct from new.project_id or r.organization_id is distinct from new.organization_id
       or r.currency is distinct from new.currency then raise exception 'Financial reservation event request scope mismatch';end if;
  end if;
  return new;
end;
$$;

create trigger validate_financial_reservation_event_ownership
before insert on public.financial_reservation_events
for each row execute function app_private.validate_financial_reservation_event_ownership();

create function app_private.validate_financial_reservation_transition()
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
  if tg_table_name='project_recruitment_envelopes' and (
       new.opportunity_id is distinct from old.opportunity_id or new.source_kind<>old.source_kind or new.source_version is distinct from old.source_version
       or new.compensation_type<>old.compensation_type or new.unit_kind<>old.unit_kind or new.rate<>old.rate
       or new.max_payable_units_per_contract<>old.max_payable_units_per_contract or new.max_contract_amount<>old.max_contract_amount
       or new.worker_capacity<>old.worker_capacity or new.terms_snapshot<>old.terms_snapshot
     ) then raise exception 'Recruitment envelope source/terms identity is immutable';end if;
  if tg_table_name='work_contract_reservations' and (
       new.assignment_id<>old.assignment_id or new.source_envelope_id is distinct from old.source_envelope_id
       or new.compensation_type<>old.compensation_type or new.unit_kind<>old.unit_kind or new.base_rate<>old.base_rate
       or new.max_payable_units<>old.max_payable_units or new.original_authorized_amount<>old.original_authorized_amount
       or new.terms_version<>old.terms_version or new.terms_snapshot<>old.terms_snapshot
     ) then raise exception 'Contract reservation source/base terms identity is immutable';end if;
  if tg_table_name='work_amendment_funding_holds' and (
       new.assignment_id<>old.assignment_id or new.amendment_id<>old.amendment_id or new.contract_reservation_id<>old.contract_reservation_id
       or new.proposed_rate is distinct from old.proposed_rate or new.proposed_max_payable_units is distinct from old.proposed_max_payable_units
       or new.terms_snapshot<>old.terms_snapshot
     ) then raise exception 'Amendment funding hold source/terms identity is immutable';end if;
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
      or (old.status='terminal_protected' and new.status in ('settled','released'));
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

create trigger validate_project_recruitment_envelope_transition
before update on public.project_recruitment_envelopes
for each row execute function app_private.validate_financial_reservation_transition();
create trigger validate_work_contract_reservation_transition
before update on public.work_contract_reservations
for each row execute function app_private.validate_financial_reservation_transition();
create trigger validate_work_amendment_funding_hold_transition
before update on public.work_amendment_funding_holds
for each row execute function app_private.validate_financial_reservation_transition();

alter table public.financial_mutation_requests enable row level security;
alter table public.project_recruitment_envelopes enable row level security;
alter table public.work_contract_reservations enable row level security;
alter table public.work_amendment_funding_holds enable row level security;
alter table public.financial_reservation_events enable row level security;

create policy project_recruitment_envelope_read on public.project_recruitment_envelopes
for select to authenticated using(app_private.can_read_finance(organization_id));
create policy work_contract_reservation_read on public.work_contract_reservations
for select to authenticated using(app_private.can_read_finance(organization_id));
create policy work_amendment_funding_hold_read on public.work_amendment_funding_holds
for select to authenticated using(app_private.can_read_finance(organization_id));
create policy financial_reservation_event_read on public.financial_reservation_events
for select to authenticated using(app_private.can_read_finance(organization_id));

-- Mutation request identities/payloads are private implementation details and are intentionally not
-- directly selectable by authenticated clients. Security-definer RPCs may replay safe results later.
revoke all on public.financial_mutation_requests from public,anon,authenticated;
revoke all on public.project_recruitment_envelopes from public,anon,authenticated;
revoke all on public.work_contract_reservations from public,anon,authenticated;
revoke all on public.work_amendment_funding_holds from public,anon,authenticated;
revoke all on public.financial_reservation_events from public,anon,authenticated;
grant select on public.project_recruitment_envelopes,public.work_contract_reservations,public.work_amendment_funding_holds,public.financial_reservation_events to authenticated;
grant all on public.financial_mutation_requests,public.project_recruitment_envelopes,public.work_contract_reservations,public.work_amendment_funding_holds,public.financial_reservation_events to service_role;

revoke all on function app_private.enforce_financial_reservation_shadow_phase(),app_private.financial_currency(text),app_private.financial_payload_hash(jsonb),app_private.lock_project_financial_scope(uuid,text),app_private.lock_project_financial_scopes(uuid,text[]),app_private.lock_finance_accounts_ordered(uuid[]),app_private.begin_financial_mutation_request(uuid,text,uuid,uuid,text,jsonb),app_private.complete_financial_mutation_request(uuid,text,uuid,jsonb),app_private.protect_financial_mutation_request(),app_private.protect_financial_reservation_event(),app_private.validate_financial_reservation_event_ownership(),app_private.validate_financial_reservation_ownership(),app_private.validate_financial_reservation_transition() from public,anon,authenticated;
