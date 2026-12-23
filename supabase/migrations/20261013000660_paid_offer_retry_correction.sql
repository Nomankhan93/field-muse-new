-- Shared trigger guards must branch before referencing table-specific NEW/OLD fields.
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

-- FieldLance 2.43.1-C-r2 — stable paid offer replay. No public signature changes.
-- C/D/E/F remains a coordinated development release; this does not activate missing finance safeguards.

create or replace function public.create_work_assignment(
 p_project uuid,p_user uuid,p_source_kind text,p_source_id uuid,p_work_mode text,p_compensation_type text,
 p_currency text,p_rate numeric,p_target_surveys integer,p_start date,p_end date,p_terms_note text,
 p_max_payable_units integer default null,p_offer_expires_at timestamptz default null,p_request uuid default null
) returns uuid
language plpgsql
security definer
set search_path=''
as $$
declare
 p public.survey_projects;new_id uuid;opportunity uuid;app public.work_applications;inv public.work_invitations;o public.work_opportunities;existing_assignment public.work_assignments;
 snapshot_mode text;snapshot_type text;snapshot_currency text;snapshot_rate numeric;snapshot_note text;snapshot_version integer;snapshot_source text;
 source_max_units integer:=null;requested_max_units integer:=null;max_amount numeric(20,4):=null;request_state jsonb;reservation_id uuid;
 payload jsonb;offer_expiry timestamptz;client_intent jsonb;prior_request public.financial_mutation_requests;prior_intent jsonb;
begin
 select * into p from public.survey_projects where id=p_project;
 if not found or not app_private.can_review_survey(p_project) then raise exception 'Project workforce management permission required';end if;
 -- Serialize request retries before deriving time-dependent defaults or reading mutable source terms.
 -- Current project authorization is still required to retrieve an earlier result.
 client_intent:=jsonb_build_object('project',p_project,'user',p_user,'source_kind',p_source_kind,
   'source_id',p_source_id,'target_surveys',p_target_surveys,'start',p_start,'end',p_end,
   'terms_note',trim(p_terms_note),'max_payable_units',p_max_payable_units,'offer_expires_at',p_offer_expires_at);
 if p_request is not null then
   perform pg_advisory_xact_lock(hashtextextended('fieldlance:offer-request:'||p_request::text,0));
   select * into prior_request from public.financial_mutation_requests where request_id=p_request;
   if found then
     prior_intent:=prior_request.canonical_payload->'client_intent';
     -- C/C-r1 payloads had explicit normalized expiry but no client-intent object.
     if prior_intent is null then
       select jsonb_object_agg(k,prior_request.canonical_payload->k) into prior_intent
       from jsonb_object_keys(client_intent) k;
     end if;
     if prior_request.operation_type<>'create_paid_work_assignment'
        or prior_request.project_id<>p_project or prior_request.organization_id<>p.organization_id
        or prior_request.created_by is distinct from auth.uid() or prior_intent is distinct from client_intent
     then raise exception 'IDEMPOTENCY_PAYLOAD_MISMATCH: request identity belongs to different financial intent or actor';end if;
     if prior_request.status<>'committed' then raise exception 'Financial mutation request is incomplete; recovery required';end if;
     return prior_request.result_id;
   end if;
 end if;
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
 offer_expiry:=coalesce(p_offer_expires_at,least(now()+interval '48 hours',((p_end+1)::timestamp at time zone 'UTC')));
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
    'target_surveys',p_target_surveys,'start',p_start,'end',p_end,'offer_expires_at',offer_expiry,'terms_note',trim(p_terms_note),
    'client_intent',client_intent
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

revoke all on function public.create_work_assignment(uuid,uuid,text,uuid,text,text,text,numeric,integer,date,date,text,integer,timestamptz,uuid) from public,anon;
grant execute on function public.create_work_assignment(uuid,uuid,text,uuid,text,text,text,numeric,integer,date,date,text,integer,timestamptz,uuid) to authenticated;
