
import assert from 'node:assert/strict';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { release } from './release-evidence2431h.mjs';
import { fresh, sha256 } from './hosted-release-guards2431h.mjs';

export const manifestName = 'fieldlance-release.json';

export function artifactFiles(root, parent = '') {
  return readdirSync(join(root, parent)).flatMap(name => {
    if (!parent && (name === manifestName || name === '.vite')) return [];
    const path = parent ? parent + '/' + name : name;
    assert.match(path, /^[a-zA-Z0-9._/-]+$/);
    assert.ok(path.split('/').every(part => !part.startsWith('.')), 'Hidden payload paths are not deployable');
    const stat = lstatSync(join(root, path));
    if (stat.isDirectory()) return artifactFiles(root, path);
    assert.ok(stat.isFile(), 'Unexpected non-regular artifact input: ' + path);
    return [{ path, size: stat.size, sha256: sha256(readFileSync(join(root, path))) }];
  }).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}

export function validateArtifact(manifest, root) {
  const files = artifactFiles(root);
  assert.deepEqual(manifest.files, files, 'Artifact files or their digests differ');
  assert.equal(manifest.artifact_sha256, sha256(JSON.stringify(files)), 'Artifact digest differs');
}

export function validatePromotion(build, database, acceptance, expectation, now = Date.now()) {
  for (const evidence of [build, database, acceptance]) {
    assert.equal(evidence.release, release);
    fresh(evidence.updated_at, now);
  }
  assert.equal(build.kind, 'immutable-frontend-build');
  assert.equal(database.kind, 'applied-database-release');
  assert.equal(acceptance.kind, 'staging-role-acceptance');
  assert.equal(acceptance.status, 'PASS');
  assert.equal(database.status, 'PASS');
  assert.deepEqual(build.identity, expectation.identity, 'Wrong frontend revision or source fingerprint');
  assert.deepEqual(database.identity, build.identity, 'Database migration compatibility is unverified');
  assert.match(expectation.project, /^[a-z0-9]{20}$/);
  assert.equal(build.backend_project, expectation.project, 'Wrong frontend backend project');
  assert.equal(database.project, expectation.project, 'Wrong database project');
  assert.equal(database.artifact_sha256, build.artifact_sha256, 'Database receipt is bound to different frontend bytes');
  assert.equal(acceptance.backend_project, expectation.staging_project, 'Wrong staging backend project');
  assert.match(expectation.staging_project, /^[a-z0-9]{20}$/);
  assert.notEqual(expectation.staging_project, expectation.project, 'Role acceptance must use an isolated backend');
  assert.equal(acceptance.artifact_sha256, build.artifact_sha256, 'Staged deployment has different release bytes');
  assert.match(acceptance.workflow_artifact_sha256, /^[a-f0-9]{64}$/, 'Missing independently built isolated role-test artifact digest');
  assert.equal(acceptance.origin, expectation.origin, 'Unapproved staged artifact URL');
  assert.deepEqual(acceptance.identity, build.identity);
  assert.equal(database.actual_migration_head, build.identity.migration_head, 'Required migration head has not been applied');
  assert.equal(database.applied_migrations_sha256, build.identity.migrations_sha256, 'Required migration bytes are unverified');
  assert.match(build.artifact_sha256, /^[a-f0-9]{64}$/);
  assert.ok(Array.isArray(build.files) && build.files.some(file => file.path === 'index.html'));
  const unique = new Set();
  for (const file of build.files) {
    assert.match(file.path, /^[a-zA-Z0-9._/-]+$/);
    assert.ok(file.path.split('/').every(part => part && !part.startsWith('.')));
    assert.ok(!unique.has(file.path));
    unique.add(file.path);
    assert.match(file.sha256, /^[a-f0-9]{64}$/);
    assert.ok(Number.isSafeInteger(file.size) && file.size >= 0);
  }
  assert.equal(sha256(JSON.stringify(build.files)), build.artifact_sha256);
  assert.deepEqual(acceptance.workflows, ['finance', 'manager', 'worker', 'cross-tenant-denial', 'offline-sync']);
}
