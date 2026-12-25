-- Document quarantine state, code-side (2.45.0 WP-5, D-245-1).
--
-- D-245-1 decision: build the quarantine state first and DEFER the scanning
-- provider choice. No AV provider integration and no paid service in this
-- migration. Real-ID intake stays OFF (see docs/PHASE-2.45.0.md WP-5 and
-- REAL_ID_INTAKE_ENABLED=false in src/lib/documentQuarantine.ts); the
-- optional 'identity' document kind is unchanged and is not an intake.
--
-- Design choice: a distinct state='quarantined' (rather than only a side
-- column) is the safest option against the actual schema, because every
-- existing consumer already fails closed on state<>'ready':
-- app_private.document_access storage read, document_download_path,
-- review_document, and profile-approval evidence checks all require
-- 'ready'. A side-column-only design would leave state='ready' rows
-- downloadable by any path that forgot the new column. scan_status carries
-- the scan lifecycle on top of the state.
--
-- Lifecycle: begin_document_upload (sha256 pinned, scan_status='pending')
--   -> finish_document_upload: state='quarantined'
--   -> release only via record_document_scan_result('pass', service role,
--      future scanner webhook backend) OR release_document_from_quarantine
--      (authorized reviewer, explicit reason, audited)
--   -> state='ready', scan_status='pass' | 'manual_release'.
-- Scan 'fail' (or a verified-hash mismatch) keeps state='quarantined' with
-- scan_status='fail'; such documents cannot be downloaded, shared, or
-- reviewed as ready. Existing 'ready' documents are grandfathered as
-- scan_status='legacy_unscanned' -- clearly labelled, never silently
-- passed. Retention (WP-4, migration 00770) still deletes aged identity
-- documents from both 'ready' (released/legacy) and 'quarantined' states.

-- 1. Columns. byte_size/mime_type already record size/content-type at
--    reservation; sha256_hash pins the client-computed digest at upload.
alter table public.volunteer_documents
  add column sha256_hash text
    check (sha256_hash is null or sha256_hash ~ '^[0-9a-f]{64}$'),
  add column scan_status text not null default 'legacy_unscanned'
    check (scan_status in ('pending','pass','fail','manual_release','legacy_unscanned')),
  add column scanned_at timestamptz,
  add column scanner text check (scanner is null or length(scanner) between 1 and 100),
  add column hash_mismatch boolean not null default false,
  add column quarantine_released_at timestamptz,
  add column quarantine_released_by uuid references public.accounts(id),
  add column quarantine_release_reason text
    check (quarantine_release_reason is null
           or length(trim(quarantine_release_reason)) between 5 and 1000);

-- In-flight uploads reserved before this migration finish into quarantine.
update public.volunteer_documents set scan_status = 'pending'
 where state = 'uploading';
-- Existing ready/deleting/deleted rows keep the 'legacy_unscanned' default.

-- 2. Widen the state check to include 'quarantined' (constraint was inline
--    in phase12, so resolve its name from the catalog).
do $$
declare v_name text;
begin
  select conname into v_name from pg_constraint
   where conrelid = 'public.volunteer_documents'::regclass
     and contype = 'c'
     and pg_get_constraintdef(oid) like '%uploading%ready%deleting%deleted%';
  if v_name is not null then
    execute format('alter table public.volunteer_documents drop constraint %I', v_name);
  end if;
end;
$$;
alter table public.volunteer_documents
  add constraint volunteer_documents_state_check
    check (state in ('uploading','quarantined','ready','deleting','deleted')),
  -- Coherence: quarantined is only ever pending/failed; a pass or manual
  -- release must have left quarantine; pending/fail can never be 'ready'.
  add constraint volunteer_documents_quarantine_coherence check (
    (state = 'quarantined' and scan_status in ('pending','fail'))
    or (state = 'uploading' and scan_status = 'pending')
    or (state = 'ready'
        and scan_status in ('pass','manual_release','legacy_unscanned'))
    -- deleting/deleted keep whatever scan_status they had (owner removal
    -- and WP-4 retention both work from quarantined and released states).
    or state in ('deleting','deleted')
  ),
  add constraint volunteer_documents_release_pair check (
    (quarantine_released_at is null) = (quarantine_released_by is null)
  );
create index volunteer_documents_quarantine
  on public.volunteer_documents(state, scan_status, created_at)
  where state = 'quarantined';

-- 3. Append-only quarantine audit (dedicated table; audit_events is also
--    written for the existing audit readers).
create table public.document_quarantine_events (
  id bigint generated always as identity primary key,
  document_id uuid not null references public.volunteer_documents(id),
  owner_id uuid not null references public.accounts(id),
  actor_id uuid references public.accounts(id),
  event_type text not null check (event_type in (
    'quarantined','scan_pass','scan_fail','manual_release','hash_mismatch')),
  scan_status text not null check (scan_status in (
    'pending','pass','fail','manual_release','legacy_unscanned')),
  scanner text,
  reason text check (reason is null or length(reason) between 1 and 1000),
  sha256_hash text check (sha256_hash is null or sha256_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
create index document_quarantine_events_doc
  on public.document_quarantine_events(document_id, created_at desc);
alter table public.document_quarantine_events enable row level security;
create policy document_quarantine_events_read
  on public.document_quarantine_events for select to authenticated
  using (app_private.is_active()
         and (owner_id = auth.uid() or app_private.can_manage_volunteers()));
revoke all on public.document_quarantine_events from public, anon, authenticated;
grant select on public.document_quarantine_events to authenticated;
grant all on public.document_quarantine_events to service_role;
grant all on sequence public.document_quarantine_events_id_seq to service_role;

create function app_private.block_quarantine_event_mutation() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  raise exception 'document_quarantine_events is append-only';
end;
$$;
create trigger document_quarantine_events_append_only
  before update or delete on public.document_quarantine_events
  for each row execute function app_private.block_quarantine_event_mutation();
revoke all on function app_private.block_quarantine_event_mutation()
  from public, anon, authenticated;

-- 4. Storage access: defence in depth on top of state='ready'. A ready row
--    is readable only when released (pass/manual_release) or grandfathered
--    legacy, and never after a hash mismatch. Quarantined/failed rows have
--    no read path at the storage-policy level; delete stays owner-only.
create or replace function app_private.document_access(path text, operation text)
returns boolean language sql stable security definer set search_path='' as $$
 select app_private.is_active() and exists(
   select 1 from public.volunteer_documents d
   join public.volunteer_profiles p on p.user_id = d.user_id
   where d.object_path = path and
   case operation
     when 'read' then d.state = 'ready'
       and d.scan_status in ('pass','manual_release','legacy_unscanned')
       and not d.hash_mismatch
       and (d.user_id = auth.uid() or app_private.can_manage_volunteers())
     when 'upload' then d.user_id = auth.uid() and d.state = 'uploading'
       and p.status <> 'suspended'
     when 'delete' then d.user_id = auth.uid() and d.state = 'deleting'
     else false end);
$$;

-- 5. Upload reservation now requires the client-computed sha256 pin.
--    Fail-closed for stale clients once hosted: refresh picks up the new
--    client, which falls back to the old signature only while this
--    migration is not yet hosted (see Documents.tsx).
drop function public.begin_document_upload(text, text, bigint, text);
create function public.begin_document_upload(
  p_name text, p_type text, p_bytes bigint, p_kind text, p_sha256 text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare row public.volunteer_documents; new_id uuid := gen_random_uuid(); suffix text;
begin
  if not app_private.is_active() then raise exception 'Active account required'; end if;
  perform 1 from public.volunteer_profiles
   where user_id = auth.uid() and status <> 'suspended' for update;
  if not found then raise exception 'Profile is suspended'; end if;
  if p_type not in ('application/pdf','image/jpeg','image/png')
     or p_bytes not between 1 and 5242880
     or length(p_name) not between 1 and 200 or p_name ~ '[/\\]'
     or p_kind not in ('cv','education','training','reference','identity')
  then raise exception 'Use a PDF, JPG or PNG up to 5 MiB with a valid file name'; end if;
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'A sha256 hash of the file is required for quarantine pinning';
  end if;
  if (select count(*) from public.volunteer_documents
       where user_id = auth.uid() and state <> 'deleted') >= 20 then
    raise exception 'Maximum 20 documents. Remove unused files or incomplete uploads first.';
  end if;
  suffix := case p_type when 'application/pdf' then '.pdf'
                        when 'image/png' then '.png' else '.jpg' end;
  insert into public.volunteer_documents(
    id, user_id, object_path, file_name, mime_type, byte_size, kind,
    sha256_hash, scan_status)
  values (new_id, auth.uid(), auth.uid()::text || '/' || new_id::text || suffix,
          p_name, p_type, p_bytes, p_kind, p_sha256, 'pending')
  returning * into row;
  return to_jsonb(row);
end;
$$;

-- 6. Finishing an upload enters quarantine, never 'ready' directly.
create or replace function public.finish_document_upload(p_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare d public.volunteer_documents; meta jsonb;
begin
  if not app_private.is_active() then raise exception 'Active account required'; end if;
  perform 1 from public.volunteer_profiles
   where user_id = auth.uid() and status <> 'suspended' for update;
  if not found then raise exception 'Profile is suspended'; end if;
  select * into d from public.volunteer_documents
   where id = p_id and user_id = auth.uid() for update;
  if not found then raise exception 'Document not found'; end if;
  if d.state in ('quarantined','ready') then return; end if;
  if d.state <> 'uploading' then raise exception 'Invalid upload state'; end if;
  select metadata into meta from storage.objects
   where bucket_id = 'poem-private-documents' and name = d.object_path;
  if meta is null or coalesce((meta->>'size')::bigint, 0) <> d.byte_size
     or meta->>'mimetype' is distinct from d.mime_type then
    raise exception 'Uploaded object is missing or does not match the declared size/type';
  end if;
  update public.volunteer_documents
     set state = 'quarantined', scan_status = 'pending', version = version + 1
   where id = p_id;
  perform app_private.invalidate_document_review(auth.uid());
  insert into public.document_quarantine_events(
    document_id, owner_id, actor_id, event_type, scan_status, sha256_hash)
  values (p_id, auth.uid(), auth.uid(), 'quarantined', 'pending', d.sha256_hash);
  insert into public.audit_events(actor_id, subject_id, action, detail)
  values (auth.uid(), auth.uid(), 'document_uploaded',
          jsonb_build_object('id', p_id, 'kind', d.kind, 'state', 'quarantined',
                             'scan_status', 'pending'));
end;
$$;

-- 7. Manual release by an authorized reviewer: explicit reason required,
--    never the owner, audited in both logs. An optional independently
--    verified hash that disagrees with the pin flags the document
--    (hash_mismatch + scan fail) and does NOT release it; that outcome is
--    returned, not raised, so the flag persists.
create function public.release_document_from_quarantine(
  p_id uuid, p_reason text, p_verified_sha256 text default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.volunteer_documents;
begin
  if not app_private.can_manage_volunteers() then
    raise exception 'POEM admin access required';
  end if;
  if p_reason is null or length(trim(p_reason)) not between 5 and 1000 then
    raise exception 'A release reason of at least 5 characters is required';
  end if;
  if p_verified_sha256 is not null
     and p_verified_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'Verified hash must be a sha256 hex digest';
  end if;
  select * into d from public.volunteer_documents where id = p_id for update;
  if not found or d.state <> 'quarantined' then
    raise exception 'Quarantined document not found';
  end if;
  if d.user_id = auth.uid() then
    raise exception 'Cannot release your own document from quarantine';
  end if;
  if p_verified_sha256 is not null and d.sha256_hash is not null
     and p_verified_sha256 <> d.sha256_hash then
    update public.volunteer_documents
       set scan_status = 'fail', hash_mismatch = true, version = version + 1
     where id = p_id;
    insert into public.document_quarantine_events(
      document_id, owner_id, actor_id, event_type, scan_status, reason, sha256_hash)
    values (p_id, d.user_id, auth.uid(), 'hash_mismatch', 'fail',
            trim(p_reason), p_verified_sha256);
    insert into public.audit_events(actor_id, subject_id, action, detail)
    values (auth.uid(), d.user_id, 'document_quarantine_hash_mismatch',
            jsonb_build_object('id', p_id));
    return jsonb_build_object('released', false, 'hash_mismatch', true,
                              'scan_status', 'fail');
  end if;
  -- A previously flagged mismatch can only be cleared by a verified hash
  -- that matches the pin; a bare manual release cannot wave it through.
  if d.hash_mismatch
     and (p_verified_sha256 is null or d.sha256_hash is null
          or p_verified_sha256 <> d.sha256_hash) then
    return jsonb_build_object('released', false, 'hash_mismatch', true,
                              'scan_status', d.scan_status);
  end if;
  update public.volunteer_documents
     set state = 'ready', scan_status = 'manual_release', hash_mismatch = false,
         quarantine_released_at = now(), quarantine_released_by = auth.uid(),
         quarantine_release_reason = trim(p_reason), version = version + 1
   where id = p_id;
  insert into public.document_quarantine_events(
    document_id, owner_id, actor_id, event_type, scan_status, reason, sha256_hash)
  values (p_id, d.user_id, auth.uid(), 'manual_release', 'manual_release',
          trim(p_reason), d.sha256_hash);
  insert into public.audit_events(actor_id, subject_id, action, detail)
  values (auth.uid(), d.user_id, 'document_quarantine_manual_release',
          jsonb_build_object('id', p_id, 'reason', trim(p_reason)));
  return jsonb_build_object('released', true, 'hash_mismatch', false,
                            'scan_status', 'manual_release');
end;
$$;

-- 8. Future scanner entry point (service role only; no provider wired).
--    A scanner backend/webhook verifies the bytes, then records pass/fail
--    with its identifier and the hash it computed. Hash disagreement is a
--    fail + mismatch flag, never a pass.
create function public.record_document_scan_result(
  p_id uuid, p_result text, p_scanner text, p_sha256 text default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.volunteer_documents; v_mismatch boolean := false;
begin
  if p_result not in ('pass','fail') then
    raise exception 'Scan result must be pass or fail';
  end if;
  if p_scanner is null or length(trim(p_scanner)) not between 1 and 100 then
    raise exception 'Scanner identifier is required';
  end if;
  if p_sha256 is not null and p_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'Scanned hash must be a sha256 hex digest';
  end if;
  select * into d from public.volunteer_documents where id = p_id for update;
  if not found or d.state <> 'quarantined' then
    raise exception 'Quarantined document not found';
  end if;
  v_mismatch := p_sha256 is not null and d.sha256_hash is not null
                and p_sha256 <> d.sha256_hash;
  if p_result = 'pass' and not v_mismatch
     and not (d.hash_mismatch and p_sha256 is null) then
    update public.volunteer_documents
       set state = 'ready', scan_status = 'pass', scanned_at = now(),
           scanner = trim(p_scanner),
           hash_mismatch = case when p_sha256 is not null then false
                                else hash_mismatch end,
           version = version + 1
     where id = p_id;
    insert into public.document_quarantine_events(
      document_id, owner_id, actor_id, event_type, scan_status, scanner, sha256_hash)
    values (p_id, d.user_id, null, 'scan_pass', 'pass', trim(p_scanner),
            coalesce(p_sha256, d.sha256_hash));
    insert into public.audit_events(actor_id, subject_id, action, detail)
    values (null, d.user_id, 'document_quarantine_scan_pass',
            jsonb_build_object('id', p_id, 'scanner', trim(p_scanner)));
    return jsonb_build_object('released', true, 'hash_mismatch', false,
                              'scan_status', 'pass');
  end if;
  update public.volunteer_documents
     set scan_status = 'fail', scanned_at = now(), scanner = trim(p_scanner),
         hash_mismatch = hash_mismatch or v_mismatch, version = version + 1
   where id = p_id;
  insert into public.document_quarantine_events(
    document_id, owner_id, actor_id, event_type, scan_status, scanner, sha256_hash)
  values (p_id, d.user_id, null,
          case when v_mismatch then 'hash_mismatch' else 'scan_fail' end,
          'fail', trim(p_scanner), coalesce(p_sha256, d.sha256_hash));
  insert into public.audit_events(actor_id, subject_id, action, detail)
  values (null, d.user_id, 'document_quarantine_scan_fail',
          jsonb_build_object('id', p_id, 'scanner', trim(p_scanner),
                             'hash_mismatch', v_mismatch));
  return jsonb_build_object('released', false, 'hash_mismatch', v_mismatch,
                            'scan_status', 'fail');
end;
$$;

-- 9. Review/download/profile-approval guards name quarantine explicitly.
create or replace function public.review_document(
  p_id uuid, p_status text, p_note text, p_version integer
) returns void language plpgsql security definer set search_path='' as $$
declare d public.volunteer_documents; owner_user uuid;
begin
  if not app_private.can_manage_volunteers() then
    raise exception 'POEM admin access required';
  end if;
  select user_id into owner_user from public.volunteer_documents where id = p_id;
  perform 1 from public.volunteer_profiles where user_id = owner_user for update;
  select * into d from public.volunteer_documents where id = p_id for update;
  if not found then raise exception 'Ready document not found'; end if;
  if d.state = 'quarantined' then
    raise exception 'Document is quarantined pending scan release and cannot be reviewed';
  end if;
  if d.state <> 'ready' then raise exception 'Ready document not found'; end if;
  if d.user_id = auth.uid() then raise exception 'Cannot review your own document'; end if;
  if d.version is distinct from p_version then
    raise exception 'Document changed. Reload before reviewing.';
  end if;
  if p_status not in ('accepted','rejected')
     or length(trim(p_note)) not between 3 and 2000 then
    raise exception 'Decision and review note required';
  end if;
  update public.volunteer_documents
     set review_status = p_status, review_note = p_note,
         reviewed_by = auth.uid(), reviewed_at = now(), version = version + 1
   where id = p_id;
  perform app_private.invalidate_document_review(d.user_id);
  insert into public.audit_events(actor_id, subject_id, action, detail)
  values (auth.uid(), d.user_id, 'document_reviewed',
          jsonb_build_object('id', p_id, 'status', p_status, 'note', p_note));
end;
$$;

create or replace function public.document_download_path(p_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare d public.volunteer_documents;
begin
  select * into d from public.volunteer_documents where id = p_id;
  if found and d.state = 'quarantined'
     and (d.user_id = auth.uid() or app_private.can_manage_volunteers()) then
    raise exception 'Document is quarantined pending scan release and cannot be downloaded';
  end if;
  if not found or not app_private.document_access(d.object_path, 'read') then
    raise exception 'Document access denied';
  end if;
  insert into public.audit_events(actor_id, subject_id, action, detail)
  values (auth.uid(), d.user_id, 'document_download_requested',
          jsonb_build_object('id', p_id, 'scan_status', d.scan_status));
  return d.object_path;
end;
$$;

create or replace function public.review_profile(
  p_user_id uuid, p_status text, p_note text, p_version integer, p_checks jsonb
) returns void language plpgsql security definer set search_path='' as $$
declare geo uuid;
begin
  if not app_private.can_manage_volunteers() then
    raise exception 'POEM admin access required';
  end if;
  select geography_id into geo from public.volunteer_profiles
   where user_id = p_user_id for update;
  if p_status = 'verified' then
    if not app_private.geo_active(geo) then
      raise exception 'Profile needs an active structured location';
    end if;
    if p_checks is null or jsonb_typeof(p_checks) <> 'object'
       or p_checks->'profile_complete' is distinct from 'true'::jsonb
       or p_checks->'contact_checked' is distinct from 'true'::jsonb
       or p_checks->'location_checked' is distinct from 'true'::jsonb then
      raise exception 'Complete the profile, contact and location checklist';
    end if;
    if exists (select 1 from public.volunteer_documents
                where user_id = p_user_id
                  and state in ('uploading','quarantined','deleting')) then
      raise exception 'Finish pending uploads/quarantine/removals before profile approval';
    end if;
    if exists (select 1 from public.volunteer_documents
                where user_id = p_user_id and state = 'ready'
                  and review_status <> 'accepted') then
      raise exception 'All current documents must be accepted before profile approval';
    end if;
  end if;
  if octet_length(coalesce(p_checks, '{}')::text) > 1000 then
    raise exception 'Invalid checklist';
  end if;
  perform app_private.review_profile_v11(p_user_id, p_status, p_note, p_version);
  update public.volunteer_profiles
     set review_checks = jsonb_build_object(
       'profile_complete', p_checks->'profile_complete',
       'contact_checked', p_checks->'contact_checked',
       'location_checked', p_checks->'location_checked')
   where user_id = p_user_id;
end;
$$;

-- 10. Retention interplay (WP-4): aged decided identity documents are
--     deleted from 'ready' (released/legacy) AND 'quarantined' states.
--     Identical to migration 00770 except the identity state predicate.
create or replace function app_private.retention_enforce(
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

  select coalesce(array_agg(id), '{}') into v_ids from (
    select d.id from public.volunteer_documents d
     where d.kind = 'identity' and d.state in ('ready','quarantined')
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

-- Grants: new/changed RPCs. Scan recording is service-role only.
revoke all on function
  public.begin_document_upload(text, text, bigint, text, text),
  public.release_document_from_quarantine(uuid, text, text),
  public.record_document_scan_result(uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function
  public.begin_document_upload(text, text, bigint, text, text),
  public.release_document_from_quarantine(uuid, text, text)
  to authenticated;
grant execute on function
  public.record_document_scan_result(uuid, text, text, text)
  to service_role;
