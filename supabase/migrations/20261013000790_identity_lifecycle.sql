-- Identity lifecycle (2.45.0 WP-6), code-side machinery only.
--
-- REAL-ID INTAKE STAYS OFF (REAL_ID_INTAKE_ENABLED=false, WP-5; owner gate
-- D-245-5 in docs/PHASE-2.45.0.md). This migration builds lifecycle states,
-- reviewer verification, duplicate matching and expiry. It does NOT enable
-- intake, does NOT require identity documents, and NEVER stores a raw
-- national ID / CNIC number: identifier_fingerprint is a nullable 64-hex
-- salted hash (HMAC computed by a backend/test path with a server-side salt
-- that is never stored in this database or sent to the browser). The UI
-- never solicits a CNIC and never sends a fingerprint while intake is OFF.
--
-- Schema mapping: worker subject = public.accounts.id (volunteer/field
-- worker; documents are public.volunteer_documents kind='identity' owned by
-- that account); beneficiary subject = public.registry_persons.id (org
-- derived via its survey project). Beneficiaries have no document store, so
-- beneficiary verification uses in-person/manual/third-party methods and
-- document_id must be null. Reviewer capability is the existing
-- app_private.can_manage_volunteers() (admin/super_admin/volunteer_manager,
-- the manageVolunteers-equivalent); NGO admins get no identity read, so no
-- cross-organization identity data leaks.
--
-- State machine (only via the RPCs below; direct DML is revoked and a guard
-- trigger blocks writes outside the RPC flag):
--   unverified|rejected|expired|revoked -> pending_review (submit)
--   pending_review -> verified | rejected (reviewer, never self,
--                     reason required for reject; referenced document must
--                     be released from quarantine, WP-5)
--   pending_review -> unverified (withdraw)
--   verified -> revoked (reviewer, never self, reason required)
--   verified -> expired (service-role expiry sweep at expires_at)
-- Every transition appends to identity_events (append-only) and audit_events.
-- Duplicate matching: a partial unique index allows at most one VERIFIED
-- record per fingerprint; verifying a second subject with the same
-- fingerprint flags duplicate_flag and does not verify. The duplicate-check
-- RPC returns existence/state only -- never subject, organization or record
-- identifiers. identifier_fingerprint and duplicate_flag are withheld from
-- authenticated column SELECT; reviewers see duplicate_flag only through
-- the reviewer-only queue RPC.

create table public.identity_records (
  id uuid primary key default gen_random_uuid(),
  subject_type text not null check (subject_type in ('worker','beneficiary')),
  subject_id uuid not null,
  organization_id uuid references public.organizations(id),
  state text not null default 'unverified' check (state in (
    'unverified','pending_review','verified','rejected','expired','revoked')),
  verification_method text check (verification_method is null or verification_method in (
    'document_review','in_person','manual_attestation','third_party_provider')),
  document_id uuid references public.volunteer_documents(id),
  -- Salted hash only (see header). Never a raw national ID.
  identifier_fingerprint text
    check (identifier_fingerprint is null
           or identifier_fingerprint ~ '^[0-9a-f]{64}$'),
  duplicate_flag boolean not null default false,
  verified_by uuid references public.accounts(id),
  verified_at timestamptz,
  expires_at timestamptz,
  decided_by uuid references public.accounts(id),
  decided_at timestamptz,
  decision_reason text
    check (decision_reason is null
           or length(trim(decision_reason)) between 5 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1 check (version > 0),
  unique (subject_type, subject_id),
  check (subject_type = 'worker' or document_id is null),
  check (state <> 'verified' or (verified_by is not null and verified_at is not null)),
  check (expires_at is null or verified_at is null or expires_at > verified_at)
);
-- At most one verified identity per fingerprint: the duplicate backstop.
create unique index identity_records_verified_fingerprint
  on public.identity_records(identifier_fingerprint)
  where state = 'verified' and identifier_fingerprint is not null;
create index identity_records_queue
  on public.identity_records(state, created_at)
  where state in ('pending_review','verified');
create index identity_records_expiry
  on public.identity_records(expires_at)
  where state = 'verified' and expires_at is not null;

create table public.identity_events (
  id bigint generated always as identity primary key,
  identity_record_id uuid not null references public.identity_records(id),
  subject_type text not null check (subject_type in ('worker','beneficiary')),
  subject_id uuid not null,
  actor_id uuid references public.accounts(id),
  event_type text not null check (event_type in (
    'submitted','verified','rejected','revoked','expired','withdrawn',
    'duplicate_flagged')),
  from_state text,
  to_state text not null,
  verification_method text,
  reason text check (reason is null or length(reason) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index identity_events_record
  on public.identity_events(identity_record_id, created_at desc);

alter table public.identity_records enable row level security;
alter table public.identity_events enable row level security;
-- Read: the worker themself, or a reviewer/platform admin. Beneficiary rows
-- are reviewer-only (beneficiaries have no login); no NGO-admin read.
create policy identity_records_read on public.identity_records
  for select to authenticated
  using (app_private.is_active() and (
    (subject_type = 'worker' and subject_id = auth.uid())
    or app_private.can_manage_volunteers()));
create policy identity_events_read on public.identity_events
  for select to authenticated
  using (app_private.is_active() and (
    (subject_type = 'worker' and subject_id = auth.uid())
    or app_private.can_manage_volunteers()));
-- No direct insert/update/delete for authenticated: RPCs only. Column-level
-- SELECT withholds identifier_fingerprint and duplicate_flag (see header).
revoke all on public.identity_records, public.identity_events
  from public, anon, authenticated;
grant select (id, subject_type, subject_id, organization_id, state,
  verification_method, document_id, verified_by, verified_at, expires_at,
  decided_by, decided_at, decision_reason, created_at, updated_at, version)
  on public.identity_records to authenticated;
grant select on public.identity_events to authenticated;
grant all on public.identity_records, public.identity_events to service_role;
grant all on sequence public.identity_events_id_seq to service_role;

-- Guard: identity_records changes only inside the lifecycle RPCs (which set
-- the transaction-local flag). Blocks direct DML even for service_role
-- sessions that did not go through an RPC.
create function app_private.guard_identity_record_write() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if coalesce(current_setting('app.identity_lifecycle_rpc', true), '') <> 'on' then
    raise exception 'identity_records may only change via the identity lifecycle RPCs';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger identity_records_rpc_only
  before insert or update or delete on public.identity_records
  for each row execute function app_private.guard_identity_record_write();
revoke all on function app_private.guard_identity_record_write()
  from public, anon, authenticated;

create function app_private.block_identity_event_mutation() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  raise exception 'identity_events is append-only';
end;
$$;
create trigger identity_events_append_only
  before update or delete on public.identity_events
  for each row execute function app_private.block_identity_event_mutation();
revoke all on function app_private.block_identity_event_mutation()
  from public, anon, authenticated;

-- Referenced identity document must exist, belong to the worker, be an
-- identity document, and be RELEASED from quarantine (WP-5): quarantined,
-- scan-failed or hash-mismatched documents can never verify an identity.
create function app_private.assert_released_identity_document(
  p_subject uuid, p_document uuid
) returns void language plpgsql stable security definer set search_path='' as $$
declare d public.volunteer_documents;
begin
  select * into d from public.volunteer_documents where id = p_document;
  if not found or d.user_id <> p_subject or d.kind <> 'identity' then
    raise exception 'Identity document not found for this worker';
  end if;
  if d.state <> 'ready'
     or d.scan_status not in ('pass','manual_release','legacy_unscanned')
     or d.hash_mismatch then
    raise exception 'Identity document is quarantined/unreleased and cannot verify identity';
  end if;
end;
$$;
revoke all on function app_private.assert_released_identity_document(uuid, uuid)
  from public, anon, authenticated;

create function app_private.log_identity_event(
  p_record public.identity_records, p_actor uuid, p_event text,
  p_from text, p_reason text default null
) returns void language plpgsql security definer set search_path='' as $$
begin
  insert into public.identity_events(
    identity_record_id, subject_type, subject_id, actor_id, event_type,
    from_state, to_state, verification_method, reason)
  values (p_record.id, p_record.subject_type, p_record.subject_id, p_actor,
          p_event, p_from, p_record.state, p_record.verification_method,
          p_reason);
  insert into public.audit_events(actor_id, subject_id, organization_id, action, detail)
  values (p_actor,
          case when p_record.subject_type = 'worker' then p_record.subject_id end,
          p_record.organization_id,
          'identity_' || p_event,
          jsonb_build_object('identity_record_id', p_record.id,
                             'subject_type', p_record.subject_type,
                             'from_state', p_from, 'to_state', p_record.state,
                             'duplicate_flag', p_record.duplicate_flag));
end;
$$;
revoke all on function app_private.log_identity_event(
  public.identity_records, uuid, text, text, text)
  from public, anon, authenticated;

-- Submit (or resubmit) for review. Worker: self or reviewer. Beneficiary:
-- reviewer only. p_fingerprint is a backend/test-path salted hash only; the
-- UI never sends it while real-ID intake is OFF.
create function public.submit_identity_for_review(
  p_subject_type text, p_subject_id uuid,
  p_document_id uuid default null,
  p_method text default 'document_review',
  p_fingerprint text default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  r public.identity_records; v_org uuid; v_from text; v_dup boolean;
begin
  if not app_private.is_active() then raise exception 'Active account required'; end if;
  if p_subject_type not in ('worker','beneficiary') then
    raise exception 'Invalid identity subject type';
  end if;
  if p_method not in ('document_review','in_person','manual_attestation','third_party_provider') then
    raise exception 'Invalid verification method';
  end if;
  if p_fingerprint is not null and p_fingerprint !~ '^[0-9a-f]{64}$' then
    raise exception 'Identifier fingerprint must be a 64-hex salted hash';
  end if;
  if p_subject_type = 'worker' then
    if p_subject_id <> auth.uid() and not app_private.can_manage_volunteers() then
      raise exception 'Identity submission permission required';
    end if;
    if not exists (select 1 from public.accounts where id = p_subject_id) then
      raise exception 'Worker account not found';
    end if;
    if p_method = 'document_review' and p_document_id is null then
      raise exception 'Document review requires a released identity document';
    end if;
    if p_document_id is not null then
      perform app_private.assert_released_identity_document(p_subject_id, p_document_id);
    end if;
  else
    if not app_private.can_manage_volunteers() then
      raise exception 'Identity reviewer permission required';
    end if;
    if p_document_id is not null or p_method = 'document_review' then
      raise exception 'Beneficiary identity has no document store; use in-person/manual/third-party verification';
    end if;
    select p.organization_id into v_org
      from public.registry_persons rp
      join public.survey_projects p on p.id = rp.project_id
     where rp.id = p_subject_id;
    if not found then raise exception 'Beneficiary person not found'; end if;
  end if;

  perform set_config('app.identity_lifecycle_rpc', 'on', true);
  select * into r from public.identity_records
   where subject_type = p_subject_type and subject_id = p_subject_id
   for update;
  if found and r.state = 'verified' then
    raise exception 'Identity is already verified';
  end if;
  v_dup := p_fingerprint is not null and exists (
    select 1 from public.identity_records o
     where o.identifier_fingerprint = p_fingerprint
       and not (o.subject_type = p_subject_type and o.subject_id = p_subject_id)
       and o.state in ('pending_review','verified'));
  if not found then
    insert into public.identity_records(
      subject_type, subject_id, organization_id, state, verification_method,
      document_id, identifier_fingerprint, duplicate_flag)
    values (p_subject_type, p_subject_id, v_org, 'pending_review', p_method,
            p_document_id, p_fingerprint, v_dup)
    returning * into r;
    v_from := 'unverified';
  else
    v_from := r.state;
    update public.identity_records set
      state = 'pending_review', verification_method = p_method,
      document_id = p_document_id, organization_id = coalesce(v_org, organization_id),
      identifier_fingerprint = coalesce(p_fingerprint, identifier_fingerprint),
      duplicate_flag = v_dup,
      verified_by = null, verified_at = null, expires_at = null,
      decided_by = null, decided_at = null, decision_reason = null,
      updated_at = now(), version = version + 1
     where id = r.id returning * into r;
  end if;
  perform app_private.log_identity_event(r, auth.uid(), 'submitted', v_from);
  -- Duplicate existence is reviewer information; a self-submitting worker
  -- only learns their own state.
  return jsonb_build_object('id', r.id, 'state', r.state,
    'duplicate_flag', case when app_private.can_manage_volunteers()
                           then r.duplicate_flag else false end);
end;
$$;

-- Reviewer decision: verify or reject a pending submission. Never self.
-- Verifying a fingerprint already verified for another subject flags the
-- duplicate and leaves this record pending (returned, not raised, so the
-- flag persists); no other subject's data is returned.
create function public.review_identity(
  p_record_id uuid, p_decision text,
  p_reason text default null, p_method text default null,
  p_expires_at timestamptz default null, p_fingerprint text default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.identity_records; v_fp text; v_method text;
begin
  if not app_private.can_manage_volunteers() then
    raise exception 'Identity reviewer permission required';
  end if;
  if p_decision not in ('verified','rejected') then
    raise exception 'Invalid identity decision';
  end if;
  if p_fingerprint is not null and p_fingerprint !~ '^[0-9a-f]{64}$' then
    raise exception 'Identifier fingerprint must be a 64-hex salted hash';
  end if;
  select * into r from public.identity_records where id = p_record_id for update;
  if not found or r.state <> 'pending_review' then
    raise exception 'Pending identity submission not found';
  end if;
  if r.subject_type = 'worker' and r.subject_id = auth.uid() then
    raise exception 'Cannot verify your own identity';
  end if;
  perform set_config('app.identity_lifecycle_rpc', 'on', true);
  if p_decision = 'rejected' then
    if p_reason is null or length(trim(p_reason)) not between 5 and 1000 then
      raise exception 'A rejection reason of at least 5 characters is required';
    end if;
    update public.identity_records set
      state = 'rejected', decided_by = auth.uid(), decided_at = now(),
      decision_reason = trim(p_reason), updated_at = now(), version = version + 1
     where id = r.id returning * into r;
    perform app_private.log_identity_event(r, auth.uid(), 'rejected', 'pending_review', trim(p_reason));
    return jsonb_build_object('id', r.id, 'state', r.state, 'duplicate_flag', r.duplicate_flag);
  end if;
  v_method := coalesce(p_method, r.verification_method);
  if v_method not in ('document_review','in_person','manual_attestation','third_party_provider') then
    raise exception 'Invalid verification method';
  end if;
  if r.subject_type = 'worker' then
    if v_method = 'document_review' and r.document_id is null then
      raise exception 'Document review requires a released identity document';
    end if;
    if r.document_id is not null then
      perform app_private.assert_released_identity_document(r.subject_id, r.document_id);
    end if;
  end if;
  if p_expires_at is not null and p_expires_at <= now() then
    raise exception 'Identity expiry must be in the future';
  end if;
  v_fp := coalesce(p_fingerprint, r.identifier_fingerprint);
  if v_fp is not null and exists (
       select 1 from public.identity_records o
        where o.identifier_fingerprint = v_fp and o.id <> r.id
          and o.state = 'verified') then
    update public.identity_records set
      identifier_fingerprint = v_fp, duplicate_flag = true,
      updated_at = now(), version = version + 1
     where id = r.id returning * into r;
    perform app_private.log_identity_event(r, auth.uid(), 'duplicate_flagged', 'pending_review');
    return jsonb_build_object('id', r.id, 'state', r.state,
                              'verified', false, 'duplicate_flag', true);
  end if;
  update public.identity_records set
    state = 'verified', verification_method = v_method,
    identifier_fingerprint = v_fp,
    duplicate_flag = v_fp is not null and exists (
      select 1 from public.identity_records o
       where o.identifier_fingerprint = v_fp and o.id <> r.id
         and o.state = 'pending_review'),
    verified_by = auth.uid(), verified_at = now(),
    expires_at = coalesce(p_expires_at, now() + interval '2 years'),
    decided_by = auth.uid(), decided_at = now(),
    decision_reason = nullif(trim(coalesce(p_reason, '')), ''),
    updated_at = now(), version = version + 1
   where id = r.id returning * into r;
  perform app_private.log_identity_event(r, auth.uid(), 'verified', 'pending_review',
                                         nullif(trim(coalesce(p_reason, '')), ''));
  return jsonb_build_object('id', r.id, 'state', r.state, 'verified', true,
                            'duplicate_flag', r.duplicate_flag,
                            'expires_at', r.expires_at);
end;
$$;

create function public.revoke_identity(p_record_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.identity_records;
begin
  if not app_private.can_manage_volunteers() then
    raise exception 'Identity reviewer permission required';
  end if;
  if p_reason is null or length(trim(p_reason)) not between 5 and 1000 then
    raise exception 'A revocation reason of at least 5 characters is required';
  end if;
  select * into r from public.identity_records where id = p_record_id for update;
  if not found or r.state <> 'verified' then
    raise exception 'Verified identity not found';
  end if;
  if r.subject_type = 'worker' and r.subject_id = auth.uid() then
    raise exception 'Cannot revoke your own identity';
  end if;
  perform set_config('app.identity_lifecycle_rpc', 'on', true);
  update public.identity_records set
    state = 'revoked', decided_by = auth.uid(), decided_at = now(),
    decision_reason = trim(p_reason), updated_at = now(), version = version + 1
   where id = r.id returning * into r;
  perform app_private.log_identity_event(r, auth.uid(), 'revoked', 'verified', trim(p_reason));
  return jsonb_build_object('id', r.id, 'state', r.state);
end;
$$;

create function public.withdraw_identity_submission(p_record_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.identity_records;
begin
  if not app_private.is_active() then raise exception 'Active account required'; end if;
  select * into r from public.identity_records where id = p_record_id for update;
  if not found or r.state <> 'pending_review' then
    raise exception 'Pending identity submission not found';
  end if;
  if not ((r.subject_type = 'worker' and r.subject_id = auth.uid())
          or app_private.can_manage_volunteers()) then
    raise exception 'Identity submission permission required';
  end if;
  perform set_config('app.identity_lifecycle_rpc', 'on', true);
  update public.identity_records set
    state = 'unverified', updated_at = now(), version = version + 1
   where id = r.id returning * into r;
  perform app_private.log_identity_event(r, auth.uid(), 'withdrawn', 'pending_review');
  return jsonb_build_object('id', r.id, 'state', r.state);
end;
$$;

-- Duplicate probe for reviewers/backend: existence and match state ONLY.
-- Never returns subject, organization or record identifiers, so it cannot
-- leak another organization's identity data.
create function public.check_identity_duplicate(
  p_fingerprint text, p_exclude_record_id uuid default null
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_state text;
begin
  if not app_private.can_manage_volunteers() then
    raise exception 'Identity reviewer permission required';
  end if;
  if p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$' then
    raise exception 'Identifier fingerprint must be a 64-hex salted hash';
  end if;
  select state into v_state from public.identity_records
   where identifier_fingerprint = p_fingerprint
     and (p_exclude_record_id is null or id <> p_exclude_record_id)
     and state in ('verified','pending_review')
   order by (state = 'verified') desc, created_at
   limit 1;
  return jsonb_build_object(
    'duplicate_exists', v_state is not null,
    'verified_match', coalesce(v_state = 'verified', false),
    'match_state', v_state);
end;
$$;

-- Reviewer queue (pending + verified, for revoke): includes duplicate_flag,
-- never the fingerprint.
create function public.identity_review_queue()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not app_private.can_manage_volunteers() then
    raise exception 'Identity reviewer permission required';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', id, 'subject_type', subject_type, 'subject_id', subject_id,
      'organization_id', organization_id, 'state', state,
      'verification_method', verification_method, 'document_id', document_id,
      'duplicate_flag', duplicate_flag, 'verified_by', verified_by,
      'verified_at', verified_at, 'expires_at', expires_at,
      'created_at', created_at, 'updated_at', updated_at)
      order by (state = 'pending_review') desc, created_at)
    from public.identity_records
    where state in ('pending_review','verified')), '[]'::jsonb);
end;
$$;

-- Expiry sweep: service-role/cron only. Verified records past expires_at
-- become expired (audited, actor null = system); resubmission is allowed.
create function public.expire_identity_records(
  p_now timestamptz default now()
) returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.identity_records; v_count integer := 0;
begin
  perform set_config('app.identity_lifecycle_rpc', 'on', true);
  for r in
    select * from public.identity_records
     where state = 'verified' and expires_at is not null and expires_at <= p_now
     for update
  loop
    update public.identity_records set
      state = 'expired', updated_at = now(), version = version + 1
     where id = r.id returning * into r;
    perform app_private.log_identity_event(r, null, 'expired', 'verified');
    v_count := v_count + 1;
  end loop;
  return jsonb_build_object('expired', v_count);
end;
$$;

revoke all on function
  public.submit_identity_for_review(text, uuid, uuid, text, text),
  public.review_identity(uuid, text, text, text, timestamptz, text),
  public.revoke_identity(uuid, text),
  public.withdraw_identity_submission(uuid),
  public.check_identity_duplicate(text, uuid),
  public.identity_review_queue(),
  public.expire_identity_records(timestamptz)
  from public, anon, authenticated;
grant execute on function
  public.submit_identity_for_review(text, uuid, uuid, text, text),
  public.review_identity(uuid, text, text, text, timestamptz, text),
  public.revoke_identity(uuid, text),
  public.withdraw_identity_submission(uuid),
  public.check_identity_duplicate(text, uuid),
  public.identity_review_queue()
  to authenticated;
grant execute on function public.expire_identity_records(timestamptz)
  to service_role;
