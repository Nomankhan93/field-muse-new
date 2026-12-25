// Abuse controls + Node alignment (2.45.0 WP-7, SEC-05/TEST-05):
// client backoff/lockout/reset-on-success, non-enumerating generic errors,
// honeypot/timing soft signals, server miss-rate limit on the one anonymous
// RPC (migration 00800), and one Node 24.x statement across repo files.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ATTEMPT_DECAY_MS,
  EMPTY_ATTEMPT_STATE,
  GENERIC_FORGOT_MESSAGE,
  GENERIC_LOGIN_ERROR,
  GENERIC_SIGNUP_MESSAGE,
  LOCKOUT_BASE_MS,
  LOCKOUT_MAX_MS,
  LOCKOUT_THRESHOLD,
  RATE_LIMIT_MESSAGE,
  WEAK_PASSWORD_MESSAGE,
  attemptStorageKey,
  delayAfterFailures,
  genericAuthError,
  isLockedOut,
  loadAttemptState,
  recordFailure,
  recordSuccess,
  saveAttemptState,
  softSignalDelayMs,
  waitMessage,
  waitMs,
} from '../src/lib/authAbuseControls.ts';
import { schemaDb } from './schema-test-db.mjs';

let passed = 0;
const ok = async (name, fn) => { await fn(); passed++; console.log('PASS', name); };
const T0 = 1_700_000_000_000;

await ok('backoff schedule: first failures free, then progressive delay', async () => {
  assert.equal(delayAfterFailures(0), 0);
  assert.equal(delayAfterFailures(1), 0);
  assert.equal(delayAfterFailures(2), 0);
  assert.equal(delayAfterFailures(3), 2_000);
  assert.equal(delayAfterFailures(4), 5_000);
  assert.equal(delayAfterFailures(5), 10_000);
  assert.equal(delayAfterFailures(6), 20_000);
  assert.equal(delayAfterFailures(7), 30_000);
  let state = { ...EMPTY_ATTEMPT_STATE };
  state = recordFailure(state, T0);
  assert.equal(waitMs(state, T0), 0, 'first failure must not delay the legitimate retry');
  state = recordFailure(state, T0);
  state = recordFailure(state, T0);
  assert.equal(waitMs(state, T0), 2_000);
  assert.equal(waitMs(state, T0 + 2_000), 0, 'delay expires on its own');
  assert.match(waitMessage(state, T0), /wait 2 seconds/);
});

await ok('lockout after repeated failures: bounded, doubling, capped, expires', async () => {
  let state = { ...EMPTY_ATTEMPT_STATE };
  for (let i = 0; i < LOCKOUT_THRESHOLD; i++) state = recordFailure(state, T0);
  assert.equal(isLockedOut(state, T0), true);
  assert.equal(waitMs(state, T0), LOCKOUT_BASE_MS);
  assert.match(waitMessage(state, T0), /Too many failed attempts/);
  assert.equal(waitMs(state, T0 + LOCKOUT_BASE_MS), 0, 'lockout expires without intervention');
  assert.equal(delayAfterFailures(LOCKOUT_THRESHOLD + 1), LOCKOUT_BASE_MS * 2);
  assert.equal(delayAfterFailures(LOCKOUT_THRESHOLD + 20), LOCKOUT_MAX_MS, 'lockout is capped');
});

await ok('reset on success and stale-failure decay keep the legitimate path open', async () => {
  let state = { ...EMPTY_ATTEMPT_STATE };
  for (let i = 0; i < LOCKOUT_THRESHOLD; i++) state = recordFailure(state, T0);
  assert.deepEqual(recordSuccess(), EMPTY_ATTEMPT_STATE);
  assert.equal(waitMs(recordSuccess(), T0), 0);
  const stale = { failures: 5, lastFailureAt: T0, lockedUntil: 0 };
  assert.equal(waitMs(stale, T0 + ATTEMPT_DECAY_MS + 1), 0, 'old failures decay');
  assert.equal(recordFailure(stale, T0 + ATTEMPT_DECAY_MS + 1).failures, 1, 'decayed count restarts');
});

await ok('persistence: per-scope+account key, no raw email, corrupt/blocked storage degrades open', async () => {
  const store = new Map();
  const storage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  };
  const key = attemptStorageKey('login', 'Person@Example.Test');
  assert.doesNotMatch(key, /person|example/i, 'raw email must not be stored');
  assert.notEqual(attemptStorageKey('login', 'a@example.test'), attemptStorageKey('login', 'b@example.test'));
  assert.notEqual(attemptStorageKey('login', 'a@example.test'), attemptStorageKey('forgot', 'a@example.test'));
  saveAttemptState('login', 'a@example.test', recordFailure({ ...EMPTY_ATTEMPT_STATE }, T0), storage);
  assert.equal(loadAttemptState('login', 'a@example.test', storage).failures, 1);
  saveAttemptState('login', 'a@example.test', recordSuccess(), storage);
  assert.equal(store.size, 0, 'success removes the persisted counter');
  store.set(attemptStorageKey('login', 'x@example.test'), '{not json');
  assert.deepEqual(loadAttemptState('login', 'x@example.test', storage), EMPTY_ATTEMPT_STATE);
  const blocked = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } };
  assert.deepEqual(loadAttemptState('login', 'x@example.test', blocked), EMPTY_ATTEMPT_STATE);
  saveAttemptState('login', 'x@example.test', recordFailure({ ...EMPTY_ATTEMPT_STATE }, T0), blocked); // must not throw
  assert.deepEqual(loadAttemptState('login', 'x@example.test', null), EMPTY_ATTEMPT_STATE);
});

await ok('generic errors do not enumerate accounts (login/signup/forgot/reset)', async () => {
  const loginErrors = [
    { message: 'Invalid login credentials', code: 'invalid_credentials' },
    { message: 'User not found', code: 'user_not_found' },
    { message: 'Email not confirmed', code: 'email_not_confirmed' },
    { message: 'some internal provider detail' },
  ];
  for (const error of loginErrors) {
    assert.equal(genericAuthError('login', error), GENERIC_LOGIN_ERROR);
    assert.doesNotMatch(genericAuthError('login', error), /not found|not confirmed|internal/i);
  }
  assert.equal(
    genericAuthError('signup', { message: 'User already registered', code: 'user_already_exists' }),
    GENERIC_SIGNUP_MESSAGE,
  );
  assert.equal(genericAuthError('forgot', { message: 'User not found' }), GENERIC_FORGOT_MESSAGE);
  assert.equal(genericAuthError('forgot', { message: 'anything else' }), GENERIC_FORGOT_MESSAGE);
  // Existence-independent guidance stays specific and helpful.
  assert.equal(genericAuthError('signup', { message: 'Password should be at least 12 characters', code: 'weak_password' }), WEAK_PASSWORD_MESSAGE);
  assert.equal(genericAuthError('reset', { message: 'Password is too weak', code: 'weak_password' }), WEAK_PASSWORD_MESSAGE);
  assert.equal(genericAuthError('login', { message: 'Request rate limit reached', status: 429 }), RATE_LIMIT_MESSAGE);
  assert.equal(genericAuthError('forgot', { code: 'over_email_send_rate_limit', status: 429 }), RATE_LIMIT_MESSAGE);
  assert.match(genericAuthError('login', { message: 'Failed to fetch' }), /Connection problem/);
  assert.doesNotMatch(genericAuthError('certificate', { message: 'relation does not exist' }), /relation/);
});

await ok('honeypot/timing are soft friction only, never a refusal', async () => {
  assert.equal(softSignalDelayMs({ honeypotValue: '', formRenderedAt: T0, submittedAt: T0 + 5_000 }), 0);
  assert.ok(softSignalDelayMs({ honeypotValue: 'https://spam.example', formRenderedAt: T0, submittedAt: T0 + 5_000 }) > 0);
  assert.ok(softSignalDelayMs({ honeypotValue: '', formRenderedAt: T0, submittedAt: T0 + 100 }) > 0);
  assert.ok(softSignalDelayMs({ honeypotValue: 'x', formRenderedAt: T0, submittedAt: T0 }) <= 5_000,
    'soft-signal delay stays a few seconds at most');
});

await ok('public forms wire throttling + honeypot + generic errors; raw provider errors not shown', async () => {
  const auth = readFileSync('src/features/auth/Auth.tsx', 'utf8');
  assert.match(auth, /loadAttemptState\(scope, identifier\)/);
  assert.match(auth, /waitMs\(attemptState, Date\.now\(\)\) > 0/);
  assert.match(auth, /recordSuccess\(\)/);
  assert.match(auth, /genericAuthError\(scope,/);
  assert.match(auth, /name=\{HONEYPOT_FIELD_NAME\}/);
  assert.doesNotMatch(auth, /setError\(\(e as Error\)\.message\)/, 'raw provider error must not reach the UI');
  const cert = readFileSync('src/features/workforce/ReputationCertificates.tsx', 'utf8');
  assert.match(cert, /loadAttemptState\('certificate',''\)/);
  assert.match(cert, /name=\{HONEYPOT_FIELD_NAME\}/);
  assert.match(cert, /genericAuthError\('certificate'/);
});

await ok('one Node 24.x statement: engines, lockfile, version files, types, CI/cert exact pin', async () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  assert.equal(pkg.engines.node, '24.x');
  assert.match(pkg.devDependencies['@types/node'], /^24\./, '@types/node aligns to Node 24');
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  assert.equal(lock.packages[''].engines.node, '24.x', 'lockfile root engines must not go stale');
  assert.match(lock.packages['node_modules/@types/node'].version, /^24\./);
  assert.equal(readFileSync('.nvmrc', 'utf8').trim(), '24');
  assert.equal(readFileSync('.node-version', 'utf8').trim(), '24');
  // CI and certification keep their exact reproducibility pin; it must sit
  // inside the 24.x range statement, not contradict it.
  const workflow = readFileSync('.github/workflows/release-validation.yml', 'utf8');
  const pins = [...workflow.matchAll(/node-version:\s*'([^']+)'/g)].map((m) => m[1]);
  assert.ok(pins.length >= 1, 'workflow pins a Node version');
  for (const pin of pins) assert.match(pin, /^24\.\d+\.\d+$/, `CI pin ${pin} must be inside 24.x`);
  assert.match(readFileSync('scripts/certify-release2431h.mjs', 'utf8'), /24\.22\.0/,
    'certification exact pin is preserved');
  const phase = readFileSync('docs/PHASE-2.45.0.md', 'utf8');
  assert.match(phase, /Node 24\.x/);
  assert.match(phase, /24\.22\.0/);
  assert.match(pkg.scripts['test:abuse-node-245'], /test-abuse-node245/);
  assert.match(pkg.scripts.test, /test:abuse-node-245/);
});

const db = await schemaDb();
try {
  const rows = async (q, p = []) => (await db.query(q, p)).rows;
  const worker = crypto.randomUUID();
  const issuer = crypto.randomUUID();
  for (const [name, id] of [['worker', worker], ['issuer', issuer]]) {
    await db.query('insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3::jsonb)',
      [id, `${name}@example.test`, JSON.stringify({ full_name: name, onboarding_intent: 'worker' })]);
  }
  const code = 'a'.repeat(32);
  await db.query(
    `insert into public.field_worker_certificates
       (worker_id,worker_name,certificate_no,verification_code,certificate_type,title,evidence_note,issued_by,public_sharing)
     values($1,'worker','FL-CERT-TEST',$2,'custom','Test certificate','Evidence note for tests',$3,true)`,
    [worker, code, issuer]);
  const asAnonFrom = async (ip) => {
    await db.exec('RESET ROLE');
    await db.query("select set_config('request.jwt.claim.sub','',false)");
    await db.query("select set_config('request.headers',$1,false)",
      [JSON.stringify({ 'x-forwarded-for': ip })]);
    await db.exec('SET ROLE anon');
  };
  const verify = async (pCode) =>
    (await rows('select public.verify_field_worker_certificate($1) result', [pCode]))[0].result;

  await ok('anonymous verification still works; hits never consume miss quota', async () => {
    await asAnonFrom('203.0.113.10');
    for (let i = 0; i < 35; i++) {
      const result = await verify(code);
      assert.equal(result.valid, true, `legitimate verification ${i + 1} must not be throttled`);
    }
  });

  await ok('miss-rate limit: 30 unavailable results per caller per window, then indistinguishable', async () => {
    await asAnonFrom('203.0.113.20');
    for (let i = 0; i < 30; i++) {
      assert.deepEqual(await verify('0'.repeat(32)), { valid: false, status: 'unavailable' });
    }
    // Even the real code is now answered with the same unavailable shape:
    // no error, no existence signal, until the window rolls.
    assert.deepEqual(await verify(code), { valid: false, status: 'unavailable' });
    assert.deepEqual(await verify('malformed'), { valid: false, status: 'unavailable' });
    // A different caller is unaffected.
    await asAnonFrom('203.0.113.21');
    assert.equal((await verify(code)).valid, true);
    assert.deepEqual(await verify('0'.repeat(32)), { valid: false, status: 'unavailable' },
      'unknown and throttled answers are indistinguishable');
  });

  await ok('bucket storage holds hashes only; helpers/table not client-accessible; old buckets pruned', async () => {
    await db.exec('RESET ROLE');
    const buckets = await rows('select scope,bucket_hash,misses from app_private.public_rpc_miss_limits');
    assert.ok(buckets.length >= 2);
    for (const bucket of buckets) assert.match(bucket.bucket_hash, /^[0-9a-f]{64}$/);
    assert.doesNotMatch(JSON.stringify(buckets), /203\.0\.113/, 'raw IP must never be stored');
    await db.query(
      `insert into app_private.public_rpc_miss_limits(scope,bucket_hash,window_start,misses)
       values('verify_field_worker_certificate',repeat('b',64),now()-interval '2 days',99)`);
    await asAnonFrom('203.0.113.30');
    await verify('0'.repeat(32));
    await db.exec('RESET ROLE');
    const pruned = await rows(
      "select count(*)::int n from app_private.public_rpc_miss_limits where bucket_hash=repeat('b',64)");
    assert.equal(pruned[0].n, 0, 'buckets older than a day are pruned');
    const privileges = await rows(`
      select has_table_privilege('anon','app_private.public_rpc_miss_limits','SELECT') anon_table,
             has_table_privilege('authenticated','app_private.public_rpc_miss_limits','SELECT') auth_table,
             has_function_privilege('anon','app_private.public_rpc_record_miss(text)','EXECUTE') anon_helper,
             has_function_privilege('authenticated','app_private.public_rpc_miss_limit_reached(text,integer)','EXECUTE') auth_helper,
             has_function_privilege('anon','public.verify_field_worker_certificate(text)','EXECUTE') anon_verify`);
    assert.deepEqual(privileges[0], {
      anon_table: false, auth_table: false, anon_helper: false, auth_helper: false, anon_verify: true,
    });
  });
} finally {
  await db.close();
}

console.log(`${passed} abuse-control/Node-alignment scenarios passed`);
