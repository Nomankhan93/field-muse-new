import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  revokeSessions,
  revokeOtherSessions,
  revokeAllSessions,
} from '../src/lib/sessionRevocation.ts';

// SEC-06 (2.45.0 WP-2): session revocation scopes, incl. negative case —
// a failed revocation must surface, never report silent success.
let passed = 0;
const ok = async (name, fn) => { await fn(); passed++; console.log('PASS', name); };

const fakeClient = (error = null) => {
  const calls = [];
  return {
    calls,
    auth: {
      signOut: async options => { calls.push(options); return { error }; },
    },
  };
};

await ok('others scope revokes other sessions only', async () => {
  const client = fakeClient();
  await revokeOtherSessions(client);
  assert.deepEqual(client.calls, [{ scope: 'others' }]);
});

await ok('global scope revokes all sessions including this device', async () => {
  const client = fakeClient();
  await revokeAllSessions(client);
  assert.deepEqual(client.calls, [{ scope: 'global' }]);
});

await ok('local scope remains available for ordinary sign-out', async () => {
  const client = fakeClient();
  await revokeSessions(client, 'local');
  assert.deepEqual(client.calls, [{ scope: 'local' }]);
});

await ok('failed revocation throws instead of silent success (negative)', async () => {
  const client = fakeClient({ message: 'network unavailable' });
  await assert.rejects(() => revokeOtherSessions(client), /network unavailable/);
});

await ok('AppShell wires others/global with confirmation, local stays default', () => {
  const shell = readFileSync('src/app/AppShell.tsx', 'utf8');
  assert.match(shell, /revokeOtherSessions\(db!\)/);
  assert.match(shell, /Sign out other devices/);
  assert.match(shell, /logout\('global'\)/);
  assert.match(shell, /async function logout\(scope: SignOutScope = 'local'\)/);
  assert.doesNotMatch(shell, /onClick=\{logout\}/);
});

console.log(`session-revocation-245: ${passed}/5 PASS`);
