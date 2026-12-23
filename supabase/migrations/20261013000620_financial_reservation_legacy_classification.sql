-- FieldLance 2.43.1-B — Legacy classification/backfill framework
-- Classifies legacy financial-contract evidence without inventing caps or activating new reservations.

create table public.financial_legacy_exposures (
  id uuid primary key default gen_random_uuid(),
  source_key text not null unique check(length(source_key) between 8 and 260),
  source_kind text not null check(source_kind in ('funding_commitment','work_assignment','paid_opportunity')),
  source_id uuid not null,
  project_id uuid not null references public.survey_projects(id),
  organization_id uuid not null references public.organizations(id),
  currency text check(currency is null or currency ~ '^[A-Z]{3}$'),
  classification text not null check(classification in ('known_covered','known_underfunded','unknown_review_required','eligible_terminal')),
  exposure_amount numeric(20,4) check(exposure_amount is null or (exposure_amount>=0 and exposure_amount::text not in ('NaN','Infinity','-Infinity'))),
  protected_amount numeric(20,4) check(protected_amount is null or (protected_amount>=0 and protected_amount::text not in ('NaN','Infinity','-Infinity'))),
  classification_reason text not null check(length(classification_reason) between 5 and 2000),
  evidence jsonb not null check(jsonb_typeof(evidence)='object'),
  review_status text not null default 'unreviewed' check(review_status in ('unreviewed','in_review','reviewed')),
  resolution_status text not null default 'open' check(resolution_status in ('open','resolved','superseded')),
  resolution_kind text,
  resolution_note text not null default '' check(length(resolution_note)<=2000),
  reviewed_by uuid references public.accounts(id),
  reviewed_at timestamptz,
  origin text not null default 'migration' check(origin in ('migration','system','reviewer')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1 check(version>0),
  check((review_status='reviewed' and reviewed_at is not null) or review_status<>'reviewed'),
  check((resolution_status='open') or (review_status='reviewed' and length(trim(resolution_note))>=3))
);

create index financial_legacy_exposures_scope
on public.financial_legacy_exposures(project_id,currency,classification,resolution_status,source_key);
create index financial_legacy_exposures_source
on public.financial_legacy_exposures(source_kind,source_id);

alter table public.financial_reservation_events
  add column legacy_exposure_id uuid references public.financial_legacy_exposures(id);

create function app_private.validate_financial_legacy_event_ownership()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
declare l public.financial_legacy_exposures;
begin
  if new.legacy_exposure_id is null then return new;end if;
  select * into l from public.financial_legacy_exposures where id=new.legacy_exposure_id;
  if not found or l.project_id is distinct from new.project_id or l.organization_id is distinct from new.organization_id
     or l.currency is distinct from new.currency
  then raise exception 'Financial reservation event legacy scope mismatch';end if;
  if new.event_kind not in ('legacy_classified','legacy_resolved','correction') then
    raise exception 'Legacy-linked financial reservation event kind mismatch';
  end if;
  return new;
end;
$$;

create trigger validate_financial_legacy_event_ownership
before insert on public.financial_reservation_events
for each row execute function app_private.validate_financial_legacy_event_ownership();

alter table public.financial_legacy_exposures enable row level security;
create policy financial_legacy_exposure_read on public.financial_legacy_exposures
for select to authenticated using(app_private.can_read_finance(organization_id));
revoke all on public.financial_legacy_exposures from public,anon,authenticated;
grant select on public.financial_legacy_exposures to authenticated;
grant all on public.financial_legacy_exposures to service_role;

create function app_private.protect_financial_legacy_identity()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
  if new.source_key<>old.source_key or new.source_kind<>old.source_kind or new.source_id<>old.source_id
     or new.project_id<>old.project_id or new.organization_id<>old.organization_id or new.currency is distinct from old.currency
     or new.origin<>old.origin
  then raise exception 'Legacy financial classification identity is immutable';end if;
  new.version:=old.version+1;
  new.updated_at:=now();
  return new;
end;
$$;

create trigger protect_financial_legacy_identity
before update on public.financial_legacy_exposures
for each row execute function app_private.protect_financial_legacy_identity();

create function app_private.backfill_financial_legacy_exposures(p_after_key text default null,p_limit integer default 500)
returns jsonb
language plpgsql
security definer
set search_path=''
as $$
declare
  batch_limit integer:=least(greatest(coalesce(p_limit,500),1),5000);
  scanned_count integer:=0;
  inserted_count integer:=0;
  event_count integer:=0;
  next_after text;
begin
  perform pg_advisory_xact_lock(hashtextextended('fieldlance:financial-legacy-backfill',0));

  create temporary table if not exists fieldlance_legacy_batch(
    source_key text primary key,source_kind text,source_id uuid,project_id uuid,organization_id uuid,currency text,
    classification text,exposure_amount numeric(20,4),protected_amount numeric(20,4),classification_reason text,evidence jsonb
  ) on commit drop;
  truncate table pg_temp.fieldlance_legacy_batch;

  insert into pg_temp.fieldlance_legacy_batch
  with candidates as (
    select
      'assignment:'||w.id::text source_key,'work_assignment'::text source_kind,w.id source_id,
      w.survey_project_id project_id,w.organization_id,upper(w.currency) currency,
      case when w.status='declined' and not exists(select 1 from public.work_payable_units u where u.assignment_id=w.id)
        then 'eligible_terminal' else 'unknown_review_required' end classification,
      case when w.compensation_type='fixed_assignment' and w.rate is not null then round(w.rate::numeric,4) else null end exposure_amount,
      null::numeric(20,4) protected_amount,
      case
        when w.status='declined' and not exists(select 1 from public.work_payable_units u where u.assignment_id=w.id)
          then 'Declined paid offer has no recorded payable unit; terminal eligibility still requires review before legacy resolution.'
        when w.compensation_type='fixed_assignment'
          then 'Fixed liability amount is derivable, but legacy aggregate funding cannot be safely attributed to this contract without conversion review.'
        else 'Legacy paid contract has no accepted finite payable-unit cap; do not infer one from dates or target_surveys.'
      end classification_reason,
      jsonb_build_object(
        'assignment_id',w.id,'status',w.status,'source_kind',w.source_kind,'opportunity_id',w.opportunity_id,
        'compensation_type',w.compensation_type,'rate',w.rate,'currency',w.currency,'target_surveys',w.target_surveys,
        'start_date',w.start_date,'end_date',w.end_date,'responded_at',w.responded_at,'compensation_source',w.compensation_source,
        'compensation_source_version',w.compensation_source_version
      ) evidence
    from public.work_assignments w where w.work_mode='paid'

    union all

    select
      'commitment:'||c.id::text,'funding_commitment',c.id,c.project_id,c.organization_id,upper(c.currency),
      'unknown_review_required',null::numeric(20,4),null::numeric(20,4),
      'Legacy opportunity-level commitment is aggregate metadata; it must not be attributed to individual contracts or treated as new free reserve without conversion review.',
      jsonb_build_object('commitment_id',c.id,'opportunity_id',c.opportunity_id,'legacy_amount',c.amount,'legacy_status',c.status,'legacy_version',c.version,'created_at',c.created_at,'released_at',c.released_at)
    from public.project_funding_commitments c

    union all

    select
      'opportunity:'||o.id::text,'paid_opportunity',o.id,o.survey_project_id,o.organization_id,
      case when o.currency is not null and upper(o.currency)~'^[A-Z]{3}$' then upper(o.currency) else null end,
      'unknown_review_required',null::numeric(20,4),null::numeric(20,4),
      case when o.compensation_snapshot_version is null
        then 'Legacy paid opportunity has no trustworthy structured compensation snapshot.'
        else 'Paid opportunity predates finite contract-unit authorization; existing required_volunteers/target fields are not accepted payment caps.' end,
      jsonb_build_object('opportunity_id',o.id,'status',o.status,'publication_state',o.publication_state,'reply_by',o.reply_by,
        'required_volunteers',o.required_volunteers,'compensation_type',o.compensation_type,'rate',o.rate,'currency',o.currency,
        'compensation_snapshot_version',o.compensation_snapshot_version,'payment_note',o.payment_note)
    from public.work_opportunities o where o.payment_type='paid' and o.survey_project_id is not null
  )
  select * from candidates
  where source_key>coalesce(p_after_key,'')
  order by source_key
  limit batch_limit;

  select count(*),max(source_key) into scanned_count,next_after from pg_temp.fieldlance_legacy_batch;

  insert into public.financial_legacy_exposures(
    source_key,source_kind,source_id,project_id,organization_id,currency,classification,exposure_amount,protected_amount,
    classification_reason,evidence,review_status,resolution_status,origin
  )
  select source_key,source_kind,source_id,project_id,organization_id,currency,classification,exposure_amount,protected_amount,
    classification_reason,evidence,'unreviewed','open','migration'
  from pg_temp.fieldlance_legacy_batch
  on conflict(source_key) do nothing;
  get diagnostics inserted_count=row_count;

  insert into public.financial_reservation_events(
    event_key,project_id,organization_id,currency,event_kind,amount,legacy_exposure_id,source_kind,source_id,actor_kind,detail
  )
  select 'legacy-classified:'||x.source_key,x.project_id,x.organization_id,x.currency,'legacy_classified',0,l.id,x.source_kind,x.source_id,'migration',
    jsonb_build_object('classification',l.classification,'reason',l.classification_reason,'origin',l.origin)
  from pg_temp.fieldlance_legacy_batch x
  join public.financial_legacy_exposures l on l.source_key=x.source_key
  on conflict(event_key) do nothing;
  get diagnostics event_count=row_count;

  if scanned_count<batch_limit then next_after:=null;end if;
  return jsonb_build_object('scanned',scanned_count,'inserted',inserted_count,'events_inserted',event_count,'next_after',next_after);
end;
$$;

-- Backfill is intentionally operator-driven in Phase B. The old runtime remains active after this
-- migration, so a one-time migration scan could become stale immediately. Run the bounded helper on a
-- populated clone and again inside the later controlled activation window; restart from the beginning or
-- continue from the returned cursor. Duplicate source/event keys make reruns safe.

create function app_private.financial_reservation_snapshot(p_project uuid,p_currency text)
returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $$
declare
  currency_code text:=app_private.financial_currency(p_currency);
  reserved_id uuid;
  reserved_balance numeric(20,4):=0;
  envelope_remaining numeric(20,4):=0;
  contract_remaining numeric(20,4):=0;
  amendment_remaining numeric(20,4):=0;
  unknown_count integer:=0;
  legacy_open_count integer:=0;
  protected_total numeric(20,4):=0;
begin
  if not exists(select 1 from public.survey_projects where id=p_project) then raise exception 'Survey project not found';end if;
  select id into reserved_id from public.finance_accounts where code=upper('PROJECT:'||p_project::text||':RESERVED:'||currency_code);
  if reserved_id is not null then reserved_balance:=coalesce(app_private.finance_account_balance_raw(reserved_id),0);end if;

  select coalesce(sum(remaining_amount),0) into envelope_remaining from public.project_recruitment_envelopes
  where project_id=p_project and currency=currency_code and activation_state='authoritative' and status in ('funded','active','exhausted');
  select coalesce(sum(remaining_amount),0) into contract_remaining from public.work_contract_reservations
  where project_id=p_project and currency=currency_code and activation_state='authoritative' and status in ('offered','active','terminal_protected');
  select coalesce(sum(remaining_amount),0) into amendment_remaining from public.work_amendment_funding_holds
  where project_id=p_project and currency=currency_code and activation_state='authoritative' and status='offered';
  select count(*)::int into legacy_open_count from public.financial_legacy_exposures
  where project_id=p_project and resolution_status='open' and (currency is null or currency=currency_code);
  select count(*)::int into unknown_count from public.financial_legacy_exposures
  where project_id=p_project and classification='unknown_review_required' and resolution_status='open'
    and (currency is null or currency=currency_code);

  protected_total:=envelope_remaining+contract_remaining+amendment_remaining;

  return jsonb_build_object(
    'project_id',p_project,'currency',currency_code,'foundation_authoritative',false,
    'reserved_balance',reserved_balance,'recruitment_envelope_remaining',envelope_remaining,
    'contract_reservation_remaining',contract_remaining,'amendment_hold_remaining',amendment_remaining,
    'protected_total',protected_total,'legacy_open_count',legacy_open_count,'legacy_review_required_count',unknown_count,
    'legacy_backfill_required',true,
    'free_reserve_if_activated',null,
    'free_reserve_calculable',false
  );
end;
$$;

create function public.project_financial_reservation_foundation_status(p_project uuid,p_currency text)
returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $$
declare p public.survey_projects; currency_code text:=app_private.financial_currency(p_currency); snapshot jsonb;
begin
  select * into p from public.survey_projects where id=p_project;
  if not found then raise exception 'Survey project not found';end if;
  if not app_private.can_read_finance(p.organization_id) then raise exception 'Organization finance access required';end if;
  snapshot:=app_private.financial_reservation_snapshot(p_project,currency_code);
  return snapshot||jsonb_build_object(
    'shadow_envelopes',(select count(*) from public.project_recruitment_envelopes where project_id=p_project and currency=currency_code and activation_state='shadow'),
    'shadow_contract_reservations',(select count(*) from public.work_contract_reservations where project_id=p_project and currency=currency_code and activation_state='shadow'),
    'shadow_amendment_holds',(select count(*) from public.work_amendment_funding_holds where project_id=p_project and currency=currency_code and activation_state='shadow'),
    'legacy_classifications',(select count(*) from public.financial_legacy_exposures where project_id=p_project and (currency is null or currency=currency_code))
  );
end;
$$;

-- Phase B safety assertion: additive schema/backfill may not silently activate the new authority.
do $$
begin
  if exists(select 1 from public.project_recruitment_envelopes where activation_state<>'shadow')
     or exists(select 1 from public.work_contract_reservations where activation_state<>'shadow')
     or exists(select 1 from public.work_amendment_funding_holds where activation_state<>'shadow')
  then raise exception '2.43.1-B reservation foundation must remain shadow-only';end if;
end;
$$;

revoke all on function app_private.validate_financial_legacy_event_ownership(),app_private.protect_financial_legacy_identity(),app_private.backfill_financial_legacy_exposures(text,integer),app_private.financial_reservation_snapshot(uuid,text) from public,anon,authenticated;
revoke all on function public.project_financial_reservation_foundation_status(uuid,text) from public,anon,authenticated;
grant execute on function public.project_financial_reservation_foundation_status(uuid,text) to authenticated;
