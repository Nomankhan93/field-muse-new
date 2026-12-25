-- FieldLance 2.45.0 WP-7 (SEC-05) — abuse limit for the one anonymous RPC.
--
-- Surface map: verify_field_worker_certificate(text) is the only public
-- SECURITY DEFINER function executable by anon (asserted by
-- test-security-advisor24110); every other RPC requires authentication and
-- is deliberately untouched here — no friction is added to authenticated
-- finance or operations flows. Auth endpoints (sign-in/sign-up/reset) are
-- hosted Supabase Auth, rate-limited there, not in this database.
--
-- Control: per-caller miss-rate limit. Only "unavailable" outcomes count
-- (unknown, unshared, or malformed codes — the enumeration signal), so a
-- legitimate holder-shared verification never consumes quota and is never
-- throttled by its own successes. After 30 misses in a fixed 5-minute
-- window the endpoint returns the exact same indistinguishable
-- {valid:false,status:'unavailable'} shape until the window rolls; it
-- raises no error and reveals nothing about whether a code exists.
--
-- Caller identity: auth.uid() when signed in, otherwise the first
-- x-forwarded-for / cf-connecting-ip / x-real-ip value PostgREST exposes in
-- request.headers. Only a SHA-256 hash of scope+identity is stored — no raw
-- IP addresses. Forwarded headers are a best-effort bucket key, not proof
-- of identity; this is defence in depth behind hosted edge/Auth limits.
-- Buckets are pruned after a day so the table stays bounded.

create table app_private.public_rpc_miss_limits (
  scope text not null check (length(scope) between 1 and 80),
  bucket_hash text not null check (bucket_hash ~ '^[0-9a-f]{64}$'),
  window_start timestamptz not null,
  misses integer not null default 0 check (misses >= 0),
  primary key (scope, bucket_hash, window_start)
);
create index public_rpc_miss_limits_window
  on app_private.public_rpc_miss_limits (window_start);
alter table app_private.public_rpc_miss_limits enable row level security;
revoke all on app_private.public_rpc_miss_limits from public, anon, authenticated;

create function app_private.public_rpc_bucket(p_scope text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  headers jsonb;
  identity text;
begin
  if auth.uid() is not null then
    identity := 'user:' || auth.uid()::text;
  else
    begin
      headers := nullif(current_setting('request.headers', true), '')::jsonb;
    exception when others then
      headers := null;
    end;
    identity := 'ip:' || coalesce(
      nullif(trim(split_part(coalesce(headers ->> 'x-forwarded-for', ''), ',', 1)), ''),
      nullif(trim(coalesce(headers ->> 'cf-connecting-ip', '')), ''),
      nullif(trim(coalesce(headers ->> 'x-real-ip', '')), ''),
      'unknown');
  end if;
  return encode(sha256(convert_to(p_scope || ':' || identity, 'UTF8')), 'hex');
end;
$$;
revoke all on function app_private.public_rpc_bucket(text) from public, anon, authenticated;

create function app_private.public_rpc_window_start()
returns timestamptz language sql stable set search_path = '' as $$
  select to_timestamp(floor(extract(epoch from now()) / 300) * 300);
$$;
revoke all on function app_private.public_rpc_window_start() from public, anon, authenticated;

create function app_private.public_rpc_miss_limit_reached(p_scope text, p_limit integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  current_misses integer;
begin
  delete from app_private.public_rpc_miss_limits
   where window_start < now() - interval '1 day';
  select misses into current_misses
    from app_private.public_rpc_miss_limits
   where scope = p_scope
     and bucket_hash = app_private.public_rpc_bucket(p_scope)
     and window_start = app_private.public_rpc_window_start();
  return coalesce(current_misses, 0) >= p_limit;
end;
$$;
revoke all on function app_private.public_rpc_miss_limit_reached(text, integer)
  from public, anon, authenticated;

create function app_private.public_rpc_record_miss(p_scope text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into app_private.public_rpc_miss_limits (scope, bucket_hash, window_start, misses)
  values (p_scope, app_private.public_rpc_bucket(p_scope),
          app_private.public_rpc_window_start(), 1)
  on conflict (scope, bucket_hash, window_start)
  do update set misses = app_private.public_rpc_miss_limits.misses + 1;
end;
$$;
revoke all on function app_private.public_rpc_record_miss(text)
  from public, anon, authenticated;

-- Same signature, grants, and response shapes as before; now volatile
-- because a miss writes the bucket counter.
create or replace function public.verify_field_worker_certificate(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.field_worker_certificates;
begin
  if app_private.public_rpc_miss_limit_reached('verify_field_worker_certificate', 30) then
    return jsonb_build_object('valid', false, 'status', 'unavailable');
  end if;
  if p_code is null or length(p_code) <> 32 then
    perform app_private.public_rpc_record_miss('verify_field_worker_certificate');
    return jsonb_build_object('valid', false, 'status', 'unavailable');
  end if;
  select * into c from public.field_worker_certificates
   where verification_code = p_code and public_sharing;
  if not found or not exists (
    select 1 from public.accounts a
    join public.volunteer_profiles v on v.user_id = a.id
    where a.id = c.worker_id and a.status = 'active' and v.status <> 'suspended'
  ) then
    perform app_private.public_rpc_record_miss('verify_field_worker_certificate');
    return jsonb_build_object('valid', false, 'status', 'unavailable');
  end if;
  return jsonb_build_object(
    'valid', c.status = 'active' and (c.expires_at is null or c.expires_at > now()),
    'status', case when c.status = 'active' and c.expires_at <= now() then 'expired' else c.status end,
    'worker_name', c.worker_name, 'certificate_no', c.certificate_no,
    'title', c.title, 'issuer_label', c.issuer_label,
    'issued_at', c.issued_at, 'expires_at', c.expires_at);
end;
$$;
revoke all on function public.verify_field_worker_certificate(text) from public, anon, authenticated;
grant execute on function public.verify_field_worker_certificate(text) to anon, authenticated;

comment on function public.verify_field_worker_certificate(text) is
  'Intentional anonymous FieldLance certificate verification endpoint; public projection only, guarded by explicit certificate sharing and a per-caller miss-rate limit (30 unavailable results per 5 minutes, migration 00800).';
