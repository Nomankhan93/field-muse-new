// SEC-06 (2.45.0 WP-2): session revocation scopes.
//
// Supabase Auth signOut scopes:
// - "local":  revoke only this device's session (previous behaviour).
// - "others": revoke every other session, keep this device signed in —
//             the lost/stolen-device response that does not lock the
//             legitimate user out of the device in their hand.
// - "global": revoke all sessions including this device.
//
// These helpers never swallow errors: a failed revocation must surface,
// because silently reporting success would leave a compromised session live.
export type SignOutScope = "local" | "others" | "global";

export interface SessionRevocationClient {
  auth: {
    signOut: (options: { scope: SignOutScope }) => Promise<{ error: { message: string } | null }>;
  };
}

export async function revokeSessions(
  client: SessionRevocationClient,
  scope: SignOutScope,
): Promise<void> {
  const { error } = await client.auth.signOut({ scope });
  if (error) throw Object.assign(new Error(error.message), error);
}

export const revokeOtherSessions = (client: SessionRevocationClient) =>
  revokeSessions(client, "others");

export const revokeAllSessions = (client: SessionRevocationClient) =>
  revokeSessions(client, "global");

// S6 smoke finding (2026-12-29): signOut scopes revoke refresh tokens and
// delete auth.sessions rows, but an already-issued access token stays valid
// until expiry (hosted: 3600s), so a revoked browser keeps loading data for
// up to an hour. Copy must say so, and the client validates its session
// against the Auth server periodically: getUser() is rejected once the
// session row is gone, so an honest revoked browser signs itself out within
// one validation interval. A stolen token used directly against the API
// still works until expiry — hard revocation is a separate server package.
export const OTHER_DEVICES_REVOKED_NOTICE =
  "Other devices can no longer refresh their session and will be signed out within up to 1 hour. This device remains signed in.";
export const ALL_DEVICES_REVOKED_NOTICE =
  "All sessions can no longer refresh and will be signed out within up to 1 hour.";

export type SessionValidation = "valid" | "revoked" | "unknown";

export interface SessionValidationClient {
  auth: {
    getUser: () => Promise<{
      data: { user: { id: string } | null };
      error: { message: string; status?: number; code?: string } | null;
    }>;
  };
}

const DEFINITIVE_CODES = new Set([
  "session_not_found",
  "user_not_found",
  "invalid_jwt",
  "bad_jwt",
  "refresh_token_not_found",
]);

export async function validateSession(
  client: SessionValidationClient,
): Promise<SessionValidation> {
  let result;
  try {
    result = await client.auth.getUser();
  } catch {
    return "unknown"; // network/offline: never sign out on transport failure
  }
  const { data, error } = result;
  if (!error && data.user) return "valid";
  if (!error) return "unknown";
  if (error.code && DEFINITIVE_CODES.has(error.code)) return "revoked";
  if (error.status === 401 || error.status === 403) return "revoked";
  return "unknown"; // 5xx / rate limit / transport: keep the session
}
