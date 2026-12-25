import { useEffect, useState, type FormEvent } from "react";
import { db, rpc } from "../../lib/supabase/client";
import {
  IDENTITY_INTAKE_OFF_NOTICE,
  IDENTITY_RECORD_COLUMNS,
  IDENTITY_UNAVAILABLE_MESSAGE,
  identityStateLabel,
  isIdentityCurrent,
  isIdentityLifecycleUnavailable,
  type IdentityRecordView,
} from "../../lib/identityLifecycle";
import { isDocumentReleased } from "../../lib/documentQuarantine";

// Identity lifecycle panel (2.45.0 WP-6). Real-ID intake stays OFF: no
// national ID / CNIC field exists here and no fingerprint is ever sent from
// the browser. Owners see/submit their own status; reviewers
// (manageVolunteers-equivalent, enforced again in the RPCs) work the queue.
export function IdentityPanel({
  userId,
  owner,
  reviewer,
}: {
  userId: string;
  owner: boolean;
  reviewer: boolean;
}) {
  const [record, setRecord] = useState<IdentityRecordView | null>(null);
  const [queue, setQueue] = useState<IdentityRecordView[]>([]);
  const [docs, setDocs] = useState<{ id: string; file_name: string }[]>([]);
  const [unavailable, setUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    const r = await db!
      .from("identity_records")
      .select(IDENTITY_RECORD_COLUMNS)
      .eq("subject_type", "worker")
      .eq("subject_id", userId)
      .maybeSingle();
    if (r.error) throw r.error;
    setRecord((r.data as IdentityRecordView | null) || null);
    if (reviewer) {
      const q = await rpc("identity_review_queue", {});
      setQueue(Array.isArray(q) ? (q as unknown as IdentityRecordView[]) : []);
    }
    if (owner) {
      const d = await db!
        .from("volunteer_documents")
        .select("*")
        .eq("user_id", userId)
        .eq("kind", "identity")
        .eq("state", "ready")
        .order("created_at", { ascending: false });
      if (d.error) throw d.error;
      setDocs(
        (d.data || [])
          .filter((doc) => isDocumentReleased(doc))
          .map((doc) => ({ id: doc.id, file_name: doc.file_name })),
      );
    }
  }

  useEffect(() => {
    let alive = true;
    setLoading(true);
    load()
      .catch((e) => {
        if (!alive) return;
        if (isIdentityLifecycleUnavailable(e)) setUnavailable(true);
        else setError((e as Error).message);
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, owner, reviewer]);

  async function action(fn: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const result = await fn();
      await load();
      if (
        result &&
        typeof result === "object" &&
        !Array.isArray(result) &&
        (result as { duplicate_flag?: unknown }).duplicate_flag === true &&
        (result as { verified?: unknown }).verified === false
      ) {
        setError(
          "Duplicate identity flagged: this identity matches an already-verified record. It was not verified and stays pending review.",
        );
      } else setSuccess(message);
    } catch (e) {
      if (isIdentityLifecycleUnavailable(e)) setUnavailable(true);
      else setError((e as Error).message);
      await load().catch(() => {});
    } finally {
      setBusy(false);
    }
  }

  function reviewerActions(r: IdentityRecordView) {
    if (!reviewer) return null;
    return (
      <>
        {r.duplicate_flag && (
          <p className="notice error" role="alert">
            Duplicate warning: this submission matches another identity
            record. Verify only after resolving the duplicate out of band.
          </p>
        )}
        {r.state === "pending_review" && (
          <form
            className="document-review"
            onSubmit={(e: FormEvent<HTMLFormElement>) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const decision = String(f.get("decision"));
              action(
                () =>
                  rpc("review_identity", {
                    p_record_id: r.id,
                    p_decision: decision,
                    p_reason: String(f.get("reason") || "") || null,
                  }),
                decision === "verified"
                  ? "Identity verified."
                  : "Identity verification rejected.",
              );
            }}
          >
            <label className="field">
              Identity decision
              <select name="decision">
                <option value="verified">Verify identity</option>
                <option value="rejected">Reject verification</option>
              </select>
            </label>
            <label className="field">
              Reason (required to reject, audited)
              <input name="reason" maxLength={1000} />
            </label>
            <button disabled={busy} className="primary">
              Save identity decision
            </button>
          </form>
        )}
        {r.state === "verified" && (
          <form
            className="document-review"
            onSubmit={(e: FormEvent<HTMLFormElement>) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              action(
                () =>
                  rpc("revoke_identity", {
                    p_record_id: r.id,
                    p_reason: String(f.get("reason")),
                  }),
                "Identity verification revoked.",
              );
            }}
          >
            <label className="field">
              Revocation reason (required, audited)
              <input name="reason" minLength={5} maxLength={1000} required />
            </label>
            <button disabled={busy} className="secondary">
              Revoke identity verification
            </button>
          </form>
        )}
      </>
    );
  }

  const queueRecord = queue.find(
    (q) => q.subject_type === "worker" && q.subject_id === userId,
  );
  const shown = queueRecord || record;

  return (
    <section className="panel detail">
      <h2>Identity verification status</h2>
      <p>{IDENTITY_INTAKE_OFF_NOTICE}</p>
      {unavailable && (
        <div className="notice" role="status">
          {IDENTITY_UNAVAILABLE_MESSAGE}
        </div>
      )}
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      {success && (
        <div className="notice success" role="status">
          {success}
        </div>
      )}
      {loading && <p role="status">Loading identity status…</p>}
      {!loading && !unavailable && (
        <>
          <p>
            <span
              className={
                "badge " +
                (shown && isIdentityCurrent(shown)
                  ? "verified"
                  : shown?.state === "pending_review"
                    ? "pending"
                    : "correction_required")
              }
            >
              {identityStateLabel(shown?.state)}
            </span>{" "}
            {shown?.state === "verified" && shown.expires_at &&
              `Expires ${shown.expires_at.slice(0, 10)}.`}
            {shown?.decision_reason &&
              ` Decision reason: ${shown.decision_reason}`}
          </p>
          {owner &&
            (!shown ||
              ["unverified", "rejected", "expired", "revoked"].includes(
                shown.state,
              )) &&
            (docs.length ? (
              <form
                className="document-review"
                onSubmit={(e: FormEvent<HTMLFormElement>) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  action(
                    () =>
                      rpc("submit_identity_for_review", {
                        p_subject_type: "worker",
                        p_subject_id: userId,
                        p_document_id: String(f.get("document")),
                        p_method: "document_review",
                      }),
                    "Identity submitted for review.",
                  );
                }}
              >
                <label className="field">
                  Released identity document (optional evidence)
                  <select name="document">
                    {docs.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.file_name}
                      </option>
                    ))}
                  </select>
                </label>
                <button disabled={busy} className="primary">
                  Submit identity for review
                </button>
              </form>
            ) : (
              <p className="fine">
                To request identity review, first upload an identity document
                above and wait for quarantine release. Quarantined documents
                cannot verify identity. This is optional while intake is OFF.
              </p>
            ))}
          {owner && shown?.state === "pending_review" && (
            <button
              disabled={busy}
              className="secondary"
              onClick={() =>
                action(
                  () =>
                    rpc("withdraw_identity_submission", {
                      p_record_id: shown.id,
                    }),
                  "Identity submission withdrawn.",
                )
              }
            >
              Withdraw identity submission
            </button>
          )}
          {shown && reviewerActions(shown)}
          {reviewer && queue.length > 0 && (
            <>
              <h3>Identity review queue</h3>
              {queue.map((q) => (
                <article className="document-row" key={q.id}>
                  <div className="document-heading">
                    <div>
                      <strong>
                        {q.subject_type} {q.subject_id.slice(0, 8)}…
                      </strong>
                      <small>
                        {q.verification_method || "no method"} · since{" "}
                        {q.created_at.slice(0, 10)}
                      </small>
                    </div>
                    <span className="badge pending">
                      {identityStateLabel(q.state)}
                    </span>
                  </div>
                  {q.subject_id !== userId && reviewerActions(q)}
                </article>
              ))}
            </>
          )}
        </>
      )}
    </section>
  );
}
