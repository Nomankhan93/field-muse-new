
import assert from 'node:assert/strict';
import { releaseIdentity } from './release-evidence2431h.mjs';
import { readSigned, sha256 } from './hosted-release-guards2431h.mjs';
import { manifestName, validatePromotion } from './deployment-evidence2431hr1.mjs';

const value = process.env.FIELDLANCE_H_PRODUCTION_ORIGIN;
const url = new URL(value);
assert.equal(url.protocol,'https:');
assert.equal(url.origin,value);
const build = readSigned(process.env.FIELDLANCE_R1_BUILD_RECEIPT);
const database = readSigned(process.env.FIELDLANCE_R1_DATABASE_RECEIPT);
const acceptance = readSigned(process.env.FIELDLANCE_R1_STAGING_RECEIPT);
validatePromotion(build, database, acceptance, {
  identity: releaseIdentity(), project: process.env.FIELDLANCE_H_PROJECT_REF,
  staging_project: process.env.FIELDLANCE_R1_STAGING_PROJECT, origin: value,
});

async function read(path) {
  const response = await fetch(new URL('/' + path, url), {
    redirect: 'error', headers: { 'cache-control': 'no-cache' }, signal: AbortSignal.timeout(30000),
  });
  assert.equal(response.status, 200, 'Unexpected response for ' + path);
  return Buffer.from(await response.arrayBuffer());
}

const manifest = JSON.parse((await read(manifestName)).toString('utf8'));
const { updated_at, ...publicBuild } = build;
assert.deepEqual(manifest, publicBuild, 'Served release manifest differs from the trusted build receipt');
for (const file of build.files) {
  const bytes = await read(file.path);
  assert.equal(bytes.length, file.size, 'Served artifact length differs for ' + file.path);
  assert.equal(sha256(bytes), file.sha256, 'Served artifact bytes differ for ' + file.path);
}
console.log('PASS staged artifact and signed database/role evidence. No deployment operation was performed.');
