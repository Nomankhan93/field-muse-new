import assert from 'node:assert/strict';
import {schemaDb} from './schema-test-db.mjs';
import {paidFixture} from './fixtures/paid-offer2431cr2.mjs';
const db=await schemaDb();let passed=0;const test=async(n,fn)=>{await fn();console.log('PASS '+n);passed++;};
try{
  const f=await paidFixture(db);const project=await f.project();await f.compensate(project);await f.fund(project,1000);
  await f.as(null);
  const opportunities=await f.rows("select id from public.work_opportunities where survey_project_id=$1 and marketplace_current order by created_at desc limit 1",[project]);
  assert.equal(opportunities.length,1,'expected current marketplace opportunity');const opportunity=opportunities[0].id;
  await f.rows("update public.work_opportunities set reply_by=now()-interval '1 day' where id=$1 returning id",[opportunity]);
  await test('finance reader sees expired protection preview without mutation',async()=>{
    await f.as('ngo');const before=(await f.rows('select remaining_amount,status from public.project_recruitment_envelopes where opportunity_id=$1 order by created_at desc limit 1',[opportunity]))[0];
    const preview=await f.call('project_funding_sweep_status',[project]);
    assert.equal(preview.can_sweep,true);assert.ok(preview.authoritative_envelope_count>=1);const currencyRows=preview.currencies||[];assert.ok(currencyRows.some(row=>Number(row.authoritative_amount)>0),'expected per-currency authoritative releasable amount');assert.equal('authoritative_release_amount' in preview,false,'mixed-currency amounts must not be aggregated at top level');
    const after=(await f.rows('select remaining_amount,status from public.project_recruitment_envelopes where opportunity_id=$1 order by created_at desc limit 1',[opportunity]))[0];
    assert.equal(String(after.remaining_amount),String(before.remaining_amount));assert.equal(after.status,before.status);
  });
  await test('bounded sweep releases expired authoritative envelope once and writes reservation evidence',async()=>{
    await f.as('ngo');assert.equal(await f.call('sweep_expired_project_funding_commitments',[project,1]),1);
    const envelope=(await f.rows('select id,remaining_amount,status,released_amount from public.project_recruitment_envelopes where opportunity_id=$1 order by created_at desc limit 1',[opportunity]))[0];
    assert.equal(Number(envelope.remaining_amount),0);assert.equal(envelope.status,'released');assert.ok(Number(envelope.released_amount)>0);
    const events=await f.rows("select count(*)::int n from public.financial_reservation_events where envelope_id=$1 and event_kind='envelope_released'",[envelope.id]);assert.equal(events[0].n,1);
    assert.equal(await f.call('sweep_expired_project_funding_commitments',[project,1]),0);
  });
  await test('non-finance worker cannot read or execute funding sweep',async()=>{
    await f.as('worker');await assert.rejects(()=>f.call('project_funding_sweep_status',[project]),/finance access|required/i);await assert.rejects(()=>f.call('sweep_expired_project_funding_commitments',[project,100]),/funding management|required/i);
  });
  console.log(`\n${passed} FieldLance 2.43.1-G database sweep scenarios passed.`);
}finally{await db.close()}
