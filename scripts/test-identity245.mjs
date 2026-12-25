// Identity lifecycle (2.45.0 WP-6): transitions valid/invalid, self-verify
// refused, unauthorized refused, duplicate fingerprint flagged without data
// leak, expiry, audit append-only, RLS negatives, quarantine interplay.
// Real-ID intake stays OFF; fingerprints here are backend/test-path salted
// HMACs only -- no raw national ID is stored or sent by the UI.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  IDENTITY_INTAKE_OFF_NOTICE,
  canTransitionIdentity,
  identityStateLabel,
  isIdentifierFingerprint,
  isIdentityCurrent,
  isIdentityLifecycleUnavailable,
} from '../src/lib/identityLifecycle.ts';
import { REAL_ID_INTAKE_ENABLED } from '../src/lib/documentQuarantine.ts';
import { schemaDb } from './schema-test-db.mjs';

let passed = 0;
const ok = async (name, fn) => { await fn(); passed++; console.log('PASS', name); };
// Backend/test-only salted fingerprint; the salt never reaches the browser/DB.
const fingerprint = (raw) => createHmac('sha256', 'test-only-salt').update(raw).digest('hex');

await ok('intake OFF + client helpers (transitions, currency, degradation, no CNIC field)', async () => {
  assert.equal(REAL_ID_INTAKE_ENABLED, false);
  assert.match(IDENTITY_INTAKE_OFF_NOTICE, /intake is OFF/);
  assert.equal(canTransitionIdentity('unverified', 'pending_review'), true);
  assert.equal(canTransitionIdentity('pending_review', 'verified'), true);
  assert.equal(canTransitionIdentity('verified', 'pending_review'), false);
  assert.equal(canTransitionIdentity('unverified', 'verified'), false);
  assert.equal(isIdentityCurrent({ state: 'verified', expires_at: '2999-01-01T00:00:00Z' }), true);
  assert.equal(isIdentityCurrent({ state: 'verified', expires_at: '2000-01-01T00:00:00Z' }), false);
  assert.equal(isIdentityCurrent({ state: 'pending_review', expires_at: null }), false);
  assert.equal(isIdentifierFingerprint(fingerprint('x')), true);
  assert.equal(isIdentifierFingerprint('35202-1234567-1'), false);
  assert.match(identityStateLabel('pending_review'), /pending/);
  assert.equal(isIdentityLifecycleUnavailable({ code: 'PGRST202', message: 'x' }), true);
  assert.equal(isIdentityLifecycleUnavailable({ message: 'Cannot verify your own identity' }), false);
  const panel = readFileSync('src/features/volunteers/IdentityPanel.tsx', 'utf8');
  assert.doesNotMatch(panel, /name=\"(cnic|national)|p_fingerprint/i,
    'UI must not solicit a CNIC or send a fingerprint while intake is OFF');
  assert.match(panel, /IDENTITY_INTAKE_OFF_NOTICE/);
});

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
  const call = async (name, args) =>
    (await rows(`select public.${name}(${args.map((_, i) => '$' + (i + 1)).join(',')}) result`, args))[0].result;

  const ids = {
    admin: crypto.randomUUID(), manager: crypto.randomUUID(),
    worker: crypto.randomUUID(), worker2: crypto.randomUUID(),
    other: crypto.randomUUID(),
  };
  for (const [name, id] of Object.entries(ids))
    await db.query('insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3::jsonb)',
      [id, `${name}@example.test`, JSON.stringify({ full_name: name })]);
  await db.query("update public.accounts set platform_role='admin' where id=$1", [ids.admin]);
  await db.query("update public.accounts set platform_role='volunteer_manager' where id=$1", [ids.manager]);

  const doc = async (user, state, scan, kind = 'identity') => (await one(
    `insert into public.volunteer_documents(user_id,object_path,file_name,mime_type,byte_size,kind,state,scan_status)
     values($1,$2,'id.pdf','application/pdf',12,$3,$4,$5) returning id`,
    [user, `${user}/${crypto.randomUUID()}.pdf`, kind, state, scan])).id;
  const releasedDoc = await doc(ids.worker, 'ready', 'manual_release');
  const quarantinedDoc = await doc(ids.worker, 'quarantined', 'pending');
  const releasedDoc2 = await doc(ids.worker2, 'ready', 'pass');

  let record;
  await ok('quarantine interplay: unreleased doc cannot submit/verify identity', async () => {
    await as(ids.worker);
    await assert.rejects(
      call('submit_identity_for_review', ['worker', ids.worker, quarantinedDoc, 'document_review', null]),
      /quarantined\/unreleased/);
    await assert.rejects(
      call('submit_identity_for_review', ['worker', ids.worker, null, 'document_review', null]),
      /requires a released/);
    // Raw-ID-shaped fingerprint is refused: hash-only column.
    await assert.rejects(
      call('submit_identity_for_review', ['worker', ids.worker, releasedDoc, 'document_review', '3520212345671']),
      /salted hash/);
    record = await call('submit_identity_for_review',
      ['worker', ids.worker, releasedDoc, 'document_review', fingerprint('synthetic-id-a')]);
    assert.equal(record.state, 'pending_review');
    assert.equal(record.duplicate_flag, false, 'self-submitter must not learn duplicate existence');
  });

  await ok('unauthorized + self-verify/reject refused; invalid transitions refused', async () => {
    await as(ids.other);
    await assert.rejects(call('review_identity', [record.id, 'verified', null, null, null, null]), /reviewer/);
    await assert.rejects(call('check_identity_duplicate', [fingerprint('synthetic-id-a'), null]), /reviewer/);
    await assert.rejects(call('identity_review_queue', []), /reviewer/);
    await assert.rejects(
      call('submit_identity_for_review', ['worker', ids.worker2, releasedDoc2, 'document_review', null]),
      /permission/);
    // Manager submits own, then cannot self-verify or self-reject.
    await as(ids.manager);
    const own = await call('submit_identity_for_review',
      ['worker', ids.manager, null, 'in_person', null]);
    await assert.rejects(call('review_identity', [own.id, 'verified', null, null, null, null]), /own identity/);
    await assert.rejects(call('review_identity', [own.id, 'rejected', 'self reject attempt', null, null, null]), /own identity/);
    // Reject requires a reason; invalid decision refused.
    await assert.rejects(call('review_identity', [record.id, 'rejected', '', null, null, null]), /reason/);
    await assert.rejects(call('review_identity', [record.id, 'unverified', null, null, null, null]), /decision/);
    // Revoke requires verified state.
    await assert.rejects(call('revoke_identity', [record.id, 'not verified yet']), /Verified identity not found/);
    await root();
  });

  await ok('verify succeeds (reviewer, released doc, expiry set) + audited', async () => {
    await as(ids.manager);
    const r = await call('review_identity', [record.id, 'verified', null, null, null, null]);
    assert.equal(r.state, 'verified');
    assert.equal(r.verified, true);
    assert.ok(new Date(r.expires_at) > new Date());
    // Re-verify / resubmit while verified are invalid transitions.
    await assert.rejects(call('review_identity', [record.id, 'verified', null, null, null, null]), /Pending/);
    await as(ids.worker);
    await assert.rejects(
      call('submit_identity_for_review', ['worker', ids.worker, releasedDoc, 'document_review', null]),
      /already verified/);
    await root();
    const row = await one('select state,verified_by,verification_method from public.identity_records where id=$1', [record.id]);
    assert.deepEqual([row.state, row.verified_by, row.verification_method],
      ['verified', ids.manager, 'document_review']);
    const events = await rows(
      'select event_type,from_state,to_state from public.identity_events where identity_record_id=$1 order by id', [record.id]);
    assert.deepEqual(events.map(e => e.event_type), ['submitted', 'verified']);
    const audit = await rows(
      "select action from public.audit_events where action like 'identity_%' and subject_id=$1 order by id", [ids.worker]);
    assert.deepEqual(audit.map(a => a.action), ['identity_submitted', 'identity_verified']);
  });

  await ok('duplicate fingerprint flagged without data leak; second verify blocked', async () => {
    await as(ids.worker2);
    const dup = await call('submit_identity_for_review',
      ['worker', ids.worker2, releasedDoc2, 'document_review', fingerprint('synthetic-id-a')]);
    assert.equal(dup.state, 'pending_review');
    assert.equal(dup.duplicate_flag, false, 'submitter must not learn another identity exists');
    await as(ids.admin);
    const queue = await call('identity_review_queue', []);
    const queued = queue.find(q => q.id === dup.id);
    assert.equal(queued.duplicate_flag, true, 'reviewer queue must warn on duplicate');
    assert.equal('identifier_fingerprint' in queued, false, 'queue must never expose the fingerprint');
    const probe = await call('check_identity_duplicate', [fingerprint('synthetic-id-a'), dup.id]);
    assert.deepEqual(probe, { duplicate_exists: true, verified_match: true, match_state: 'verified' });
    assert.equal(JSON.stringify(probe).includes(ids.worker), false, 'duplicate probe leaked subject id');
    const none = await call('check_identity_duplicate', [fingerprint('synthetic-id-none'), null]);
    assert.deepEqual(none, { duplicate_exists: false, verified_match: false, match_state: null });
    const r = await call('review_identity', [dup.id, 'verified', null, null, null, null]);
    assert.deepEqual([r.verified, r.duplicate_flag, r.state], [false, true, 'pending_review']);
    await root();
    const verifiedCount = await one(
      'select count(*)::int n from public.identity_records where identifier_fingerprint=$1 and state=$2',
      [fingerprint('synthetic-id-a'), 'verified']);
    assert.equal(verifiedCount.n, 1);
    // Reject the duplicate with reason, then resubmission is allowed.
    await as(ids.admin);
    const rej = await call('review_identity', [dup.id, 'rejected', 'duplicate of verified identity', null, null, null]);
    assert.equal(rej.state, 'rejected');
    await as(ids.worker2);
    const again = await call('submit_identity_for_review',
      ['worker', ids.worker2, releasedDoc2, 'document_review', fingerprint('synthetic-id-b')]);
    assert.equal(again.state, 'pending_review');
    const withdrawn = await call('withdraw_identity_submission', [again.id]);
    assert.equal(withdrawn.state, 'unverified');
    await root();
  });

  await ok('RLS negatives: own+reviewer read only, fingerprint withheld, no direct DML', async () => {
    await as(ids.other);
    assert.equal((await rows('select id from public.identity_records where id=$1', [record.id])).length, 0);
    assert.equal((await rows('select id from public.identity_events where identity_record_id=$1', [record.id])).length, 0);
    await as(ids.worker);
    const own = await rows(
      'select id,state from public.identity_records where id=$1', [record.id]);
    assert.equal(own.length, 1);
    await assert.rejects(rows('select identifier_fingerprint from public.identity_records'), /permission denied/);
    await assert.rejects(rows('select duplicate_flag from public.identity_records'), /permission denied/);
    await assert.rejects(
      db.query("insert into public.identity_records(subject_type,subject_id,state) values('worker',$1,'verified')", [ids.other]),
      /permission denied|only change via/);
    await assert.rejects(
      db.query("update public.identity_records set state='revoked' where id=$1", [record.id]),
      /permission denied|only change via/);
    await assert.rejects(db.query('delete from public.identity_records where id=$1', [record.id]),
      /permission denied|only change via/);
    await as(null);
    await assert.rejects(rows('select id from public.identity_records'), /permission denied/);
    await root();
    // Even root/service direct writes are blocked outside the RPC flag.
    await assert.rejects(
      db.query("update public.identity_records set state='revoked' where id=$1", [record.id]),
      /only change via/);
  });

  await ok('revoke requires reason + reviewer; revoked can resubmit', async () => {
    await as(ids.admin);
    await assert.rejects(call('revoke_identity', [record.id, '']), /reason/);
    const r = await call('revoke_identity', [record.id, 'document reported compromised']);
    assert.equal(r.state, 'revoked');
    await as(ids.worker);
    const again = await call('submit_identity_for_review',
      ['worker', ids.worker, releasedDoc, 'document_review', fingerprint('synthetic-id-a')]);
    assert.equal(again.state, 'pending_review');
    await root();
  });

  await ok('expiry: service-role sweep expires past-due verified, resubmit allowed', async () => {
    await as(ids.manager);
    const soon = new Date(Date.now() + 60_000).toISOString();
    const r = await call('review_identity', [record.id, 'verified', null, null, soon, null]);
    assert.equal(r.state, 'verified');
    // Authenticated cannot run the sweep.
    await assert.rejects(call('expire_identity_records', [new Date(Date.now() + 120_000).toISOString()]),
      /permission denied/);
    await root();
    await db.exec('SET ROLE service_role');
    const swept = await call('expire_identity_records', [new Date(Date.now() + 120_000).toISOString()]);
    assert.equal(swept.expired, 1);
    const again = await call('expire_identity_records', [new Date(Date.now() + 120_000).toISOString()]);
    assert.equal(again.expired, 0, 'expiry sweep must be idempotent');
    await root();
    const row = await one('select state from public.identity_records where id=$1', [record.id]);
    assert.equal(row.state, 'expired');
    await as(ids.worker);
    const resub = await call('submit_identity_for_review',
      ['worker', ids.worker, releasedDoc, 'document_review', null]);
    assert.equal(resub.state, 'pending_review');
    await root();
  });

  await ok('beneficiary lifecycle: reviewer-only, org derived, no document method', async () => {
    const org = (await one("insert into public.organizations(name,status) values('Identity Org','active') returning id")).id;
    const geo = (await one("insert into public.geographies(name,kind,code) values('Identity District','district','IDN-D1') returning id")).id;
    const template = (await one("insert into public.survey_templates(name,version,questions,created_by) values('Identity',1,'[]',$1) returning id", [ids.admin])).id;
    const project = (await one(
      `insert into public.survey_projects(organization_id,title,template_id,geography_id,target,start_date,end_date,purpose,consent_version,consent_notice,created_by,status)
       values($1,'Identity Project',$2,$3,10,current_date-10,current_date+10,'identity','v1','notice',$4,'active') returning id`,
      [org, template, geo, ids.admin])).id;
    const household = (await one(
      'insert into public.registry_households(project_id,label,geography_id,created_by) values($1,$2,$3,$4) returning id',
      [project, 'Household 1', geo, ids.admin])).id;
    const person = (await one(
      'insert into public.registry_persons(project_id,household_id,full_name,created_by) values($1,$2,$3,$4) returning id',
      [project, household, 'Synthetic Beneficiary', ids.admin])).id;
    await as(ids.other);
    await assert.rejects(
      call('submit_identity_for_review', ['beneficiary', person, null, 'in_person', null]), /reviewer/);
    await as(ids.manager);
    await assert.rejects(
      call('submit_identity_for_review', ['beneficiary', person, null, 'document_review', null]),
      /no document store/);
    const sub = await call('submit_identity_for_review',
      ['beneficiary', person, null, 'in_person', fingerprint('synthetic-beneficiary')]);
    assert.equal(sub.state, 'pending_review');
    const ver = await call('review_identity', [sub.id, 'verified', null, null, null, null]);
    assert.equal(ver.state, 'verified');
    await root();
    const row = await one(
      'select organization_id,document_id from public.identity_records where id=$1', [sub.id]);
    assert.equal(row.organization_id, org);
    assert.equal(row.document_id, null);
    // Non-reviewer cannot read the beneficiary identity row (no cross-org leak).
    await as(ids.other);
    assert.equal((await rows('select id from public.identity_records where id=$1', [sub.id])).length, 0);
    await root();
  });

  await ok('audit append-only: identity_events cannot be updated or deleted', async () => {
    await root();
    await assert.rejects(db.query("update public.identity_events set event_type='verified'"), /append-only/);
    await assert.rejects(db.query('delete from public.identity_events'), /append-only/);
    const types = await rows(
      'select event_type from public.identity_events where identity_record_id=$1 order by id', [record.id]);
    assert.deepEqual(types.map(t => t.event_type),
      ['submitted', 'verified', 'revoked', 'submitted', 'verified', 'expired', 'submitted']);
  });

  console.log(`\n${passed} identity WP-6 tests passed.`);
} finally {
  await db.close();
}
