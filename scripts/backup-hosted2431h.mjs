
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileEvidence, release } from './release-evidence2431h.mjs';
import { directTarget, inventoryQuery, inventorySearchPathSql, migrationSnapshot, pgEnv, pgTool, signEvidence, snapshotPlan } from './hosted-release-guards2431h.mjs';

const outputArg = process.argv.find(arg => arg.startsWith('--output-dir='));
assert.ok(outputArg?.slice('--output-dir='.length), 'Provide a secure backup directory outside the repository');
const outputRoot = resolve(outputArg.slice('--output-dir='.length));
process.umask(0o077);
mkdirSync(outputRoot, { recursive: true, mode: 0o700 });
const root = realpathSync(outputRoot);
const relation = relative(realpathSync('.'), root);
assert.ok(isAbsolute(relation) || relation === '..' || relation.startsWith('..' + sep), 'Backup output must be outside the repository');

const project = process.env.FIELDLANCE_H_PROJECT_REF;
const target = directTarget(process.env.FIELDLANCE_H_DIRECT_DATABASE_URL, project);
assert.ok(process.env.FIELDLANCE_H_SIGNING_KEY, 'Backup evidence requires a trusted signing key');
const output = mkdtempSync(resolve(root, 'fieldlance-h-'));
const archive = resolve(output, 'database.dump');
const session = spawn('psql', [target, '-XqAt', '-v', 'ON_ERROR_STOP=1'], { env: pgEnv(), stdio: ['pipe', 'pipe', 'ignore'] });
const exit = once(session, 'close');
exit.catch(() => {});
session.stdin.on('error', () => {});
const lines = createInterface({ input: session.stdout })[Symbol.asyncIterator]();
try {
  session.stdin.write('begin isolation level repeatable read read only;\nselect pg_export_snapshot();\n' + inventorySearchPathSql + inventoryQuery + '\n');
  const snapshot = await Promise.race([lines.next().then(line => line.value), exit.then(() => undefined)]);
  assert.match(snapshot, /^[0-9A-F-]+$/i, 'Snapshot export failed');
  const inventory = JSON.parse((await lines.next()).value);
  snapshotPlan(inventory.history, migrationSnapshot());
  pgTool('pg_dump', [target, '--format=custom', '--no-tablespaces', '--snapshot=' + snapshot, '--file=' + archive]);
  const file = await fileEvidence(archive);
  session.stdin.end('commit;\n');
  assert.equal((await exit)[0], 0, 'Snapshot session failed');
  const evidence = {
    release, kind: 'snapshot-backup', project, target, inventory, archive: file, updated_at: new Date().toISOString(),
  };
  const path = resolve(output, 'backup-manifest.json');
  writeFileSync(path, JSON.stringify(signEvidence(evidence), null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  console.log('Verified dump capture complete. Manifest: ' + path);
} finally {
  session.stdin.end();
  if (session.exitCode === null) session.kill();
}
