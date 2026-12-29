// Signed-in password change (S7 smoke, 2026-12-29). Hosted B5 settings
// require the current password, secure password change, and 12+ chars.
// GoTrue additionally refuses email/password updates from an AAL1 session
// when a verified MFA factor exists (HTTP 401, "AAL2 session is required
// to update email or password when MFA is enabled") — that 401 is NOT a
// dead session, so it must be distinguished before any generic 401 mapping.
export const MIN_PASSWORD_LENGTH = 12;

export interface PasswordChangeClient {
  auth: {
    updateUser: (attrs: {
      password: string;
      current_password: string;
    }) => Promise<{ error: { message: string; code?: string; status?: number } | null }>;
    mfa?: {
      getAuthenticatorAssuranceLevel: () => Promise<{
        data: { currentLevel: string | null; nextLevel: string | null } | null;
        error: { message: string; code?: string; status?: number } | null;
      }>;
    };
  };
}

export const AAL2_REQUIRED_MESSAGE =
  "Verify your authenticator code above to step up to AAL2 first, then change your password. MFA-enabled accounts cannot change password from an AAL1 (password-only) session.";

export function passwordChangeProblem(
  current: string,
  next: string,
  confirm: string,
): string | null {
  if (!current) return "Enter your current password.";
  if (next.length < MIN_PASSWORD_LENGTH)
    return `Choose a new password of at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (next !== confirm) return "New password and confirmation do not match.";
  if (next === current) return "New password must differ from your current password.";
  return null;
}

function mapPasswordError(error: { message: string; code?: string; status?: number }): Error {
  const code = (error.code ?? "").toLowerCase();
  const text = `${code} ${error.message}`.toLowerCase();
  if (code === "insufficient_aal" || text.includes("aal2"))
    return new Error(AAL2_REQUIRED_MESSAGE);
  if (code === "current_password_required")
    return new Error("Enter your current password.");
  if (
    code === "current_password_invalid" ||
    code === "current_password_mismatch" ||
    text.includes("current password is invalid") ||
    text.includes("current password is incorrect")
  )
    return new Error("Current password is incorrect. Check it and try again.");
  if (code === "same_password" || text.includes("should be different from the old"))
    return new Error("New password must differ from your current password.");
  if (code === "weak_password" || text.includes("weak") || text.includes("at least"))
    return new Error(`New password was rejected. Choose at least ${MIN_PASSWORD_LENGTH} characters.`);
  if (code === "reauthentication_needed" || text.includes("requires reauthentication"))
    return new Error("For security, sign out and sign in again, then change your password.");
  if (code === "reauthentication_not_valid")
    return new Error("That reauthentication code is wrong or expired. Sign out and sign in again, then retry.");
  if (
    code === "session_not_found" ||
    code === "refresh_token_not_found" ||
    code === "session_expired" ||
    text.includes("auth session missing")
  )
    return new Error("Your sign-in session is no longer valid. Sign in again to continue.");
  if (error.status === 429 || code.includes("rate_limit"))
    return new Error("Too many attempts. Wait a moment and try again.");
  return new Error("Password could not be changed. Check your current password, step up to AAL2 if MFA is enrolled, and try again.");
}

export async function changePassword(
  client: PasswordChangeClient,
  current: string,
  next: string,
  confirm: string,
): Promise<void> {
  const problem = passwordChangeProblem(current, next, confirm);
  if (problem) throw new Error(problem);
  if (client.auth.mfa?.getAuthenticatorAssuranceLevel) {
    const { data, error } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (!error && data && data.nextLevel === "aal2" && data.currentLevel !== "aal2")
      throw new Error(AAL2_REQUIRED_MESSAGE);
  }
  const { error } = await client.auth.updateUser({
    password: next,
    current_password: current,
  });
  if (error) throw mapPasswordError(error);
}
