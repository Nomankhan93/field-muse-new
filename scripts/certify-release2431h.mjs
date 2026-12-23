
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { release, releaseIdentity } from './release-evidence2431h.mjs';
import { certificationPlan, signEvidence } from './hosted-release-guards2431h.mjs';

if (process.versions.node !== '24.22.0') throw new Error('Phase H certification requires Node 24.22.0. Found ' + process.versions.node);
const reportArg = process.argv.find(arg => arg.startsWith('--report-dir='));
const dir = resolve(reportArg?.slice('--report-dir='.length) || '.fieldlance-certification/' + release);
mkdirSync(dir, { recursive: true });
const report = resolve(dir, 'local-certification.json');
const identity = releaseIdentity();
const results = [];
assert.ok(!existsSync(report) && !existsSync(resolve(dir, 'signed-local-certification.json')), 'Use a new report directory to preserve earlier certification evidence');

function record(status) {
  const temp = report + '.' + process.pid + '.tmp';
  const evidence = {
    release, identity, status, scope: 'local-full-certification', node: process.versions.node,
    updated_at: new Date().toISOString(), results,
  };
  writeFileSync(temp, JSON.stringify(evidence, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  renameSync(temp, report);
  if (status === 'PASS' && process.env.FIELDLANCE_H_SIGNING_KEY) {
    const signed = resolve(dir, 'signed-local-certification.json');
    const envelope = signEvidence(evidence);
    writeFileSync(temp, JSON.stringify(envelope, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    renameSync(temp, signed);
  }
}

writeFileSync(report, '', { flag: 'wx', mode: 0o600 });
record('RUNNING');
for (const label of certificationPlan) {
  const [command, ...args] = label.split(' ');
  const started_at = new Date().toISOString();
  console.log('\n===== ' + label + ' =====');
  const result = spawnSync(command, args, { stdio: 'inherit' });
  results.push({
    command: label, started_at, finished_at: new Date().toISOString(),
    exit_code: result.status ?? -1, signal: result.signal ?? null, error: result.error?.message,
  });
  record('RUNNING');
}

try {
  assert.deepEqual(releaseIdentity(), identity, 'Release source changed during certification');
  const failed = results.filter(result => result.exit_code !== 0);
  assert.equal(failed.length, 0, 'Failed gates: ' + failed.map(result => result.command).join(', '));
} catch (error) {
  record('FAIL');
  throw error;
}
try {
  record('PASS');
} catch (error) {
  record('FAIL');
  throw error;
}
console.log('\nPASS FieldLance Phase H local full certification. Evidence: ' + report);
