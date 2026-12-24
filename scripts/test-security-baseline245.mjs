import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

// Release 2.45.0 WP-1 security baseline: SEC-03 (bundled MapLibre, no CDN in
// CSP) and SEC-04 (frontend env allowlist). Negative cases are the point:
// a CDN origin or a non-allowlisted VITE_* variable must fail closed.
let passed = 0;
const ok = (name, fn) => { fn(); passed++; console.log('PASS', name); };
const read = p => readFileSync(p, 'utf8');

ok('SEC-03 maplibre-gl is exact-pinned and bundled, not CDN-loaded', () => {
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(pkg.dependencies?.['maplibre-gl'], '6.11.2');
  assert.equal(lock.packages?.['node_modules/maplibre-gl']?.version, '6.11.2');
  const mapUi = read('src/features/maps/FieldOperationsMap.tsx');
  assert.match(mapUi, /import\("maplibre-gl"\)/);
  assert.match(mapUi, /import "maplibre-gl\/dist\/maplibre-gl\.css"/);
  assert.doesNotMatch(mapUi, /unpkg|cdn\.|@vite-ignore/);
});

ok('SEC-03 CSP allows no third-party script/style origin', () => {
  const vercel = JSON.parse(read('vercel.json'));
  const csp = vercel.headers.find(h => h.source === '/(.*)').headers
    .find(h => h.key === 'Content-Security-Policy').value;
  assert.doesNotMatch(csp, /unpkg/);
  assert.match(csp, /script-src 'self';/);
  assert.match(csp, /style-src 'self' 'unsafe-inline';/);
  // Tiles remain the only map-related remote origin (data, not code).
  assert.match(csp, /https:\/\/tiles\.openfreemap\.org/);
});

ok('SEC-03 no source file references a CDN script/style host', () => {
  const walk = dir => readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]);
  for (const file of walk('src')) {
    if (!/\.(ts|tsx|css|html)$/.test(file)) continue;
    assert.doesNotMatch(read(file), /unpkg\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com/, file);
  }
});

const runCheckEnv = env => spawnSync(process.execPath, ['scripts/check-env.mjs'], {
  encoding: 'utf8',
  env: { PATH: process.env.PATH, ...env },
});

ok('SEC-04 allowlisted frontend env passes', () => {
  const r = runCheckEnv({
    VITE_SUPABASE_URL: 'https://example.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'sb_publishable_example',
    VITE_PUBLIC_APP_ORIGIN: 'https://app.example.org',
  });
  assert.equal(r.status, 0, r.stderr);
});

ok('SEC-04 non-allowlisted VITE_* variable fails closed (negative)', () => {
  const r = runCheckEnv({ VITE_SOME_NEW_FLAG: '1' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr + r.stdout, /not on the allowlist/);
});

ok('SEC-04 secret-shaped frontend variable still fails (negative)', () => {
  const r = runCheckEnv({ VITE_SUPABASE_ANON_KEY: 'sb_secret_example' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr + r.stdout, /server secret/);
});

console.log(`security-baseline-245: ${passed}/6 PASS`);
