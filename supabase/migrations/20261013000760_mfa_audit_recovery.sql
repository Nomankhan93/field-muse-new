-- MFA + capability step-up (2.45.0 WP-3, D-245-2): audit + recovery state.
--
-- Code-side enforcement lives in src/lib/mfaStepUp.ts (TOTP via Supabase
-- Auth, AAL2 required for manageFinance / manageAccounts /
-- manageMemberships / managePlatformOperations / manageWorkspaceFinance,
-- 14-day enrollment grace, graceful degradation while hosted MFA is off).
--
-- This migration adds only the durable server-side state that policy needs:
--   1. public.mfa_audit_events — append-only record of enrollment, step-up,
--      unenrollment, and recovery events. Users insert/read their own rows;
--      platform admins read all. No update/delete policy exists.
--   2. public.mfa_recovery_requests — admin-verified reset workflow state:
--      a user files one pending request; a platform admin approves/rejects;
--      completion (factor removal in hosted Auth) is recorded, not performed
--      here, because factor removal is a hosted Auth admin operation.
--   3. app_private.jwt_aal() — reads the `aal` claim so a follow-up can gate
--      finance-sensitive RPCs server-side.
--
-- Deliberately NOT done here: hard AAL2 guards inside existing finance RPCs.
-- Hosted Auth MFA is not enabled yet, so no AAL2 token can exist hosted-side;
-- a hard guard now would break AAL1 synthetic/current users during the
-- enrollment grace. The guard lands as a follow-up gated on hosted MFA
-- enablement + grace expiry (see docs/PHASE-2.45.0.md WP-3). Existing RPC
-- signatures, grants, and RLS are unchanged.

create table public.mfa_audit_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.accounts(id) on delete cascade,
  event_type text not null check (event_type in (
    'enrolled','step_up','step_up_failed','unenrolled',
    'recovery_requested','recovery_approved','recovery_rejected','recovery_completed',
    'grace_started','grace_expired_blocked'
  )),
  capability text check (capability is null or capability in (
    'manageFinance','manageAccounts','manageMemberships',
    'managePlatformOperations','manageWorkspaceFinance'
  )),
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index mfa_audit_events_user_time on public.mfa_audit_events(user_id, created_at desc);
alter table public.mfa_audit_events enable row level security;
create policy mfa_audit_insert_own on public.mfa_audit_events
  for insert to authenticated
  with check (user_id = auth.uid() and app_private.is_active());
create policy mfa_audit_select_own_or_admin on public.mfa_audit_events
  for select to authenticated
  using (user_id = auth.uid() or app_private.is_admin());
revoke all on public.mfa_audit_events from public, anon;
grant select, insert on public.mfa_audit_events to authenticated;

create table public.mfa_recovery_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.accounts(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','approved','rejected','completed')),
  reason text not null default '' check (length(reason) <= 500),
  reviewed_by uuid references public.accounts(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index mfa_recovery_one_pending_per_user
  on public.mfa_recovery_requests(user_id) where status = 'pending';
create index mfa_recovery_status_time on public.mfa_recovery_requests(status, created_at desc);
alter table public.mfa_recovery_requests enable row level security;
create policy mfa_recovery_insert_own on public.mfa_recovery_requests
  for insert to authenticated
  with check (user_id = auth.uid() and status = 'pending' and app_private.is_active());
create policy mfa_recovery_select_own_or_admin on public.mfa_recovery_requests
  for select to authenticated
  using (user_id = auth.uid() or app_private.is_admin());
create policy mfa_recovery_admin_review on public.mfa_recovery_requests
  for update to authenticated
  using (app_private.is_admin())
  with check (app_private.is_admin() and reviewed_by = auth.uid());
revoke all on public.mfa_recovery_requests from public, anon;
grant select, insert, update on public.mfa_recovery_requests to authenticated;

-- AAL claim of the caller's JWT ('aal1' / 'aal2'), null when absent (direct
-- database sessions, service role, pre-MFA tokens). For the gated follow-up
-- RPC guard; not yet referenced by any existing RPC.
create function app_private.jwt_aal() returns text
language sql stable security definer set search_path='' as $$
  select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal';
$$;
revoke all on function app_private.jwt_aal() from public, anon;
grant execute on function app_private.jwt_aal() to authenticated;
