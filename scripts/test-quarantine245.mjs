// Document quarantine (2.45.0 WP-5, D-245-1): upload enters quarantine,
// download/share/review refused pre-release, manual release needs reason +
// authorized reviewer and is audited, scan pass/fail, hash mismatch flagged,
// legacy docs labelled legacy_unscanned, retention interplay, intake OFF.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  REAL_ID_INTAKE_ENABLED,
  isDocumentReleased,
  isQuarantineUnavailable,
  quarantineLabel,
  sha256Hex,
  verifyDownloadedHash,
} from '../src/lib/documentQuarantine.ts';
import { schemaDb } from './schema-test-db.mjs';

let passed = 0;
const ok = async (name, fn) => { await fn(); passed++; console.log('PASS', name); };
const hash = (s) => createHash('sha256').update(s).digest('hex');

await ok('intake OFF flag + client helpers (labels, release gate, degradation)', async () => {
  assert.equal(REAL_ID_INTAKE_ENABLED, false);
  assert.equal(await sha256Hex(new TextEncoder().encode('abc')), hash('abc'));
  assert.equal(await verifyDownloadedHash({ state: 'ready', sha256_hash: hash('abc') }, new TextEncoder().encode('abc')), 'match');
  assert.equal(await verifyDownloadedHash({ state: 'ready', sha256_hash: hash('abc') }, new TextEncoder().encode('xyz')), 'mismatch');
  assert.equal(await verifyDownloadedHash({ state: 'ready', sha256_hash: null }, new TextEncoder().encode('abc')), 'unpinned');
  assert.equal(isDocumentReleased({ state: 'quarantined', scan_status: 'pending' }), false);
  assert.equal(isDocumentReleased({ state: 'ready', scan_status: 'fail' }), false);
  assert.equal(isDocumentReleased({ state: 'ready', scan_status: 'legacy_unscanned' }), true);
  assert.equal(isDocumentReleased({ state: 'ready', scan_status: 'pass', hash_mismatch: true }), false);
  assert.match(quarantineLabel({ state: 'ready', scan_status: 'legacy_unscanned' }), /not scanned/);
  assert.match(quarantineLabel({ state: 'quarantined', scan_status: 'pending' }), /Quarantined/);
  // Hosted-pending degradation: unknown RPC degrades, validation does not.
  assert.equal(isQuarantineUnavailable({ code: 'PGRST202', message: 'x' }), true);
  assert.equal(isQuarantineUnavailable({ message: 'Could not find the function public.begin_document_upload in the schema cache' }), true);
  assert.equal(isQuarantineUnavailable({ message: 'Use a PDF, JPG or PNG up to 5 MiB' }), false);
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

  const ids = { admin: crypto.randomUUID(), user: crypto.randomUUID(), other: crypto.randomUUID() };
  for (const [name, id] of Object.entries(ids))
    await db.query('insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3::jsonb)',
      [id, `${name}@example.test`, JSON.stringify({ full_name: name })]);
  await db.query("update public.accounts set platform_role='admin' where id=$1", [ids.admin]);

  // Legacy grandfathering: a pre-quarantine ready row inserted by root with
  // defaults must be labelled legacy_unscanned, downloadable, never 'pass'.
  const legacy = (await one(
    `insert into public.volunteer_documents(user_id,object_path,file_name,mime_type,byte_size,kind,state)
     values($1,$2,'legacy.pdf','application/pdf',12,'cv','ready') returning *`,
    [ids.user, `${ids.user}/legacy.pdf`]));
  await db.query(
    `insert into storage.objects(bucket_id,name,metadata) values('poem-private-documents',$1,'{"size":12,"mimetype":"application/pdf"}')`,
    [legacy.object_path]);

  await ok('legacy ready doc grandfathered as legacy_unscanned (not passed)', async () => {
    assert.equal(legacy.scan_status, 'legacy_unscanned');
    assert.equal(legacy.sha256_hash, null);
    await as(ids.user);
    assert.equal(await call('document_download_path', [legacy.id]), legacy.object_path);
    await root();
  });

  // Upload flow: hash required, finish enters quarantine.
  let doc;
  await ok('upload requires sha256 pin; finish enters quarantine pending', async () => {
    await as(ids.user);
    await assert.rejects(call('begin_document_upload', ['cv.pdf', 'application/pdf', 12, 'cv', null]), /sha256/);
    await assert.rejects(call('begin_document_upload', ['cv.pdf', 'application/pdf', 12, 'cv', 'not-a-hash']), /sha256/);
    doc = await call('begin_document_upload', ['cv.pdf', 'application/pdf', 12, 'cv', hash('cv-bytes-123')]);
    assert.equal(doc.scan_status, 'pending');
    assert.equal(doc.sha256_hash, hash('cv-bytes-123'));
    assert.equal(doc.byte_size, 12);
    assert.equal(doc.mime_type, 'application/pdf');
    await db.query(
      `insert into storage.objects(bucket_id,name,metadata) values('poem-private-documents',$1,'{"size":12,"mimetype":"application/pdf"}')`,
      [doc.object_path]);
    await call('finish_document_upload', [doc.id]);
    const after = await one('select state,scan_status,version from public.volunteer_documents where id=$1', [doc.id]);
    assert.equal(after.state, 'quarantined');
    assert.equal(after.scan_status, 'pending');
    doc = { ...doc, version: after.version };
  });

  await ok('quarantined: download/share/storage-read/review all refused', async () => {
    await as(ids.user);
    await assert.rejects(call('document_download_path', [doc.id]), /quarantined/);
    assert.equal((await rows('select name from storage.objects where name=$1', [doc.object_path])).length, 0,
      'storage read leaked quarantined bytes to owner');
    await as(ids.admin);
    await assert.rejects(call('document_download_path', [doc.id]), /quarantined/);
    assert.equal((await rows('select name from storage.objects where name=$1', [doc.object_path])).length, 0,
      'storage read leaked quarantined bytes to reviewer');
    await assert.rejects(call('review_document', [doc.id, 'accepted', 'looks fine', doc.version]), /quarantined/);
    await as(ids.other);
    await assert.rejects(call('document_download_path', [doc.id]), /denied/);
    assert.equal((await rows('select id from public.volunteer_documents where id=$1', [doc.id])).length, 0);
  });

  await ok('manual release: unauthorized / no-reason / own-doc refused', async () => {
    await as(ids.other);
    await assert.rejects(call('release_document_from_quarantine', [doc.id, 'checked manually']), /admin/);
    await as(ids.user);
    await assert.rejects(call('release_document_from_quarantine', [doc.id, 'my own file']), /admin|own/);
    await as(ids.admin);
    await assert.rejects(call('release_document_from_quarantine', [doc.id, '']), /reason/);
    await assert.rejects(call('release_document_from_quarantine', [doc.id, 'no']), /reason/);
    const still = await one('select state from public.volunteer_documents where id=$1', [doc.id]);
    assert.equal(still.state, 'quarantined');
  });

  await ok('hash mismatch on verified release: flagged, stays quarantined', async () => {
    await as(ids.admin);
    const r = await call('release_document_from_quarantine', [doc.id, 'verified bytes out of band', hash('different-bytes')]);
    assert.equal(r.released, false);
    assert.equal(r.hash_mismatch, true);
    const after = await one('select state,scan_status,hash_mismatch from public.volunteer_documents where id=$1', [doc.id]);
    assert.deepEqual([after.state, after.scan_status, after.hash_mismatch], ['quarantined', 'fail', true]);
    await as(ids.user);
    await assert.rejects(call('document_download_path', [doc.id]), /quarantined/);
  });

  await ok('manual release with reason succeeds + audited (both logs)', async () => {
    await as(ids.admin);
    const r = await call('release_document_from_quarantine', [doc.id, 'inspected in isolated viewer, known source', hash('cv-bytes-123')]);
    assert.equal(r.released, true);
    const after = await one(
      'select state,scan_status,quarantine_released_by,quarantine_release_reason,quarantine_released_at from public.volunteer_documents where id=$1', [doc.id]);
    assert.equal(after.state, 'ready');
    assert.equal(after.scan_status, 'manual_release');
    assert.equal(after.quarantine_released_by, ids.admin);
    assert.match(after.quarantine_release_reason, /isolated viewer/);
    assert.ok(after.quarantine_released_at);
    const events = await rows(
      'select event_type from public.document_quarantine_events where document_id=$1 order by id', [doc.id]);
    assert.deepEqual(events.map(e => e.event_type), ['quarantined', 'hash_mismatch', 'manual_release']);
    const audit = await rows(
      "select action from public.audit_events where action like 'document_quarantine%' order by id");
    assert.deepEqual(audit.map(a => a.action),
      ['document_quarantine_hash_mismatch', 'document_quarantine_manual_release']);
    await as(ids.user);
    assert.equal(await call('document_download_path', [doc.id]), doc.object_path);
    // Append-only audit.
    await root();
    await assert.rejects(db.query('update public.document_quarantine_events set event_type=$1', ['scan_pass']), /append-only/);
    await assert.rejects(db.query('delete from public.document_quarantine_events'), /append-only/);
  });

  // Scanner path: pass releases, fail blocks; authenticated cannot record.
  async function quarantinedDoc(name, bytes) {
    await as(ids.user);
    const d = await call('begin_document_upload', [name, 'application/pdf', 12, 'training', hash(bytes)]);
    await db.query(
      `insert into storage.objects(bucket_id,name,metadata) values('poem-private-documents',$1,'{"size":12,"mimetype":"application/pdf"}')`,
      [d.object_path]);
    await call('finish_document_upload', [d.id]);
    return d;
  }
  const scanPass = await quarantinedDoc('pass.pdf', 'pass-bytes-1');
  const scanFail = await quarantinedDoc('fail.pdf', 'fail-bytes-1');
  await ok('scan result: service-role only; pass releases, fail blocks', async () => {
    await as(ids.admin);
    await assert.rejects(call('record_document_scan_result', [scanPass.id, 'pass', 'test-scanner', hash('pass-bytes-1')]), /permission denied/);
    await root();
    await db.exec('SET ROLE service_role');
    const r = await call('record_document_scan_result', [scanPass.id, 'pass', 'test-scanner', hash('pass-bytes-1')]);
    assert.equal(r.released, true);
    const f = await call('record_document_scan_result', [scanFail.id, 'fail', 'test-scanner', hash('fail-bytes-1')]);
    assert.equal(f.released, false);
    await root();
    const p = await one('select state,scan_status,scanner,scanned_at from public.volunteer_documents where id=$1', [scanPass.id]);
    assert.deepEqual([p.state, p.scan_status, p.scanner], ['ready', 'pass', 'test-scanner']);
    assert.ok(p.scanned_at);
    const q = await one('select state,scan_status from public.volunteer_documents where id=$1', [scanFail.id]);
    assert.deepEqual([q.state, q.scan_status], ['quarantined', 'fail']);
    await as(ids.user);
    assert.equal(await call('document_download_path', [scanPass.id]), scanPass.object_path);
    await assert.rejects(call('document_download_path', [scanFail.id]), /quarantined/);
    await root();
  });

  await ok('scan pass with wrong hash is a mismatch fail, never a pass', async () => {
    const d = await quarantinedDoc('mismatch.pdf', 'real-bytes-1');
    await root();
    await db.exec('SET ROLE service_role');
    const r = await call('record_document_scan_result', [d.id, 'pass', 'test-scanner', hash('tampered')]);
    assert.equal(r.released, false);
    assert.equal(r.hash_mismatch, true);
    await root();
    const after = await one('select state,scan_status,hash_mismatch from public.volunteer_documents where id=$1', [d.id]);
    assert.deepEqual([after.state, after.scan_status, after.hash_mismatch], ['quarantined', 'fail', true]);
  });

  await ok('retention interplay: aged identity deleted from quarantined and released states', async () => {
    await root();
    const mk = async (state, scan) => (await one(
      `insert into public.volunteer_documents(user_id,object_path,file_name,mime_type,byte_size,kind,state,scan_status,review_status,reviewed_by,reviewed_at)
       values($1,$2,'id.pdf','application/pdf',12,'identity',$3,$4,'accepted',$5,'2026-09-01T00:00:00Z') returning id`,
      [ids.user, `${ids.user}/${crypto.randomUUID()}.pdf`, state, scan, ids.admin])).id;
    const qId = await mk('quarantined', 'pending');
    const rId = await mk('ready', 'manual_release');
    const res = (await one(
      "select app_private.retention_enforce(false,500,'2026-12-24T12:00:00Z'::timestamptz) r")).r;
    assert.ok(res.identity_documents >= 2);
    for (const id of [qId, rId]) {
      const after = await one('select state,file_name from public.volunteer_documents where id=$1', [id]);
      assert.equal(after.state, 'deleting');
      assert.equal(after.file_name, '[retention-deleted]');
    }
  });

  await ok('owner removal still works from quarantine', async () => {
    const d = await quarantinedDoc('remove.pdf', 'remove-bytes');
    await as(ids.user);
    const path = await call('begin_document_delete', [d.id]);
    assert.equal(path, d.object_path);
    await db.query('delete from storage.objects where name=$1', [path]);
    await call('finish_document_delete', [d.id]);
    const after = await one('select state from public.volunteer_documents where id=$1', [d.id]);
    assert.equal(after.state, 'deleted');
    await root();
  });

  console.log(`\n${passed} quarantine WP-5 tests passed.`);
} finally {
  await db.close();
}
