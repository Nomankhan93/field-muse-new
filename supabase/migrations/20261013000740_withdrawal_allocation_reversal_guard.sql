-- 2.44.0 WP-2 (FIN-01): block direct reversal of withdrawal-allocated
-- payment events in the protect trigger (covers every insert path,
-- including act_work_payable reverse_payment). Forward-only replacement
-- of app_private.protect_wallet_reserved_payable_event; pending-withdrawal
-- protection below is unchanged.
create or replace function app_private.protect_wallet_reserved_payable_event()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
  if new.kind not in ('adjustment','payment','payment_reversal') then return new;end if;

  -- 2.44.0 WP-2 (FIN-01): a payment event settled through a withdrawal
  -- allocation must never be reversed directly. Previously the guard below
  -- only covered pending withdrawals (requested/approved/processing), so
  -- reversing a succeeded allocation's payment restored the worker balance
  -- while the withdrawal stayed succeeded: double payout, stuck withdrawal.
  -- Legitimate withdrawal reversal carries the allocation's
  -- reversal_request_id and remains allowed.
  if new.kind='payment_reversal' and exists(
    select 1 from public.e_wallet_withdrawal_allocations a
    where a.payment_event_id=new.reverses
      and (a.reversal_request_id is null or a.reversal_request_id is distinct from new.request_id)
  ) then
    raise exception 'Withdrawal-allocated payment cannot be reversed directly; reverse the withdrawal instead';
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

  if new.kind='payment_reversal' and exists(
    select 1 from public.e_wallet_withdrawal_allocations a
    where a.unit_id=new.unit_id
      and a.reversal_request_id=new.request_id
      and a.assignment_id=new.assignment_id
      and a.payment_event_id=new.reverses
      and a.amount=new.amount
  ) then return new;end if;

  raise exception 'Payable unit is reserved by a pending e-wallet withdrawal';
end;
$$;
