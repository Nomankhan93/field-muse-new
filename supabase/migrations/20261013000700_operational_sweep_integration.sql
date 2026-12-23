-- FieldLance 2.43.1-G — Operational UX, Sweep & Integration Completion
-- Completes the bounded expired-funding sweep and exposes a read-only sweep preview for operators.
-- This migration does not authorize independent production activation of 2.43.1 financial semantics.

create or replace function public.project_funding_sweep_status(p_project uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $$
declare
  p public.survey_projects;
  envelope_count integer:=0;
  legacy_eligible_count integer:=0;
  by_currency jsonb:='[]'::jsonb;
begin
  select * into p from public.survey_projects where id=p_project;
  if not found then raise exception 'Survey project not found';end if;
  if not app_private.can_read_finance(p.organization_id) then raise exception 'Organization finance access required';end if;

  select count(*)::integer
    into envelope_count
  from public.project_recruitment_envelopes e
  join public.work_opportunities o on o.id=e.opportunity_id
  where e.project_id=p.id
    and e.activation_state='authoritative'
    and e.status in ('funded','active','exhausted')
    and e.remaining_amount>0
    and o.reply_by<now();

  select count(*)::integer
    into legacy_eligible_count
  from public.project_funding_commitments c
  join public.work_opportunities o on o.id=c.opportunity_id
  where c.project_id=p.id
    and c.status='pending'
    and o.reply_by<now()
    and not exists(
      select 1 from public.work_assignments a
      where a.opportunity_id=o.id and a.status in ('offered','active','completed')
    );

  select coalesce(jsonb_agg(jsonb_build_object(
      'currency',x.currency,
      'authoritative_count',x.authoritative_count,
      'authoritative_amount',x.authoritative_amount,
      'legacy_count',x.legacy_count,
      'legacy_amount',x.legacy_amount
    ) order by x.currency),'[]'::jsonb)
    into by_currency
  from (
    select currency,
      sum(authoritative_count)::integer authoritative_count,
      sum(authoritative_amount)::numeric(30,4) authoritative_amount,
      sum(legacy_count)::integer legacy_count,
      sum(legacy_amount)::numeric(30,4) legacy_amount
    from (
      select upper(e.currency) currency,count(*)::integer authoritative_count,coalesce(sum(e.remaining_amount),0)::numeric(30,4) authoritative_amount,0::integer legacy_count,0::numeric(30,4) legacy_amount
      from public.project_recruitment_envelopes e
      join public.work_opportunities o on o.id=e.opportunity_id
      where e.project_id=p.id and e.activation_state='authoritative' and e.status in ('funded','active','exhausted') and e.remaining_amount>0 and o.reply_by<now()
      group by upper(e.currency)
      union all
      select upper(c.currency),0,0,count(*)::integer,coalesce(sum(c.amount),0)::numeric(30,4)
      from public.project_funding_commitments c
      join public.work_opportunities o on o.id=c.opportunity_id
      where c.project_id=p.id and c.status='pending' and o.reply_by<now()
        and not exists(select 1 from public.work_assignments a where a.opportunity_id=o.id and a.status in ('offered','active','completed'))
      group by upper(c.currency)
    ) q group by currency
  ) x;

  return jsonb_build_object(
    'project_id',p.id,
    'eligible_count',envelope_count+legacy_eligible_count,
    'authoritative_envelope_count',envelope_count,
    'legacy_commitment_count',legacy_eligible_count,
    'can_sweep',app_private.can_manage_project_funding(p.id),
    'currencies',by_currency
  );
end;
$$;

create or replace function public.sweep_expired_project_funding_commitments(p_project uuid,p_limit integer default 100)
returns integer
language plpgsql
security definer
set search_path=''
as $$
declare
  p public.survey_projects;
  envelope_rec public.project_recruitment_envelopes;
  commitment_rec public.project_funding_commitments;
  sweep_limit integer:=least(greatest(coalesce(p_limit,100),1),500);
  released integer:=0;
  release_amount numeric(20,4);
  currencies text[];
begin
  select * into p from public.survey_projects where id=p_project;
  if not found then raise exception 'Survey project not found';end if;
  if not app_private.can_manage_project_funding(p.id) then raise exception 'Project funding management permission required';end if;

  -- Serialize with closure and all financial mutations first. Candidate eligibility is then re-read
  -- after locking so finalization cannot race a sweep and a new liability cannot appear between checks.
  perform app_private.lock_project_closure_scope(p.id);
  select coalesce(array_agg(distinct currency order by currency),array[]::text[]) into currencies
  from (
    select upper(e.currency) currency
    from public.project_recruitment_envelopes e
    join public.work_opportunities o on o.id=e.opportunity_id
    where e.project_id=p.id and e.activation_state='authoritative' and e.status in ('funded','active','exhausted') and e.remaining_amount>0 and o.reply_by<now()
    union
    select upper(c.currency)
    from public.project_funding_commitments c
    join public.work_opportunities o on o.id=c.opportunity_id
    where c.project_id=p.id and c.status='pending' and o.reply_by<now()
      and not exists(select 1 from public.work_assignments a where a.opportunity_id=o.id and a.status in ('offered','active','completed'))
  ) eligible_currencies;
  if cardinality(currencies)>0 then perform app_private.lock_project_financial_scopes(p.id,currencies);end if;

  -- Filter release eligibility before LIMIT. This is the FC-A12 correctness requirement: early
  -- ineligible pending rows can never consume the bounded window and starve later eligible rows.
  for envelope_rec in
    select e.*
    from public.project_recruitment_envelopes e
    join public.work_opportunities o on o.id=e.opportunity_id
    where e.project_id=p.id
      and e.activation_state='authoritative'
      and e.status in ('funded','active','exhausted')
      and e.remaining_amount>0
      and o.reply_by<now()
    order by o.reply_by,e.created_at,e.id
    limit sweep_limit
    for update of e skip locked
  loop
    release_amount:=envelope_rec.remaining_amount;
    update public.project_recruitment_envelopes
      set released_amount=released_amount+remaining_amount,
          remaining_amount=0,
          status='released',
          updated_at=now(),
          version=version+1
    where id=envelope_rec.id;

    insert into public.financial_reservation_events(
      event_key,project_id,organization_id,currency,event_kind,amount,from_bucket,to_bucket,
      envelope_id,source_kind,source_id,actor_id,actor_kind,detail
    ) values(
      'envelope-expiry-sweep:'||envelope_rec.id::text,envelope_rec.project_id,envelope_rec.organization_id,envelope_rec.currency,'envelope_released',release_amount,
      'recruitment_envelope','free_reserve',envelope_rec.id,'work_opportunity',envelope_rec.opportunity_id,auth.uid(),
      case when auth.uid() is null then 'system' else 'user' end,
      jsonb_build_object('reason','Opportunity application deadline expired','bounded_sweep',true)
    ) on conflict(event_key) do nothing;
    released:=released+1;
  end loop;

  if released<sweep_limit then
    for commitment_rec in
      select c.*
      from public.project_funding_commitments c
      join public.work_opportunities o on o.id=c.opportunity_id
      where c.project_id=p.id
        and c.status='pending'
        and o.reply_by<now()
        and not exists(
          select 1 from public.work_assignments a
          where a.opportunity_id=o.id and a.status in ('offered','active','completed')
        )
      order by o.reply_by,c.created_at,c.id
      limit (sweep_limit-released)
      for update of c skip locked
    loop
      update public.project_funding_commitments
        set status='released',released_at=now(),released_by=auth.uid(),
            release_reason='Opportunity application deadline expired',version=version+1
      where id=commitment_rec.id;
      released:=released+1;
    end loop;
  end if;

  if released>0 then
    insert into public.audit_events(actor_id,organization_id,action,detail)
    values(auth.uid(),p.organization_id,'expired_project_funding_sweep',jsonb_build_object(
      'project',p.id,'released_records',released,'limit',sweep_limit,'eligible_filtered_before_limit',true
    ));
  end if;
  return released;
end;
$$;

revoke all on function public.project_funding_sweep_status(uuid),public.sweep_expired_project_funding_commitments(uuid,integer) from public,anon,authenticated;
grant execute on function public.project_funding_sweep_status(uuid),public.sweep_expired_project_funding_commitments(uuid,integer) to authenticated;
