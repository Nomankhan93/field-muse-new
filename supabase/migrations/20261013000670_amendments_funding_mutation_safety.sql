-- Phase D: immutable forward amendments and serialized funding mutations.
-- No historical migration or earned payable snapshot is rewritten.
alter table public.work_contract_amendments
 add column max_payable_units integer check(max_payable_units>0),
 add column expires_at timestamptz,
 add column financial_snapshot jsonb check(financial_snapshot is null or jsonb_typeof(financial_snapshot)='object');
alter table public.work_contract_amendments drop constraint work_contract_amendments_assignment_id_effective_on_key;
create unique index amendment_effective_terms_once on public.work_contract_amendments(assignment_id,effective_on) where status in ('offered','accepted');
drop trigger enforce_work_amendment_funding_hold_shadow_phase on public.work_amendment_funding_holds;

create or replace function app_private.begin_financial_mutation_request(
  p_request uuid,p_operation text,p_project uuid,p_organization uuid,p_currency text,p_payload jsonb
) returns jsonb
language plpgsql
security definer
set search_path=''
as $$
declare
  operation_name text:=lower(trim(coalesce(p_operation,'')));
  currency_code text:=app_private.financial_currency(p_currency);
  payload jsonb:=coalesce(p_payload,'{}'::jsonb);
  payload_digest text;
  prior public.financial_mutation_requests;
  inserted_count integer:=0;
begin
  if p_request is null then raise exception 'Financial mutation request key required';end if;
  if operation_name !~ '^[a-z][a-z0-9_]{1,79}$' then raise exception 'Valid financial operation type required';end if;
  if jsonb_typeof(payload)<>'object' then raise exception 'Financial mutation payload must be an object';end if;
  if not exists(select 1 from public.survey_projects p where p.id=p_project and p.organization_id=p_organization) then raise exception 'Project/organization financial scope mismatch';end if;
  payload_digest:=app_private.financial_payload_hash(payload);
  perform app_private.lock_project_financial_scope(p_project,currency_code);

  insert into public.financial_mutation_requests(request_id,project_id,organization_id,currency,operation_type,canonical_payload,payload_hash,created_by)
  values(p_request,p_project,p_organization,currency_code,operation_name,payload,payload_digest,auth.uid())
  on conflict(request_id) do nothing;
  get diagnostics inserted_count=row_count;

  select * into prior from public.financial_mutation_requests where request_id=p_request for update;
  if prior.created_by is distinct from auth.uid()
     or prior.operation_type<>operation_name
     or prior.project_id<>p_project
     or prior.organization_id<>p_organization
     or prior.currency<>currency_code
     or prior.payload_hash<>payload_digest
     or prior.canonical_payload<>payload
  then
    raise exception 'IDEMPOTENCY_PAYLOAD_MISMATCH: request identity already belongs to different financial intent';
  end if;

  if prior.status='committed' then
    return jsonb_build_object('replay',true,'request_id',prior.request_id,'result_kind',prior.result_kind,'result_id',prior.result_id,'result',prior.result_payload);
  end if;
  if inserted_count=0 then raise exception 'Financial mutation request is incomplete; recovery required';end if;
  return jsonb_build_object('replay',false,'request_id',prior.request_id);
end;
$$;


create function app_private.funding_mutation_free(p_project uuid,p_currency text) returns numeric
language plpgsql stable security definer set search_path='' as $$
declare amount numeric;
begin
 if app_private.project_unprotected_legacy_paid_count(p_project)>0 or exists(
 select 1 from public.work_contract_amendments a join public.work_assignments w on w.id=a.assignment_id
 where w.survey_project_id=p_project and a.status in ('offered','accepted') and a.financial_snapshot is null)
 then raise exception 'FUNDING_REVIEW_REQUIRED: legacy contract or amendment exposure';end if;
 amount:=app_private.project_authoritative_free_reserve(p_project,p_currency);
 if amount<0 then raise exception 'FUNDING_REVIEW_REQUIRED: protected funding exceeds reserve';end if;
 return amount;
end;$$;

-- Maximum weighted units across effective-date intervals. Prefix caps prevent a later
-- extension from retroactively authorizing earlier work. Reductions retain the prior
-- cap as a conservative protection floor until evidence settlement in phase E.
create function app_private.amendment_liability(p_assignment uuid,p_rate numeric,p_cap integer,p_effective date)
returns numeric language plpgsql stable security definer set search_path='' as $$
declare w public.work_assignments; x record; rates numeric[]:='{}'; caps integer[]:='{}'; slots integer[]:='{}'; used integer[]:='{}'; n integer:=0;i integer;j integer;k integer;take integer;prefix integer;total numeric:=0;
begin
 select * into strict w from public.work_assignments where id=p_assignment;
 for x in with terms as (
 select w.start_date d,w.rate rate,w.max_payable_units cap
 union all select a.effective_on,a.rate,a.max_payable_units from public.work_contract_amendments a where a.assignment_id=w.id and a.status='accepted'
 union all select p_effective,p_rate,p_cap
 ), intervals as (select d,rate,cap,lead(d,1,w.end_date+1) over(order by d) finish,max(cap) over(order by d rows unbounded preceding) ceiling from terms)
 select * from intervals where finish>d order by d loop
 n:=n+1;rates[n]:=x.rate;caps[n]:=x.ceiling;
 slots[n]:=case when w.compensation_type='daily_rate' then greatest(0,x.finish-x.d) else x.ceiling end;
 used[n]:=0;
 end loop;
 for x in select z from generate_series(1,n) z order by rates[z] desc,z loop
 i:=x.z;take:=slots[i];
 for j in i..n loop
 prefix:=0;for k in 1..j loop prefix:=prefix+used[k];end loop;
 take:=least(take,caps[j]-prefix);
 end loop;
 used[i]:=greatest(take,0);total:=total+rates[i]*used[i];
 end loop;
 return round(total,4);
end;$$;

create function public.preview_work_amendment(p_assignment uuid,p_rate numeric,p_max_payable_units integer,p_effective date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare w public.work_assignments;r public.work_contract_reservations;liability numeric;extra numeric;free numeric;previous jsonb;
begin
 select * into w from public.work_assignments where id=p_assignment;
 if not found or not app_private.ngo_admin(w.organization_id) or w.user_id=auth.uid() then raise exception 'Independent NGO Admin required';end if;
 select * into r from public.work_contract_reservations where assignment_id=w.id and activation_state='authoritative' and status='active';
 if not found then raise exception 'FUNDING_REVIEW_REQUIRED: authoritative active contract required';end if;
 if not exists(select 1 from public.survey_projects where id=w.survey_project_id and status='active' and project_closure_state='open') then raise exception 'COLLECTION_CLOSED: forward amendments unavailable';end if;
 if w.status<>'active' or w.work_mode<>'paid' or p_rate is null or p_rate<=0 or p_rate::text in ('NaN','Infinity','-Infinity') or round(p_rate,2)<>p_rate
 or p_max_payable_units is null or p_max_payable_units<=0 or (w.compensation_type='fixed_assignment' and p_max_payable_units<>1)
 or (w.compensation_type='daily_rate' and p_max_payable_units>w.end_date-w.start_date+1)
 or p_effective is null or p_effective<=(now() at time zone 'UTC')::date or p_effective not between w.start_date and w.end_date
 then raise exception 'Valid positive rate, payable cap and future effective date required';end if;
 if exists(select 1 from public.work_contract_amendments where assignment_id=w.id and status='accepted' and effective_on>=p_effective)
 then raise exception 'AMENDMENT_ORDER_CONFLICT: effective date must follow accepted amendments';end if;
 free:=app_private.funding_mutation_free(w.survey_project_id,w.currency);
 liability:=app_private.amendment_liability(w.id,p_rate,p_max_payable_units,p_effective);
 extra:=greatest(liability-r.authorized_amount,0);
 previous:=app_private.payable_effective_terms(w,p_effective);
 return jsonb_build_object('previous_rate',previous->'rate','previous_cap',coalesce(previous->'max_payable_units',to_jsonb(w.max_payable_units)),
 'proposed_rate',p_rate,'proposed_cap',p_max_payable_units,'effective_on',p_effective,'currency',w.currency,
 'protected_authorization',r.authorized_amount,'maximum_liability',greatest(liability,r.authorized_amount),'additional_hold',extra,
 'shortfall',greatest(extra-free,0),'reservation_version',r.version,'reduction_policy','Existing protection retained until evidence settlement');
end;$$;

drop function public.offer_work_amendment(uuid,numeric,date,text);
create function public.offer_work_amendment(p_assignment uuid,p_rate numeric,p_effective date,p_note text,
 p_max_payable_units integer default null,p_expires_at timestamptz default null,p_request uuid default null,p_version integer default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare w public.work_assignments;r public.work_contract_reservations;req jsonb;quote jsonb;result uuid;hold uuid;extra numeric;deadline timestamptz;
begin
 select * into w from public.work_assignments where id=p_assignment;
 if not found or not app_private.ngo_admin(w.organization_id) or w.user_id=auth.uid() then raise exception 'Independent NGO Admin required';end if;
 req:=app_private.begin_financial_mutation_request(p_request,'offer_work_amendment',w.survey_project_id,w.organization_id,w.currency,
 jsonb_build_object('assignment',p_assignment,'rate',p_rate,'cap',p_max_payable_units,'effective',p_effective,'note',trim(p_note),'expires',p_expires_at,'version',p_version));
 if (req->>'replay')::boolean then return (req->>'result_id')::uuid;end if;
 perform 1 from public.survey_projects where id=w.survey_project_id for update;
 select * into w from public.work_assignments where id=w.id for update;
 select * into r from public.work_contract_reservations where assignment_id=w.id and activation_state='authoritative' for update;
 if p_version is null or p_version<>r.version then raise exception 'STALE_VERSION: refresh amendment preview';end if;
 if exists(select 1 from public.work_contract_amendments where assignment_id=w.id and status='offered') then raise exception 'AMENDMENT_PENDING: cancel or expire the existing offer first';end if;
 if p_note is null or length(trim(p_note)) not between 5 and 2000 then raise exception 'Amendment terms required';end if;
 deadline:=coalesce(p_expires_at,p_effective::timestamp at time zone 'UTC');
 if deadline<=now() or deadline>p_effective::timestamp at time zone 'UTC' then raise exception 'Amendment expiry must precede effective day';end if;
 perform id from public.finance_accounts where project_id=w.survey_project_id and currency=w.currency order by id for update;
 quote:=public.preview_work_amendment(w.id,p_rate,p_max_payable_units,p_effective);
 extra:=(quote->>'additional_hold')::numeric;
 if (quote->>'shortfall')::numeric>0 then raise exception 'INSUFFICIENT_FUNDING: amendment requires % additional funding',quote->>'shortfall';end if;
 insert into public.work_contract_amendments(assignment_id,rate,effective_on,terms_note,offered_by,max_payable_units,expires_at,financial_snapshot)
 values(w.id,p_rate,p_effective,trim(p_note),auth.uid(),p_max_payable_units,deadline,quote) returning id into result;
 if extra>0 then
 insert into public.work_amendment_funding_holds(project_id,organization_id,assignment_id,amendment_id,contract_reservation_id,source_key,currency,
 proposed_rate,proposed_max_payable_units,authorized_amount,remaining_amount,status,activation_state,terms_snapshot,created_by)
 values(w.survey_project_id,w.organization_id,w.id,result,r.id,'amendment:'||result,w.currency,p_rate,p_max_payable_units,extra,extra,'offered','authoritative',quote,auth.uid()) returning id into hold;
 end if;
 insert into public.financial_reservation_events(event_key,project_id,organization_id,currency,event_kind,amount,from_bucket,to_bucket,contract_reservation_id,amendment_hold_id,request_id,source_kind,source_id,actor_id,detail)
 values('amendment-held:'||result,w.survey_project_id,w.organization_id,w.currency,'amendment_held',extra,case when extra>0 then 'free_reserve' end,case when extra>0 then 'amendment_hold' end,r.id,hold,p_request,'work_contract_amendment',result,auth.uid(),quote);
 insert into public.audit_events(actor_id,subject_id,organization_id,action,detail) values(auth.uid(),w.user_id,w.organization_id,'contract_amendment_offered',jsonb_build_object('amendment',result,'terms',quote,'expires_at',deadline));
 insert into public.notifications(user_id,title,body) values(w.user_id,'Funded contract amendment offered','Review the rate, payable cap, effective date and expiry in Workforce payables. Existing earned terms are preserved.');
 perform app_private.complete_financial_mutation_request(p_request,'work_contract_amendment',result,quote);
 return result;
end;$$;

drop function public.respond_work_amendment(uuid,text);
create function public.respond_work_amendment(p_amendment uuid,p_status text,p_request uuid default null)
returns void language plpgsql security definer set search_path='' as $$
declare a public.work_contract_amendments;w public.work_assignments;r public.work_contract_reservations;h public.work_amendment_funding_holds;req jsonb;amount numeric:=0;disposition text:=p_status;
begin
 select * into a from public.work_contract_amendments where id=p_amendment;
 select * into w from public.work_assignments where id=a.assignment_id;
 if w.id is null or not app_private.can_read_payables(w.id) then raise exception 'Amendment access required';end if;
 if not ((auth.uid()=w.user_id and p_status in ('accepted','declined','expired')) or (app_private.ngo_admin(w.organization_id) and w.user_id<>auth.uid() and p_status in ('cancelled','expired'))) or p_status is null then raise exception 'Authorized amendment response required';end if;
 req:=app_private.begin_financial_mutation_request(p_request,'respond_work_amendment',w.survey_project_id,w.organization_id,w.currency,jsonb_build_object('amendment',a.id,'status',p_status));
 if (req->>'replay')::boolean then return;end if;
 perform 1 from public.survey_projects where id=w.survey_project_id for update;
 select * into w from public.work_assignments where id=w.id for update;
 select * into a from public.work_contract_amendments where id=a.id for update;
 select * into r from public.work_contract_reservations where assignment_id=w.id and activation_state='authoritative' for update;
 select * into h from public.work_amendment_funding_holds where amendment_id=a.id and activation_state='authoritative' for update;
 if a.status<>'offered' then raise exception 'AMENDMENT_CHANGED: refresh terms';end if;
 if p_status='expired' then
 if now()<coalesce(a.expires_at,a.effective_on::timestamp at time zone 'UTC') then raise exception 'Amendment has not expired';end if;disposition:='cancelled';
 end if;
 if p_status='accepted' then
 if a.financial_snapshot is null or r.id is null then raise exception 'FUNDING_REVIEW_REQUIRED: legacy amendment cannot be accepted';end if;
 if not exists(select 1 from public.survey_projects where id=w.survey_project_id and status='active' and project_closure_state='open') then raise exception 'COLLECTION_CLOSED: amendment acceptance unavailable';end if;
 if w.status<>'active' or r.status<>'active' or now()>=a.expires_at or a.effective_on<=(now() at time zone 'UTC')::date
 or not exists(select 1 from public.organizations where id=w.organization_id and status='active') then raise exception 'AMENDMENT_EXPIRED_OR_INACTIVE';end if;
 if r.version<>(a.financial_snapshot->>'reservation_version')::integer then raise exception 'STALE_VERSION: cancel and reissue amendment';end if;
 perform app_private.funding_mutation_free(w.survey_project_id,w.currency);
 end if;
 amount:=coalesce(h.remaining_amount,0);
 if a.financial_snapshot is not null and (a.financial_snapshot->>'additional_hold')::numeric<>amount then raise exception 'FUNDING_REVIEW_REQUIRED: amendment hold mismatch';end if;
 if h.id is not null then
 if h.status<>'offered' then raise exception 'Amendment hold no longer available';end if;
 update public.work_amendment_funding_holds set remaining_amount=0,incorporated_amount=case when p_status='accepted' then amount else 0 end,
 released_amount=case when p_status='accepted' then 0 else amount end,status=case when p_status='accepted' then 'incorporated' else 'released' end where id=h.id;
 end if;
 if p_status='accepted' then
 update public.work_contract_reservations set authorized_amount=authorized_amount+amount,remaining_amount=remaining_amount+amount where id=r.id;
 end if;
 update public.work_contract_amendments set status=disposition,responded_at=now() where id=a.id;
 insert into public.financial_reservation_events(event_key,project_id,organization_id,currency,event_kind,amount,from_bucket,to_bucket,contract_reservation_id,amendment_hold_id,request_id,source_kind,source_id,actor_id,detail)
 values('amendment-response:'||a.id,w.survey_project_id,w.organization_id,w.currency,case when p_status='accepted' then 'amendment_incorporated' else 'amendment_released' end,
 amount,case when amount>0 then 'amendment_hold' end,case when amount>0 then case when p_status='accepted' then 'contract_reservation' else 'free_reserve' end end,
 r.id,h.id,p_request,'work_contract_amendment',a.id,auth.uid(),jsonb_build_object('disposition',p_status));
 insert into public.audit_events(actor_id,subject_id,organization_id,action,detail) values(auth.uid(),w.user_id,w.organization_id,'contract_amendment_'||p_status,jsonb_build_object('amendment',a.id,'incremental_hold',amount));
 perform app_private.complete_financial_mutation_request(p_request,'work_contract_amendment',a.id,jsonb_build_object('status',p_status));
end;$$;

create or replace function app_private.payable_effective_terms(w public.work_assignments,d date) returns jsonb language sql stable security definer set search_path='' as $$
 select app_private.payable_snapshot(w)||jsonb_build_object('max_payable_units',w.max_payable_units)||coalesce((select jsonb_build_object('amendment_id',a.id,'rate',a.rate,'max_payable_units',coalesce(a.max_payable_units,w.max_payable_units),'terms_note',a.terms_note,'effective_on',a.effective_on,'amendment_accepted_at',a.responded_at) from public.work_contract_amendments a where a.assignment_id=w.id and a.status='accepted' and a.effective_on<=d order by a.effective_on desc limit 1),'{}'::jsonb);
$$;

create or replace function public.reserve_project_funding(
  p_project uuid,p_currency text,p_amount numeric,p_idempotency_key uuid,p_reason text
) returns uuid
language plpgsql
security definer
set search_path=''
as $$
declare
  request_state jsonb; prior_journal public.finance_journals; journal_result uuid;
  p public.survey_projects;currency_code text:=upper(trim(coalesce(p_currency,'')));amount numeric:=p_amount;
  reason text:=trim(coalesce(p_reason,''));available uuid;reserved uuid;committed uuid;spent uuid;available_balance numeric(30,4);journal_id uuid;
begin
  if currency_code !~ '^[A-Z]{3}$' then raise exception 'ISO-style three-letter currency required';end if;
  if not app_private.can_manage_project_funding(p_project) then raise exception 'NGO Admin or POEM finance permission required';end if;
  select * into p from public.survey_projects where id=p_project;
  if not found then raise exception 'Survey project not found';end if;
  if amount is null or amount::text in ('NaN','Infinity','-Infinity') or amount<=0 or amount>9999999999999999.9999 then raise exception 'Positive reservation amount required';end if;
  if round(amount,4)<>amount then raise exception 'Reservation amount supports at most four decimal places';end if;
  if p_idempotency_key is null then raise exception 'Finance idempotency key required';end if;
  if length(reason) not between 3 and 1000 then raise exception 'Reservation reason is required';end if;

  request_state:=app_private.begin_financial_mutation_request(p_idempotency_key,'reserve_project_funding',p.id,p.organization_id,currency_code,
    jsonb_build_object('amount',amount,'reason',reason));
  if (request_state->>'replay')::boolean then return (request_state->>'result_id')::uuid;end if;
  select * into p from public.survey_projects where id=p_project for update;
  -- Recover a pre-D committed request only if its complete journal intent matches.
  select * into prior_journal from public.finance_journals where idempotency_key=p_idempotency_key;
  if found then
    if prior_journal.created_by is distinct from auth.uid() or prior_journal.project_id is distinct from p.id
      or prior_journal.journal_type<>'project_funding_reserved' or prior_journal.currency<>currency_code
      or prior_journal.memo<>reason or (prior_journal.request_payload->'postings'->0->>'amount')::numeric<>amount
    then raise exception 'IDEMPOTENCY_PAYLOAD_MISMATCH: prior journal differs';end if;
    perform app_private.complete_financial_mutation_request(p_idempotency_key,'finance_journal',prior_journal.id,'{}');return prior_journal.id;
  end if;
  if p.project_closure_state='fully_closed' then raise exception 'PROJECT_FULLY_CLOSED: audited correction or reopening required';end if;
  if p.status<>'active' and p.project_closure_state='open' then raise exception 'Active project or closed-collection resolution required';end if;

  available:=app_private.ensure_standard_finance_account(p.organization_id,null,'ORG:'||p.organization_id::text||':AVAILABLE:'||currency_code,'Organization available funds · '||currency_code,'asset','organization_available',currency_code);
  reserved:=app_private.ensure_standard_finance_account(p.organization_id,p.id,'PROJECT:'||p.id::text||':RESERVED:'||currency_code,'Project reserved funds · '||currency_code,'asset','project_reserved',currency_code);
  committed:=app_private.ensure_standard_finance_account(p.organization_id,p.id,'PROJECT:'||p.id::text||':COMMITTED:'||currency_code,'Project committed funds · '||currency_code,'asset','project_committed',currency_code);
  spent:=app_private.ensure_standard_finance_account(p.organization_id,p.id,'PROJECT:'||p.id::text||':SPENT:'||currency_code,'Project recognized spend · '||currency_code,'expense','project_spent',currency_code);
  perform app_private.lock_finance_accounts_ordered(array[available,reserved,committed,spent]);
  available_balance:=coalesce(app_private.finance_account_balance_raw(available),0);
  if available_balance<amount then raise exception 'Insufficient organization available funds';end if;

  journal_id:=app_private.post_finance_journal_core(
    p.organization_id,p.id,'project_funding_reserved',currency_code,'project_funding_action',p_idempotency_key::text,p_idempotency_key,reason,
    jsonb_build_array(
      jsonb_build_object('account_id',reserved,'direction','debit','amount',amount,'memo','Increase project reserved funding'),
      jsonb_build_object('account_id',available,'direction','credit','amount',amount,'memo','Reduce organization available funding')
    )
  );
  if p.status='active' and p.project_closure_state='open' and p.work_mode='paid' and currency_code=p.compensation_currency then
    perform app_private.ensure_project_marketplace_opportunity(p.id,false);
  end if;
  perform app_private.complete_financial_mutation_request(p_idempotency_key,'finance_journal',journal_id,'{}');
  return journal_id;
end;
$$;


create or replace function public.release_project_funding(
  p_project uuid,p_currency text,p_amount numeric,p_idempotency_key uuid,p_reason text
) returns uuid
language plpgsql
security definer
set search_path=''
as $$
declare
  request_state jsonb; prior_journal public.finance_journals; journal_result uuid;
  p public.survey_projects;
  currency_code text:=upper(trim(coalesce(p_currency,'')));
  amount numeric:=p_amount;
  reason text:=trim(coalesce(p_reason,''));
  available uuid;
  reserved uuid;
  reserved_balance numeric(30,4);
begin
  if not app_private.can_manage_project_funding(p_project) then raise exception 'NGO Admin or POEM finance permission required';end if;
  select * into p from public.survey_projects where id=p_project;
  if not found then raise exception 'Survey project not found';end if;
  if currency_code !~ '^[A-Z]{3}$' then raise exception 'ISO-style three-letter currency required';end if;
  if amount is null or amount::text in ('NaN','Infinity','-Infinity') or amount<=0 or amount>9999999999999999.9999 then raise exception 'Positive release amount required';end if;
  if round(amount,4)<>amount then raise exception 'Release amount supports at most four decimal places';end if;
  if p_idempotency_key is null then raise exception 'Finance idempotency key required';end if;
  if length(reason) not between 3 and 1000 then raise exception 'Release reason is required';end if;

  request_state:=app_private.begin_financial_mutation_request(p_idempotency_key,'release_project_funding',p.id,p.organization_id,currency_code,
    jsonb_build_object('amount',amount,'reason',reason));
  if (request_state->>'replay')::boolean then return (request_state->>'result_id')::uuid;end if;
  select * into p from public.survey_projects where id=p_project for update;
  -- Recover a pre-D committed request only if its complete journal intent matches.
  select * into prior_journal from public.finance_journals where idempotency_key=p_idempotency_key;
  if found then
    if prior_journal.created_by is distinct from auth.uid() or prior_journal.project_id is distinct from p.id
      or prior_journal.journal_type<>'project_funding_released' or prior_journal.currency<>currency_code
      or prior_journal.memo<>reason or (prior_journal.request_payload->'postings'->0->>'amount')::numeric<>amount
    then raise exception 'IDEMPOTENCY_PAYLOAD_MISMATCH: prior journal differs';end if;
    perform app_private.complete_financial_mutation_request(p_idempotency_key,'finance_journal',prior_journal.id,'{}');return prior_journal.id;
  end if;
  if p.project_closure_state='fully_closed' then raise exception 'PROJECT_FULLY_CLOSED: audited correction or reopening required';end if;

  select id into available from public.finance_accounts
  where code=upper('ORG:'||p.organization_id::text||':AVAILABLE:'||currency_code);
  select id into reserved from public.finance_accounts
  where code=upper('PROJECT:'||p.id::text||':RESERVED:'||currency_code);
  if available is null or reserved is null then raise exception 'No project reservation exists for this currency';end if;

  perform id from public.finance_accounts where id in (available,reserved) order by id for update;
  reserved_balance:=coalesce(app_private.finance_account_balance_raw(reserved),0);
  if app_private.funding_mutation_free(p.id,currency_code)<amount then raise exception 'INSUFFICIENT_FREE_RESERVE: release would consume protected obligations';end if;

  journal_result:=app_private.post_finance_journal_core(
    p.organization_id,p.id,'project_funding_released',currency_code,'project_funding_action',p_idempotency_key::text,
    p_idempotency_key,reason,
    jsonb_build_array(
      jsonb_build_object('account_id',available,'direction','debit','amount',amount,'memo','Return funds to organization available balance'),
      jsonb_build_object('account_id',reserved,'direction','credit','amount',amount,'memo','Reduce project reserved funding')
    )
  );
  perform app_private.complete_financial_mutation_request(p_idempotency_key,'finance_journal',journal_result,'{}');
  return journal_result;
end;
$$;


alter function public.project_funding_assurance(uuid,text) rename to funding_assurance_before_d;
alter function public.funding_assurance_before_d(uuid,text) set schema app_private;
revoke all on function app_private.funding_assurance_before_d(uuid,text) from public,anon,authenticated;
create function public.project_funding_assurance(p_project uuid,p_currency text default 'PKR') returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;free numeric;blocker text;
begin
 result:=app_private.funding_assurance_before_d(p_project,p_currency);
 begin free:=app_private.funding_mutation_free(p_project,app_private.financial_currency(p_currency));
 exception when raise_exception then blocker:=sqlerrm;free:=null;end;
 if result->>'project_closure_state'='fully_closed' then blocker:='PROJECT_FULLY_CLOSED';free:=null;end if;
 return result||jsonb_build_object('coverage_available',free,'releasable_amount',free,'release_blocker',blocker,
 'paid_offer_gate',free is not null and (result->>'paid_offer_gate')::boolean);
end;$$;
revoke all on function app_private.funding_mutation_free(uuid,text),app_private.amendment_liability(uuid,numeric,integer,date),public.preview_work_amendment(uuid,numeric,integer,date),public.offer_work_amendment(uuid,numeric,date,text,integer,timestamptz,uuid,integer),public.respond_work_amendment(uuid,text,uuid),public.project_funding_assurance(uuid,text) from public,anon,authenticated;
grant execute on function public.preview_work_amendment(uuid,numeric,integer,date),public.offer_work_amendment(uuid,numeric,date,text,integer,timestamptz,uuid,integer),public.respond_work_amendment(uuid,text,uuid),public.project_funding_assurance(uuid,text) to authenticated;

create or replace function app_private.financial_reservation_snapshot(p_project uuid,p_currency text)
returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $$
declare
  currency_code text:=app_private.financial_currency(p_currency);reserved_id uuid;reserved_balance numeric(20,4):=0;
  envelope_remaining numeric(20,4):=0;contract_remaining numeric(20,4):=0;amendment_remaining numeric(20,4):=0;
  protected_total numeric(20,4):=0;legacy_count integer:=0;free_reserve numeric(20,4):=0;
begin
  if not exists(select 1 from public.survey_projects where id=p_project) then raise exception 'Survey project not found';end if;
  select id into reserved_id from public.finance_accounts where code=upper('PROJECT:'||p_project::text||':RESERVED:'||currency_code);
  if reserved_id is not null then reserved_balance:=coalesce(app_private.finance_account_balance_raw(reserved_id),0);end if;
  select coalesce(sum(remaining_amount),0) into envelope_remaining from public.project_recruitment_envelopes where project_id=p_project and currency=currency_code and activation_state='authoritative' and status in ('funded','active','exhausted');
  select coalesce(sum(remaining_amount),0) into contract_remaining from public.work_contract_reservations where project_id=p_project and currency=currency_code and activation_state='authoritative' and status in ('offered','active','terminal_protected');
  select coalesce(sum(remaining_amount),0) into amendment_remaining from public.work_amendment_funding_holds where project_id=p_project and currency=currency_code and activation_state='authoritative' and status='offered';
  legacy_count:=app_private.project_unprotected_legacy_paid_count(p_project);
  protected_total:=envelope_remaining+contract_remaining+amendment_remaining;free_reserve:=round(reserved_balance-protected_total,4);
  return jsonb_build_object(
    'project_id',p_project,'currency',currency_code,'foundation_authoritative',true,
    'publication_envelope_authoritative',true,'contract_reservation_authoritative',true,'amendment_hold_authoritative',true,
    'reserved_balance',reserved_balance,'recruitment_envelope_remaining',envelope_remaining,'contract_reservation_remaining',contract_remaining,
    'amendment_hold_remaining',amendment_remaining,'protected_total',protected_total,'legacy_unprotected_contracts',legacy_count,
    'legacy_backfill_required',legacy_count>0,'free_reserve_if_activated',case when legacy_count=0 and free_reserve>=0 then free_reserve else null end,
    'free_reserve_calculable',legacy_count=0 and free_reserve>=0
  );
end;
$$;

-- Legacy accepted/offered amendments have no proven incremental protection. They
-- block all new paid exposure, including the existing publication and offer paths.
create or replace function app_private.project_unprotected_legacy_paid_count(p_project uuid)
returns integer language sql stable security definer set search_path='' as $$
 select count(*)::integer from public.work_assignments w where w.survey_project_id=p_project and w.work_mode='paid'
 and (w.status in ('offered','active','completed','cancelled') and not exists(select 1 from public.work_contract_reservations r where r.assignment_id=w.id and r.activation_state='authoritative')
 or exists(select 1 from public.work_contract_amendments a where a.assignment_id=w.id and a.status in ('offered','accepted') and a.financial_snapshot is null));
$$;

alter function public.project_funding_status(uuid,text) rename to funding_status_before_d;
alter function public.funding_status_before_d(uuid,text) set schema app_private;
revoke all on function app_private.funding_status_before_d(uuid,text) from public,anon,authenticated;
create function public.project_funding_status(p_project uuid,p_currency text default 'PKR') returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;assurance jsonb;
begin
 result:=app_private.funding_status_before_d(p_project,p_currency);
 assurance:=public.project_funding_assurance(p_project,p_currency);
 return result||jsonb_build_object('releasable_amount',assurance->'releasable_amount','release_blocker',assurance->'release_blocker','project_closure_state',assurance->'project_closure_state');
end;$$;
revoke all on function public.project_funding_status(uuid,text) from public,anon,authenticated;
grant execute on function public.project_funding_status(uuid,text) to authenticated;
