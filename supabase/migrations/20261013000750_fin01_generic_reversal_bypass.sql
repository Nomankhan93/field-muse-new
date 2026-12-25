-- FIN-01 follow-up (generic-reversal bypass): 00740 treated knowledge of an
-- allocation's reversal_request_id as proof the caller was the dedicated
-- withdrawal-reversal path, and its pending-status early return skipped the
-- full allocation match for succeeded withdrawals. An independent NGO admin
-- who learned that UUID could reverse through act_work_payable, restoring
-- the balance while the withdrawal stayed succeeded (double payout), and
-- the dedicated reversal then crashed on work_payable_events_reverses_key.
--
-- This forward migration closes the bypass in layers; knowledge of the UUID
-- is no longer authority:
--  1. Trigger: any payment_reversal of a withdrawal-allocated payment must
--     match the allocation completely (unit, assignment, amount,
--     reversal_request_id) regardless of withdrawal status, AND the caller
--     must be the dedicated reversal operation: can_manage_finance() for
--     auth.uid() plus the transaction-local marker
--     app.withdrawal_reversal_id naming that withdrawal, which only
--     reverse_manual_e_wallet_withdrawal / the mock provider simulation set
--     (and clear) inside their own transaction. The generic RPC cannot set
--     it, so even a dual-role finance+NGO admin cannot use the generic path
--     for an allocated payment. The mock caller already satisfies
--     can_manage_finance(): is_admin() and can_manage_finance() are the same
--     predicate (active platform admin/super_admin).
--     Internal allowance, deliberately narrow and keyed on the database
--     caller, not on app identity: the caller role GUC is service_role, or
--     there is no SET ROLE at all and the session user is a direct database
--     login (not authenticator/anon/authenticated/service_role).
--     current_setting('role') survives the security-definer trigger
--     (verified in PGlite: session_user stays the login role, current_user
--     becomes the owner, role GUC keeps the caller's SET ROLE), so an
--     authenticated NGO admin -- role=authenticated via PostgREST, with no
--     way to SET ROLE service_role or none through the API -- cannot reach
--     it, and neither can anon (role=anon). Direct postgres/service_role
--     repair and seed paths keep working (including setting a user claim
--     so the finance bridge has a created_by); they already bypass RLS and
--     hold table grants, so app-identity checks there would be theatre.
--  2. Generic RPC: public.act_work_payable refuses reverse_payment of a
--     withdrawal-allocated payment explicitly, before delegating.
--  3. Dedicated (manual + mock) reversal heals an already-reversed-
--     externally allocation: it adopts the existing matching reversal
--     event, links reversal_event_id, and completes the withdrawal
--     transition without inserting a second reversal (no double balance
--     restore, no unit version bump for the adopted event, no unique-key
--     crash). A non-matching existing reversal raises a clean
--     reconciliation error instead.
-- Signatures and grants are preserved. Must land before/with the WP-6
-- hosted apply of 00730+00740; do not apply 00740 without 00750.

create or replace function app_private.protect_wallet_reserved_payable_event()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
declare
  alloc public.e_wallet_withdrawal_allocations;
begin
  if new.kind not in ('adjustment','payment','payment_reversal') then return new;end if;

  if new.kind='payment_reversal' then
    select * into alloc from public.e_wallet_withdrawal_allocations a
    where a.payment_event_id=new.reverses
    order by a.created_at,a.id limit 1;
    if found then
      if alloc.unit_id is distinct from new.unit_id
         or alloc.assignment_id is distinct from new.assignment_id
         or alloc.amount is distinct from new.amount
         or alloc.reversal_request_id is distinct from new.request_id
         or not (
           (app_private.can_manage_finance()
             and current_setting('app.withdrawal_reversal_id',true)=alloc.withdrawal_id::text)
           or current_setting('role',true)='service_role'
           or (coalesce(current_setting('role',true),'none')='none'
               and session_user not in ('authenticator','anon','authenticated','service_role'))
         ) then
        raise exception 'Withdrawal-allocated payment cannot be reversed directly; reverse the withdrawal instead';
      end if;
      return new;
    end if;
  end if;

  if not exists(
    select 1 from public.e_wallet_withdrawal_allocations a
    join public.e_wallet_withdrawals w on w.id=a.withdrawal_id
    where a.unit_id=new.unit_id and w.status in ('requested','approved','processing')
  ) then return new;end if;

  if new.kind='payment' and exists(
    select 1 from public.e_wallet_withdrawal_allocations a
    join public.e_wallet_withdrawals w on w.id=a.withdrawal_id
    where a.unit_id=new.unit_id
      and w.status in ('requested','approved','processing')
      and a.payment_request_id=new.request_id
      and a.assignment_id=new.assignment_id
      and a.amount=new.amount
  ) then return new;end if;

  raise exception 'Payable unit is reserved by a pending e-wallet withdrawal';
end;
$$;

-- Generic payable RPC: explicit refusal for allocated payments (defense in
-- depth with a clear error; trigger above remains the authority check for
-- every other insert path). Latest definition is the 00680 wrapper around
-- app_private.act_work_payable_before_e; signature/grants unchanged.
create or replace function public.act_work_payable(p_unit uuid,p_action text,p_amount numeric,p_note text,p_reference text,p_date date,p_reverses uuid,p_version integer,p_request uuid,p_receipt uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare w public.work_assignments;result uuid;issue text;
begin
 select a.* into w from public.work_assignments a join public.work_payable_units u on u.assignment_id=a.id where u.id=p_unit;
 if not found or not app_private.can_read_payables(w.id) then raise exception 'Payable access required';end if;
 if p_action='reverse_payment' and exists(
   select 1 from public.e_wallet_withdrawal_allocations a where a.payment_event_id=p_reverses
 ) then
   raise exception 'Withdrawal-allocated payment cannot be reversed directly; reverse the withdrawal instead';
 end if;
 perform app_private.lock_project_financial_scope(w.survey_project_id,w.currency);
 result:=app_private.act_work_payable_before_e(p_unit,p_action,p_amount,p_note,p_reference,p_date,p_reverses,p_version,p_request,p_receipt);
 select reason into issue from public.work_payable_finance_exceptions where event_id=result and resolved_at is null;
 if found then raise exception '%',issue;end if;
 return result;
end;$$;
revoke all on function public.act_work_payable(uuid,text,numeric,text,text,date,uuid,integer,uuid,uuid) from public,anon,authenticated;
grant execute on function public.act_work_payable(uuid,text,numeric,text,text,date,uuid,integer,uuid,uuid) to authenticated;

-- Dedicated manual reversal: marker + heal (body otherwise identical to
-- 00930).
create or replace function public.reverse_manual_e_wallet_withdrawal(
  p_withdrawal uuid,p_external_reference text,p_note text,p_request uuid
)
returns jsonb
language plpgsql
security definer
set search_path=''
as $$
declare
  w public.e_wallet_withdrawals;op public.e_wallet_manual_operations;a public.e_wallet_withdrawal_allocations;
  external_ref text:=trim(coalesce(p_external_reference,''));note text:=trim(coalesce(p_note,''));event_id uuid;existing public.work_payable_events;
begin
  if not app_private.can_manage_finance() then raise exception 'POEM finance administration required';end if;
  if p_request is null or length(external_ref) not between 5 and 160 or length(note) not between 3 and 1000 then raise exception 'External reversal reference, note and request ID required';end if;
  select * into op from public.e_wallet_manual_operations where request_id=p_request;
  if found then
    if op.withdrawal_id<>p_withdrawal or op.operation_kind<>'reversal' or lower(op.external_reference)<>lower(external_ref) then raise exception 'Operation request ID reused with different details';end if;
    select * into w from public.e_wallet_withdrawals where id=p_withdrawal;
    return jsonb_build_object('withdrawal_id',w.id,'status',w.status,'external_reference',external_ref,'idempotent',true);
  end if;
  select * into w from public.e_wallet_withdrawals where id=p_withdrawal for update;
  if not found or w.provider_mode<>'manual' then raise exception 'Manual withdrawal required';end if;
  if w.status<>'succeeded' then raise exception 'Only a succeeded manual withdrawal can be reversed';end if;
  if exists(select 1 from public.e_wallet_manual_operations where provider=w.provider and lower(external_reference)=lower(external_ref)) then raise exception 'External provider reference is already recorded';end if;
  perform set_config('app.withdrawal_reversal_id',w.id::text,true);
  for a in select * from public.e_wallet_withdrawal_allocations where withdrawal_id=w.id order by created_at,id for update loop
    if a.payment_event_id is null then raise exception 'Withdrawal allocation has no payment event to reverse';end if;
    if a.reversal_event_id is not null then continue;end if;
    -- FIN-01 heal: a reversal created outside this path (pre-00750 generic
    -- bypass or internal repair) already restored the balance exactly once.
    -- Adopt it instead of crashing on work_payable_events_reverses_key or
    -- restoring the balance a second time.
    select * into existing from public.work_payable_events where reverses=a.payment_event_id;
    if found then
      if existing.kind<>'payment_reversal' or existing.unit_id<>a.unit_id
         or existing.assignment_id<>a.assignment_id or existing.amount<>a.amount then
        raise exception 'Existing reversal for withdrawal allocation does not match the allocation; manual reconciliation required';
      end if;
      update public.e_wallet_withdrawal_allocations set reversal_event_id=existing.id where id=a.id;
      continue;
    end if;
    insert into public.work_payable_events(
      unit_id,assignment_id,kind,amount,note,reverses,actor_id,request_id,request_payload
    ) values(
      a.unit_id,a.assignment_id,'payment_reversal',a.amount,note,a.payment_event_id,auth.uid(),a.reversal_request_id,
      jsonb_build_object('source','e_wallet_withdrawal_reversal','withdrawal_id',w.id,'allocation_id',a.id,'provider',w.provider,'mode','manual','external_reference',external_ref)
    ) returning id into event_id;
    update public.e_wallet_withdrawal_allocations set reversal_event_id=event_id where id=a.id;
    update public.work_payable_units set version=version+1 where id=a.unit_id;
  end loop;
  perform set_config('app.withdrawal_reversal_id','',true);
  update public.e_wallet_withdrawals
  set status='reversed',reversed_at=now(),reversed_by=auth.uid(),version=version+1
  where id=w.id returning * into w;
  insert into public.e_wallet_manual_operations(withdrawal_id,provider,operation_kind,request_id,external_reference,note,actor_id,payload)
  values(w.id,w.provider,'reversal',p_request,external_ref,note,auth.uid(),jsonb_build_object('amount',w.amount,'currency',w.currency));
  insert into public.audit_events(actor_id,subject_id,action,detail)
  values(auth.uid(),w.user_id,'e_wallet_manual_reversal',jsonb_build_object('withdrawal',w.id,'provider',w.provider,'external_reference',external_ref));
  insert into public.notifications(user_id,title,body)
  values(w.user_id,'Withdrawal reversed','The recorded provider payout was reversed and the payable balance was restored.');
  return jsonb_build_object('withdrawal_id',w.id,'status',w.status,'external_reference',external_ref,'idempotent',false);
end;
$$;

-- Mock provider simulation: marker + heal (body otherwise identical to
-- 00920, at its current app_private location from 00540; the public
-- sandbox wrapper and its grants are unchanged).
create or replace function app_private.simulate_mock_e_wallet_provider(p_withdrawal uuid,p_outcome text,p_event_key uuid)
returns jsonb
language plpgsql
security definer
set search_path=''
as $$
declare
  w public.e_wallet_withdrawals;
  existing public.e_wallet_provider_events;
  outcome text:=lower(trim(coalesce(p_outcome,'')));
  a public.e_wallet_withdrawal_allocations;
  net numeric(30,2);
  paid numeric(30,2);
  event_id uuid;
  payload jsonb;
  existing_reversal public.work_payable_events;
begin
  if not app_private.is_admin() then raise exception 'POEM Admin mock-provider access required';end if;
  if p_event_key is null or outcome not in ('processing','succeeded','failed','reversed') then raise exception 'Valid mock provider outcome and event key required';end if;
  select * into w from public.e_wallet_withdrawals where id=p_withdrawal for update;
  if not found or w.provider_mode<>'mock' then raise exception 'Mock withdrawal required';end if;

  select * into existing from public.e_wallet_provider_events where provider=w.provider and event_key=p_event_key;
  if found then
    if existing.withdrawal_id<>w.id or existing.outcome<>outcome then raise exception 'Provider event key reused with different details';end if;
    return jsonb_build_object('withdrawal_id',w.id,'status',w.status,'provider_reference',w.provider_reference,'idempotent',true);
  end if;

  payload:=jsonb_build_object('mode','mock','withdrawal_id',w.id,'provider',w.provider,'amount',w.amount,'currency',w.currency,'outcome',outcome);

  if outcome='processing' then
    if w.status='processing' then null;
    elsif w.status='requested' then
      update public.e_wallet_withdrawals set status='processing',processing_at=now(),version=version+1 where id=w.id returning * into w;
    else raise exception 'Only a requested withdrawal can enter processing';end if;

  elsif outcome='failed' then
    if w.status='failed' then null;
    elsif w.status in ('requested','processing') then
      update public.e_wallet_withdrawals
      set status='failed',failure_code='MOCK_DECLINED',failure_message='Mock provider declined this sandbox withdrawal',failed_at=now(),version=version+1
      where id=w.id returning * into w;
      insert into public.notifications(user_id,title,body)
      values(w.user_id,'Withdrawal failed','The mock e-wallet provider declined this sandbox withdrawal. Reserved earnings are available again.');
    else raise exception 'Only a requested or processing withdrawal can fail';end if;

  elsif outcome='succeeded' then
    if w.status='succeeded' then null;
    elsif w.status in ('requested','processing') then
      for a in select * from public.e_wallet_withdrawal_allocations where withdrawal_id=w.id order by created_at,id for update loop
        if a.payment_event_id is not null then continue;end if;
        select
          coalesce(sum(e.amount) filter(where e.kind in ('accrual','adjustment')),0),
          coalesce(sum(case when e.kind='payment' then e.amount when e.kind='payment_reversal' then -e.amount else 0 end),0)
        into net,paid from public.work_payable_events e where e.unit_id=a.unit_id;
        if net-paid<a.amount then raise exception 'Allocated payable balance changed before provider settlement';end if;
        insert into public.work_payable_events(
          unit_id,assignment_id,kind,amount,note,reference,occurred_on,actor_id,request_id,request_payload
        ) values(
          a.unit_id,a.assignment_id,'payment',a.amount,'Mock e-wallet withdrawal settlement',w.provider_reference||':'||left(a.id::text,8),
          (now() at time zone 'UTC')::date,auth.uid(),a.payment_request_id,
          jsonb_build_object('source','e_wallet_withdrawal','withdrawal_id',w.id,'allocation_id',a.id,'provider',w.provider,'mode','mock')
        ) returning id into event_id;
        update public.e_wallet_withdrawal_allocations set payment_event_id=event_id where id=a.id;
        update public.work_payable_units set version=version+1 where id=a.unit_id;
      end loop;
      update public.e_wallet_withdrawals set status='succeeded',settled_at=now(),failure_code=null,failure_message=null,version=version+1 where id=w.id returning * into w;
      insert into public.notifications(user_id,title,body) values(w.user_id,'Withdrawal completed','Your mock e-wallet withdrawal completed. This sandbox event did not call a live provider API.');
    else raise exception 'Only a requested or processing withdrawal can succeed';end if;

  elsif outcome='reversed' then
    if w.status='reversed' then null;
    elsif w.status='succeeded' then
      perform set_config('app.withdrawal_reversal_id',w.id::text,true);
      for a in select * from public.e_wallet_withdrawal_allocations where withdrawal_id=w.id order by created_at,id for update loop
        if a.payment_event_id is null then raise exception 'Withdrawal allocation has no payment event to reverse';end if;
        if a.reversal_event_id is not null then continue;end if;
        select * into existing_reversal from public.work_payable_events where reverses=a.payment_event_id;
        if found then
          if existing_reversal.kind<>'payment_reversal' or existing_reversal.unit_id<>a.unit_id
             or existing_reversal.assignment_id<>a.assignment_id or existing_reversal.amount<>a.amount then
            raise exception 'Existing reversal for withdrawal allocation does not match the allocation; manual reconciliation required';
          end if;
          update public.e_wallet_withdrawal_allocations set reversal_event_id=existing_reversal.id where id=a.id;
          continue;
        end if;
        insert into public.work_payable_events(
          unit_id,assignment_id,kind,amount,note,reverses,actor_id,request_id,request_payload
        ) values(
          a.unit_id,a.assignment_id,'payment_reversal',a.amount,'Mock e-wallet provider reversal',a.payment_event_id,auth.uid(),a.reversal_request_id,
          jsonb_build_object('source','e_wallet_withdrawal_reversal','withdrawal_id',w.id,'allocation_id',a.id,'provider',w.provider,'mode','mock')
        ) returning id into event_id;
        update public.e_wallet_withdrawal_allocations set reversal_event_id=event_id where id=a.id;
        update public.work_payable_units set version=version+1 where id=a.unit_id;
      end loop;
      perform set_config('app.withdrawal_reversal_id','',true);
      update public.e_wallet_withdrawals set status='reversed',reversed_at=now(),version=version+1 where id=w.id returning * into w;
      insert into public.notifications(user_id,title,body) values(w.user_id,'Withdrawal reversed','Your mock e-wallet withdrawal was reversed and the payable balance was restored.');
    else raise exception 'Only a succeeded withdrawal can be reversed';end if;
  end if;

  insert into public.e_wallet_provider_events(withdrawal_id,provider,event_key,outcome,payload)
  values(w.id,w.provider,p_event_key,outcome,payload);
  insert into public.audit_events(actor_id,subject_id,action,detail)
  values(auth.uid(),w.user_id,'e_wallet_mock_provider_event',jsonb_build_object('withdrawal',w.id,'provider',w.provider,'outcome',outcome,'event_key',p_event_key));

  return jsonb_build_object('withdrawal_id',w.id,'status',w.status,'provider_reference',w.provider_reference,'idempotent',false);
end;
$$;

revoke all on function app_private.simulate_mock_e_wallet_provider(uuid,text,uuid) from public,anon,authenticated,service_role;
revoke all on function public.reverse_manual_e_wallet_withdrawal(uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.reverse_manual_e_wallet_withdrawal(uuid,text,text,uuid) to authenticated;
revoke all on function app_private.protect_wallet_reserved_payable_event() from public,anon,authenticated;
