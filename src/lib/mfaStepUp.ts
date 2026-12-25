// MFA + capability step-up (2.45.0 WP-3, D-245-2).
//
// Policy (adopted under owner standing autonomy, 2026-12-24):
// - TOTP MFA via Supabase Auth (auth.mfa enroll/challenge/verify, AAL claims).
// - AAL2/step-up required for capabilities manageFinance, manageAccounts,
//   manageMemberships, managePlatformOperations, and workspace finance via
//   project/organization ownership (manageWorkspaceFinance in
//   src/app/capabilityContract.ts: manageFinance || ownsWorkspaceProject).
// - Review-only roles (auditor, volunteer_manager, ngo_manager,
//   survey_manager) hold none of those capabilities, so they are excluded
//   by construction; this module never widens capabilityContract.
// - 14-day enrollment grace from first encounter with a gated capability:
//   during grace an unenrolled user is allowed in with a visible warning;
//   after grace they must enroll + verify before the gated capability opens.
//   A user who already has a verified factor must step up immediately
//   (grace covers enrollment, not skipping the second factor).
// - If hosted Supabase Auth MFA is not enabled yet, every MFA call fails
//   with a recognizable error; we degrade gracefully (allow + clear
//   message) instead of crashing or locking synthetic/current users out.
//   Hosted enablement steps are in docs/PHASE-2.45.0.md (WP-3).
// - Server-side RPC enforcement on the JWT `aal` claim is deliberately NOT
//   wired into existing finance RPCs in this WP: hosted MFA is not yet
//   enabled, so AAL2 tokens cannot exist hosted-side and a hard guard would
//   break AAL1 synthetic users during grace. Migration 00760 adds the audit
//   + recovery-request tables and an app_private.jwt_aal() helper so the
//   follow-up guard is a small, gated change once hosted MFA is on.

export const MFA_GRACE_DAYS = 14;
export const MFA_GRACE_MS = MFA_GRACE_DAYS * 24 * 60 * 60 * 1000;

export type StepUpCapability =
  | "manageFinance"
  | "manageAccounts"
  | "manageMemberships"
  | "managePlatformOperations"
  | "manageWorkspaceFinance";

export const STEP_UP_CAPABILITIES: ReadonlySet<string> = new Set<StepUpCapability>([
  "manageFinance",
  "manageAccounts",
  "manageMemberships",
  "managePlatformOperations",
  "manageWorkspaceFinance",
]);

export function requiresStepUp(capability: string | null | undefined): capability is StepUpCapability {
  return Boolean(capability && STEP_UP_CAPABILITIES.has(capability));
}

// Page -> gated capability. Returns null for ungated pages. Project funding
// is staff finance for finance managers and workspace finance for an
// organization owner/admin reaching it through their organization workspace
// (the ownsWorkspaceProject path); managePlatformOperations has no dedicated
// page — its holders are exactly the manageMemberships holders, and the
// capability itself is gated wherever it is checked via requiresStepUp().
export function gatedCapabilityForPage(
  page: string,
  input: { financeManage: boolean; organizationWorkspace: boolean },
): StepUpCapability | null {
  switch (page) {
    case "Withdrawal operations":
    case "E-Wallet sandbox":
      return "manageFinance";
    case "Project funding":
      return input.financeManage
        ? "manageFinance"
        : input.organizationWorkspace
          ? "manageWorkspaceFinance"
          : null;
    case "Memberships":
      return "manageMemberships";
    case "Accounts":
      return "manageAccounts";
    default:
      return null;
  }
}

export type AalLevel = "aal1" | "aal2" | null;

export type StepUpDecision =
  | { decision: "allow"; reason: "not-gated" | "aal2" }
  | { decision: "allow-grace"; graceDaysRemaining: number }
  | { decision: "allow-unavailable"; message: string }
  | { decision: "step-up" }
  | { decision: "enroll-required"; graceExpired: boolean };

export function evaluateStepUp(input: {
  capability: string | null | undefined;
  aal: AalLevel;
  hasVerifiedFactor: boolean;
  mfaAvailable: boolean;
  graceStartMs: number | null;
  nowMs: number;
}): StepUpDecision {
  if (!requiresStepUp(input.capability)) return { decision: "allow", reason: "not-gated" };
  if (input.aal === "aal2") return { decision: "allow", reason: "aal2" };
  if (!input.mfaAvailable) {
    return {
      decision: "allow-unavailable",
      message:
        "Two-factor authentication is not enabled on the hosted auth service yet, so step-up cannot be enforced. This capability remains available; enable hosted MFA to enforce it.",
    };
  }
  if (input.hasVerifiedFactor) return { decision: "step-up" };
  const graceStart = input.graceStartMs ?? input.nowMs;
  const elapsed = input.nowMs - graceStart;
  if (elapsed < MFA_GRACE_MS) {
    return {
      decision: "allow-grace",
      graceDaysRemaining: Math.max(1, Math.ceil((MFA_GRACE_MS - elapsed) / (24 * 60 * 60 * 1000))),
    };
  }
  return { decision: "enroll-required", graceExpired: true };
}

export function isStepUpBlocking(decision: StepUpDecision): boolean {
  return decision.decision === "step-up" || decision.decision === "enroll-required";
}

// Decode the `aal` claim from a JWT access token without trusting it for
// authorization (display/decision input only; the server remains authority).
export function parseAalClaim(accessToken: string | null | undefined): AalLevel {
  if (!accessToken) return null;
  const parts = accessToken.split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = payload + "=".repeat((4 - (payload.length % 4)) % 4);
    const json =
      typeof atob === "function"
        ? atob(padded)
        : Buffer.from(padded, "base64").toString("utf8");
    const claims = JSON.parse(json) as { aal?: unknown };
    return claims.aal === "aal2" ? "aal2" : claims.aal === "aal1" ? "aal1" : null;
  } catch {
    return null;
  }
}

// Recognize "hosted MFA disabled" so the UI can degrade gracefully instead
// of treating it as a user error. Deliberately narrow: a wrong TOTP code or
// a network failure must NOT classify as unavailable (that would silently
// bypass step-up for enrolled users).
export function isMfaUnavailableError(error: { message?: string; code?: string; status?: number } | null | undefined): boolean {
  if (!error) return false;
  const text = `${error.code ?? ""} ${error.message ?? ""}`.toLowerCase();
  return (
    /mfa.*(not enabled|disabled|not configured)/.test(text) ||
    /(totp|factor).*(not enabled|disabled)/.test(text) ||
    /enroll.*(not enabled|disabled)/.test(text) ||
    text.includes("mfa_enroll_not_enabled") ||
    text.includes("mfa_verify_not_enabled")
  );
}

// --- Grace clock (per user, first gated encounter) -------------------------
export interface GraceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
const graceKey = (userId: string) => `fieldlance:mfa-grace-start:${userId}`;

export function readOrStartGrace(
  storage: GraceStorage | null,
  userId: string,
  nowMs: number,
): number {
  if (!storage) return nowMs;
  try {
    const existing = Number(storage.getItem(graceKey(userId)));
    if (Number.isFinite(existing) && existing > 0) return existing;
    storage.setItem(graceKey(userId), String(nowMs));
  } catch {
    // Storage unavailable (private mode): grace restarts this session rather
    // than locking the user out; server enforcement is the follow-up.
  }
  return nowMs;
}

// --- Supabase MFA client wrapper (structural, mockable) --------------------
export interface MfaFactor {
  id: string;
  factor_type?: string;
  status?: string;
  friendly_name?: string;
}
export interface MfaClient {
  auth: {
    mfa: {
      enroll: (args: { factorType: "totp"; friendlyName?: string }) => Promise<{
        data: { id: string; totp: { qr_code: string; secret: string; uri: string } } | null;
        error: { message: string; code?: string; status?: number } | null;
      }>;
      challenge: (args: { factorId: string }) => Promise<{
        data: { id: string } | null;
        error: { message: string; code?: string; status?: number } | null;
      }>;
      verify: (args: { factorId: string; challengeId: string; code: string }) => Promise<{
        data: unknown;
        error: { message: string; code?: string; status?: number } | null;
      }>;
      listFactors: () => Promise<{
        data: { all: MfaFactor[]; totp: MfaFactor[] } | null;
        error: { message: string; code?: string; status?: number } | null;
      }>;
      unenroll: (args: { factorId: string }) => Promise<{
        data: unknown;
        error: { message: string; code?: string; status?: number } | null;
      }>;
      getAuthenticatorAssuranceLevel: () => Promise<{
        data: { currentLevel: string | null; nextLevel: string | null } | null;
        error: { message: string; code?: string; status?: number } | null;
      }>;
    };
  };
  from: (table: string) => {
    insert: (row: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
  };
}

export interface MfaState {
  available: boolean;
  aal: AalLevel;
  factors: MfaFactor[];
  hasVerifiedFactor: boolean;
  unavailableMessage: string | null;
}

export async function loadMfaState(client: MfaClient): Promise<MfaState> {
  const [aalResult, factorsResult] = await Promise.all([
    client.auth.mfa.getAuthenticatorAssuranceLevel(),
    client.auth.mfa.listFactors(),
  ]);
  const error = factorsResult.error ?? aalResult.error;
  if (error && isMfaUnavailableError(error)) {
    return {
      available: false,
      aal: null,
      factors: [],
      hasVerifiedFactor: false,
      unavailableMessage:
        "Two-factor authentication is not enabled on the hosted auth service yet. An administrator must enable TOTP MFA in the hosted Supabase dashboard (Authentication → Multi-Factor) before enrollment or step-up can work.",
    };
  }
  if (factorsResult.error) throw new Error(factorsResult.error.message);
  const factors = (factorsResult.data?.totp ?? []).filter((f) => f.factor_type === undefined || f.factor_type === "totp");
  const current = aalResult.data?.currentLevel;
  return {
    available: true,
    aal: current === "aal2" ? "aal2" : current === "aal1" ? "aal1" : null,
    factors,
    hasVerifiedFactor: factors.some((f) => f.status === "verified"),
    unavailableMessage: null,
  };
}

export async function enrollTotp(client: MfaClient): Promise<{ factorId: string; qrCode: string; secret: string }> {
  const { data, error } = await client.auth.mfa.enroll({ factorType: "totp", friendlyName: "FieldLance" });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("MFA enrollment returned no factor.");
  return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
}

// Challenge + verify in one step; used both to confirm enrollment and to
// step an AAL1 session up to AAL2. Errors are never swallowed.
export async function verifyTotpCode(client: MfaClient, factorId: string, code: string): Promise<void> {
  const trimmed = code.trim();
  if (!/^\d{6}$/.test(trimmed)) throw new Error("Enter the 6-digit code from your authenticator app.");
  const challenge = await client.auth.mfa.challenge({ factorId });
  if (challenge.error) throw new Error(challenge.error.message);
  if (!challenge.data) throw new Error("MFA challenge could not be created.");
  const verified = await client.auth.mfa.verify({ factorId, challengeId: challenge.data.id, code: trimmed });
  if (verified.error) throw new Error(verified.error.message);
}

export async function unenrollFactor(client: MfaClient, factorId: string): Promise<void> {
  const { error } = await client.auth.mfa.unenroll({ factorId });
  if (error) throw new Error(error.message);
}

// Best-effort audit into migration 00760's table. Hosted may not have the
// migration applied yet, so a failure returns false instead of breaking the
// auth flow; it never grants or denies access by itself.
export async function recordMfaAudit(
  client: MfaClient,
  userId: string,
  eventType: string,
  capability?: string | null,
): Promise<boolean> {
  try {
    const { error } = await client.from("mfa_audit_events").insert({
      user_id: userId,
      event_type: eventType,
      capability: capability ?? null,
    });
    return !error;
  } catch {
    return false;
  }
}

// Recovery: admin-verified reset. The request lands in 00760's table for an
// admin to approve; completing it (removing the factor) is a hosted Auth
// admin action documented in docs/PHASE-2.45.0.md. If the table is not
// hosted yet, surface that plainly instead of pretending it was filed.
export async function requestMfaRecovery(client: MfaClient, userId: string, reason: string): Promise<void> {
  const { error } = await client.from("mfa_recovery_requests").insert({
    user_id: userId,
    reason: reason.trim().slice(0, 500),
  });
  if (error) {
    throw new Error(
      `Recovery request could not be filed (${error.message}). Contact a platform administrator for an admin-verified MFA reset.`,
    );
  }
}
