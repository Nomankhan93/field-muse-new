// MFA + capability step-up (2.45.0 WP-3, D-245-2): capability mapping
// (incl. project-owner workspace finance gated, auditor/manager review roles
// excluded), 14-day grace logic, AAL1 denied / AAL2 allowed decisions,
// enrollment state machine against a mocked Supabase MFA API, graceful
// degradation when hosted MFA is disabled, and migration 00760 RLS.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  MFA_GRACE_MS,
  enrollTotp,
  evaluateStepUp,
  gatedCapabilityForPage,
  isMfaUnavailableError,
  isStepUpBlocking,
  loadMfaState,
  parseAalClaim,
  readOrStartGrace,
  recordMfaAudit,
  requestMfaRecovery,
  requiresStepUp,
  unenrollFactor,
  verifyTotpCode,
} from '../src/lib/mfaStepUp.ts';
import { getCapabilityContract } from '../src/app/capabilityContract.ts';
import { schemaDb } from './schema-test-db.mjs';

let passed = 0;
const ok = async (name, fn) => { await fn(); passed++; console.log('PASS', name); };
const NOW = Date.UTC(2026, 11, 24, 12, 0, 0);
const decide = (over = {}) => evaluateStepUp({
  capability: 'manageFinance', aal: 'aal1', hasVerifiedFactor: false,
  mfaAvailable: true, graceStartMs: NOW, nowMs: NOW, ...over,
});

await ok('gated capability set is exactly D-245-2', () => {
  for (const cap of ['manageFinance', 'manageAccounts', 'manageMemberships', 'managePlatformOperations', 'manageWorkspaceFinance'])
    assert.equal(requiresStepUp(cap), true, cap);
  for (const cap of ['manageSurveys', 'reviewFieldWorkers', 'reviewOrganizations', 'manageCases', 'manageAssistance', 'manageWorkspaceTeam', null, undefined, ''])
    assert.equal(requiresStepUp(cap), false, String(cap));
});

await ok('auditor/manager review roles hold no gated capability; admin/super do', () => {
  const capsFor = (platformRole, extra = {}) => getCapabilityContract({
    platformRole, staffWorkspace: true, organizationWorkspace: false,
    projectWorkspace: false, ownsWorkspaceProject: false, ...extra,
  });
  for (const role of ['auditor', 'volunteer_manager', 'ngo_manager', 'survey_manager']) {
    const caps = capsFor(role);
    for (const cap of ['manageFinance', 'manageAccounts', 'manageMemberships', 'managePlatformOperations', 'manageWorkspaceFinance'])
      assert.equal(caps[cap], false, `${role}.${cap} must be false (excluded from step-up)`);
  }
  const admin = capsFor('admin');
  assert.deepEqual(
    ['manageFinance', 'manageMemberships', 'managePlatformOperations', 'manageWorkspaceFinance'].map(c => admin[c]),
    [true, true, true, true]);
  assert.equal(admin.manageAccounts, false);
  assert.equal(capsFor('super_admin').manageAccounts, true);
});

await ok('project-owner workspace finance is gated (ownsWorkspaceProject path)', () => {
  const owner = getCapabilityContract({
    platformRole: 'volunteer', staffWorkspace: false, organizationWorkspace: true,
    projectWorkspace: false, ownsWorkspaceProject: true,
  });
  assert.equal(owner.manageWorkspaceFinance, true);
  assert.equal(requiresStepUp('manageWorkspaceFinance'), true);
  assert.equal(decide({ capability: 'manageWorkspaceFinance', hasVerifiedFactor: true }).decision, 'step-up');
  // A project manager who does not own the project has no workspace finance.
  const manager = getCapabilityContract({
    platformRole: null, staffWorkspace: false, organizationWorkspace: false,
    projectWorkspace: true, projectRole: 'project_manager', ownsWorkspaceProject: false,
  });
  assert.equal(manager.manageWorkspaceFinance, false);
});

await ok('page mapping gates finance/admin pages only', () => {
  assert.equal(gatedCapabilityForPage('Withdrawal operations', { financeManage: true, organizationWorkspace: false }), 'manageFinance');
  assert.equal(gatedCapabilityForPage('Project funding', { financeManage: true, organizationWorkspace: false }), 'manageFinance');
  assert.equal(gatedCapabilityForPage('Project funding', { financeManage: false, organizationWorkspace: true }), 'manageWorkspaceFinance');
  assert.equal(gatedCapabilityForPage('Project funding', { financeManage: false, organizationWorkspace: false }), null);
  assert.equal(gatedCapabilityForPage('Memberships', { financeManage: false, organizationWorkspace: false }), 'manageMemberships');
  assert.equal(gatedCapabilityForPage('Accounts', { financeManage: false, organizationWorkspace: false }), 'manageAccounts');
  for (const page of ['Overview', 'My profile', 'Survey projects', 'Notifications', 'Volunteers', 'Verification'])
    assert.equal(gatedCapabilityForPage(page, { financeManage: true, organizationWorkspace: true }), null, page);
});

await ok('AAL2 allowed, AAL1 with verified factor denied (step-up), ungated allowed', () => {
  assert.deepEqual(decide({ aal: 'aal2', hasVerifiedFactor: true }), { decision: 'allow', reason: 'aal2' });
  const denied = decide({ hasVerifiedFactor: true });
  assert.equal(denied.decision, 'step-up');
  assert.equal(isStepUpBlocking(denied), true);
  assert.deepEqual(decide({ capability: 'manageSurveys', hasVerifiedFactor: true }), { decision: 'allow', reason: 'not-gated' });
  // Enrolled users get no grace bypass even on day one.
  assert.equal(decide({ hasVerifiedFactor: true, graceStartMs: NOW, nowMs: NOW }).decision, 'step-up');
});

await ok('14-day enrollment grace: allowed inside, enroll-required after', () => {
  const day1 = decide({ nowMs: NOW });
  assert.equal(day1.decision, 'allow-grace');
  assert.equal(day1.graceDaysRemaining, 14);
  assert.equal(decide({ nowMs: NOW + MFA_GRACE_MS - 1 }).decision, 'allow-grace');
  const expired = decide({ nowMs: NOW + MFA_GRACE_MS });
  assert.equal(expired.decision, 'enroll-required');
  assert.equal(isStepUpBlocking(expired), true);
  // No grace start recorded yet -> starts now, never instantly expired.
  assert.equal(decide({ graceStartMs: null, nowMs: NOW }).decision, 'allow-grace');
});

await ok('hosted MFA disabled degrades gracefully, never locks out', () => {
  const d = decide({ mfaAvailable: false, hasVerifiedFactor: true, graceStartMs: NOW - MFA_GRACE_MS * 2 });
  assert.equal(d.decision, 'allow-unavailable');
  assert.match(d.message, /not enabled/);
  assert.equal(isStepUpBlocking(d), false);
});

await ok('unavailable-error classifier is narrow (negative: wrong code / network)', () => {
  assert.equal(isMfaUnavailableError({ message: 'MFA enroll is not enabled' }), true);
  assert.equal(isMfaUnavailableError({ code: 'mfa_verify_not_enabled', message: 'nope' }), true);
  assert.equal(isMfaUnavailableError({ message: 'TOTP factor is disabled' }), true);
  assert.equal(isMfaUnavailableError({ message: 'Invalid TOTP code entered' }), false);
  assert.equal(isMfaUnavailableError({ message: 'network unavailable' }), false);
  assert.equal(isMfaUnavailableError(null), false);
});

await ok('parseAalClaim reads aal1/aal2 and rejects garbage', () => {
  const jwt = (claims) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;
  assert.equal(parseAalClaim(jwt({ aal: 'aal2' })), 'aal2');
  assert.equal(parseAalClaim(jwt({ aal: 'aal1' })), 'aal1');
  assert.equal(parseAalClaim(jwt({})), null);
  assert.equal(parseAalClaim('not-a-jwt'), null);
  assert.equal(parseAalClaim(null), null);
});

await ok('grace clock persists first encounter per user', () => {
  const store = new Map();
  const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  assert.equal(readOrStartGrace(storage, 'u1', NOW), NOW);
  assert.equal(readOrStartGrace(storage, 'u1', NOW + 5000), NOW);
  assert.equal(readOrStartGrace(storage, 'u2', NOW + 5000), NOW + 5000);
  assert.equal(readOrStartGrace(null, 'u1', NOW), NOW);
});

// Mocked Supabase MFA API: full enrollment state machine.
function mockClient(overrides = {}) {
  const calls = [];
  const state = { factors: [], aal: 'aal1', ...overrides.state };
  const client = {
    calls, state,
    auth: { mfa: {
      enroll: async args => {
        calls.push(['enroll', args]);
        if (overrides.enrollError) return { data: null, error: overrides.enrollError };
        const factor = { id: 'factor-1', factor_type: 'totp', status: 'unverified', friendly_name: args.friendlyName };
        state.factors.push(factor);
        return { data: { id: factor.id, totp: { qr_code: 'data:image/svg+xml;base64,QR', secret: 'SECRET123', uri: 'otpauth://totp/x' } }, error: null };
      },
      challenge: async args => { calls.push(['challenge', args]); return { data: { id: 'challenge-1' }, error: null }; },
      verify: async args => {
        calls.push(['verify', args]);
        if (args.code !== '123456') return { data: null, error: { message: 'Invalid TOTP code entered' } };
        const factor = state.factors.find(f => f.id === args.factorId);
        if (factor) factor.status = 'verified';
        state.aal = 'aal2';
        return { data: {}, error: null };
      },
      listFactors: async () => overrides.listError
        ? { data: null, error: overrides.listError }
        : { data: { all: state.factors, totp: state.factors }, error: null },
      unenroll: async args => {
        calls.push(['unenroll', args]);
        state.factors = state.factors.filter(f => f.id !== args.factorId);
        return { data: {}, error: null };
      },
      getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: state.aal, nextLevel: state.factors.some(f => f.status === 'verified') ? 'aal2' : 'aal1' }, error: null }),
    } },
    from: table => ({
      insert: async row => {
        calls.push(['insert', table, row]);
        return { error: overrides.insertError ?? null };
      },
    }),
  };
  return client;
}

await ok('enrollment state machine: enroll -> verify -> AAL2, wrong code rejected', async () => {
  const client = mockClient();
  let mfa = await loadMfaState(client);
  assert.equal(mfa.available, true);
  assert.equal(mfa.hasVerifiedFactor, false);
  assert.equal(mfa.aal, 'aal1');
  const enrollment = await enrollTotp(client);
  assert.equal(enrollment.factorId, 'factor-1');
  assert.match(enrollment.qrCode, /^data:/);
  assert.equal(enrollment.secret, 'SECRET123');
  await assert.rejects(() => verifyTotpCode(client, enrollment.factorId, '000000'), /Invalid TOTP/);
  await assert.rejects(() => verifyTotpCode(client, enrollment.factorId, '12345'), /6-digit/);
  await verifyTotpCode(client, enrollment.factorId, '123456');
  mfa = await loadMfaState(client);
  assert.equal(mfa.hasVerifiedFactor, true);
  assert.equal(mfa.aal, 'aal2');
  assert.equal(decide({ aal: mfa.aal, hasVerifiedFactor: mfa.hasVerifiedFactor }).decision, 'allow');
  await unenrollFactor(client, 'factor-1');
  assert.equal((await loadMfaState(client)).factors.length, 0);
});

await ok('step-up: AAL1 session with verified factor verifies to AAL2', async () => {
  const client = mockClient({ state: { factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }], aal: 'aal1' } });
  const mfa = await loadMfaState(client);
  assert.equal(decide({ aal: mfa.aal, hasVerifiedFactor: mfa.hasVerifiedFactor }).decision, 'step-up');
  await verifyTotpCode(client, 'f1', '123456');
  assert.equal((await loadMfaState(client)).aal, 'aal2');
});

await ok('hosted MFA disabled: loadMfaState reports unavailable, enroll error surfaces clearly', async () => {
  const disabled = { message: 'MFA enroll is not enabled', code: 'mfa_enroll_not_enabled' };
  const client = mockClient({ listError: disabled, enrollError: disabled });
  const mfa = await loadMfaState(client);
  assert.equal(mfa.available, false);
  assert.match(mfa.unavailableMessage, /not enabled on the hosted auth service/);
  await assert.rejects(() => enrollTotp(client), /not enabled/);
  // A non-MFA list failure is an error, not silent unavailability.
  const broken = mockClient({ listError: { message: 'connection reset' } });
  await assert.rejects(() => loadMfaState(broken), /connection reset/);
});

await ok('audit is best-effort; recovery request failure is explicit', async () => {
  const client = mockClient();
  assert.equal(await recordMfaAudit(client, 'u1', 'step_up', 'manageFinance'), true);
  assert.deepEqual(client.calls.at(-1), ['insert', 'mfa_audit_events', { user_id: 'u1', event_type: 'step_up', capability: 'manageFinance' }]);
  const noTable = mockClient({ insertError: { message: 'relation "public.mfa_audit_events" does not exist' } });
  assert.equal(await recordMfaAudit(noTable, 'u1', 'enrolled'), false);
  await requestMfaRecovery(client, 'u1', 'lost phone');
  assert.equal(client.calls.at(-1)[1], 'mfa_recovery_requests');
  await assert.rejects(() => requestMfaRecovery(noTable, 'u1', 'lost'), /could not be filed.*administrator/s);
});

await ok('AppShell + panel wiring present, capabilityContract untouched', () => {
  const shell = readFileSync('src/app/AppShell.tsx', 'utf8');
  assert.match(shell, /gatedCapabilityForPage\(page/);
  assert.match(shell, /isStepUpBlocking\(mfaDecision\)/);
  assert.match(shell, /Security \(MFA\)/);
  assert.match(shell, /allow-grace/);
  const panel = readFileSync('src/features/auth/MfaSecurityPanel.tsx', 'utf8');
  assert.match(panel, /enrollTotp/);
  assert.match(panel, /verifyTotpCode/);
  assert.match(panel, /unenrollFactor/);
  assert.match(panel, /requestMfaRecovery/);
  const config = readFileSync('supabase/config.toml', 'utf8');
  assert.match(config, /\[auth\.mfa\.totp\][\s\S]*?enroll_enabled = true/);
  assert.match(config, /\[auth\.mfa\.totp\][\s\S]*?verify_enabled = true/);
});

// Migration 00760 against the full schema.
const db = await schemaDb();
try {
  const ids = { admin: 'b2450000-0000-4000-8000-000000000001', user: 'b2450000-0000-4000-8000-000000000002', other: 'b2450000-0000-4000-8000-000000000003' };
  const rows = async (q, p = []) => (await db.query(q, p)).rows;
  async function as(id, aal = 'aal1') {
    await db.exec('RESET ROLE');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id ?? '']);
    await db.query("select set_config('request.jwt.claims',$1,false)", [id ? JSON.stringify({ sub: id, aal }) : '']);
    await db.exec(`SET ROLE ${id ? 'authenticated' : 'anon'}`);
  }
  for (const [name, id] of Object.entries(ids))
    await db.query('insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3::jsonb)', [id, `${name}@example.test`, JSON.stringify({ full_name: name })]);
  await db.query("update public.accounts set platform_role='admin' where id=$1", [ids.admin]);

  await ok('00760 tables exist with RLS; jwt_aal reads the claim', async () => {
    await db.exec('RESET ROLE');
    const tables = await rows(`select relname, relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and relname in ('mfa_audit_events','mfa_recovery_requests') order by relname`);
    assert.deepEqual(tables.map(t => [t.relname, t.relrowsecurity]),
      [['mfa_audit_events', true], ['mfa_recovery_requests', true]]);
    await as(ids.user, 'aal2');
    assert.equal((await rows('select app_private.jwt_aal() aal'))[0].aal, 'aal2');
    await as(ids.user, 'aal1');
    assert.equal((await rows('select app_private.jwt_aal() aal'))[0].aal, 'aal1');
  });

  await ok('audit: own insert/read only, admin reads all, no update/delete, anon denied', async () => {
    await as(ids.user);
    await db.query("insert into public.mfa_audit_events(user_id,event_type,capability) values($1,'step_up','manageFinance')", [ids.user]);
    assert.equal((await rows('select * from public.mfa_audit_events')).length, 1);
    await assert.rejects(
      () => db.query("insert into public.mfa_audit_events(user_id,event_type) values($1,'enrolled')", [ids.other]),
      /row-level security/);
    await assert.rejects(() => db.query("update public.mfa_audit_events set event_type='enrolled'"), /permission denied/);
    await as(ids.other);
    assert.equal((await rows('select * from public.mfa_audit_events')).length, 0);
    await as(ids.admin);
    assert.equal((await rows('select * from public.mfa_audit_events')).length, 1);
    await as(null);
    await assert.rejects(() => rows('select * from public.mfa_audit_events'), /permission denied/);
  });

  await ok('recovery: one pending per user, admin review only', async () => {
    await as(ids.user);
    const [req] = await rows("insert into public.mfa_recovery_requests(user_id,reason) values($1,'lost phone') returning id,status", [ids.user]);
    assert.equal(req.status, 'pending');
    await assert.rejects(
      () => db.query("insert into public.mfa_recovery_requests(user_id,reason) values($1,'again')", [ids.user]),
      /mfa_recovery_one_pending_per_user/);
    // User cannot approve their own request (no update policy for non-admin).
    await db.query("update public.mfa_recovery_requests set status='approved',reviewed_by=$1 where id=$2", [ids.user, req.id]);
    assert.equal((await rows('select status from public.mfa_recovery_requests where id=$1', [req.id]))[0].status, 'pending');
    await as(ids.other);
    assert.equal((await rows('select * from public.mfa_recovery_requests')).length, 0);
    await as(ids.admin);
    await db.query("update public.mfa_recovery_requests set status='approved',reviewed_by=$1,reviewed_at=now() where id=$2", [ids.admin, req.id]);
    assert.equal((await rows('select status from public.mfa_recovery_requests where id=$1', [req.id]))[0].status, 'approved');
  });
} finally {
  await db.close();
}

console.log(`mfa-245: ${passed} PASS`);
