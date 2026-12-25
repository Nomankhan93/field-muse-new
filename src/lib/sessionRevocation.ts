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
  if (error) throw new Error(error.message);
}

export const revokeOtherSessions = (client: SessionRevocationClient) =>
  revokeSessions(client, "others");

export const revokeAllSessions = (client: SessionRevocationClient) =>
  revokeSessions(client, "global");
