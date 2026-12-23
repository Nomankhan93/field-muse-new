-- FieldLance 2.43.1-C2 — Every Paid Offer Protected
-- Activates authoritative per-contract reservations for every formal paid offer path. Envelope
-- allocation transfers protection; acceptance verifies the same hold; decline/withdrawal/expiry
-- release only the offered contract hold. Active-contract cancellation remains protected for E.

alter table public.work_assignments
  add column max_payable_units integer,
  add column max_contract_amount numeric(20,4),
  add column offer_expires_at timestamptz,
  add constraint work_assignment_max_payable_units_valid
    check(max_payable_units is null or max_payable_units between 1 and 1000000),
  add constraint work_assignment_max_contract_amount_valid
    check(max_contract_amount is null or (max_contract_amount>0 and max_contract_amount::text not in ('NaN','Infinity','-Infinity'))),
  add constraint work_assignment_financial_cap_pair_valid check(
    (max_payable_units is null and max_contract_amount is null)
    or (
      work_mode='paid' and max_payable_units is not null and max_contract_amount is not null and rate is not null
      and round(rate::numeric*max_payable_units,4)=max_contract_amount
      and (compensation_type<>'fixed_assignment' or max_payable_units=1)
    )
  ),
  add constraint work_assignment_offer_expiry_valid
    check(offer_expires_at is null or offer_expires_at>offered_at);

create index work_assignments_offer_expiry
on public.work_assignments(survey_project_id,status,offer_expires_at,id)
where status='offered';

-- C2 is the coordinated counterpart to C1: contract reservations become authoritative now.
drop trigger if exists block_paid_assignment_until_contract_reservations on public.work_assignments;
drop function if exists app_private.block_paid_assignment_until_contract_reservations();
drop trigger if exists enforce_work_contract_reservation_shadow_phase on public.work_contract_reservations;

-- The aggregate opportunity-commitment assignment trigger is no longer an authority for new work.
drop trigger if exists sync_project_funding_commitment_assignment on public.work_assignments;

create function app_private.release_offered_contract_reservation(
  p_assignment uuid,p_request uuid,p_reason text
) returns numeric
language plpgsql
security definer
set search_path=''
as $$
declare
  r public.work_contract_reservations;
  e public.project_recruitment_envelopes;
  amount numeric(20,4);
  destination text:='free_reserve';
  return_to_envelope boolean:=false;
begin
  select * into r from public.work_contract_reservations
  where assignment_id=p_assignment and activation_state='authoritative'
  order by created_at desc limit 1 for update;
  if not found then raise exception 'FUNDING_REVIEW_REQUIRED: authoritative contract reservation not found';end if;
  if r.status='released' then return r.released_amount;end if;
  if r.status<>'offered' then raise exception 'Only an offered contract reservation can be released by this path';end if;
  amount:=r.remaining_amount;

  if r.source_envelope_id is not null then
    select * into e from public.project_recruitment_envelopes where id=r.source_envelope_id for update;
    if not found or e.allocated_amount<amount then raise exception 'FUNDING_REVIEW_REQUIRED: source envelope allocation is inconsistent';end if;
    return_to_envelope:=e.status='active' and exists(
      select 1 from public.work_opportunities o
      where o.id=e.opportunity_id and o.marketplace_current and o.funding_state='funded'
    );
    if return_to_envelope then
      update public.project_recruitment_envelopes
      set allocated_amount=allocated_amount-amount,remaining_amount=remaining_amount+amount
      where id=e.id;
      destination:='recruitment_envelope';
    else
      update public.project_recruitment_envelopes
      set allocated_amount=allocated_amount-amount,released_amount=released_amount+amount
      where id=e.id;
      destination:='free_reserve';
    end if;
  end if;

  update public.work_contract_reservations
  set remaining_amount=0,released_amount=released_amount+amount,status='released'
  where id=r.id;

  insert into public.financial_reservation_events(
    event_key,project_id,organization_id,currency,event_kind,amount,from_bucket,to_bucket,
    envelope_id,contract_reservation_id,request_id,source_kind,source_id,actor_id,actor_kind,detail
  ) values(
    'contract-release:'||r.id::text,r.project_id,r.organization_id,r.currency,'contract_released',amount,
    'contract_reservation',destination,r.source_envelope_id,r.id,p_request,'work_assignment',p_assignment,
    auth.uid(),case when auth.uid() is null then 'system' else 'user' end,
    jsonb_build_object('reason',p_reason,'returned_to_active_envelope',return_to_envelope)
  ) on conflict(event_key) do nothing;
  return amount;
end;
$$;

create function app_private.create_paid_contract_reservation(p_assignment uuid,p_request uuid)
returns uuid
language plpgsql
security definer
set search_path=''
as $$
declare
  w public.work_assignments;
  o public.work_opportunities;
  e public.project_recruitment_envelopes;
  reservation_id uuid;
  amount numeric(20,4);
  free_reserve numeric(20,4);
  source_envelope uuid:=null;
  from_bucket text:='free_reserve';
begin
  select * into w from public.work_assignments where id=p_assignment for update;
  if not found or w.work_mode<>'paid' then raise exception 'Paid assignment required for contract reservation';end if;
  if w.max_payable_units is null or w.max_contract_amount is null or w.offer_expires_at is null then
    raise exception 'FINITE_PAYABLE_CAP_REQUIRED: paid offer is missing finite authorization';
  end if;
  if w.offer_expires_at<=now() then raise exception 'Offer expiry must be in the future';end if;
  amount:=w.max_contract_amount;

  if exists(select 1 from public.work_contract_reservations where assignment_id=w.id and activation_state='authoritative') then
    select id into reservation_id from public.work_contract_reservations where assignment_id=w.id and activation_state='authoritative';
    return reservation_id;
  end if;

  if w.opportunity_id is not null then
    select * into o from public.work_opportunities where id=w.opportunity_id;
    select * into e
    from public.project_recruitment_envelopes
    where opportunity_id=w.opportunity_id and activation_state='authoritative' and status='active'
      and currency=w.currency and compensation_type=w.compensation_type and rate=w.rate
      and max_payable_units_per_contract>=w.max_payable_units and remaining_amount>=amount
      -- Monetary leftovers from a lower-cap offer never manufacture extra recruitment slots.
      and (
        select count(*)
        from public.work_contract_reservations existing
        where existing.source_envelope_id=project_recruitment_envelopes.id
          and existing.activation_state='authoritative'
          and existing.status in ('offered','active','terminal_protected')
      ) < worker_capacity
    order by created_at desc,id desc limit 1 for update;
    if found then
      source_envelope:=e.id;from_bucket:='recruitment_envelope';
      update public.project_recruitment_envelopes
      set remaining_amount=remaining_amount-amount,allocated_amount=allocated_amount+amount
      where id=e.id;
    elsif o.publication_state='published' and o.status='open' and o.funding_state='funded' then
      raise exception 'FUNDING_REVIEW_REQUIRED: live funded opportunity has no allocatable recruitment envelope';
    end if;
  end if;

  if source_envelope is null then
    free_reserve:=app_private.project_authoritative_free_reserve(w.survey_project_id,w.currency);
    if free_reserve<amount then
      raise exception 'INSUFFICIENT_CONTRACT_COVERAGE: required %, available %, shortfall %',amount,greatest(free_reserve,0),round(amount-free_reserve,4);
    end if;
  end if;

  insert into public.work_contract_reservations(
    project_id,organization_id,assignment_id,source_envelope_id,source_key,currency,compensation_type,unit_kind,
    base_rate,max_payable_units,original_authorized_amount,authorized_amount,remaining_amount,realized_amount,released_amount,
    status,activation_state,terms_version,terms_snapshot,created_by
  ) values(
    w.survey_project_id,w.organization_id,w.id,source_envelope,'assignment:'||w.id::text,w.currency,w.compensation_type,
    app_private.compensation_unit_kind(w.compensation_type),w.rate,w.max_payable_units,w.max_contract_amount,w.max_contract_amount,
    w.max_contract_amount,0,0,'offered','authoritative',greatest(coalesce(w.compensation_source_version,1),1),
    jsonb_build_object(
      'assignment_id',w.id,'assignment_offer_version',w.version,'source_kind',w.source_kind,'opportunity_id',w.opportunity_id,
      'compensation_source',w.compensation_source,'compensation_source_version',w.compensation_source_version,
      'compensation_type',w.compensation_type,'currency',w.currency,'rate',w.rate,'max_payable_units',w.max_payable_units,
      'max_contract_amount',w.max_contract_amount,'target_surveys',w.target_surveys,'start_date',w.start_date,'end_date',w.end_date,
      'offer_expires_at',w.offer_expires_at,'terms_note',w.terms_note
    ),coalesce(auth.uid(),w.offered_by)
  ) returning id into reservation_id;

  insert into public.financial_reservation_events(
    event_key,project_id,organization_id,currency,event_kind,amount,from_bucket,to_bucket,envelope_id,
    contract_reservation_id,request_id,source_kind,source_id,actor_id,actor_kind,detail
  ) values(
    'contract-created:'||reservation_id::text,w.survey_project_id,w.organization_id,w.currency,'contract_created',amount,
    from_bucket,'contract_reservation',source_envelope,reservation_id,p_request,'work_assignment',w.id,
    auth.uid(),case when auth.uid() is null then 'system' else 'user' end,
    jsonb_build_object('source_kind',w.source_kind,'max_payable_units',w.max_payable_units,'max_contract_amount',w.max_contract_amount)
  );
  return reservation_id;
end;
$$;

-- New paid-safe signature. Compensation inputs remain compatibility/display inputs; the server
-- derives immutable terms from the authorized opportunity/project source and validates the requested cap.
create function public.create_work_assignment(
 p_project uuid,p_user uuid,p_source_kind text,p_source_id uuid,p_work_mode text,p_compensation_type text,
 p_currency text,p_rate numeric,p_target_surveys integer,p_start date,p_end date,p_terms_note text,
 p_max_payable_units integer,p_offer_expires_at timestamptz,p_request uuid
) returns uuid
language plpgsql
security definer
set search_path=''
as $$
declare
 p public.survey_projects;new_id uuid;opportunity uuid;app public.work_applications;inv public.work_invitations;o public.work_opportunities;existing_assignment public.work_assignments;
 snapshot_mode text;snapshot_type text;snapshot_currency text;snapshot_rate numeric;snapshot_note text;snapshot_version integer;snapshot_source text;
 source_max_units integer:=null;requested_max_units integer:=null;max_amount numeric(20,4):=null;request_state jsonb;reservation_id uuid;
 payload jsonb;offer_expiry timestamptz:=p_offer_expires_at;
begin
 select * into p from public.survey_projects where id=p_project;
 if not found or not app_private.can_review_survey(p_project) then raise exception 'Project workforce management permission required';end if;
 if p.status<>'active' then raise exception 'Active project required';end if;
 if not exists(select 1 from public.accounts where id=p_user and status='active')
    or not exists(select 1 from public.volunteer_profiles where user_id=p_user and status='verified')
 then raise exception 'Published active volunteer profile required';end if;
 if not app_private.project_recruitment_verification_ready(p_project,p_user) then raise exception 'Current project independent verification requirements are not satisfied';end if;

 if p_source_kind='application' then
  select * into app from public.work_applications where id=p_source_id and user_id=p_user and survey_project_id=p_project and organization_id=p.organization_id and status='selected';
  if not found then raise exception 'Selected application source required';end if;
  opportunity:=app.opportunity_id;select * into o from public.work_opportunities where id=opportunity;
  if o.visibility='area' and not app_private.profile_in_area(p_user,o.geography_id) then raise exception 'Volunteer location is outside the recruitment area';end if;
 elsif p_source_kind='invitation' then
  select i.* into inv from public.work_invitations i join public.work_opportunities x on x.id=i.opportunity_id where i.id=p_source_id and i.user_id=p_user and i.organization_id=p.organization_id and i.status='accepted' and x.survey_project_id=p_project;
  if not found then raise exception 'Accepted invitation source required';end if;
  opportunity:=inv.opportunity_id;select * into o from public.work_opportunities where id=opportunity;
  if o.visibility='area' and not app_private.profile_in_area(p_user,o.geography_id) then raise exception 'Volunteer location is outside the recruitment area';end if;
 elsif p_source_kind='shortlist' then
  if p_source_id is not null or not exists(select 1 from public.volunteer_shortlists where organization_id=p.organization_id and user_id=p_user and status='selected') or not app_private.ngo_profile_access(p.organization_id,p_user)
  then raise exception 'Selected shared shortlist source required';end if;
  if not app_private.profile_in_area(p_user,p.geography_id) then raise exception 'Volunteer location is outside the survey project area';end if;
 else raise exception 'Valid workforce source required';end if;

 if opportunity is not null then
  if o.compensation_snapshot_version is null then
    if o.payment_type='paid' then raise exception 'FUNDING_REVIEW_REQUIRED: legacy paid opportunity requires a finite-cap replacement before a new offer';end if;
    snapshot_mode:='volunteer';snapshot_type:='none';snapshot_currency:='PKR';snapshot_rate:=null;snapshot_note:=coalesce(o.payment_note,'Volunteer / unpaid');snapshot_version:=1;source_max_units:=null;
  else
    snapshot_mode:=o.work_mode;snapshot_type:=o.compensation_type;snapshot_currency:=o.currency;snapshot_rate:=o.rate;snapshot_note:=o.compensation_note;snapshot_version:=o.compensation_snapshot_version;source_max_units:=o.max_payable_units_per_contract;
  end if;
  snapshot_source:='opportunity_snapshot';
 else
  snapshot_mode:=p.work_mode;snapshot_type:=p.compensation_type;snapshot_currency:=p.compensation_currency;snapshot_rate:=p.compensation_rate;snapshot_note:=p.compensation_note;snapshot_version:=p.compensation_version;snapshot_source:='project_default';source_max_units:=p.compensation_max_payable_units;
 end if;

 if not app_private.valid_compensation_terms(snapshot_mode,snapshot_type,snapshot_currency,snapshot_rate) then raise exception 'Valid structured compensation snapshot required';end if;
 if p_target_surveys is null or p_target_surveys not between 1 and 1000000 or p_start is null or p_end is null or p_start<p.start_date or p_end>p.end_date or p_end<p_start then raise exception 'Target and assignment dates must fit the project';end if;
 if p_terms_note is null or length(trim(p_terms_note)) not between 5 and 3000 then raise exception 'Assignment terms note required';end if;
 if offer_expiry is null or offer_expiry<=now() or offer_expiry>((p_end+1)::timestamp at time zone 'UTC') then raise exception 'Offer expiry must be in the future and no later than the end of the assignment window';end if;

 if snapshot_mode='paid' then
  if p_request is null then raise exception 'Financial mutation request key required';end if;
  if app_private.project_unprotected_legacy_paid_count(p_project)>0 then
    raise exception 'FUNDING_REVIEW_REQUIRED: unresolved legacy paid contracts block new paid exposure';
  end if;
  if source_max_units is null then raise exception 'FINITE_PAYABLE_CAP_REQUIRED: source terms have no accepted maximum payable units';end if;
  requested_max_units:=p_max_payable_units;
  if requested_max_units is null or requested_max_units not between 1 and source_max_units then raise exception 'Maximum payable units must be between 1 and the authorized source cap %',source_max_units;end if;
  if snapshot_type='fixed_assignment' and requested_max_units<>1 then raise exception 'Fixed assignment maximum payable units must equal 1';end if;
  max_amount:=app_private.max_contract_liability(snapshot_rate,snapshot_type,requested_max_units);
  payload:=jsonb_build_object(
    'project',p_project,'user',p_user,'source_kind',p_source_kind,'source_id',p_source_id,'opportunity',opportunity,
    'compensation_source',snapshot_source,'compensation_source_version',snapshot_version,'compensation_type',snapshot_type,
    'currency',snapshot_currency,'rate',snapshot_rate,'max_payable_units',requested_max_units,'max_contract_amount',max_amount,
    'target_surveys',p_target_surveys,'start',p_start,'end',p_end,'offer_expires_at',offer_expiry,'terms_note',trim(p_terms_note)
  );
  request_state:=app_private.begin_financial_mutation_request(p_request,'create_paid_work_assignment',p_project,p.organization_id,snapshot_currency,payload);
  if coalesce((request_state->>'replay')::boolean,false) then return (request_state->>'result_id')::uuid;end if;
 else
  requested_max_units:=null;max_amount:=null;
 end if;

 -- Canonical financial scope is locked by begin_financial_mutation_request for paid work. Volunteer
 -- offers retain the existing project row serialization.
 select * into p from public.survey_projects where id=p_project for update;
 select * into existing_assignment
 from public.work_assignments where survey_project_id=p_project and user_id=p_user and status in ('offered','active','completed')
 order by created_at desc limit 1 for update;
 if found then
  if existing_assignment.source_kind=p_source_kind
     and existing_assignment.source_application_id is not distinct from (case when p_source_kind='application' then p_source_id end)
     and existing_assignment.source_invitation_id is not distinct from (case when p_source_kind='invitation' then p_source_id end)
     and existing_assignment.work_mode=snapshot_mode and existing_assignment.compensation_type=snapshot_type
     and existing_assignment.currency=snapshot_currency and existing_assignment.rate is not distinct from snapshot_rate
     and existing_assignment.compensation_source=snapshot_source and existing_assignment.compensation_source_version is not distinct from snapshot_version
     and existing_assignment.compensation_note_snapshot=coalesce(snapshot_note,'')
     and existing_assignment.target_surveys=p_target_surveys and existing_assignment.start_date=p_start and existing_assignment.end_date=p_end
     and existing_assignment.terms_note=trim(p_terms_note) and existing_assignment.max_payable_units is not distinct from requested_max_units
     and existing_assignment.max_contract_amount is not distinct from max_amount and existing_assignment.offer_expires_at=offer_expiry
  then
    if snapshot_mode='paid' then perform app_private.complete_financial_mutation_request(p_request,'work_assignment',existing_assignment.id,jsonb_build_object('assignment_id',existing_assignment.id));end if;
    return existing_assignment.id;
  end if;
  raise exception 'A current assignment already exists for this project and volunteer';
 end if;

 insert into public.work_assignments(
   survey_project_id,opportunity_id,organization_id,user_id,volunteer_name,organization_name,project_title,opportunity_title,
   source_kind,source_application_id,source_invitation_id,work_mode,compensation_type,currency,rate,target_surveys,start_date,end_date,terms_note,offered_by,
   compensation_source,compensation_source_version,compensation_note_snapshot,max_payable_units,max_contract_amount,offer_expires_at
 ) values(
   p_project,opportunity,p.organization_id,p_user,(select full_name from public.accounts where id=p_user),(select name from public.organizations where id=p.organization_id),p.title,coalesce((select title from public.work_opportunities where id=opportunity),''),
   p_source_kind,case when p_source_kind='application' then p_source_id end,case when p_source_kind='invitation' then p_source_id end,
   snapshot_mode,snapshot_type,snapshot_currency,snapshot_rate,p_target_surveys,p_start,p_end,trim(p_terms_note),auth.uid(),
   snapshot_source,snapshot_version,coalesce(snapshot_note,''),requested_max_units,max_amount,offer_expiry
 ) returning id into new_id;

 if snapshot_mode='paid' then
   reservation_id:=app_private.create_paid_contract_reservation(new_id,p_request);
   perform app_private.complete_financial_mutation_request(p_request,'work_assignment',new_id,jsonb_build_object('assignment_id',new_id,'contract_reservation_id',reservation_id));
 end if;
 insert into public.notifications(user_id,title,body,event_type,category,priority,action_page,action_label,organization_id,project_id,source_kind,source_ref)
 values(p_user,'Project assignment offer','Open My Assigned Surveys to review and accept the assignment terms. Compensation, maximum payable units and funding protection are frozen in this offer.',
   'work_assignment_offered','assignment','high','My Assigned Surveys','Open offer',p.organization_id,p_project,'work_assignment',new_id::text);
 insert into public.audit_events(actor_id,subject_id,organization_id,action,detail)
 values(auth.uid(),p_user,p.organization_id,'work_assignment_offered',jsonb_build_object(
   'id',new_id,'project',p_project,'source',p_source_kind,'work_mode',snapshot_mode,'compensation_type',snapshot_type,
   'currency',snapshot_currency,'rate',snapshot_rate,'max_payable_units',requested_max_units,'max_contract_amount',max_amount,
   'compensation_source',snapshot_source,'compensation_source_version',snapshot_version,'target',p_target_surveys,
   'start',p_start,'end',p_end,'offer_expires_at',offer_expiry,'request',p_request
 ));
 return new_id;
end;
$$;

-- Cached clients remain safe: volunteer offers retain compatibility; paid offers require the new
-- cap/request contract so an old client cannot create unprotected liability.
create or replace function public.create_work_assignment(
 p_project uuid,p_user uuid,p_source_kind text,p_source_id uuid,p_work_mode text,p_compensation_type text,
 p_currency text,p_rate numeric,p_target_surveys integer,p_start date,p_end date,p_terms_note text
) returns uuid
language plpgsql
security definer
set search_path=''
as $$
begin
  return public.create_work_assignment(
    p_project,p_user,p_source_kind,p_source_id,p_work_mode,p_compensation_type,p_currency,p_rate,p_target_surveys,p_start,p_end,p_terms_note,
    null,least(now()+interval '48 hours',((p_end+1)::timestamp at time zone 'UTC')),gen_random_uuid()
  );
end;
$$;

create function public.respond_work_assignment(p_id uuid,p_status text,p_version integer,p_request uuid)
returns void
language plpgsql
security definer
set search_path=''
as $$
declare
  w public.work_assignments;p public.survey_projects;o public.work_opportunities;r public.work_contract_reservations;request_state jsonb;payload jsonb;
begin
 if not app_private.is_active() then raise exception 'Active account required';end if;
 select * into w from public.work_assignments where id=p_id and user_id=auth.uid();
 if not found then raise exception 'Assignment offer not found';end if;
 if p_status not in ('accepted','declined') then raise exception 'Accept or decline required';end if;
 if w.work_mode='paid' then
   if p_request is null then raise exception 'Financial mutation request key required';end if;
   payload:=jsonb_build_object('assignment_id',w.id,'response',p_status,'expected_version',p_version);
   request_state:=app_private.begin_financial_mutation_request(p_request,'respond_paid_work_assignment',w.survey_project_id,w.organization_id,w.currency,payload);
   if coalesce((request_state->>'replay')::boolean,false) then return;end if;
 end if;
 select * into w from public.work_assignments where id=p_id and user_id=auth.uid() for update;
 if (p_status='accepted' and w.status='active') or (p_status='declined' and w.status='declined') then
   if w.work_mode='paid' then perform app_private.complete_financial_mutation_request(p_request,'work_assignment',w.id,jsonb_build_object('assignment_id',w.id,'status',w.status));end if;
   return;
 end if;
 if w.version is distinct from p_version or w.status<>'offered' then raise exception 'Assignment changed. Reload.';end if;
 if w.offer_expires_at is not null and w.offer_expires_at<=now() then raise exception 'OFFER_EXPIRED: this formal offer has expired; refresh for the latest assignment state';end if;
 select * into p from public.survey_projects where id=w.survey_project_id;
 if w.work_mode='paid' then
   select * into r from public.work_contract_reservations where assignment_id=w.id and activation_state='authoritative' for update;
   if not found or r.status<>'offered' or r.currency<>w.currency or r.base_rate<>w.rate
      or r.max_payable_units is distinct from w.max_payable_units or r.original_authorized_amount is distinct from w.max_contract_amount
      or coalesce((r.terms_snapshot->>'assignment_offer_version')::integer,-1)<>w.version
   then raise exception 'FUNDING_REVIEW_REQUIRED: formal offer funding hold does not match the live contract version';end if;
 end if;
 if p_status='accepted' then
  if p.status<>'active' or not exists(select 1 from public.organizations where id=w.organization_id and status='active') or w.end_date<(now() at time zone 'UTC')::date then raise exception 'Assignment is no longer available';end if;
  if not exists(select 1 from public.volunteer_profiles where user_id=w.user_id and status='verified') then raise exception 'Published active volunteer profile required before survey access activation';end if;
  if not app_private.project_recruitment_verification_ready(w.survey_project_id,w.user_id) then raise exception 'Current project independent verification requirements are not satisfied';end if;
  if w.source_kind='shortlist' and not app_private.profile_in_area(w.user_id,p.geography_id) then raise exception 'Volunteer location is outside the survey project area';end if;
  if w.opportunity_id is not null then select * into o from public.work_opportunities where id=w.opportunity_id;if o.visibility='area' and not app_private.profile_in_area(w.user_id,o.geography_id) then raise exception 'Volunteer location is outside the recruitment area';end if;end if;
  update public.work_assignments set status='active',responded_at=now(),version=version+1 where id=p_id;
  if w.work_mode='paid' then
    update public.work_contract_reservations set status='active' where id=r.id;
    insert into public.financial_reservation_events(event_key,project_id,organization_id,currency,event_kind,amount,contract_reservation_id,request_id,source_kind,source_id,actor_id,actor_kind,detail)
    values('contract-activated:'||r.id::text,r.project_id,r.organization_id,r.currency,'contract_activated',0,r.id,p_request,'work_assignment',w.id,auth.uid(),'user',jsonb_build_object('assignment_version',w.version))
    on conflict(event_key) do nothing;
  end if;
  insert into public.survey_assignments(project_id,user_id,active) values(w.survey_project_id,w.user_id,true)
  on conflict(project_id,user_id) do update set active=true;
 else
  update public.work_assignments set status='declined',responded_at=now(),version=version+1 where id=p_id;
  if w.work_mode='paid' then perform app_private.release_offered_contract_reservation(w.id,p_request,'worker_declined');end if;
 end if;
 if w.work_mode='paid' then perform app_private.complete_financial_mutation_request(p_request,'work_assignment',w.id,jsonb_build_object('assignment_id',w.id,'status',case when p_status='accepted' then 'active' else 'declined' end));end if;
 insert into public.notifications(user_id,title,body,event_type,category,priority,action_page,action_label,organization_id,project_id,source_kind,source_ref)
 select m.user_id,'Assignment response','A volunteer responded to a project assignment offer.','work_assignment_'||p_status,'assignment','normal','Workforce marketplace','Open assignment',w.organization_id,w.survey_project_id,'work_assignment',w.id::text
 from public.organization_memberships m join public.accounts a on a.id=m.user_id
 where m.organization_id=w.organization_id and m.role='ngo_admin' and m.status='active' and a.status='active';
 insert into public.audit_events(actor_id,subject_id,organization_id,action,detail)
 values(auth.uid(),auth.uid(),w.organization_id,'work_assignment_responded',jsonb_build_object('id',p_id,'response',p_status,'project',w.survey_project_id,'request',p_request));
end;
$$;

create or replace function public.respond_work_assignment(p_id uuid,p_status text,p_version integer)
returns void
language plpgsql
security definer
set search_path=''
as $$
declare w public.work_assignments;
begin
  select * into w from public.work_assignments where id=p_id and user_id=auth.uid();
  if not found then raise exception 'Assignment offer not found';end if;
  if w.work_mode='paid' then raise exception 'PAID_OFFER_CLIENT_UPDATE_REQUIRED: refresh FieldLance before responding to this funded offer';end if;
  perform public.respond_work_assignment(p_id,p_status,p_version,null);
end;
$$;

create function public.cancel_work_assignment(p_id uuid,p_note text,p_version integer,p_request uuid)
returns void
language plpgsql
security definer
set search_path=''
as $$
declare w public.work_assignments;r public.work_contract_reservations;request_state jsonb;payload jsonb;note_value text:=trim(coalesce(p_note,''));
begin
  select * into w from public.work_assignments where id=p_id;
  if not found or not app_private.can_manage_project(w.survey_project_id) then raise exception 'Project workforce management permission required';end if;
  if length(note_value) not between 5 and 2000 then raise exception 'Cancellation reason required';end if;
  if w.work_mode='paid' then
    if p_request is null then raise exception 'Financial mutation request key required';end if;
    payload:=jsonb_build_object('assignment_id',w.id,'reason',note_value,'expected_version',p_version);
    request_state:=app_private.begin_financial_mutation_request(p_request,'cancel_paid_work_assignment',w.survey_project_id,w.organization_id,w.currency,payload);
    if coalesce((request_state->>'replay')::boolean,false) then return;end if;
  end if;
  select * into w from public.work_assignments where id=p_id for update;
  if w.status='cancelled' then
    if w.work_mode='paid' then perform app_private.complete_financial_mutation_request(p_request,'work_assignment',w.id,jsonb_build_object('assignment_id',w.id,'status','cancelled'));end if;
    return;
  end if;
  if w.version is distinct from p_version or w.status not in ('offered','active') then raise exception 'Assignment changed or already final';end if;
  update public.work_assignments set status='cancelled',cancelled_at=now(),cancelled_by=auth.uid(),cancellation_note=note_value,version=version+1 where id=p_id;
  update public.survey_assignments set active=false where project_id=w.survey_project_id and user_id=w.user_id;
  if w.work_mode='paid' then
    select * into r from public.work_contract_reservations where assignment_id=w.id and activation_state='authoritative' for update;
    if not found then raise exception 'FUNDING_REVIEW_REQUIRED: authoritative contract reservation not found';end if;
    if w.status='offered' then
      perform app_private.release_offered_contract_reservation(w.id,p_request,'organization_withdrew_offer');
    elsif w.status='active' and r.status<>'active' then
      raise exception 'FUNDING_REVIEW_REQUIRED: active assignment funding hold is inconsistent';
    elsif r.status='active' then
      update public.work_contract_reservations set status='terminal_protected' where id=r.id;
      insert into public.financial_reservation_events(event_key,project_id,organization_id,currency,event_kind,amount,contract_reservation_id,request_id,source_kind,source_id,actor_id,actor_kind,detail)
      values('contract-cancel-protected:'||r.id::text,r.project_id,r.organization_id,r.currency,'correction',0,r.id,p_request,'work_assignment',w.id,auth.uid(),'user',jsonb_build_object('reason','Active assignment cancelled; E must assess earned/unresolved liability before release'))
      on conflict(event_key) do nothing;
    end if;
    perform app_private.complete_financial_mutation_request(p_request,'work_assignment',w.id,jsonb_build_object('assignment_id',w.id,'status','cancelled'));
  end if;
  insert into public.notifications(user_id,title,body,event_type,category,priority,action_page,action_label,organization_id,project_id,source_kind,source_ref)
  values(w.user_id,'Assignment cancelled','A project assignment was cancelled. Open My Assigned Surveys for details.','work_assignment_cancelled','assignment','high','My Assigned Surveys','Open assignment',w.organization_id,w.survey_project_id,'work_assignment',w.id::text);
  insert into public.audit_events(actor_id,subject_id,organization_id,action,detail)
  values(auth.uid(),w.user_id,w.organization_id,'work_assignment_cancelled',jsonb_build_object('id',p_id,'project',w.survey_project_id,'reason',note_value,'request',p_request));
end;
$$;

create or replace function public.cancel_work_assignment(p_id uuid,p_note text,p_version integer)
returns void
language plpgsql
security definer
set search_path=''
as $$
declare w public.work_assignments;
begin
  select * into w from public.work_assignments where id=p_id;
  if not found then raise exception 'Assignment not found';end if;
  if w.work_mode='paid' then raise exception 'PAID_OFFER_CLIENT_UPDATE_REQUIRED: refresh FieldLance before changing this funded assignment';end if;
  perform public.cancel_work_assignment(p_id,p_note,p_version,null);
end;
$$;

create function public.expire_work_assignment_offer(p_id uuid,p_request uuid)
returns void
language plpgsql
security definer
set search_path=''
as $$
declare w public.work_assignments;request_state jsonb;payload jsonb;
begin
  select * into w from public.work_assignments where id=p_id;
  if not found or not app_private.can_manage_project(w.survey_project_id) then raise exception 'Project workforce management permission required';end if;
  if w.status='cancelled' and w.cancellation_note='Formal offer expired before acceptance.' then return;end if;
  if w.status<>'offered' then raise exception 'Only an offered assignment can expire';end if;
  if w.offer_expires_at is null or w.offer_expires_at>now() then raise exception 'Offer has not expired';end if;
  if w.work_mode='paid' then
    if p_request is null then raise exception 'Financial mutation request key required';end if;
    payload:=jsonb_build_object('assignment_id',w.id,'offer_expires_at',w.offer_expires_at);
    request_state:=app_private.begin_financial_mutation_request(p_request,'expire_paid_work_assignment',w.survey_project_id,w.organization_id,w.currency,payload);
    if coalesce((request_state->>'replay')::boolean,false) then return;end if;
  end if;
  select * into w from public.work_assignments where id=p_id for update;
  if w.status<>'offered' then raise exception 'Assignment changed. Reload.';end if;
  if w.offer_expires_at is null or w.offer_expires_at>now() then raise exception 'Offer has not expired';end if;
  update public.work_assignments set status='cancelled',cancelled_at=now(),cancelled_by=auth.uid(),cancellation_note='Formal offer expired before acceptance.',version=version+1 where id=w.id;
  if w.work_mode='paid' then
    perform app_private.release_offered_contract_reservation(w.id,p_request,'offer_expired');
    perform app_private.complete_financial_mutation_request(p_request,'work_assignment',w.id,jsonb_build_object('assignment_id',w.id,'status','cancelled','reason','expired'));
  end if;
  insert into public.notifications(user_id,title,body,event_type,category,priority,action_page,action_label,organization_id,project_id,source_kind,source_ref)
  values(w.user_id,'Assignment offer expired','A formal project assignment offer expired before acceptance.','work_assignment_expired','assignment','normal','My Assigned Surveys','Open assignment',w.organization_id,w.survey_project_id,'work_assignment',w.id::text);
  insert into public.audit_events(actor_id,subject_id,organization_id,action,detail)
  values(auth.uid(),w.user_id,w.organization_id,'work_assignment_offer_expired',jsonb_build_object('id',w.id,'project',w.survey_project_id,'request',p_request));
end;
$$;

-- Reservation foundation status now reports C1/C2 authority accurately. Amendment authority remains
-- inactive until D, and free reserve is blocked from being presented as safe when legacy paid contracts remain.
create or replace function app_private.financial_reservation_snapshot(p_project uuid,p_currency text)
returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $$
declare
  currency_code text:=app_private.financial_currency(p_currency);reserved_id uuid;reserved_balance numeric(20,4):=0;
  envelope_remaining numeric(20,4):=0;contract_remaining numeric(20,4):=0;amendment_remaining numeric(20,4):=0;
  protected_total numeric(20,4):=0;legacy_count integer:=0;free_reserve numeric(20,4):=0;
begin
  if not exists(select 1 from public.survey_projects where id=p_project) then raise exception 'Survey project not found';end if;
  select id into reserved_id from public.finance_accounts where code=upper('PROJECT:'||p_project::text||':RESERVED:'||currency_code);
  if reserved_id is not null then reserved_balance:=coalesce(app_private.finance_account_balance_raw(reserved_id),0);end if;
  select coalesce(sum(remaining_amount),0) into envelope_remaining from public.project_recruitment_envelopes where project_id=p_project and currency=currency_code and activation_state='authoritative' and status in ('funded','active','exhausted');
  select coalesce(sum(remaining_amount),0) into contract_remaining from public.work_contract_reservations where project_id=p_project and currency=currency_code and activation_state='authoritative' and status in ('offered','active','terminal_protected');
  select coalesce(sum(remaining_amount),0) into amendment_remaining from public.work_amendment_funding_holds where project_id=p_project and currency=currency_code and activation_state='authoritative' and status='offered';
  legacy_count:=app_private.project_unprotected_legacy_paid_count(p_project);
  protected_total:=envelope_remaining+contract_remaining+amendment_remaining;free_reserve:=round(reserved_balance-protected_total,4);
  return jsonb_build_object(
    'project_id',p_project,'currency',currency_code,'foundation_authoritative',true,
    'publication_envelope_authoritative',true,'contract_reservation_authoritative',true,'amendment_hold_authoritative',false,
    'reserved_balance',reserved_balance,'recruitment_envelope_remaining',envelope_remaining,'contract_reservation_remaining',contract_remaining,
    'amendment_hold_remaining',amendment_remaining,'protected_total',protected_total,'legacy_unprotected_contracts',legacy_count,
    'legacy_backfill_required',legacy_count>0,'free_reserve_if_activated',case when legacy_count=0 then free_reserve else null end,
    'free_reserve_calculable',legacy_count=0
  );
end;
$$;

revoke all on function app_private.release_offered_contract_reservation(uuid,uuid,text),app_private.create_paid_contract_reservation(uuid,uuid) from public,anon,authenticated;
revoke all on function public.create_work_assignment(uuid,uuid,text,uuid,text,text,text,numeric,integer,date,date,text,integer,timestamptz,uuid),
  public.respond_work_assignment(uuid,text,integer,uuid),public.cancel_work_assignment(uuid,text,integer,uuid),
  public.expire_work_assignment_offer(uuid,uuid) from public,anon,authenticated;
grant execute on function public.create_work_assignment(uuid,uuid,text,uuid,text,text,text,numeric,integer,date,date,text,integer,timestamptz,uuid),
  public.respond_work_assignment(uuid,text,integer,uuid),public.cancel_work_assignment(uuid,text,integer,uuid),
  public.expire_work_assignment_offer(uuid,uuid) to authenticated;
