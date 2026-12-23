-- FieldLance FL-F02 corrective migration template. Allocate version using Supabase CLI.
-- Requires the full historical prefix through 20261013000700; never apply to hosted 00650 directly.
-- No historical closure event or ledger row is changed.

-- The public closure event is readable by operational users, so do not store the finance
-- response there. Keep receipts private, with no client grants or policies.
create table app_private.project_closure_reopen_receipts (
  request_id uuid primary key references public.project_closure_events(request_id),
  response jsonb not null check (jsonb_typeof(response) = 'object')
);
alter table app_private.project_closure_reopen_receipts enable row level security;
revoke all on app_private.project_closure_reopen_receipts from public, anon, authenticated, service_role;
create trigger project_closure_reopen_receipts_append_only
before update or delete on app_private.project_closure_reopen_receipts
for each row execute function app_private.protect_project_closure_events();

create or replace function public.reopen_project_closure(p_project uuid,p_version integer,p_reason text,p_request uuid)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
  p public.survey_projects;
  reason text:=trim(coalesce(p_reason,''));
  existing public.project_closure_events;
  next_version integer;
  result jsonb;
begin
  if p_request is null then raise exception 'Closure correction request key required';end if;
  if p_version is null or p_version<=0 then raise exception 'STALE_CLOSURE_VERSION: refresh closure status and submit closure_version';end if;
  if length(reason) not between 5 and 2000 then raise exception 'Correction/reopening reason required';end if;
  if auth.uid() is null or not app_private.can_manage_project_funding(p_project) then raise exception 'Project financial-finalization permission required';end if;

  -- Serialize the entire replay decision with the mutation. At READ COMMITTED,
  -- the following SELECT sees an identical predecessor after it commits.
  perform app_private.lock_project_closure_scope(p_project);
  select * into p from public.survey_projects where id=p_project for update;
  if not found then raise exception 'Survey project not found';end if;
  -- Permission may have changed while waiting. Never return a stored result
  -- to a caller who has lost access.
  if not app_private.can_manage_project_funding(p_project)
    or not app_private.can_read_finance(p.organization_id) then
    raise exception 'Project financial-finalization permission required';
  end if;
  select * into existing from public.project_closure_events where request_id=p_request;
  if found then
    if existing.project_id<>p_project or existing.organization_id<>p.organization_id
      or existing.event_type<>'reopened' or existing.prior_version<>p_version
      or existing.reason<>reason or existing.actor_id is distinct from auth.uid() then
      raise exception 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD';
    end if;
    select r.response into result from app_private.project_closure_reopen_receipts r where r.request_id=p_request;
    if found then
      -- Do not replay stale authorization hints if the caller's operational role changed.
      if (result->>'can_operational_close')::boolean is distinct from app_private.can_manage_project(p_project)
        or (result->>'can_financial_finalize')::boolean is distinct from app_private.can_manage_project_funding(p_project)
        or (result->>'financial_details_available')::boolean is distinct from app_private.can_read_finance(p.organization_id) then
        raise exception 'CLOSURE_REPLAY_PERMISSION_CHANGED: reload current closure status';
      end if;
      return result;
    end if;
    -- Pre-correction events have no saved response. Preserve a safe legacy replay
    -- without fabricating historical financial snapshots or mutating old events.
    return public.project_closure_status(p_project);
  end if;

  if p.closure_version is distinct from p_version then raise exception 'STALE_CLOSURE_VERSION: project closure changed; refresh status';end if;
  if p.project_closure_state not in ('financially_reconciled','fully_closed') and not p.closure_financial_review_required then raise exception 'Financial closure is not in a state that requires reopening';end if;
  next_version:=p.closure_version+1;
  update public.survey_projects set project_closure_state='collection_closed',status='closed',collection_closed_at=coalesce(collection_closed_at,now()),operational_completed_at=null,financially_reconciled_at=null,fully_closed_at=null,closure_note=reason,closure_version=next_version,closure_financial_review_required=false where id=p.id;
  insert into public.project_closure_events(project_id,organization_id,request_id,event_type,from_state,to_state,prior_version,new_version,reason,actor_id,detail)
  values(p.id,p.organization_id,p_request,'reopened',p.project_closure_state,'collection_closed',p.closure_version,next_version,reason,auth.uid(),jsonb_build_object('correction_route','audited_reopen'));
  insert into public.audit_events(actor_id,organization_id,action,detail)
  values(auth.uid(),p.organization_id,'project_closure_reopened',jsonb_build_object('project',p.id,'from',p.project_closure_state,'to','collection_closed','reason',reason,'request',p_request,'prior_closure_version',p.closure_version,'closure_version',next_version));
  result:=public.project_closure_status(p.id);
  insert into app_private.project_closure_reopen_receipts(request_id,response) values(p_request,result);
  return result;
end;$$;

-- Preserve the original public API and its authenticated-only execute boundary.
revoke all on function public.reopen_project_closure(uuid,integer,text,uuid) from public,anon,authenticated;
grant execute on function public.reopen_project_closure(uuid,integer,text,uuid) to authenticated;
