import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  AUTH_LINK_EXPIRED_MESSAGE,
  AUTH_LINK_WRONG_BROWSER_MESSAGE,
  parseAuthCallback,
  processAuthCallback,
} from '../src/features/auth/authCallback.ts';

let passed = 0;
const ok = (name, fn) => Promise.resolve()
  .then(fn)
  .then(() => { passed++; console.log('PASS ' + name); });

const session = { user: { id: 'user-1' }, access_token: 'a', refresh_token: 'r' };
function mockAuth(overrides = {}) {
  const calls = [];
  return {
    calls,
    async exchangeCodeForSession(code) {
      calls.push(['exchange', code]);
      return overrides.exchange ?? { data: { session, redirectType: null }, error: null };
    },
    async verifyOtp(params) {
      calls.push(['verifyOtp', params]);
      return overrides.verify ?? { data: { session }, error: null };
    },
    async setSession(params) {
      calls.push(['setSession', params]);
      return overrides.set ?? { data: { session }, error: null };
    },
  };
}

await ok('client is PKCE with explicit callback handling, storage key unchanged', () => {
  const client = readFileSync('src/lib/supabase/client.ts', 'utf8');
  assert.match(client, /flowType: "pkce"/);
  assert.match(client, /detectSessionInUrl: false/);
  assert.doesNotMatch(client, /storageKey/);
});

await ok('no callback params is a no-op and never calls auth', async () => {
  const auth = mockAuth();
  assert.deepEqual(parseAuthCallback('', ''), { kind: 'none' });
  assert.deepEqual(await processAuthCallback(auth, '', '', 'root'), { status: 'none' });
  assert.equal(auth.calls.length, 0);
});

await ok('code on /auth/callback exchanges for a signed-in session', async () => {
  const auth = mockAuth();
  const result = await processAuthCallback(auth, '?code=abc123', '', 'auth_callback');
  assert.equal(result.status, 'signed_in');
  assert.deepEqual(auth.calls, [['exchange', 'abc123']]);
});

await ok('code with recovery redirect type lands on the reset form', async () => {
  const auth = mockAuth({ exchange: { data: { session, redirectType: 'recovery' }, error: null } });
  const result = await processAuthCallback(auth, '?code=rec1', '', 'auth_callback');
  assert.equal(result.status, 'recovery');
});

await ok('code landing on /reset is recovery even without redirect type', async () => {
  const auth = mockAuth();
  const result = await processAuthCallback(auth, '?code=rec2', '', 'reset');
  assert.equal(result.status, 'recovery');
});

await ok('missing code verifier is a handled wrong-browser error, not a crash', async () => {
  const auth = mockAuth({
    exchange: { data: { session: null }, error: { message: 'PKCE code verifier not found in storage.' } },
  });
  const result = await processAuthCallback(auth, '?code=other-device', '', 'reset');
  assert.equal(result.status, 'error');
  assert.equal(result.message, AUTH_LINK_WRONG_BROWSER_MESSAGE);
});

await ok('expired code is refused with the generic expired message', async () => {
  const auth = mockAuth({
    exchange: { data: { session: null }, error: { message: 'invalid request', code: 'otp_expired' } },
  });
  const result = await processAuthCallback(auth, '?code=stale', '', 'auth_callback');
  assert.equal(result.status, 'error');
  assert.equal(result.message, AUTH_LINK_EXPIRED_MESSAGE);
});

await ok('token_hash recovery verifies via verifyOtp, never code exchange', async () => {
  const auth = mockAuth();
  const result = await processAuthCallback(auth, '?token_hash=hash1&type=recovery', '', 'reset');
  assert.equal(result.status, 'recovery');
  assert.deepEqual(auth.calls, [['verifyOtp', { token_hash: 'hash1', type: 'recovery' }]]);
});

await ok('token_hash signup verifies as signed_in', async () => {
  const auth = mockAuth();
  const result = await processAuthCallback(auth, '?token_hash=hash2&type=signup', '', 'auth_callback');
  assert.equal(result.status, 'signed_in');
});

await ok('token_hash with unknown type is refused without calling auth', async () => {
  const auth = mockAuth();
  const result = await processAuthCallback(auth, '?token_hash=hash3&type=admin', '', 'auth_callback');
  assert.equal(result.status, 'error');
  assert.equal(auth.calls.length, 0);
});

await ok('expired token_hash is refused', async () => {
  const auth = mockAuth({ verify: { data: { session: null }, error: { message: 'otp expired' } } });
  const result = await processAuthCallback(auth, '?token_hash=hash4&type=recovery', '', 'reset');
  assert.equal(result.status, 'error');
  assert.equal(result.message, AUTH_LINK_EXPIRED_MESSAGE);
});

await ok('legacy implicit recovery hash still works via setSession', async () => {
  const auth = mockAuth();
  const result = await processAuthCallback(
    auth, '', '#access_token=at&refresh_token=rt&type=recovery', 'reset',
  );
  assert.equal(result.status, 'recovery');
  assert.deepEqual(auth.calls, [['setSession', { access_token: 'at', refresh_token: 'rt' }]]);
});

await ok('redirect error params surface without calling auth', async () => {
  const auth = mockAuth();
  const result = await processAuthCallback(
    auth, '', '#error=access_denied&error_code=otp_expired&error_description=Email+link+has+expired', 'reset',
  );
  assert.equal(result.status, 'error');
  assert.match(result.message, /has expired/);
  assert.equal(auth.calls.length, 0);
});

await ok('identical callback is spent once (StrictMode/remount safe)', async () => {
  const auth = mockAuth();
  const [a, b] = await Promise.all([
    processAuthCallback(auth, '?code=once-only', '', 'auth_callback'),
    processAuthCallback(auth, '?code=once-only', '', 'auth_callback'),
  ]);
  assert.equal(a.status, 'signed_in');
  assert.equal(b.status, 'signed_in');
  assert.equal(auth.calls.length, 1);
});

await ok('App consumes the callback and routes recovery to /reset', () => {
  const app = readFileSync('src/app/App.tsx', 'utf8');
  assert.match(app, /processAuthCallback\(db\.auth,location\.search,location\.hash/);
  assert.match(app, /result\.status==="recovery"/);
  assert.match(app, /rememberRecoveryUser\(result\.session\.user\.id\)/);
  assert.match(app, /setRecoveryRequested\(false\)/);
});

console.log(`pkce-auth-callback: ${passed} PASS`);
