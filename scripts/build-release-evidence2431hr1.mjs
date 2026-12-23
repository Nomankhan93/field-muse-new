
import { writeFileSync } from 'node:fs';
import { loadEnv } from 'vite';
import { release, releaseIdentity } from './release-evidence2431h.mjs';
import { sha256 } from './hosted-release-guards2431h.mjs';
import { artifactFiles, manifestName, validateArtifact } from './deployment-evidence2431hr1.mjs';

const source = loadEnv('production', process.cwd(), 'VITE_').VITE_SUPABASE_URL;
const host = source ? new URL(source).hostname : '';
const backend = host.match(/^([a-z0-9]{20})\.supabase\.co$/)?.[1] ?? null;
const files = artifactFiles('dist');
const identity = releaseIdentity();
const manifest = {
  release, kind: 'immutable-frontend-build', identity, backend_project: backend,
  artifact_sha256: sha256(JSON.stringify(files)), files,
};
validateArtifact(manifest, 'dist');
writeFileSync('dist/' + manifestName, JSON.stringify(manifest) + '\n');

console.log('Frontend artifact digest ' + manifest.artifact_sha256);
