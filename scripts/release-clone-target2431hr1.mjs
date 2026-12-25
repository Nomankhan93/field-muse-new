
import assert from 'node:assert/strict';
import { release } from './release-evidence2431h.mjs';
import { fresh, literal, query } from './hosted-release-guards2431h.mjs';

export const cloneBaselines = Object.freeze({'20261013000600':89,'20261013000650':94,'20261013000700':99});
export const cloneHead = '20261013000800';
export const clonePolicy = 'J1-R1-C-v2';
export function validateClonePlan(approval, identity, plan) {
  assert.equal(approval.policy, clonePolicy);
  assert.deepEqual(approval.identity, identity, 'Clone approval belongs to different source');
  assert.equal(plan.applied.at(-1), approval.source_migration_head);
  assert.equal(plan.applied.length, cloneBaselines[approval.source_migration_head]);
  assert.equal(plan.pending.length, 109 - plan.applied.length);
  assert.equal(plan.pending.at(-1)?.version, cloneHead);
  assert.deepEqual(approval.pending, plan.pending, 'Signed pending migration bytes differ');
}

export function validateCloneTarget(value, approval, now = Date.now()) {
  assert.equal(approval.release, release);
  assert.equal(approval.kind, 'sanitized-clone-approval');
  assert.ok(Object.hasOwn(cloneBaselines, approval.source_migration_head), 'Unsupported clone baseline');
  assert.equal(approval.target_migration_head, cloneHead);
  assert.equal(approval.policy, clonePolicy);
  assert.equal(approval.scope, 'apply-' + approval.source_migration_head.slice(-5) + '-to-00800');
  fresh(approval.updated_at, now);
  assert.match(approval.rehearsal_id, /^[a-f0-9]{32}$/);
  assert.match(approval.challenge, /^[a-f0-9]{64}$/);
  assert.match(approval.source_project, /^[a-z0-9]{20}$/);
  assert.match(approval.history_sha256, /^[a-f0-9]{64}$/);
  assert.match(approval.snapshot_sha256, /^[a-f0-9]{64}$/);
  assert.match(approval.owner, /^[a-z_][a-z0-9_]{0,62}$/);
  assert.ok(!['postgres','supabase_admin','service_role','anon','authenticated'].includes(approval.owner), 'Use a disposable database owner role');
  const url = new URL(value);
  assert.equal(url.protocol, 'postgresql:');
  assert.equal(url.hostname, '127.0.0.1', 'Clone must use its dedicated loopback address');
  assert.ok(url.port && !url.password && !url.hash);
  assert.equal(url.search, '?sslmode=disable');
  assert.equal(url.pathname, '/fieldlance_clone_' + approval.rehearsal_id);
  assert.equal(url.username, approval.owner);
  assert.equal(url.href, approval.target, 'Clone endpoint differs from signed approval');
  return url.href;
}

export function cloneIdentityPredicate(approval) {
  return "current_database() = " + literal('fieldlance_clone_' + approval.rehearsal_id)
    + " and current_user = " + literal(approval.owner)
    + " and pg_get_userbyid((select datdba from pg_database where datname=current_database())) = " + literal(approval.owner)
    + " and inet_server_addr() = inet '127.0.0.1'"
    + " and current_setting('fieldlance.clone_challenge', true) = " + literal(approval.challenge);
}

export function verifyCloneInstance(target, approval) {
  assert.equal(query(target, 'select (' + cloneIdentityPredicate(approval) + ') is true;'), 't', 'Disposable clone identity or ownership check failed');
}

// 00630 installs a validated constraint before classifying existing paid snapshots.
// Never silently substitute migration bytes or modify existing rows to bypass it.
const legacyPaidSnapshotPredicate = "work_mode='paid' and compensation_snapshot_version is not null";
export function assertCloneBaselineCompatible(baseline, runQuery) {
  assert.ok(Object.hasOwn(cloneBaselines, baseline), 'Unsupported clone baseline');
  if (baseline !== '20261013000600') return;
  const result = runQuery('select count(*) from public.work_opportunities where ' + legacyPaidSnapshotPredicate + ';');
  assert.equal(result, '0', 'LEGACY_00630_BLOCKED: affected 00600 population requires independently approved compatibility strategy');
}
export function cloneCompatibilityGuardSql(baseline) {
  assert.ok(Object.hasOwn(cloneBaselines, baseline), 'Unsupported clone baseline');
  if (baseline !== '20261013000600') return '';
  return 'do $legacy00630$ begin if exists (select 1 from public.work_opportunities where ' + legacyPaidSnapshotPredicate + ") then raise exception 'LEGACY_00630_BLOCKED: affected 00600 population'; end if; end $legacy00630$;\n";
}
