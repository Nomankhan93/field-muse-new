#!/usr/bin/env node
// Read-only hosted verification for Release 2.45.0 (owner-run).
//
// Usage:
//   SUPABASE_URL=https://<ref>.supabase.co \
//   SUPABASE_ANON_KEY=<anon/publishable key> \
//   [SYNTHETIC_EMAIL=... SYNTHETIC_PASSWORD=...] \
//   node scripts/verify-hosted-245.mjs
//
// Checks are read-only: no inserts, updates, deletes, or RPCs that
// mutate state. `retention_preview` is a dry-run preview; the
// certificate check uses a bogus code (counts as one abuse-limit miss).
// Exit 0 = all checks pass, 1 = a check failed, 2 = bad invocation.
// Secrets are read from env only and never printed.

const url = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const anonKey = process.env.SUPABASE_ANON_KEY || "";
const email = process.env.SYNTHETIC_EMAIL || "";
const password = process.env.SYNTHETIC_PASSWORD || "";

if (!url || !anonKey) {
  console.error(
    "Set SUPABASE_URL and SUPABASE_ANON_KEY (anon/publishable key only, never service_role).",
  );
  process.exit(2);
}
if (/sb_secret_|service_role/.test(anonKey)) {
  console.error("Refusing to run with a secret/service-role key. Use the anon key.");
  process.exit(2);
}

let failures = 0;
function report(name, ok, detail) {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures += 1;
}

async function request(path, { method = "GET", token, body } = {}) {
  const res = await fetch(`${url}${path}`, {
    method,
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${token || anonKey}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* non-JSON body */
  }
  return { status: res.status, json, text };
}

// 1. Auth service reachable.
{
  const r = await request("/auth/v1/health");
  report("auth health", r.status === 200, `HTTP ${r.status}`);
}

// 2. 2.45 tables exist in PostgREST schema cache. With RLS on, anon
//    reads return 200 [] or 401/403 — both prove existence. A 404 with
//    PGRST205 means the migration is not applied / cache not reloaded.
const tables = [
  "mfa_audit_events",
  "mfa_recovery_requests",
  "consent_ledger",
  "retention_policies",
  "legal_holds",
  "retention_deletion_proofs",
  "document_quarantine_events",
  "identity_records",
  "identity_events",
];
for (const table of tables) {
  const r = await request(`/rest/v1/${table}?select=*&limit=0`);
  const missing =
    r.status === 404 || r.json?.code === "PGRST205" || r.json?.code === "42P01";
  report(`table ${table}`, !missing, `HTTP ${r.status}`);
}

// 3. Public RPCs exist (function-not-found would be PGRST202/404).
{
  const r = await request("/rest/v1/rpc/verify_field_worker_certificate", {
    method: "POST",
    body: { p_code: "VERIFY-HOSTED-245-BOGUS" },
  });
  const missing = r.status === 404 || r.json?.code === "PGRST202";
  report(
    "rpc verify_field_worker_certificate (bogus code refused, not missing)",
    !missing && r.status < 500,
    `HTTP ${r.status}`,
  );
}
{
  // Authenticated-only dry-run preview: unauthenticated must be refused
  // by auth/grant, not 404 (missing) and not succeed.
  const r = await request("/rest/v1/rpc/retention_preview", {
    method: "POST",
    body: { p_batch_limit: 1 },
  });
  const missing = r.status === 404 || r.json?.code === "PGRST202";
  report(
    "rpc retention_preview exists and refuses anon",
    !missing && r.status >= 400 && r.status < 500,
    `HTTP ${r.status}`,
  );
}

// 4. Optional synthetic user: sign in, confirm session + AAL claim
//    visibility, consent ledger readable for own rows (RLS), sign out
//    local scope only.
if (email && password) {
  const login = await request("/auth/v1/token?grant_type=password", {
    method: "POST",
    body: { email, password },
  });
  const token = login.json?.access_token;
  report("synthetic sign-in", login.status === 200 && Boolean(token), `HTTP ${login.status}`);
  if (token) {
    const payload = JSON.parse(
      Buffer.from(token.split(".")[1], "base64url").toString("utf8"),
    );
    report("jwt aal claim present", typeof payload.aal === "string", `aal=${payload.aal}`);
    const consent = await request("/rest/v1/consent_ledger?select=id&limit=1", { token });
    report("consent_ledger readable (RLS)", consent.status === 200, `HTTP ${consent.status}`);
    const preview = await request("/rest/v1/rpc/retention_preview", {
      method: "POST",
      token,
      body: { p_batch_limit: 1 },
    });
    report(
      "retention_preview as synthetic user (admin-only may refuse)",
      preview.status === 200 || (preview.status >= 400 && preview.status < 500),
      `HTTP ${preview.status}`,
    );
    const out = await request("/auth/v1/logout?scope=local", { method: "POST", token });
    report("synthetic sign-out (local)", out.status < 300, `HTTP ${out.status}`);
  }
} else {
  console.log("SKIP synthetic sign-in checks (SYNTHETIC_EMAIL/PASSWORD not set)");
}

console.log(failures === 0 ? "HOSTED 2.45 VERIFY: PASS" : `HOSTED 2.45 VERIFY: ${failures} FAIL`);
process.exit(failures === 0 ? 0 : 1);
