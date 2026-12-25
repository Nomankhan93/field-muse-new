-- Consent ledger + retention enforcement (2.45.0 WP-4, FE-09, D-245-3).
--
-- D-245-3 retention periods (recommendation adopted under owner standing
-- autonomy 2026-12-24):
--   * identity documents: delete 90 days after the verification decision
--     (reviewed_at) unless a legal hold applies;
--   * consent records: retained for the life of the related consent plus
--     1 year — operationally, a subject+purpose history becomes eligible
--     1 year after its latest event is a withdrawal; an active (granted,
--     never withdrawn) consent is never auto-deleted;
--   * attendance/GPS raw coordinates: 12 months, then raw coordinates are
--     nulled (aggregate-only: session, quality, permission state and times
--     are preserved);
--   * finance: retained per accounting law — NO automated finance deletion.
--
-- Schema mapping against the actual schema (no separate identity table
-- exists yet; real-ID intake stays OFF):
--   * identity documents = public.volunteer_documents rows with
--     kind='identity', state='ready', review_status accepted/rejected.
--     Enforcement moves them to the existing 'deleting' state (which blocks
--     reads via app_private.document_access) and scrubs file_name/review_note.
--     Storage bytes in bucket 'poem-private-documents' are removed by the
--     storage cleanup step using the retained object_path (owner/hosted
--     step, see docs/PHASE-2.45.0.md WP-4).
--   * raw GPS = public.assignment_session_locations latitude/longitude/
--     accuracy_m/note, aged by captured_at. A coordinates_redacted_at marker
--     is added and the granted-coordinates check constraint is widened to
--     allow the redacted state; permission_state/quality are NOT falsified.
--
-- Enforcement is service-role/cron only (public.run_retention_enforcement),
-- dry-run by default, batch-limited and idempotent. Platform admins get a
-- dry-run-only preview RPC for the retention admin view. Every run writes
-- deletion-proof rows (counts + md5 of sorted record ids, never content),
-- including dry runs (flagged dry_run=true). Legal holds block every class.

create table public.consent_ledger (
  id bigint generated always as identity primary key,
  subject_type text not null check (subject_type in ('account','beneficiary','organization')),
  subject_id uuid not null,
  organization_id uuid references public.organizations(id),
  purpose text not null check (purpose in (
    'survey_participation','project_policy','identity_verification',
    'document_processing','gps_attendance','communications','data_sharing'
  )),
  event_type text not null check (event_type in ('granted','withdrawn')),
  consent_version text not null check (length(consent_version) between 1 and 100),
  capture_channel text not null check (capture_channel in (
    'web','field_app','survey_form','paper','admin_recorded','api'
  )),
  actor_id uuid not null references public.accounts(id),
  related_record_type text check (related_record_type is null or length(related_record_type) between 1 and 100),
  related_record_id uuid,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index consent_ledger_subject on public.consent_ledger(subject_type, subject_id, purpose, created_at desc);
create index consent_ledger_org on public.consent_ledger(organization_id, created_at desc) where organization_id is not null;
alter table public.consent_ledger enable row level security;
-- Read: the subject themself (account subjects), platform admins, and the
-- NGO admin of the organization the consent was captured under.
create policy consent_ledger_select on public.consent_ledger
  for select to authenticated
  using (app_private.is_active() and (
    (subject_type = 'account' and subject_id = auth.uid())
    or app_private.is_admin()
    or (organization_id is not null and app_private.ngo_admin(organization_id))
  ));
-- Append: actor must be the caller. Account-subject consent can only be
-- recorded by the subject, a platform admin, or the org's NGO admin (no
-- forging another account's consent); beneficiary consent may be recorded
-- by the field worker who captured it (actor + channel are pinned).
create policy consent_ledger_insert on public.consent_ledger
  for insert to authenticated
  with check (app_private.is_active() and actor_id = auth.uid() and (
    subject_type = 'beneficiary'
    or (subject_type = 'account' and subject_id = auth.uid())
    or (subject_type = 'organization' and subject_id = organization_id
        and organization_id is not null and app_private.ngo_admin(organization_id))
    or app_private.is_admin()
    or (organization_id is not null and app_private.ngo_admin(organization_id))
  ));
-- No update/delete policy and no update/delete grant: withdrawal is a new
-- event. The trigger below also blocks service-role mutation, except the
-- retention job's aged-consent deletion (session flag set only inside
-- app_private.retention_enforce).
revoke all on public.consent_ledger from public, anon;
grant select, insert on public.consent_ledger to authenticated;
grant all on public.consent_ledger to service_role;

create table public.retention_policies (
  data_class text primary key check (data_class in (
    'identity_documents','consent_records','attendance_gps_raw','finance'
  )),
  description text not null,
  retention_days integer check (retention_days is null or retention_days > 0),
  automated boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.retention_policies(data_class, description, retention_days, automated) values
  ('identity_documents', 'Identity documents deleted 90 days after the verification decision, unless a legal hold applies.', 90, true),
  ('consent_records', 'Consent records retained for the life of the consent plus 1 year after withdrawal; active consent is never auto-deleted.', 365, true),
  ('attendance_gps_raw', 'Attendance/GPS raw coordinates nulled after 12 months; session and aggregate quality/permission state preserved.', 365, true),
  ('finance', 'Finance records retained per accounting law. No automated finance deletion.', null, false);
alter table public.retention_policies enable row level security;
create policy retention_policies_select on public.retention_policies
  for select to authenticated using (app_private.is_active());
revoke all on public.retention_policies from public, anon;
grant select on public.retention_policies to authenticated;
grant all on public.retention_policies to service_role;

create table public.legal_holds (
  id uuid primary key default gen_random_uuid(),
  scope_type text not null check (scope_type in (
    'global','account','organization','document','attendance_session','consent_subject'
  )),
  scope_id uuid,
  reason text not null check (length(reason) between 5 and 1000),
  placed_by uuid not null references public.accounts(id),
  placed_at timestamptz not null default now(),
  released_by uuid references public.accounts(id),
  released_at timestamptz,
  check ((scope_type = 'global') = (scope_id is null)),
  check ((released_at is null) = (released_by is null))
);
create index legal_holds_active on public.legal_holds(scope_type, scope_id) where released_at is null;
alter table public.legal_holds enable row level security;
create policy legal_holds_select on public.legal_holds
  for select to authenticated
  using (app_private.is_admin()
    or (scope_type = 'account' and scope_id = auth.uid() and app_private.is_active()));
create policy legal_holds_admin_insert on public.legal_holds
  for insert to authenticated
  with check (app_private.is_admin() and placed_by = auth.uid() and released_at is null);
create policy legal_holds_admin_release on public.legal_holds
  for update to authenticated
  using (app_private.is_admin() and released_at is null)
  with check (app_private.is_admin() and released_by = auth.uid() and released_at is not null);
revoke all on public.legal_holds from public, anon;
grant select, insert, update on public.legal_holds to authenticated;
grant all on public.legal_holds to service_role;

create table public.retention_deletion_proofs (
  id bigint generated always as identity primary key,
  run_id uuid not null,
  data_class text not null check (data_class in (
    'identity_documents','consent_records','attendance_gps_raw','finance'
  )),
  action text not null check (length(action) between 1 and 100),
  record_count integer not null check (record_count >= 0),
  record_ids_hash text not null,
  dry_run boolean not null,
  executed_by text not null,
  created_at timestamptz not null default now()
);
create index retention_proofs_run on public.retention_deletion_proofs(run_id, data_class);
create index retention_proofs_time on public.retention_deletion_proofs(created_at desc);
alter table public.retention_deletion_proofs enable row level security;
create policy retention_proofs_select_admin on public.retention_deletion_proofs
  for select to authenticated using (app_private.is_admin());
revoke all on public.retention_deletion_proofs from public, anon;
grant select on public.retention_deletion_proofs to authenticated;
grant all on public.retention_deletion_proofs to service_role;

-- Append-only guard for the ledger and the proof log.
create function app_private.block_retention_mutation() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name = 'consent_ledger' and tg_op = 'DELETE'
     and coalesce(current_setting('app.retention_job', true), '') = 'on' then
    return old;
  end if;
  raise exception '% is append-only', tg_table_name;
end;
$$;
create trigger consent_ledger_append_only
  before update or delete on public.consent_ledger
  for each row execute function app_private.block_retention_mutation();
create trigger retention_proofs_append_only
  before update or delete on public.retention_deletion_proofs
  for each row execute function app_private.block_retention_mutation();

-- GPS redaction marker + widened coordinate check (redacted rows keep their
-- original permission_state/quality aggregate; coordinates become null).
alter table public.assignment_session_locations
  add column coordinates_redacted_at timestamptz;
do $$
declare v_name text;
begin
  select conname into v_name from pg_constraint
   where conrelid = 'public.assignment_session_locations'::regclass
     and contype = 'c'
     and pg_get_constraintdef(oid) like '%permission_state%granted%latitude%';
  if v_name is not null then
    execute format('alter table public.assignment_session_locations drop constraint %I', v_name);
  end if;
end;
$$;
alter table public.assignment_session_locations
  add constraint assignment_session_locations_coords_check check (
    (coordinates_redacted_at is not null
      and latitude is null and longitude is null and accuracy_m is null)
    or (coordinates_redacted_at is null
      and (permission_state <> 'granted'
        or (latitude is not null and longitude is not null and accuracy_m is not null)))
  );
create index assignment_session_locations_retention
  on public.assignment_session_locations(captured_at)
  where latitude is not null;
create index volunteer_documents_retention
  on public.volunteer_documents(kind, state, reviewed_at)
  where kind = 'identity';

create function app_private.retention_enforce(
  p_dry_run boolean, p_batch_limit integer, p_now timestamptz
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_run uuid := gen_random_uuid();
  v_actor text := coalesce(auth.uid()::text, 'service_role');
  v_ids uuid[];
  v_big_ids bigint[];
  v_identity integer := 0;
  v_gps integer := 0;
  v_consent integer := 0;
begin
  if p_batch_limit is null or p_batch_limit < 1 or p_batch_limit > 5000 then
    raise exception 'batch limit must be between 1 and 5000';
  end if;

  -- Identity documents: decision (reviewed_at) older than 90 days.
  select coalesce(array_agg(id), '{}') into v_ids from (
    select d.id from public.volunteer_documents d
     where d.kind = 'identity' and d.state = 'ready'
       and d.review_status in ('accepted','rejected')
       and d.reviewed_at is not null
       and d.reviewed_at < p_now - interval '90 days'
       and not exists (
         select 1 from public.legal_holds h where h.released_at is null and (
           h.scope_type = 'global'
           or (h.scope_type = 'account' and h.scope_id = d.user_id)
           or (h.scope_type = 'document' and h.scope_id = d.id)))
     order by d.reviewed_at limit p_batch_limit
  ) s;
  v_identity := coalesce(array_length(v_ids, 1), 0);
  if not p_dry_run and v_identity > 0 then
    update public.volunteer_documents
       set state = 'deleting', file_name = '[retention-deleted]',
           review_note = '', version = version + 1
     where id = any(v_ids);
  end if;
  insert into public.retention_deletion_proofs
    (run_id, data_class, action, record_count, record_ids_hash, dry_run, executed_by)
  values (v_run, 'identity_documents', 'mark_deleting_scrub_metadata', v_identity,
    md5(coalesce((select string_agg(x::text, ',' order by x) from unnest(v_ids) x), '')),
    p_dry_run, v_actor);

  -- Attendance/GPS raw coordinates older than 12 months: null the raw
  -- coordinates, preserve the session row and aggregate quality/permission.
  select coalesce(array_agg(id), '{}') into v_ids from (
    select l.id from public.assignment_session_locations l
      join public.assignment_work_sessions s on s.id = l.session_id
     where l.latitude is not null and l.coordinates_redacted_at is null
       and l.captured_at < p_now - interval '12 months'
       and not exists (
         select 1 from public.legal_holds h where h.released_at is null and (
           h.scope_type = 'global'
           or (h.scope_type = 'account' and h.scope_id = s.worker_id)
           or (h.scope_type = 'organization' and h.scope_id = s.organization_id)
           or (h.scope_type = 'attendance_session' and h.scope_id = s.id)))
     order by l.captured_at limit p_batch_limit
  ) s;
  v_gps := coalesce(array_length(v_ids, 1), 0);
  if not p_dry_run and v_gps > 0 then
    update public.assignment_session_locations
       set latitude = null, longitude = null, accuracy_m = null, note = '',
           coordinates_redacted_at = p_now
     where id = any(v_ids);
  end if;
  insert into public.retention_deletion_proofs
    (run_id, data_class, action, record_count, record_ids_hash, dry_run, executed_by)
  values (v_run, 'attendance_gps_raw', 'null_raw_coordinates', v_gps,
    md5(coalesce((select string_agg(x::text, ',' order by x) from unnest(v_ids) x), '')),
    p_dry_run, v_actor);

  -- Consent records: whole subject+purpose history eligible 1 year after
  -- its latest event is a withdrawal. Active consent is never deleted.
  select coalesce(array_agg(id), '{}') into v_big_ids from (
    select c.id from public.consent_ledger c
     where exists (
       select 1 from (
         select distinct on (subject_type, subject_id, purpose)
                subject_type, subject_id, purpose, event_type, created_at
           from public.consent_ledger
          order by subject_type, subject_id, purpose, created_at desc, id desc
       ) latest
        where latest.subject_type = c.subject_type
          and latest.subject_id = c.subject_id
          and latest.purpose = c.purpose
          and latest.event_type = 'withdrawn'
          and latest.created_at < p_now - interval '1 year')
       and not exists (
         select 1 from public.legal_holds h where h.released_at is null and (
           h.scope_type = 'global'
           or (h.scope_type = 'consent_subject' and h.scope_id = c.subject_id)
           or (h.scope_type = 'account' and c.subject_type = 'account' and h.scope_id = c.subject_id)
           or (h.scope_type = 'organization' and c.organization_id is not null and h.scope_id = c.organization_id)))
     order by c.created_at limit p_batch_limit
  ) s;
  v_consent := coalesce(array_length(v_big_ids, 1), 0);
  if not p_dry_run and v_consent > 0 then
    perform set_config('app.retention_job', 'on', true);
    delete from public.consent_ledger where id = any(v_big_ids);
    perform set_config('app.retention_job', 'off', true);
  end if;
  insert into public.retention_deletion_proofs
    (run_id, data_class, action, record_count, record_ids_hash, dry_run, executed_by)
  values (v_run, 'consent_records', 'delete_aged_withdrawn_history', v_consent,
    md5(coalesce((select string_agg(x::text, ',' order by x) from unnest(v_big_ids) x), '')),
    p_dry_run, v_actor);

  -- Finance: no automated deletion (accounting law). Proof row records that
  -- the class was considered and deliberately untouched.
  insert into public.retention_deletion_proofs
    (run_id, data_class, action, record_count, record_ids_hash, dry_run, executed_by)
  values (v_run, 'finance', 'no_automated_deletion', 0, md5(''), p_dry_run, v_actor);

  return jsonb_build_object(
    'run_id', v_run, 'dry_run', p_dry_run, 'batch_limit', p_batch_limit,
    'identity_documents', v_identity, 'attendance_gps_raw', v_gps,
    'consent_records', v_consent, 'finance', 0);
end;
$$;
revoke all on function app_private.retention_enforce(boolean, integer, timestamptz)
  from public, anon, authenticated;

-- Cron/service-role entry point. Dry-run by default; the scheduler must pass
-- p_dry_run=false explicitly to apply.
create function public.run_retention_enforcement(
  p_dry_run boolean default true, p_batch_limit integer default 500
) returns jsonb language sql security definer set search_path='' as $$
  select app_private.retention_enforce(coalesce(p_dry_run, true), coalesce(p_batch_limit, 500), now());
$$;
revoke all on function public.run_retention_enforcement(boolean, integer)
  from public, anon, authenticated;
grant execute on function public.run_retention_enforcement(boolean, integer) to service_role;

-- Platform-admin dry-run preview for the retention admin view. Never applies.
create function public.retention_preview(p_batch_limit integer default 500)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not app_private.is_admin() then
    raise exception 'platform admin required';
  end if;
  return app_private.retention_enforce(true, coalesce(p_batch_limit, 500), now());
end;
$$;
revoke all on function public.retention_preview(integer) from public, anon;
grant execute on function public.retention_preview(integer) to authenticated;
