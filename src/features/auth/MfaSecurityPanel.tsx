import { useCallback, useEffect, useRef, useState } from "react";
import { db } from "../../lib/supabase/client";
import {
  enrollTotp,
  isMfaUnavailableError,
  loadMfaState,
  recordMfaAudit,
  requestMfaRecovery,
  unenrollFactor,
  verifyTotpCode,
  type MfaClient,
  type MfaState,
  type StepUpCapability,
} from "../../lib/mfaStepUp";
import {friendlyError} from "../../lib/observability";
import {changePassword, MIN_PASSWORD_LENGTH, type PasswordChangeClient} from "../../lib/passwordChange";


// WP-3 UI: TOTP enrollment (QR + secret + verify), step-up prompt for an
// AAL1 session entering a gated capability, and factor management
// (list/unenroll; unenroll requires AAL2). Degrades to a clear message —
// never a crash or lockout — when hosted MFA is not enabled yet.
export function MfaSecurityPanel({
  userId,
  gatedCapability,
  onSatisfied,
}: {
  userId: string;
  gatedCapability?: StepUpCapability | null;
  onSatisfied?: () => void;
}) {
  const [state, setState] = useState<MfaState | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [enrollment, setEnrollment] = useState<{ factorId: string; qrCode: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [recoveryReason, setRecoveryReason] = useState("");
  const [showRecovery, setShowRecovery] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [passwordNotice, setPasswordNotice] = useState("");
  const passwordFeedbackRef = useRef<HTMLDivElement | null>(null);

  const client = db as unknown as MfaClient | null;

  const refresh = useCallback(async () => {
    if (!client) {
      setState({
        available: false,
        aal: null,
        factors: [],
        hasVerifiedFactor: false,
        unavailableMessage: "Supabase is not configured, so two-factor authentication is unavailable.",
      });
      return;
    }
    try {
      setState(await loadMfaState(client));
    } catch (e) {
      setError(friendlyError(e));
    }
  }, [client]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      const err = e as Error;
      setError(
        isMfaUnavailableError(err)
          ? "Two-factor authentication is not enabled on the hosted auth service yet. An administrator must enable TOTP MFA in the hosted Supabase dashboard before this can work; you are not locked out."
          : friendlyError(err),
      );
    } finally {
      setBusy(false);
    }
  }

  const verifiedFactor = state?.factors.find((f) => f.status === "verified") ?? null;

  return (
    <section className="panel" aria-label="Two-factor authentication">
      <h2>Two-factor authentication (MFA)</h2>
      {gatedCapability && (
        <p>
          This area requires a verified second factor (step-up) because it can manage finance,
          accounts, memberships, or platform operations.
        </p>
      )}
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="notice success" role="status">
          {notice}
        </div>
      )}
      {!state && <p role="status">Checking two-factor status…</p>}
      {state && !state.available && <div className="notice" role="status">{state.unavailableMessage}</div>}
      {state?.available && (
        <>
          <p role="status">
            Session assurance: {state.aal === "aal2" ? "AAL2 (second factor verified)" : "AAL1 (password only)"}.{" "}
            {verifiedFactor
              ? "An authenticator app is enrolled."
              : "No authenticator app is enrolled yet. Enrollment is optional during the 14-day grace period for gated capabilities."}
          </p>

          {!verifiedFactor && !enrollment && (
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const started = await enrollTotp(client!);
                  setEnrollment(started);
                  setNotice("Scan the QR code with your authenticator app, then enter the 6-digit code to confirm.");
                })
              }
            >
              Enroll authenticator app
            </button>
          )}

          {enrollment && (
            <div>
              {enrollment.qrCode.startsWith("data:") && (
                <img src={enrollment.qrCode} alt="QR code for authenticator app enrollment" width={180} height={180} />
              )}
              <p>
                Manual entry secret: <code>{enrollment.secret}</code>
              </p>
              <label className="field">
                6-digit code
                <input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="123456"
                />
              </label>
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await verifyTotpCode(client!, enrollment.factorId, code);
                    await recordMfaAudit(client!, userId, "enrolled", gatedCapability);
                    setEnrollment(null);
                    setCode("");
                    setNotice("Authenticator enrolled and this session is now AAL2.");
                    await refresh();
                    onSatisfied?.();
                  })
                }
              >
                Confirm enrollment
              </button>
            </div>
          )}

          {verifiedFactor && state.aal !== "aal2" && (
            <div>
              <label className="field">
                Authenticator code to step up
                <input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="123456"
                />
              </label>
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await verifyTotpCode(client!, verifiedFactor.id, code);
                    await recordMfaAudit(client!, userId, "step_up", gatedCapability);
                    setCode("");
                    setNotice("Step-up complete: this session is now AAL2.");
                    await refresh();
                    onSatisfied?.();
                  })
                }
              >
                Verify and continue
              </button>
            </div>
          )}

          {state.factors.length > 0 && (
            <div>
              <h3>Enrolled factors</h3>
              <ul>
                {state.factors.map((factor) => (
                  <li key={factor.id}>
                    {factor.friendly_name || "Authenticator app"} — {factor.status || "unknown"}{" "}
                    <button
                      type="button"
                      className="secondary"
                      disabled={busy || state.aal !== "aal2"}
                      title={state.aal !== "aal2" ? "Step up to AAL2 before removing a factor" : undefined}
                      onClick={() => {
                        if (!window.confirm("Remove this authenticator factor? Gated capabilities will require re-enrollment after the grace period.")) return;
                        void run(async () => {
                          await unenrollFactor(client!, factor.id);
                          await recordMfaAudit(client!, userId, "unenrolled", gatedCapability);
                          setNotice("Factor removed.");
                          await refresh();
                        });
                      }}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
              {state.aal !== "aal2" && <p>Removing a factor requires an AAL2 (stepped-up) session.</p>}
            </div>
          )}

          <div>
            <button type="button" className="secondary" onClick={() => setShowRecovery((v) => !v)}>
              Lost your authenticator?
            </button>
            {showRecovery && (
              <div>
                <p>
                  File a recovery request. A platform administrator verifies your identity out of band,
                  approves the request, and resets your factor in the hosted auth service; every step is
                  audit-logged. You will re-enroll on next sign-in.
                </p>
                <label className="field">
                  Reason
                  <input value={recoveryReason} onChange={(e) => setRecoveryReason(e.target.value)} placeholder="Lost phone" />
                </label>
                <button
                  type="button"
                  className="primary"
                  disabled={busy || !recoveryReason.trim()}
                  onClick={() =>
                    void run(async () => {
                      await requestMfaRecovery(client!, userId, recoveryReason);
                      await recordMfaAudit(client!, userId, "recovery_requested", gatedCapability);
                      setRecoveryReason("");
                      setNotice("Recovery request filed for administrator review.");
                    })
                  }
                >
                  File recovery request
                </button>
              </div>
            )}
          </div>
        </>
      )}
          <h3>Change password</h3>
      <p>Your current password is required. New passwords must be at least {MIN_PASSWORD_LENGTH} characters.</p>
      {verifiedFactor && state?.aal !== "aal2" && (
        <div className="notice" role="status">Step up to AAL2 with your authenticator code above before changing your password — MFA-enabled accounts cannot change password from an AAL1 session.</div>
      )}
      <label className="field">
        Current password
        <input type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
      </label>
      <label className="field">
        New password
        <input type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
      </label>
      <label className="field">
        Confirm new password
        <input type="password" autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
      </label>
      <button
        type="button"
        className="primary"
        disabled={busy || !db}
        onClick={() => {
          setPasswordError(""); setPasswordNotice("");
          void (async () => {
            setBusy(true);
            try {
              await changePassword(db as unknown as PasswordChangeClient, currentPassword, newPassword, confirmPassword);
              setCurrentPassword(""); setNewPassword(""); setConfirmPassword("");
              setPasswordNotice("Password changed. Other devices can no longer refresh their session and will be signed out within up to 1 hour.");
            } catch (e) {
              setPasswordError(friendlyError(e));
            } finally {
              setBusy(false);
              requestAnimationFrame(() => passwordFeedbackRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
            }
          })();
        }}
      >
        Change password
      </button>
      <div ref={passwordFeedbackRef} aria-live="polite">
        {passwordError && <div className="notice error" role="alert">{passwordError}</div>}
        {passwordNotice && <div className="notice success" role="status">{passwordNotice}</div>}
      </div>
    </section>
  );
}
