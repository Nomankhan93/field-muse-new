
import assert from 'node:assert/strict';
import { lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileEvidence } from './release-evidence2431h.mjs';

function files(root, relative = '') {
  return readdirSync(join(root, relative)).sort().flatMap(name => {
    const path = join(relative, name);
    const stat = lstatSync(join(root, path));
    assert.ok(stat.isDirectory() || stat.isFile(), 'Unexpected link or special file in recovered objects');
    return stat.isDirectory() ? files(root, path) : [path];
  });
}

export async function verifyRecoveredObjects(directory, expected) {
  assert.ok(lstatSync(directory).isDirectory(), 'Recovered object root must be a directory');
  const paths = files(directory);
  assert.deepEqual([...paths].sort(), expected.map(item => item.path).sort(), 'Recovered object paths differ from the approved inventory');
  for (const item of expected) {
    const actual = await fileEvidence(join(directory, item.path));
    assert.equal(actual.size, item.size, 'Recovered object size differs');
    assert.equal(actual.sha256, item.sha256, 'Recovered object checksum differs');
  }
  return paths.length;
}
