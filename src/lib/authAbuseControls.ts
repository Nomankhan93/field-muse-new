// Abuse controls for public forms (2.45.0 WP-7, SEC-05) — client side only.
//
// These are UX friction, not a security boundary: anything enforced here can
// be bypassed by calling the Auth/RPC endpoints directly. The authoritative
// controls are hosted Supabase Auth rate limits + captcha (owner steps in
// docs/PHASE-2.45.0.md WP-7) and, for the one anonymous RPC, the server-side
// miss-rate limit in migration 00800. What this module guarantees:
// - repeated failures from this browser get progressively slower, then a
//   bounded lockout with a clear message, persisted across reloads;
// - the legitimate path is never blocked: the first attempts have no delay,
//   every delay/lockout is bounded and expires on its own, a success clears
//   all recorded failures, and stale failures decay;
// - provider errors are mapped to generic messages that do not reveal
//   whether an account exists (sign-in / sign-up / password reset);
// - honeypot + too-fast-submit signals on public forms add friction delay
//   only — they never refuse a submission outright, so an autofill quirk
//   cannot lock a legitimate user out.

export type AuthAttemptScope = "login" | "signup" | "forgot" | "reset" | "certificate";

export type AttemptState = {
  failures: number;
  lastFailureAt: number;
  lockedUntil: number;
};

export const EMPTY_ATTEMPT_STATE: AttemptState = { failures: 0, lastFailureAt: 0, lockedUntil: 0 };

// Failures older than this no longer count toward backoff.
export const ATTEMPT_DECAY_MS = 30 * 60_000;
// Progressive delay before the next attempt is allowed, by failure count.
// The first two failures are free (typos happen); then 2s, 5s, 10s, 20s, 30s.
const DELAY_SCHEDULE_MS = [0, 0, 2_000, 5_000, 10_000, 20_000, 30_000];
// From this many consecutive failures the delay becomes a lockout:
// 5 minutes, doubling per further failure, capped at 30 minutes.
export const LOCKOUT_THRESHOLD = 8;
export const LOCKOUT_BASE_MS = 5 * 60_000;
export const LOCKOUT_MAX_MS = 30 * 60_000;

export function delayAfterFailures(failures: number): number {
  if (failures <= 0) return 0;
  if (failures < LOCKOUT_THRESHOLD) {
    return DELAY_SCHEDULE_MS[Math.min(failures - 1, DELAY_SCHEDULE_MS.length - 1)] ?? 0;
  }
  return Math.min(LOCKOUT_BASE_MS * 2 ** (failures - LOCKOUT_THRESHOLD), LOCKOUT_MAX_MS);
}

function decayed(state: AttemptState, now: number): AttemptState {
  if (state.failures > 0 && now - state.lastFailureAt > ATTEMPT_DECAY_MS && now >= state.lockedUntil) {
    return { ...EMPTY_ATTEMPT_STATE };
  }
  return state;
}

/** Milliseconds the caller must still wait before the next attempt (0 = go). */
export function waitMs(state: AttemptState, now: number): number {
  const current = decayed(state, now);
  if (current.failures <= 0) return 0;
  const until = Math.max(current.lockedUntil, current.lastFailureAt + delayAfterFailures(current.failures));
  return Math.max(0, until - now);
}

export function isLockedOut(state: AttemptState, now: number): boolean {
  return decayed(state, now).failures >= LOCKOUT_THRESHOLD && waitMs(state, now) > 0;
}

export function recordFailure(state: AttemptState, now: number): AttemptState {
  const current = decayed(state, now);
  const failures = current.failures + 1;
  return {
    failures,
    lastFailureAt: now,
    lockedUntil: failures >= LOCKOUT_THRESHOLD ? now + delayAfterFailures(failures) : 0,
  };
}

/** A success clears every recorded failure — the success path is never taxed. */
export function recordSuccess(): AttemptState {
  return { ...EMPTY_ATTEMPT_STATE };
}

export function waitMessage(state: AttemptState, now: number): string {
  const wait = waitMs(state, now);
  if (wait <= 0) return "";
  const seconds = Math.ceil(wait / 1000);
  const when = seconds >= 120 ? `${Math.ceil(seconds / 60)} minutes` : `${seconds} second${seconds === 1 ? "" : "s"}`;
  return isLockedOut(state, now)
    ? `Too many failed attempts. Please wait ${when} before trying again. If you have forgotten your password, use the reset link instead.`
    : `Please wait ${when} before trying again.`;
}

// --- Local persistence -------------------------------------------------------
// Keyed by scope + a non-cryptographic hash of the normalized identifier, so
// one account's failures do not throttle another on a shared device and the
// raw email is not written to storage. Storage failures (private mode, quota)
// degrade to no persistence — never to a blocked form.

export type AttemptStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

function identifierHash(identifier: string): string {
  let hash = 0x811c9dc5;
  const normalized = identifier.trim().toLowerCase();
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function attemptStorageKey(scope: AuthAttemptScope, identifier: string): string {
  return `fieldlance:auth-attempts:v1:${scope}:${identifier ? identifierHash(identifier) : "session"}`;
}

function defaultStorage(): AttemptStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadAttemptState(
  scope: AuthAttemptScope,
  identifier: string,
  storage: AttemptStorage | null = defaultStorage(),
): AttemptState {
  try {
    const raw = storage?.getItem(attemptStorageKey(scope, identifier));
    if (!raw) return { ...EMPTY_ATTEMPT_STATE };
    const parsed = JSON.parse(raw) as Partial<AttemptState>;
    const failures = Number(parsed.failures);
    const lastFailureAt = Number(parsed.lastFailureAt);
    const lockedUntil = Number(parsed.lockedUntil);
    if (![failures, lastFailureAt, lockedUntil].every(Number.isFinite) || failures < 0) {
      return { ...EMPTY_ATTEMPT_STATE };
    }
    return { failures: Math.floor(failures), lastFailureAt, lockedUntil };
  } catch {
    return { ...EMPTY_ATTEMPT_STATE };
  }
}

export function saveAttemptState(
  scope: AuthAttemptScope,
  identifier: string,
  state: AttemptState,
  storage: AttemptStorage | null = defaultStorage(),
): void {
  try {
    if (!storage) return;
    const key = attemptStorageKey(scope, identifier);
    if (state.failures <= 0) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(state));
  } catch {
    // Persistence is best-effort friction; never block the form on it.
  }
}

// --- Honeypot + timing (soft signals on public forms) ------------------------
// A hidden field a human never sees or fills, plus a minimum human fill
// time. Either signal adds a fixed friction delay and nothing more: the
// submission still proceeds, so password-manager autofill or a fast
// legitimate user is slowed by seconds at most, never refused.
export const HONEYPOT_FIELD_NAME = "company_website";
export const MIN_HUMAN_FILL_MS = 1_200;
export const SOFT_SIGNAL_DELAY_MS = 2_000;

export function softSignalDelayMs(input: {
  honeypotValue: string;
  formRenderedAt: number;
  submittedAt: number;
}): number {
  const honeypotTripped = input.honeypotValue.trim().length > 0;
  const tooFast = input.submittedAt - input.formRenderedAt < MIN_HUMAN_FILL_MS;
  return honeypotTripped || tooFast ? SOFT_SIGNAL_DELAY_MS : 0;
}

export function sleep(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

// --- Generic, non-enumerating error messages ---------------------------------
// The raw provider message is never shown for login/signup/forgot: distinct
// "user not found" / "already registered" / "email not confirmed" answers
// would let anyone probe which emails have accounts. Guidance that does not
// depend on account existence (password strength, rate limit, network) is
// kept specific because it helps the legitimate user and leaks nothing.

export const GENERIC_LOGIN_ERROR =
  "Sign-in failed. Check your email and password. If you recently signed up, confirm your email first, then sign in.";
export const GENERIC_SIGNUP_MESSAGE =
  "If this email can be registered, a confirmation link will arrive shortly. If you already have an account, sign in instead.";
export const GENERIC_FORGOT_MESSAGE =
  "If this email is registered, a reset link will arrive shortly.";
export const GENERIC_CERTIFICATE_ERROR =
  "Certificate verification is unavailable right now. Please try again in a few minutes.";
export const RATE_LIMIT_MESSAGE =
  "Too many attempts. Please wait a few minutes and try again.";
export const NETWORK_MESSAGE =
  "Connection problem. Check your network and try again.";
export const WEAK_PASSWORD_MESSAGE =
  "Choose a stronger password of at least 12 characters.";

type ProviderError = { message?: string; code?: string; status?: number } | null | undefined;

function errorText(error: ProviderError): string {
  return `${error?.code ?? ""} ${error?.message ?? ""}`.toLowerCase();
}

export function isRateLimitError(error: ProviderError): boolean {
  return error?.status === 429 || /rate.?limit|too many|over_request|over_email_send/.test(errorText(error));
}

function isNetworkError(error: ProviderError): boolean {
  return /fetch|network|connection|timeout|timed out/.test(errorText(error));
}

function isWeakPasswordError(error: ProviderError): boolean {
  return /weak.?password|password.*(short|least|characters|requirements)|same_password/.test(errorText(error));
}

/**
 * Map a provider failure to the message the UI may show. For "forgot" the
 * return value is the generic success-shaped message (callers show it as a
 * status, not an error) except for rate-limit/network, which are about the
 * request, not the account, and are safe to name.
 */
export function genericAuthError(scope: AuthAttemptScope, error: ProviderError): string {
  if (isRateLimitError(error)) return RATE_LIMIT_MESSAGE;
  if (isNetworkError(error)) return NETWORK_MESSAGE;
  switch (scope) {
    case "login":
      return GENERIC_LOGIN_ERROR;
    case "signup":
      return isWeakPasswordError(error) ? WEAK_PASSWORD_MESSAGE : GENERIC_SIGNUP_MESSAGE;
    case "forgot":
      return GENERIC_FORGOT_MESSAGE;
    case "reset":
      return isWeakPasswordError(error)
        ? WEAK_PASSWORD_MESSAGE
        : "Password update failed. Open the latest reset link from your email and try again.";
    case "certificate":
      return GENERIC_CERTIFICATE_ERROR;
  }
}
