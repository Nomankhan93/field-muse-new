
const hash = expression => "encode(sha256(convert_to((" + expression + ")::text, 'UTF8')), 'hex')";
const sortedHash = expression => hash("coalesce(jsonb_agg(item order by item), '[]'::jsonb)") + ' from (' + expression + ') census';
const namespaces = "('public','app_private','auth','storage','supabase_migrations')";

// Catalog projections use names and definitions rather than cluster-specific OIDs.
export const recoveryInventory = [
  ["schema_columns", "select to_jsonb(c) - 'table_catalog' - 'udt_catalog' - 'domain_catalog' - 'character_set_catalog' - 'collation_catalog' - 'scope_catalog' - 'ordinal_position' - 'dtd_identifier' || jsonb_build_object('logical_position',row_number() over (partition by table_schema,table_name order by ordinal_position)) item from information_schema.columns c where table_schema in " + namespaces],
  ["schema_constraints", "select jsonb_build_array(n.nspname,c.relname,k.conname,pg_get_constraintdef(k.oid),k.convalidated) item from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in " + namespaces],
  ["schema_policies", "select to_jsonb(p) item from pg_policies p where schemaname in " + namespaces],
  ["schema_indexes", "select to_jsonb(i) - 'tablespace' item from pg_indexes i where schemaname in " + namespaces],
  ["schema_rpcs", "select jsonb_build_array(n.nspname,p.proname,pg_get_function_identity_arguments(p.oid),pg_get_functiondef(p.oid),p.proacl::text) item from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.prokind in ('f','p','w') and n.nspname in " + namespaces],
  ["schema_table_security", "select jsonb_build_array(n.nspname,c.relname,c.relrowsecurity,c.relforcerowsecurity,pg_get_userbyid(c.relowner),(select jsonb_agg(jsonb_build_array(pg_get_userbyid(a.grantor),case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,a.privilege_type,a.is_grantable) order by pg_get_userbyid(a.grantor),case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,a.privilege_type,a.is_grantable) from aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a)) item from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind in ('r','p','v','m') and n.nspname in " + namespaces],
  ["auth_users", "select to_jsonb(u) item from auth.users u"],
  ["payable_units", "select to_jsonb(u) item from public.work_payable_units u"],
  ["payable_events", "select to_jsonb(e) item from public.work_payable_events e"],
  ["settlement_links", "select to_jsonb(l) item from public.finance_payable_event_links l"],
  ["finance_accounts", "select to_jsonb(a) item from public.finance_accounts a"],
  ["projects_state", "select to_jsonb(p) item from public.survey_projects p"],
].map(([key, sql]) => "'" + key + "', (select " + sortedHash(sql) + ')').join(', ');

export const optionalRecoveryRelations = [
  'work_contract_reservations','work_amendment_funding_holds','project_recruitment_envelopes',
  'work_payable_authorizations','work_contract_finance_state','work_payable_finance_exceptions',
  'financial_reservation_events','financial_legacy_exposures','project_closure_events',
];

export const optionalRecoveryInventory = optionalRecoveryRelations.map(name => {
  const sql = "select coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)), '[]'::jsonb)::text as records from public." + name + " r";
  return "'" + name + "', case when to_regclass('public." + name + "') is null then null else "
    + hash("query_to_xml($recovery_query$" + sql + "$recovery_query$, true, false, '')::text") + ' end';
}).join(', ') + ", 'private_reopen_receipts', case when to_regclass('app_private.project_closure_reopen_receipts') is null then null else " + hash("query_to_xml($recovery_query$select coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)), '[]'::jsonb)::text as records from app_private.project_closure_reopen_receipts r$recovery_query$, true, false, '')::text") + ' end';
