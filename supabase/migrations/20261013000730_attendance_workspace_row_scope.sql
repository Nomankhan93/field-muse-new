-- 2.44.0 WP-1 (DB-01/SEC-01): attendance_workspace row-scoping.
-- Previously any worker with an active/completed/cancelled assignment could
-- read every co-worker's sessions for the project, including exact GPS
-- coordinates, location notes and pay rate. can_manage was computed but
-- never used to filter rows. Now: managers keep project-wide view; workers
-- see only their own sessions (own history incl. completed assignments).
-- Platform oversight (can_manage_surveys) keeps read-only project view;
-- can_manage flag semantics unchanged for review controls.
-- Forward-only; function signature and payload shape unchanged.
create or replace function public.attendance_workspace(
  p_project uuid default null,p_from date default current_date-30,p_to date default current_date,
  p_status text default null,p_page integer default 0
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare rows_json jsonb;summary jsonb;total integer;can_manage boolean:=false;can_oversee boolean:=false;
begin
  if auth.uid() is null or not app_private.is_active() then raise exception 'Active account required';end if;
  if p_from is null or p_to is null or p_to<p_from or p_to-p_from>366 then raise exception 'Attendance range must be between 1 and 367 days';end if;
  if p_page is null or p_page not between 0 and 100000 then raise exception 'Valid page required';end if;
  if p_status is not null and p_status not in ('open','submitted','approved','correction_required','rejected','voided') then raise exception 'Valid attendance status required';end if;
  if p_project is not null then
    if not app_private.can_read_attendance_project(p_project) then raise exception 'Project attendance access required';end if;
    can_manage:=app_private.can_manage_attendance_project(p_project);
    can_oversee:=can_manage or app_private.can_manage_surveys();
  end if;

  select count(*)::integer into total
  from public.assignment_work_sessions s
  where (p_project is null and s.worker_id=auth.uid() or p_project is not null and s.project_id=p_project and (can_oversee or s.worker_id=auth.uid()))
    and s.work_date between p_from and p_to
    and (p_status is null or s.status=p_status);

  select jsonb_build_object(
    'open',count(*) filter(where s.status='open'),
    'submitted',count(*) filter(where s.status='submitted'),
    'approved',count(*) filter(where s.status='approved'),
    'correction_required',count(*) filter(where s.status='correction_required'),
    'rejected',count(*) filter(where s.status='rejected')
  ) into summary
  from public.assignment_work_sessions s
  where (p_project is null and s.worker_id=auth.uid() or p_project is not null and s.project_id=p_project and (can_oversee or s.worker_id=auth.uid()))
    and s.work_date between p_from and p_to;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.work_date desc,x.check_in_captured_at desc,x.id),'[]'::jsonb) into rows_json from (
    select s.id,s.assignment_id,s.project_id,s.organization_id,s.worker_id,s.work_date,s.timezone,s.location_policy_snapshot,s.max_accuracy_m_snapshot,
      s.check_in_captured_at,s.check_in_received_at,s.check_out_captured_at,s.check_out_received_at,s.effective_check_in_at,s.effective_check_out_at,
      s.status,s.worker_note,s.submitted_at,s.reviewed_by,s.reviewed_at,s.review_note,s.payable_unit_id,s.version,s.created_at,s.updated_at,
      w.volunteer_name,w.organization_name,w.project_title,w.work_mode,w.compensation_type,w.currency,w.rate,w.start_date as assignment_start_date,w.end_date as assignment_end_date,
      case when s.effective_check_out_at is null then null else greatest(0,floor(extract(epoch from (s.effective_check_out_at-s.effective_check_in_at))/60)::integer) end duration_minutes,
      ci.latitude check_in_latitude,ci.longitude check_in_longitude,ci.accuracy_m check_in_accuracy_m,ci.permission_state check_in_permission_state,ci.quality check_in_quality,ci.note check_in_location_note,
      co.latitude check_out_latitude,co.longitude check_out_longitude,co.accuracy_m check_out_accuracy_m,co.permission_state check_out_permission_state,co.quality check_out_quality,co.note check_out_location_note
    from public.assignment_work_sessions s
    join public.work_assignments w on w.id=s.assignment_id
    left join public.assignment_session_locations ci on ci.session_id=s.id and ci.event_type='check_in'
    left join public.assignment_session_locations co on co.session_id=s.id and co.event_type='check_out'
    where (p_project is null and s.worker_id=auth.uid() or p_project is not null and s.project_id=p_project and (can_oversee or s.worker_id=auth.uid()))
      and s.work_date between p_from and p_to
      and (p_status is null or s.status=p_status)
    order by s.work_date desc,s.check_in_captured_at desc,s.id
    limit 50 offset p_page*50
  ) x;
  return jsonb_build_object('rows',rows_json,'count',total,'summary',coalesce(summary,'{}'::jsonb),'can_manage',can_manage,'page',p_page,'from',p_from,'to',p_to);
end;
$$;
