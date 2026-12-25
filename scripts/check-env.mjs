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
  // Public publishable key (sb_publishable_…) injected by the
  // Vercel Supabase integration; same trust class as the anon
  // key. Secret-shaped values still fail the checks below.
  'VITE_SUPABASE_PUBLISHABLE_KEY',
  'VITE_PUBLIC_APP_ORIGIN',
]);

// Vercel system environment variables, exposed by Vercel with the
// framework prefix (VITE_ here). Known injected names include:
// VITE_VERCEL, VITE_VERCEL_ENV, VITE_VERCEL_TARGET_ENV,
// VITE_VERCEL_URL, VITE_VERCEL_BRANCH_URL,
// VITE_VERCEL_PROJECT_PRODUCTION_URL, VITE_VERCEL_REGION,
// VITE_VERCEL_DEPLOYMENT_ID, VITE_VERCEL_PROJECT_ID,
// VITE_VERCEL_PROJECT_NAME, VITE_VERCEL_ORG_ID,
// VITE_VERCEL_HASH_SALT, VITE_VERCEL_SKEW_PROTECTION_ENABLED,
// VITE_VERCEL_GIT_PROVIDER, VITE_VERCEL_GIT_REPO_SLUG,
// VITE_VERCEL_GIT_REPO_OWNER, VITE_VERCEL_GIT_REPO_ID,
// VITE_VERCEL_GIT_COMMIT_REF, VITE_VERCEL_GIT_COMMIT_SHA,
// VITE_VERCEL_GIT_COMMIT_MESSAGE,
// VITE_VERCEL_GIT_COMMIT_AUTHOR_LOGIN,
// VITE_VERCEL_GIT_COMMIT_AUTHOR_NAME,
// VITE_VERCEL_GIT_PREVIOUS_SHA, VITE_VERCEL_GIT_PULL_REQUEST_ID,
// VITE_VERCEL_OBSERVABILITY_CLIENT_CONFIG — and Vercel adds new
// system names over time without notice.
//
// Security review (2026-12-24, SEC-04 round 2): exact-name
// enumeration failed twice in production (observability config,
// then GIT_PREVIOUS_SHA), each time breaking deploy. The
// VITE_VERCEL_ prefix is therefore accepted as a class, under
// all of these protections:
//   * only when VERCEL=1 (never in local/CI builds),
//   * only from the process environment (never a committed
//     .env file),
//   * vite.config.ts envPrefix is restricted to
//     VITE_SUPABASE_/VITE_PUBLIC_APP_, so VITE_VERCEL_* values
//     never enter the browser bundle or import.meta.env,
//   * secret-pattern name checks (SECRET / SERVICE_ROLE /
//     PASSWORD / PRIVATE_KEY / CREDENTIAL / standalone TOKEN,
//     which also catches VERCEL_AUTOMATION_BYPASS_SECRET and
//     VERCEL_OIDC_TOKEN aliases) and sb_secret_ / service-role
//     JWT value checks below still apply to every alias.
// Residual risk: someone with Vercel dashboard access could set
// a non-secret-named VITE_VERCEL_* variable; it still cannot
// reach the bundle (envPrefix) and dashboard access already
// controls the allowlisted variables, so this does not widen
// the trust boundary. Application-owned VITE_* names remain
// exact-allowlist only and fail closed.

for (const [name, value] of Object.entries(vars)) {
  if (!name.startsWith('VITE_')) continue;

  const isVercelFrameworkAlias =
    process.env.VERCEL === '1' &&
    !ENV_FILE_FRONTEND_NAMES.has(name) &&
    (name === 'VITE_VERCEL' || name.startsWith('VITE_VERCEL_'));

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
  if (
    /SECRET|SERVICE_ROLE|PASSWORD|PRIVATE_KEY|CREDENTIAL/.test(name) ||
    /(^|_)TOKEN(_|$)/.test(name)
  ) {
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