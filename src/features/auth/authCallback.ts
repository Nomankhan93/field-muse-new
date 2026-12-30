import type { EmailOtpType, Session } from "@supabase/supabase-js";

// PKCE auth-link handling (SEC-02, owner-approved 2026-12-29).
//
// Three distinct link mechanisms can land on /auth/callback or /reset, and
// they must not be conflated:
//  1. Authorization code (`?code=...`): the PKCE flow. The initiating
//     browser stored a code verifier when signUp/resetPasswordForEmail ran;
//     exchangeCodeForSession trades code + verifier for a session. A link
//     opened in a different browser/device has no verifier and cannot be
//     exchanged — that is an expected, handled error, not a crash.
//  2. Token hash (`?token_hash=...&type=...`): the email-template pattern.
//     verifyOtp checks the hash server-side; no verifier is needed, so it
//     works cross-device. type=recovery must land on the reset form.
//  3. Legacy implicit hash (`#access_token=...&type=recovery`): links issued
//     before the PKCE switch. Handled via setSession so in-flight links
//     keep working until they expire instead of breaking at deploy.
//
// The client runs with detectSessionInUrl:false so this module is the single
// place that consumes callback parameters — the SDK's automatic detection
// would silently ignore a code whose verifier is missing and would race an
// explicit exchange (codes are single-use).

export type AuthCallbackParams =
  | { kind: "none" }
  | { kind: "error"; message: string }
  | { kind: "code"; code: string }
  | { kind: "token_hash"; tokenHash: string; type: EmailOtpType }
  | { kind: "implicit"; accessToken: string; refreshToken: string; type: string };

const TOKEN_HASH_TYPES: ReadonlySet<string> = new Set([
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "email",
]);

export const AUTH_LINK_EXPIRED_MESSAGE =
  "This sign-in link is invalid or has expired. Request a new link and try again.";
export const AUTH_LINK_WRONG_BROWSER_MESSAGE =
  "This link must be opened in the same browser that requested it. Request a new link from this browser and open it here.";

function mergedParams(search: string, hash: string) {
  const params = new URLSearchParams(search.replace(/^\?/, ""));
  for (const [key, value] of new URLSearchParams(hash.replace(/^#/, ""))) {
    if (!params.has(key)) params.set(key, value);
  }
  return params;
}

export function parseAuthCallback(search: string, hash: string): AuthCallbackParams {
  const params = mergedParams(search, hash);
  const description = params.get("error_description");
  if (description) return { kind: "error", message: description };
  const errorCode = params.get("error_code") || params.get("error");
  if (errorCode) {
    return {
      kind: "error",
      message: `Authentication link could not be completed (${errorCode}).`,
    };
  }
  const tokenHash = params.get("token_hash");
  if (tokenHash) {
    const type = params.get("type") || "";
    if (!TOKEN_HASH_TYPES.has(type)) {
      return { kind: "error", message: AUTH_LINK_EXPIRED_MESSAGE };
    }
    return { kind: "token_hash", tokenHash, type: type as EmailOtpType };
  }
  const code = params.get("code");
  if (code) return { kind: "code", code };
  const accessToken = params.get("access_token");
  const refreshToken = params.get("refresh_token");
  if (accessToken && refreshToken) {
    return {
      kind: "implicit",
      accessToken,
      refreshToken,
      type: params.get("type") || "",
    };
  }
  return { kind: "none" };
}

export interface AuthCallbackClient {
  exchangeCodeForSession(code: string): Promise<{
    data: { session: Session | null; redirectType?: string | null };
    error: { message?: string; code?: string } | null;
  }>;
  verifyOtp(params: { token_hash: string; type: EmailOtpType }): Promise<{
    data: { session: Session | null };
    error: { message?: string; code?: string } | null;
  }>;
  setSession(params: { access_token: string; refresh_token: string }): Promise<{
    data: { session: Session | null };
    error: { message?: string; code?: string } | null;
  }>;
}

export type AuthCallbackResult =
  | { status: "none" }
  | { status: "signed_in"; session: Session }
  | { status: "recovery"; session: Session }
  | { status: "error"; message: string };

function callbackErrorMessage(error: { message?: string; code?: string } | null): string {
  const text = `${error?.code || ""} ${error?.message || ""}`.toLowerCase();
  if (text.includes("code verifier") || text.includes("code_verifier")) {
    return AUTH_LINK_WRONG_BROWSER_MESSAGE;
  }
  return AUTH_LINK_EXPIRED_MESSAGE;
}

// Codes and token hashes are single-use. React StrictMode double-invokes
// effects in development and a remount must never spend the same credential
// twice, so an identical in-flight callback is shared, not repeated.
let inFlight: { key: string; promise: Promise<AuthCallbackResult> } | null = null;

export function processAuthCallback(
  auth: AuthCallbackClient,
  search: string,
  hash: string,
  routeKind: string,
): Promise<AuthCallbackResult> {
  const parsed = parseAuthCallback(search, hash);
  if (parsed.kind === "none") return Promise.resolve({ status: "none" });
  if (parsed.kind === "error") {
    return Promise.resolve({ status: "error", message: parsed.message });
  }
  const key =
    parsed.kind === "code"
      ? `code:${parsed.code}`
      : parsed.kind === "token_hash"
        ? `token_hash:${parsed.tokenHash}`
        : `implicit:${parsed.accessToken}`;
  if (inFlight?.key === key) return inFlight.promise;
  const promise = (async (): Promise<AuthCallbackResult> => {
    try {
      if (parsed.kind === "code") {
        const { data, error } = await auth.exchangeCodeForSession(parsed.code);
        if (error || !data.session) {
          return { status: "error", message: callbackErrorMessage(error) };
        }
        // The verifier record carries the redirect type the SDK stored when
        // the email was requested; a code landing on /reset is a recovery
        // link even if that record is absent.
        const recovery = data.redirectType === "recovery" || routeKind === "reset";
        return recovery
          ? { status: "recovery", session: data.session }
          : { status: "signed_in", session: data.session };
      }
      if (parsed.kind === "token_hash") {
        const { data, error } = await auth.verifyOtp({
          token_hash: parsed.tokenHash,
          type: parsed.type,
        });
        if (error || !data.session) {
          return { status: "error", message: callbackErrorMessage(error) };
        }
        return parsed.type === "recovery"
          ? { status: "recovery", session: data.session }
          : { status: "signed_in", session: data.session };
      }
      const { data, error } = await auth.setSession({
        access_token: parsed.accessToken,
        refresh_token: parsed.refreshToken,
      });
      if (error || !data.session) {
        return { status: "error", message: callbackErrorMessage(error) };
      }
      return parsed.type === "recovery" || routeKind === "reset"
        ? { status: "recovery", session: data.session }
        : { status: "signed_in", session: data.session };
    } catch (error) {
      return {
        status: "error",
        message: callbackErrorMessage(error as { message?: string; code?: string }),
      };
    }
  })();
  inFlight = { key, promise };
  return promise;
}
