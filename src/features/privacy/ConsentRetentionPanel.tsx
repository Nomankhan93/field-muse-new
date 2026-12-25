import { useCallback, useEffect, useState } from "react";
import { db } from "../../lib/supabase/client";
import {
  CONSENT_PURPOSE_LABELS,
  CONSENT_UNAVAILABLE_MESSAGE,
  CURRENT_CONSENT_VERSION,
  SELF_SERVICE_PURPOSES,
  currentConsentStates,
  loadOwnConsentHistory,
  loadRetentionPolicies,
  loadRetentionProofs,
  recordConsentEvent,
  runRetentionPreview,
  type ConsentClient,
  type ConsentLedgerEvent,
  type ConsentPurpose,
  type RetentionPolicy,
  type RetentionProof,
  type RetentionRunResult,
} from "../../lib/consentLedger";

// WP-4 UI: own consent history with grant/withdraw (append-only events,
// version pinned), plus a platform-ops retention view (policy, dry-run
// preview, deletion-proof log) when canManageRetention is set. Degrades to
// a clear message — never a crash — while migration 00770 is not hosted yet.
export function ConsentRetentionPanel({
  userId,
  canManageRetention,
}: {
  userId: string;
  canManageRetention: boolean;
}) {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [events, setEvents] = useState<ConsentLedgerEvent[]>([]);
  const [policies, setPolicies] = useState<RetentionPolicy[]>([]);
  const [proofs, setProofs] = useState<RetentionProof[]>([]);
  const [preview, setPreview] = useState<RetentionRunResult | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const client = db as unknown as ConsentClient | null;

  const refresh = useCallback(async () => {
    if (!client) {
      setAvailable(false);
      return;
    }
    try {
      const history = await loadOwnConsentHistory(client, userId);
      setAvailable(history.available);
      setEvents(history.events);
      if (canManageRetention) {
        const [policyResult, proofResult] = await Promise.all([
          loadRetentionPolicies(client),
          loadRetentionProofs(client),
        ]);
        setPolicies(policyResult.policies);
        setProofs(proofResult.proofs);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }, [client, userId, canManageRetention]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function act(purpose: ConsentPurpose, eventType: "granted" | "withdrawn") {
    if (!client) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await recordConsentEvent(client, {
        subjectType: "account",
        subjectId: userId,
        purpose,
        eventType,
        actorId: userId,
        captureChannel: "web",
      });
      setNotice(
        eventType === "granted"
          ? `Consent granted for ${CONSENT_PURPOSE_LABELS[purpose]} (${CURRENT_CONSENT_VERSION}).`
          : `Consent withdrawn for ${CONSENT_PURPOSE_LABELS[purpose]}. The withdrawal is recorded as a new ledger event; history is preserved.`,
      );
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function dryRun() {
    if (!client) return;
    setBusy(true);
    setError("");
    try {
      setPreview(await runRetentionPreview(client));
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const states = currentConsentStates(events);

  return (
    <section className="panel" aria-label="Privacy, consent and retention">
      <h2>Privacy &amp; consent</h2>
      <p>
        Your consent is recorded in an append-only ledger with the consent
        version pinned at capture ({CURRENT_CONSENT_VERSION}). Withdrawing
        adds a new event; it never rewrites history.
      </p>
      {error && <div className="notice error" role="alert">{error}</div>}
      {notice && <div className="notice success" role="status">{notice}</div>}
      {available === false && (
        <div className="notice" role="status">{CONSENT_UNAVAILABLE_MESSAGE}</div>
      )}
      {available && (
        <>
          <ul>
            {SELF_SERVICE_PURPOSES.map((purpose) => {
              const state = states.find((s) => s.purpose === purpose);
              const granted = state?.status === "granted";
              return (
                <li key={purpose}>
                  <strong>{CONSENT_PURPOSE_LABELS[purpose]}</strong>{" "}
                  — {granted
                    ? `granted (${state?.consentVersion}, ${state?.updatedAt ? new Date(state.updatedAt).toLocaleString() : ""})`
                    : state?.status === "withdrawn"
                      ? `withdrawn (${state?.updatedAt ? new Date(state.updatedAt).toLocaleString() : ""})`
                      : "not recorded"}{" "}
                  {granted ? (
                    <button type="button" className="secondary" disabled={busy}
                      onClick={() => void act(purpose, "withdrawn")}>
                      Withdraw
                    </button>
                  ) : (
                    <button type="button" className="secondary" disabled={busy}
                      onClick={() => void act(purpose, "granted")}>
                      Grant
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <h3>Your consent history</h3>
          {events.length === 0 ? (
            <p>No consent events recorded yet.</p>
          ) : (
            <ul>
              {events.slice(0, 25).map((event) => (
                <li key={event.id}>
                  {new Date(event.created_at).toLocaleString()} —{" "}
                  {CONSENT_PURPOSE_LABELS[event.purpose]}: {event.event_type}{" "}
                  ({event.consent_version}, via {event.capture_channel})
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {canManageRetention && (
        <>
          <h3>Retention enforcement (platform operations)</h3>
          <p>
            Enforcement runs server-side on a schedule (dry-run first);
            legal holds block every data class and finance is never
            auto-deleted. Preview below is a dry run only — it deletes
            nothing and is recorded in the proof log.
          </p>
          <ul>
            {policies.map((policy) => (
              <li key={policy.data_class}>
                <strong>{policy.data_class}</strong> — {policy.description}{" "}
                ({policy.automated ? "automated" : "not automated"})
              </li>
            ))}
          </ul>
          <button type="button" className="secondary" disabled={busy || !available}
            onClick={() => void dryRun()}>
            Run retention dry-run preview
          </button>
          {preview && (
            <p role="status">
              Dry run {preview.run_id}: identity documents {preview.identity_documents},
              GPS raw coordinates {preview.attendance_gps_raw}, consent records{" "}
              {preview.consent_records}, finance {preview.finance} (batch limit{" "}
              {preview.batch_limit} per class).
            </p>
          )}
          <h4>Deletion-proof log (latest 50)</h4>
          {proofs.length === 0 ? (
            <p>No retention runs recorded yet.</p>
          ) : (
            <ul>
              {proofs.map((proof) => (
                <li key={proof.id}>
                  {new Date(proof.created_at).toLocaleString()} — {proof.data_class}:{" "}
                  {proof.action}, {proof.record_count} record(s)
                  {proof.dry_run ? " (dry run)" : ""}, ids hash {proof.record_ids_hash}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
