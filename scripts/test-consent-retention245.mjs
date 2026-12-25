// Consent ledger + retention enforcement (2.45.0 WP-4, FE-09, D-245-3):
// append/withdraw/version pin, RLS negatives, retention dry-run vs apply,
// legal hold blocks, GPS 12-month and identity-doc 90-day boundaries,
// idempotent re-run, deletion proof, graceful degradation helpers.
import assert from 'node:assert/strict';
import {
  CONSENT_UNAVAILABLE_MESSAGE,
  RETENTION_POLICY_FALLBACK,
  currentConsentStates,
  isConsentLedgerUnavailable,
  loadOwnConsentHistory,
  recordConsentEvent,
} from '../src/lib/consentLedger.ts';
import { schemaDb } from './schema-test-db.mjs';

let passed = 0;
const ok = async (name, fn) => { await fn(); passed++; console.log('PASS', name); };

await ok('currentConsentStates: latest event wins, version pinned', () => {
  const states = currentConsentStates([
    { id: 1, purpose: 'gps_attendance', event_type: 'granted', consent_version: 'v1', created_at: '2026-01-01T00:00:00Z' },
    { id: 2, purpose: 'gps_attendance', event_type: 'withdrawn', consent_version: 'v1', created_at: '2026-02-01T00:00:00Z' },
    { id: 3, purpose: 'communications', event_type: 'granted', consent_version: 'v2', created_at: '2026-03-01T00:00:00Z' },
  ]);
  const gps = states.find(s => s.purpose === 'gps_attendance');
  assert.equal(gps.status, 'withdrawn');
  assert.equal(gps.consentVersion, 'v1');
  assert.equal(states.find(s => s.purpose === 'communications').consentVersion, 'v2');
  assert.equal(states.find(s => s.purpose === 'data_sharing').status, 'never_recorded');
});

await ok('degradation helpers: missing hosted migration is unavailable, not a crash', async () => {
  assert.equal(isConsentLedgerUnavailable({ message: 'relation "public.consent_ledger" does not exist' }), true);
  assert.equal(isConsentLedgerUnavailable({ message: 'x', code: 'PGRST205' }), true);
  assert.equal(isConsentLedgerUnavailable({ message: 'permission denied' }), false);
  assert.equal(isConsentLedgerUnavailable(null), false);
  const missing = {
    from: () => ({ select: () => ({ eq: () => ({ order: () => ({ limit: async () => ({ data: null, error: { message: 'does not exist', code: 'PGRST205' } }) }) }) }) }),
  };
  assert.deepEqual(await loadOwnConsentHistory(missing, 'u1'), { available: false, events: [] });
  const insertMissing = { from: () => ({ insert: async () => ({ error: { message: 'does not exist' } }) }) };
  await assert.rejects(
    recordConsentEvent(insertMissing, { subjectType: 'account', subjectId: 'u1', purpose: 'gps_attendance', eventType: 'granted', actorId: 'u1' }),
    new RegExp(CONSENT_UNAVAILABLE_MESSAGE.slice(0, 40)));
  assert.equal(RETENTION_POLICY_FALLBACK.find(p => p.data_class === 'finance').automated, false);
  assert.equal(RETENTION_POLICY_FALLBACK.find(p => p.data_class === 'identity_documents').retention_days, 90);
});

// Migration 00770 against the full schema.
const db = await schemaDb();
try {
  const rows = async (q, p = []) => (await db.query(q, p)).rows;
  const one = async (q, p = []) => (await rows(q, p))[0];
  async function as(id) {
    await db.exec('RESET ROLE');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id ?? '']);
    await db.exec(`SET ROLE ${id ? 'authenticated' : 'anon'}`);
  }
  const root = async () => { await db.exec('RESET ROLE'); await db.query("select set_config('request.jwt.claim.sub','',false)"); };
  const NOW = '2026-12-24T12:00:00Z';
  const enforce = async (dry, limit = 500) =>
    (await one('select app_private.retention_enforce($1,$2,$3::timestamptz) r', [dry, limit, NOW])).r;

  const ids = { admin: crypto.randomUUID(), user: crypto.randomUUID(), other: crypto.randomUUID(), manager: crypto.randomUUID(), worker: crypto.randomUUID() };
  for (const [name, id] of Object.entries(ids))
    await db.query('insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3::jsonb)',
      [id, `${name}@example.test`, JSON.stringify({ full_name: name })]);
  await db.query("update public.accounts set platform_role='admin' where id=$1", [ids.admin]);
  const org = (await one("insert into public.organizations(name,status) values('Retention Org','active') returning id")).id;
  const org2 = (await one("insert into public.organizations(name,status) values('Other Org','active') returning id")).id;
  await db.query("insert into public.organization_memberships(organization_id,user_id,role) values($1,$2,'ngo_admin')", [org, ids.manager]);

  await ok('00770 tables exist with RLS and seeded D-245-3 policies', async () => {
    const tables = await rows(`select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and relrowsecurity
        and relname in ('consent_ledger','retention_policies','legal_holds','retention_deletion_proofs') order by relname`);
    assert.equal(tables.length, 4);
    const policies = await rows('select data_class,retention_days,automated from public.retention_policies order by data_class');
    assert.deepEqual(policies.map(p => [p.data_class, p.retention_days, p.automated]), [
      ['attendance_gps_raw', 365, true], ['consent_records', 365, true],
      ['finance', null, false], ['identity_documents', 90, true]]);
  });

  await ok('ledger append + withdraw as new event, version pinned', async () => {
    await as(ids.user);
    await db.query(`insert into public.consent_ledger(subject_type,subject_id,purpose,event_type,consent_version,capture_channel,actor_id)
      values('account',$1,'gps_attendance','granted','consent-v1-2026-12','web',$1)`, [ids.user]);
    await db.query(`insert into public.consent_ledger(subject_type,subject_id,purpose,event_type,consent_version,capture_channel,actor_id)
      values('account',$1,'gps_attendance','withdrawn','consent-v1-2026-12','web',$1)`, [ids.user]);
    const mine = await rows('select event_type,consent_version from public.consent_ledger order by id');
    assert.deepEqual(mine.map(r => r.event_type), ['granted', 'withdrawn']);
    assert.ok(mine.every(r => r.consent_version === 'consent-v1-2026-12'));
  });

  await ok('RLS negatives: cross-subject read, forged account consent, update/delete denied', async () => {
    await as(ids.other);
    assert.equal((await rows('select id from public.consent_ledger')).length, 0, 'cross-subject read leaked');
    await assert.rejects(db.query(`insert into public.consent_ledger(subject_type,subject_id,purpose,event_type,consent_version,capture_channel,actor_id)
      values('account',$1,'communications','granted','v1','web',$2)`, [ids.user, ids.other]), /row-level security/);
    await assert.rejects(db.query("update public.consent_ledger set event_type='granted'"), /permission denied/);
    await assert.rejects(db.query('delete from public.consent_ledger'), /permission denied/);
    await root();
    await assert.rejects(db.query("update public.consent_ledger set event_type='granted'"), /append-only/);
    await assert.rejects(db.query('delete from public.consent_ledger'), /append-only/);
  });

  await ok('beneficiary consent: worker records, org admin reads, other org/user cannot', async () => {
    const beneficiary = crypto.randomUUID();
    await as(ids.worker);
    await db.query(`insert into public.consent_ledger(subject_type,subject_id,organization_id,purpose,event_type,consent_version,capture_channel,actor_id)
      values('beneficiary',$1,$2,'survey_participation','granted','project-consent-v3','survey_form',$3)`,
      [beneficiary, org, ids.worker]);
    assert.equal((await rows('select id from public.consent_ledger where subject_id=$1', [beneficiary])).length, 0,
      'recording worker must not gain read access');
    await as(ids.manager);
    assert.equal((await rows('select id from public.consent_ledger where subject_id=$1', [beneficiary])).length, 1);
    await as(ids.other);
    assert.equal((await rows('select id from public.consent_ledger where subject_id=$1', [beneficiary])).length, 0);
    await root();
    assert.ok(org2);
  });

  // Seed retention fixtures (root): identity docs at 90-day boundary, GPS at
  // 12-month boundary, aged withdrawn consent, active old consent.
  const doc = async (reviewedAt, kind = 'identity', status = 'accepted') => (await one(
    `insert into public.volunteer_documents(user_id,object_path,file_name,mime_type,byte_size,kind,state,review_status,review_note,reviewed_by,reviewed_at)
     values($1,$2,'id-scan.pdf','application/pdf',100,$3,'ready',$4,'note',$5,$6::timestamptz) returning id`,
    [ids.worker, `docs/${crypto.randomUUID()}`, kind, status, ids.admin, reviewedAt])).id;
  const docOld = await doc('2026-09-24T11:59:59Z');       // 90d + 1s before NOW
  const docBoundary = await doc('2026-09-25T12:00:00Z');  // exactly 90d
  const docYoung = await doc('2026-12-01T12:00:00Z');
  const docCv = await doc('2026-01-01T12:00:00Z', 'cv');  // not identity: never touched

  const geo = (await one("insert into public.geographies(name,kind,code) values('Retention District','district','RET-D1') returning id")).id;
  const template = (await one("insert into public.survey_templates(name,version,questions,created_by) values('Retention',1,'[]',$1) returning id", [ids.manager])).id;
  const project = (await one(`insert into public.survey_projects(organization_id,title,template_id,geography_id,target,start_date,end_date,purpose,consent_version,consent_notice,created_by,status)
    values($1,'Retention Project',$2,$3,10,current_date-400,current_date+10,'retention','v1','notice',$4,'active') returning id`,
    [org, template, geo, ids.manager])).id;
  const assignment = (await one(`insert into public.work_assignments(survey_project_id,organization_id,user_id,volunteer_name,organization_name,project_title,source_kind,work_mode,compensation_type,currency,rate,target_surveys,start_date,end_date,status,offered_by,responded_at,collection_geography_id,max_payable_units,max_contract_amount)
    values($1,$2,$3,'Retention Worker','Retention Org','Retention Project','shortlist','paid','daily_rate','PKR',100,10,current_date-400,current_date+10,'active',$4,now(),$5,10,1000) returning id`,
    [project, org, ids.worker, ids.manager, geo])).id;
  let day = 0;
  const gps = async (capturedAt) => {
    day++;
    const session = (await one(`insert into public.assignment_work_sessions(assignment_id,project_id,organization_id,worker_id,work_date,timezone,location_policy_snapshot,max_accuracy_m_snapshot,check_in_captured_at,effective_check_in_at,status,start_request_id)
      values($1,$2,$3,$4,current_date-$5::int,'UTC','preferred',100,$6::timestamptz,$6::timestamptz,'submitted',$7) returning id`,
      [assignment, project, org, ids.worker, 400 + day, capturedAt, crypto.randomUUID()])).id;
    const loc = (await one(`insert into public.assignment_session_locations(session_id,event_type,latitude,longitude,accuracy_m,permission_state,quality,note,captured_at,request_id)
      values($1,'check_in',24.8607,67.0011,10,'granted','acceptable','raw note',$2::timestamptz,$3) returning id`,
      [session, capturedAt, crypto.randomUUID()])).id;
    return { session, loc };
  };
  const gpsOld = await gps('2025-12-24T11:59:59Z');      // 12mo + 1s
  const gpsBoundary = await gps('2025-12-24T12:00:00Z'); // exactly 12mo
  const gpsYoung = await gps('2026-06-24T12:00:00Z');

  const consent = async (subject, purpose, event, at) => db.query(
    `insert into public.consent_ledger(subject_type,subject_id,purpose,event_type,consent_version,capture_channel,actor_id,created_at)
     values('account',$1,$2,$3,'v1','web',$1,$4::timestamptz)`, [subject, purpose, event, at]);
  await consent(ids.other, 'communications', 'granted', '2024-01-01T12:00:00Z');
  await consent(ids.other, 'communications', 'withdrawn', '2025-12-23T12:00:00Z'); // >1y ago: aged
  await consent(ids.other, 'data_sharing', 'granted', '2024-01-01T12:00:00Z');     // active: keep
  await consent(ids.other, 'gps_attendance', 'granted', '2025-01-01T12:00:00Z');
  await consent(ids.other, 'gps_attendance', 'withdrawn', '2026-06-01T12:00:00Z'); // withdrawn <1y: keep

  await ok('dry-run counts boundaries exactly and mutates nothing', async () => {
    const r = await enforce(true);
    assert.deepEqual([r.identity_documents, r.attendance_gps_raw, r.consent_records, r.finance], [1, 1, 2, 0]);
    assert.equal((await one('select state from public.volunteer_documents where id=$1', [docOld])).state, 'ready');
    assert.notEqual((await one('select latitude from public.assignment_session_locations where id=$1', [gpsOld.loc])).latitude, null);
    const proofs = await rows('select data_class,record_count,dry_run,record_ids_hash from public.retention_deletion_proofs where run_id=$1 order by data_class', [r.run_id]);
    assert.equal(proofs.length, 4);
    assert.ok(proofs.every(p => p.dry_run === true && /^[0-9a-f]{32}$/.test(p.record_ids_hash)));
  });

  await ok('legal hold blocks identity + GPS + consent; release unblocks', async () => {
    await as(ids.admin);
    const hold = (await one(`insert into public.legal_holds(scope_type,scope_id,reason,placed_by)
      values('account',$1,'court order fixture',$2) returning id`, [ids.worker, ids.admin])).id;
    await db.query(`insert into public.legal_holds(scope_type,scope_id,reason,placed_by)
      values('account',$1,'court order fixture',$2)`, [ids.other, ids.admin]);
    await root();
    const blocked = await enforce(true);
    assert.deepEqual([blocked.identity_documents, blocked.attendance_gps_raw, blocked.consent_records], [0, 0, 0]);
    await as(ids.other);
    await assert.rejects(db.query(`insert into public.legal_holds(scope_type,scope_id,reason,placed_by)
      values('global',null,'forged hold attempt',$1)`, [ids.other]), /row-level security/);
    await as(ids.admin);
    await db.query('update public.legal_holds set released_by=$1, released_at=now() where released_at is null', [ids.admin]);
    await root();
    const freed = await enforce(true);
    assert.deepEqual([freed.identity_documents, freed.attendance_gps_raw, freed.consent_records], [1, 1, 2]);
    assert.ok(hold);
  });

  await ok('apply: doc tombstoned, GPS nulled aggregate preserved, aged consent deleted, proof written', async () => {
    const r = await enforce(false);
    assert.deepEqual([r.identity_documents, r.attendance_gps_raw, r.consent_records, r.finance], [1, 1, 2, 0]);
    const old = await one('select state,file_name,review_note from public.volunteer_documents where id=$1', [docOld]);
    assert.deepEqual([old.state, old.file_name, old.review_note], ['deleting', '[retention-deleted]', '']);
    for (const kept of [docBoundary, docYoung, docCv])
      assert.equal((await one('select state from public.volunteer_documents where id=$1', [kept])).state, 'ready');
    const loc = await one('select latitude,longitude,accuracy_m,note,permission_state,quality,coordinates_redacted_at from public.assignment_session_locations where id=$1', [gpsOld.loc]);
    assert.deepEqual([loc.latitude, loc.longitude, loc.accuracy_m, loc.note], [null, null, null, '']);
    assert.deepEqual([loc.permission_state, loc.quality], ['granted', 'acceptable'], 'aggregate must be preserved');
    assert.ok(loc.coordinates_redacted_at);
    assert.equal((await one('select count(*)::int c from public.assignment_work_sessions where id=$1', [gpsOld.session])).c, 1, 'session row preserved');
    for (const kept of [gpsBoundary, gpsYoung])
      assert.notEqual((await one('select latitude from public.assignment_session_locations where id=$1', [kept.loc])).latitude, null);
    const remaining = await rows("select purpose,event_type from public.consent_ledger where subject_id=$1 order by purpose,created_at", [ids.other]);
    assert.deepEqual(remaining.map(x => `${x.purpose}:${x.event_type}`),
      ['data_sharing:granted', 'gps_attendance:granted', 'gps_attendance:withdrawn']);
    const proofs = await rows('select data_class,record_count from public.retention_deletion_proofs where run_id=$1 and dry_run=false order by data_class', [r.run_id]);
    assert.deepEqual(proofs.map(p => [p.data_class, p.record_count]),
      [['attendance_gps_raw', 1], ['consent_records', 2], ['finance', 0], ['identity_documents', 1]]);
  });

  await ok('idempotent re-run applies zero; batch limit respected', async () => {
    const again = await enforce(false);
    assert.deepEqual([again.identity_documents, again.attendance_gps_raw, again.consent_records], [0, 0, 0]);
    await assert.rejects(enforce(true, 0), /batch limit/);
  });

  await ok('entry points: preview admin-only dry-run; enforcement service-role only', async () => {
    await as(ids.other);
    await assert.rejects(db.query('select public.retention_preview(10)'), /platform admin required/);
    await assert.rejects(db.query('select public.run_retention_enforcement(false,10)'), /permission denied/);
    assert.equal((await rows('select id from public.retention_deletion_proofs')).length, 0, 'proof log must be admin-only');
    await as(ids.admin);
    const preview = (await one('select public.retention_preview(10) r')).r;
    assert.equal(preview.dry_run, true);
    assert.ok((await rows('select id from public.retention_deletion_proofs')).length > 0);
    await db.exec('RESET ROLE');
    await db.query("select set_config('request.jwt.claim.sub','',false)");
    await db.exec('SET ROLE service_role');
    const svc = (await one('select public.run_retention_enforcement(true,10) r')).r;
    assert.equal(svc.dry_run, true);
    await root();
  });

  console.log(`consent-retention-245: ${passed} scenarios passed`);
} finally {
  await db.close();
}
