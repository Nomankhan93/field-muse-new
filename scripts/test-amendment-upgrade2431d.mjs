import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {schemaDb} from './schema-test-db.mjs';
import {paidFixture} from './fixtures/paid-offer2431cr2.mjs';
const db=await schemaDb('20261013000660_paid_offer_retry_correction.sql');let passed=0;
const test=async(name,fn)=>{await fn();console.log('PASS '+name);passed++;};
try {
 const f=await paidFixture(db);const p=await f.project();await f.compensate(p);await f.fund(p,900);await f.as('ngo');
 const w=await f.call('create_work_assignment',f.offerArgs(p));await f.as('worker');await f.call('respond_work_assignment',[w,'accepted',1,crypto.randomUUID()]);await f.as('ngo');
 const legacy=await f.call('offer_work_amendment',[w,120,f.dates.start,'Legacy unfunded forward amendment']);
 await f.as(null);await db.exec(readFileSync('supabase/migrations/20261013000670_amendments_funding_mutation_safety.sql','utf8'));
 await test('populated upgrade leaves unknown amendment protection explicit',async()=>{
  await f.as('ngo');const state=await f.call('project_funding_assurance',[p,'PKR']);assert.equal(state.releasable_amount,null);assert.match(state.release_blocker,/FUNDING_REVIEW_REQUIRED/);
  await assert.rejects(()=>f.call('release_project_funding',[p,'PKR',1,crypto.randomUUID(),'Legacy release blocked']),/FUNDING_REVIEW_REQUIRED/);
  await f.as('worker');await assert.rejects(()=>f.call('respond_work_amendment',[legacy,'accepted',crypto.randomUUID()]),/FUNDING_REVIEW_REQUIRED/);
 });
 await test('legacy pending amendment may be cancelled without inventing a hold',async()=>{
  await f.as('ngo');await f.call('respond_work_amendment',[legacy,'cancelled',crypto.randomUUID()]);const state=await f.call('project_funding_assurance',[p,'PKR']);assert.equal(state.releasable_amount,300);
 });
 await test('cached old amendment callers fail closed and no public overload remains',async()=>{
  await assert.rejects(()=>f.call('offer_work_amendment',[w,150,f.dates.start,'Missing D request and cap']),/request key/);
  await f.as(null);const rows=await f.rows("select proname,count(*)::int n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and proname in ('offer_work_amendment','respond_work_amendment') group by proname");assert.deepEqual(rows.map(r=>r.n),[1,1]);
 });
 await test('interval liability honors daily capacity and cap increases without retroactive units',async()=>{
  const date=(await f.rows('select (current_date+2)::text d'))[0].d;
  const amount=(await f.rows('select app_private.amendment_liability($1,50,3,$2::date) amount',[w,date]))[0].amount;
  assert.equal(Number(amount),200); // one earlier day at 100 plus two future days at 50
 });
 await test('worker cannot probe organization free funding through amendment preview',async()=>{
  await f.as('worker');await assert.rejects(()=>f.call('preview_work_amendment',[w,150,3,f.dates.start]),/Independent NGO Admin/);
 });
 await test('currency-specific free reserve cannot spend PKR protection',async()=>{
  await f.as('super');const source=await f.call('create_finance_funding_source',[f.org,'grant','USD resolution funds','usd-test','USD','Currency isolated test']);
  await f.call('record_organization_funding',[source,100,crypto.randomUUID(),'Verified USD receipt']);await f.as('ngo');
  await f.call('reserve_project_funding',[p,'USD',100,crypto.randomUUID(),'USD project reserve']);
  await f.call('release_project_funding',[p,'USD',100,crypto.randomUUID(),'Release USD only']);
  const state=await f.call('project_funding_assurance',[p,'PKR']);assert.equal(state.contract_reservation_remaining,300);assert.equal(state.releasable_amount,300);
 });
 console.log(`${passed} phase D upgrade and interval scenarios passed`);
}finally{await db.close();}
