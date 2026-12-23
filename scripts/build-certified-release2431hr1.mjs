
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { releaseIdentity } from './release-evidence2431h.mjs';
import { manifestName, validateArtifact } from './deployment-evidence2431hr1.mjs';
import { signEvidence } from './hosted-release-guards2431h.mjs';

const output = process.env.FIELDLANCE_R1_BUILD_RECEIPT;
assert.ok(output && process.env.FIELDLANCE_H_SIGNING_KEY, 'A trusted signing key and new receipt output are required');
const clean = () => {
  const result = spawnSync('git', ['--no-optional-locks', 'status', '--porcelain'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.equal(result.stdout.trim(), '', 'Release signing requires the committed clean checkout');
};
clean();
const identity = releaseIdentity();
const result = spawnSync('npm', ['run', 'build'], { stdio: 'inherit' });
assert.equal(result.status, 0, 'Build failed');
clean();
assert.deepEqual(releaseIdentity(), identity, 'Source changed during the build');
const manifest = JSON.parse(readFileSync('dist/' + manifestName, 'utf8'));
assert.deepEqual(manifest.identity, identity);
assert.match(manifest.backend_project, /^[a-z0-9]{20}$/, 'Release signing requires an identified backend');
validateArtifact(manifest, 'dist');
writeFileSync(output, JSON.stringify(signEvidence({ ...manifest, updated_at: new Date().toISOString() }), null, 2) + '\n', { flag: 'wx', mode: 0o600 });
