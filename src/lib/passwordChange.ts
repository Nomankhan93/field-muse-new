// Signed-in password change (S7 smoke gap, 2026-12-29): B5 hosted settings
// require the current password and a 12+ character minimum, but no UI
// exercised them. The installed supabase-js supports current_password on
// updateUser; the server remains authoritative for both rules.
export const MIN_PASSWORD_LENGTH = 12;

export interface PasswordChangeClient {
  auth: {
    updateUser: (attrs: {
      password: string;
      current_password: string;
    }) => Promise<{ error: { message: string; code?: string; status?: number } | null }>;
  };
}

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

export async function changePassword(
  client: PasswordChangeClient,
  current: string,
  next: string,
  confirm: string,
): Promise<void> {
  const problem = passwordChangeProblem(current, next, confirm);
  if (problem) throw new Error(problem);
  const { error } = await client.auth.updateUser({
    password: next,
    current_password: current,
  });
  if (error) {
    const text = `${error.code ?? ""} ${error.message}`.toLowerCase();
    if (text.includes("reauthentication"))
      throw new Error("For security, sign out and sign in again, then change your password.");
    if (text.includes("weak") || text.includes("at least"))
      throw new Error(`New password was rejected. Choose at least ${MIN_PASSWORD_LENGTH} characters.`);
    if (text.includes("current") || text.includes("invalid") || error.status === 422)
      throw new Error("Current password is incorrect, or the new password was rejected. Check both and try again.");
    throw Object.assign(new Error(error.message), error);
  }
}
