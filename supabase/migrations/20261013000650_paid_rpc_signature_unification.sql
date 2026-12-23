-- FieldLance 2.43.1-C-r1
-- Public RPC Signature & Generated Types Correction
--
-- C1/C2 introduced richer paid-contract arguments while keeping wrapper overloads for cached
-- clients. PostgreSQL supports those overloads, but Supabase type generation emits duplicate
-- Functions keys. Consolidate each affected RPC to one canonical function with trailing defaults.
-- Cached volunteer calls remain callable; cached paid calls still fail closed because finite cap
-- and request-identity checks remain inside the canonical bodies.

drop function if exists public.set_project_compensation_defaults(uuid,text,text,text,numeric,text,text,integer);
drop function if exists public.set_project_compensation_defaults(uuid,text,text,text,numeric,integer,text,text,integer);

drop function if exists public.create_work_assignment(uuid,uuid,text,uuid,text,text,text,numeric,integer,date,date,text);
drop function if exists public.create_work_assignment(uuid,uuid,text,uuid,text,text,text,numeric,integer,date,date,text,integer,timestamptz,uuid);

drop function if exists public.respond_work_assignment(uuid,text,integer);
drop function if exists public.respond_work_assignment(uuid,text,integer,uuid);

drop function if exists public.cancel_work_assignment(uuid,text,integer);
drop function if exists public.cancel_work_assignment(uuid,text,integer,uuid);

-- Keep the historical compensation argument prefix; append the paid cap as one optional trailing
-- argument. This preserves cached volunteer calls without retaining a second public overload.
create function public.set_project_compensation_defaults(
  p_project uuid,p_work_mode text,p_compensation_type text,p_currency text,p_rate numeric,
  p_note text,p_reason text,p_version integer,p_max_payable_units integer default null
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

-- The optional C2 arguments are trailing defaults. An omitted expiry receives the existing bounded
-- 48-hour default. Paid calls still require finite authorization and request identity.
create function public.create_work_assignment(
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
 payload jsonb;offer_expiry timestamptz;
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

create function public.respond_work_assignment(p_id uuid,p_status text,p_version integer,p_request uuid default null)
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

create function public.cancel_work_assignment(p_id uuid,p_note text,p_version integer,p_request uuid default null)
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

revoke all on function public.set_project_compensation_defaults(uuid,text,text,text,numeric,text,text,integer,integer)
  from public,anon,authenticated;
grant execute on function public.set_project_compensation_defaults(uuid,text,text,text,numeric,text,text,integer,integer)
  to authenticated;

revoke all on function public.create_work_assignment(uuid,uuid,text,uuid,text,text,text,numeric,integer,date,date,text,integer,timestamptz,uuid),
  public.respond_work_assignment(uuid,text,integer,uuid),
  public.cancel_work_assignment(uuid,text,integer,uuid)
  from public,anon,authenticated;

grant execute on function public.create_work_assignment(uuid,uuid,text,uuid,text,text,text,numeric,integer,date,date,text,integer,timestamptz,uuid),
  public.respond_work_assignment(uuid,text,integer,uuid),
  public.cancel_work_assignment(uuid,text,integer,uuid)
  to authenticated;
