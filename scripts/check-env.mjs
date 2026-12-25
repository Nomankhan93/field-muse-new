import { readFileSync, existsSync } from 'node:fs';

const vars = { ...process.env };
const ENV_FILE_FRONTEND_NAMES = new Set();

const ENV_FILES = [
  '.env',
  '.env.local',
  '.env.development',
  '.env.development.local',
  '.env.production',
  '.env.production.local',
];

for (const file of ENV_FILES) {
  if (!existsSync(file)) continue;

  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(
      /^\s*(VITE_[A-Z0-9_]+)\s*=\s*(.*)\s*$/
    );

    if (match) {
      vars[match[1]] = match[2]
        .trim()
        .replace(/^['"]|['"]$/g, '');

      ENV_FILE_FRONTEND_NAMES.add(match[1]);
    }
  }
}

// SEC-04: Only these application-owned frontend variables
// are approved for browser exposure.
const ALLOWED_FRONTEND_ENV = new Set([
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_ANON_KEY',
  'VITE_PUBLIC_APP_ORIGIN',
]);

// Exact Vercel-documented Vite framework aliases.
// These are accepted only as Vercel-generated build metadata.
// They are NOT added to the application frontend allowlist.
// vite.config.ts must prevent their browser exposure
// (envPrefix is restricted to VITE_SUPABASE_/VITE_PUBLIC_APP_).
//
// Security review (2026-12-24, SEC-04 follow-up): exact names only,
// never a VITE_VERCEL_ prefix — a prefix would let anyone with
// dashboard access smuggle an arbitrary VITE_VERCEL_* value past
// this check. Each name below is injected by Vercel itself, is
// public-by-design deployment metadata (URLs, git refs, public
// observability client config), is accepted only when VERCEL=1
// and only from the process environment (never from a committed
// .env file), and still passes the secret-pattern / sb_secret_ /
// service-role JWT checks below.
const VERCEL_FRAMEWORK_VITE_ENV = new Set([
  'VITE_VERCEL_ENV',
  'VITE_VERCEL_TARGET_ENV',
  'VITE_VERCEL_URL',
  'VITE_VERCEL_BRANCH_URL',
  'VITE_VERCEL_PROJECT_PRODUCTION_URL',
  'VITE_VERCEL_HASH_SALT',
  'VITE_VERCEL_GIT_PROVIDER',
  'VITE_VERCEL_GIT_REPO_SLUG',
  'VITE_VERCEL_GIT_REPO_OWNER',
  'VITE_VERCEL_GIT_REPO_ID',
  'VITE_VERCEL_GIT_COMMIT_REF',
  'VITE_VERCEL_GIT_COMMIT_SHA',
  'VITE_VERCEL_GIT_COMMIT_MESSAGE',
  'VITE_VERCEL_GIT_COMMIT_AUTHOR_LOGIN',
  'VITE_VERCEL_GIT_COMMIT_AUTHOR_NAME',
  'VITE_VERCEL_GIT_PULL_REQUEST_ID',
  // Public Web Analytics / Speed Insights client config JSON
  // (script/endpoint paths only), injected by Vercel when
  // observability is enabled. Without this exact name the
  // production build fails closed on Vercel.
  'VITE_VERCEL_OBSERVABILITY_CLIENT_CONFIG',
]);

for (const [name, value] of Object.entries(vars)) {
  if (!name.startsWith('VITE_')) continue;

  const isVercelFrameworkAlias =
    process.env.VERCEL === '1' &&
    !ENV_FILE_FRONTEND_NAMES.has(name) &&
    VERCEL_FRAMEWORK_VITE_ENV.has(name);

  // Reject every unapproved variable except recognized
  // Vercel-generated framework aliases.
  if (
    !ALLOWED_FRONTEND_ENV.has(name) &&
    !isVercelFrameworkAlias
  ) {
    throw Error(
      `Frontend variable ${name} is not on the allowlist ` +
      `(VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, ` +
      `VITE_PUBLIC_APP_ORIGIN). Remove it or add it to ` +
      `scripts/check-env.mjs with a security review.`
    );
  }

  // These checks apply to application variables AND
  // recognized Vercel framework aliases.
  if (/SECRET|SERVICE_ROLE|PASSWORD|PRIVATE_KEY/.test(name)) {
    throw Error(
      `Server secret variable ${name} must not be exposed to Vite.`
    );
  }

  if (
    typeof value === 'string' &&
    value.startsWith('sb_secret_')
  ) {
    throw Error(`${name} contains a server secret.`);
  }

  if (
    typeof value === 'string' &&
    value.split('.').length === 3
  ) {
    try {
      const payload = JSON.parse(
        Buffer.from(value.split('.')[1], 'base64url')
      );

      if (payload.role === 'service_role') {
        throw Error(`${name} contains a service-role JWT.`);
      }
    } catch (error) {
      if (error.message.includes('service-role')) {
        throw error;
      }
    }
  }
}

function validateOrigin(name, value, { httpsOnly = false } = {}) {
  if (!value) return;

  let parsed;

  try {
    parsed = new URL(value);
  } catch {
    throw Error(`${name} must be a valid absolute URL.`);
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw Error(`${name} must use http:// or https://.`);
  }

  if (httpsOnly && parsed.protocol !== 'https:') {
    throw Error(`${name} must use https://.`);
  }

  if (
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    throw Error(
      `${name} must not contain credentials, query or fragment.`
    );
  }

  if (
    name === 'VITE_PUBLIC_APP_ORIGIN' &&
    parsed.pathname &&
    parsed.pathname !== '/'
  ) {
    throw Error(
      `${name} must be an origin only (no path).`
    );
  }
}

validateOrigin(
  'VITE_PUBLIC_APP_ORIGIN',
  vars.VITE_PUBLIC_APP_ORIGIN,
  { httpsOnly: vars.VERCEL_ENV === 'production' }
);

if (vars.VERCEL_ENV === 'production') {
  validateOrigin(
    'VITE_SUPABASE_URL',
    vars.VITE_SUPABASE_URL,
    { httpsOnly: true }
  );
}

console.log('Frontend environment secret check passed.');