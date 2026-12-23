import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { schemaDb } from './schema-test-db.mjs';

let passed = 0;
async function ok(name, fn) { await fn(); passed++; console.log(`PASS ${name}`); }
const db = await schemaDb();
const rows = async (q, p=[]) => (await db.query(q,p)).rows;

try {
  await ok('complete migration chain applies through the 2.43.1-B head', async () => {
    const found = await rows(`select tablename from pg_tables where schemaname='public' and tablename in (
      'financial_mutation_requests','project_recruitment_envelopes','work_contract_reservations',
      'work_amendment_funding_holds','financial_reservation_events','financial_legacy_exposures') order by tablename`);
    assert.equal(found.length, 6);
  });

  await ok('new financial reservation tables have RLS enabled', async () => {
    const found = await rows(`select relname,relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and relname in ('financial_mutation_requests','project_recruitment_envelopes','work_contract_reservations','work_amendment_funding_holds','financial_reservation_events','financial_legacy_exposures') order by relname`);
    assert.equal(found.length, 6);
    for (const row of found) assert.equal(row.relrowsecurity, true, row.relname);
  });

  await ok('authenticated role has no direct mutation privilege on reservation state', async () => {
    for (const table of ['project_recruitment_envelopes','work_contract_reservations','work_amendment_funding_holds','financial_reservation_events','financial_legacy_exposures']) {
      const p = (await rows(`select has_table_privilege('authenticated',$1,'INSERT') i,has_table_privilege('authenticated',$1,'UPDATE') u,has_table_privilege('authenticated',$1,'DELETE') d,has_table_privilege('authenticated',$1,'SELECT') s`,[`public.${table}`]))[0];
      assert.equal(p.i,false,`${table} insert`); assert.equal(p.u,false,`${table} update`); assert.equal(p.d,false,`${table} delete`); assert.equal(p.s,true,`${table} select`);
    }
    const req = (await rows(`select has_table_privilege('authenticated','public.financial_mutation_requests','SELECT') s,has_table_privilege('authenticated','public.financial_mutation_requests','INSERT') i`))[0];
    assert.equal(req.s,false); assert.equal(req.i,false);
  });

  await ok('private lock/idempotency/backfill helpers are not executable by authenticated clients', async () => {
    const checks = [
      "app_private.enforce_financial_reservation_shadow_phase()",
      "app_private.lock_project_financial_scope(uuid,text)",
      "app_private.begin_financial_mutation_request(uuid,text,uuid,uuid,text,jsonb)",
      "app_private.complete_financial_mutation_request(uuid,text,uuid,jsonb)",
      "app_private.backfill_financial_legacy_exposures(text,integer)"
    ];
    for (const signature of checks) {
      const result=(await rows(`select has_function_privilege('authenticated',$1,'EXECUTE') allowed`,[signature]))[0];
      assert.equal(result.allowed,false,signature);
    }
  });

  await ok('currency normalization and validation are server-side', async () => {
    const normalized=(await rows(`select app_private.financial_currency(' usd ') currency`))[0];
    assert.equal(normalized.currency,'USD');
    await assert.rejects(() => db.query(`select app_private.financial_currency('US')`), /CURRENCY_MISMATCH/);
  });

  await ok('shadow defaults are registered for every future reservation owner', async () => {
    const found=await rows(`select table_name,column_default from information_schema.columns where table_schema='public' and column_name='activation_state'
      and table_name in ('project_recruitment_envelopes','work_contract_reservations','work_amendment_funding_holds') order by table_name`);
    assert.equal(found.length,3);
    for(const row of found) assert.match(String(row.column_default),/shadow/);
  });

  await ok('initial B migration creates no authoritative reservation rows', async () => {
    for (const table of ['project_recruitment_envelopes','work_contract_reservations','work_amendment_funding_holds']) {
      const result=(await rows(`select count(*)::int n from public.${table} where activation_state<>'shadow'`))[0];
      assert.equal(result.n,0,table);
    }
  });

  await ok('reservation activation guards match the current coordinated phase', async () => {
    const names=(await rows(`select tgname from pg_trigger where not tgisinternal and tgname in (
      'enforce_project_recruitment_envelope_shadow_phase','enforce_work_contract_reservation_shadow_phase','enforce_work_amendment_funding_hold_shadow_phase') order by tgname`)).map(r=>r.tgname);
    const cActive=existsSync('supabase/migrations/20261013000640_paid_offer_reservation.sql');
    assert.deepEqual(names,cActive
      ? []
      : ['enforce_project_recruitment_envelope_shadow_phase','enforce_work_amendment_funding_hold_shadow_phase','enforce_work_contract_reservation_shadow_phase']);
  });

  await ok('legacy backfill helper is rerunnable on an empty baseline without duplicate events', async () => {
    const first=(await rows(`select app_private.backfill_financial_legacy_exposures(null,10) result`))[0].result;
    const second=(await rows(`select app_private.backfill_financial_legacy_exposures(null,10) result`))[0].result;
    assert.equal(Number(first.scanned),0);
    assert.equal(Number(second.scanned),0);
    const count=(await rows(`select count(*)::int n from public.financial_reservation_events where event_kind='legacy_classified'`))[0];
    assert.equal(count.n,0);
  });

  await ok('foundation status RPC is public only through authenticated finance authorization', async () => {
    const exec=(await rows(`select has_function_privilege('authenticated','public.project_financial_reservation_foundation_status(uuid,text)','EXECUTE') allowed`))[0];
    assert.equal(exec.allowed,true);
  });

  console.log(`\n${passed} FieldLance 2.43.1-B database foundation scenarios passed.`);
} finally {
  await db.close();
}
