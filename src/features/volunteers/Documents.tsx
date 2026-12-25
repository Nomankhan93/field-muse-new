import { useEffect, useState, type FormEvent } from "react";
import { db, rpc } from "../../lib/supabase/client";
type Row =
  import("../../lib/supabase/database.types").Database["public"]["Tables"]["volunteer_documents"]["Row"];
import { validateFile } from "../../lib/files/validateFile";
import {
  REAL_ID_INTAKE_ENABLED,
  isDocumentReleased,
  isQuarantined,
  isQuarantineUnavailable,
  quarantineLabel,
  sha256OfFile,
  verifyDownloadedHash,
} from "../../lib/documentQuarantine";
import { IdentityPanel } from "./IdentityPanel";
export function Documents({
  userId,
  owner,
  reviewer,
  onChanged,
}: {
  userId: string;
  owner: boolean;
  reviewer: boolean;
  onChanged: () => Promise<void>;
}) {
  const [rows, setRows] = useState<Row[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [success, setSuccess] = useState(""),
    [loading, setLoading] = useState(true);
  async function load() {
    const r = await db!
      .from("volunteer_documents")
      .select("*")
      .eq("user_id", userId)
      .neq("state", "deleted")
      .order("created_at", { ascending: false });
    if (r.error) throw r.error;
    setRows(r.data || []);
  }
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setRows([]);
    setError("");
    db!
      .from("volunteer_documents")
      .select("*")
      .eq("user_id", userId)
      .neq("state", "deleted")
      .order("created_at", { ascending: false })
      .then((r) => {
        if (alive) {
          if (r.error) setError(r.error.message);
          else setRows(r.data || []);
          setLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [userId]);
  async function action(fn: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await fn();
      await load();
      await onChanged();
      setSuccess(message);
    } catch (e) {
      setError((e as Error).message);
      await load().catch(() => {});
    } finally {
      setBusy(false);
    }
  }
  async function upload(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget,
      f = new FormData(form),
      file = f.get("file") as File;
    await action(async () => {
      const type = await validateFile(file);
      // Hash-pin the exact bytes; the reservation enters quarantine
      // (migration 00780). While 00780 is not hosted yet, fall back to the
      // previous signature and the document is legacy-unscanned.
      const sha256 = await sha256OfFile(file);
      let d: unknown;
      try {
        d = await rpc("begin_document_upload", {
          p_name: file.name,
          p_type: type,
          p_bytes: file.size,
          p_kind: String(f.get("kind")),
          p_sha256: sha256,
        });
      } catch (e) {
        if (!isQuarantineUnavailable(e)) throw e;
        d = await rpc("begin_document_upload", {
          p_name: file.name,
          p_type: type,
          p_bytes: file.size,
          p_kind: String(f.get("kind")),
          // Pre-00780 hosted signature has no p_sha256; the generated
          // type requires it, so the legacy call is cast deliberately.
        } as never);
      }
      const reservation = d as { object_path?: unknown; id?: unknown } | null;
      if (
        !reservation ||
        typeof reservation !== "object" ||
        Array.isArray(reservation) ||
        typeof reservation.object_path !== "string" ||
        typeof reservation.id !== "string"
      )
        throw Error("Invalid document reservation response");
      const reserved = reservation as { object_path: string; id: string };
      const uploaded = await db!.storage
        .from("poem-private-documents")
        .upload(reserved.object_path, file, {
          contentType: type,
          upsert: false,
          cacheControl: "0",
        });
      if (uploaded.error) throw uploaded.error;
      await rpc("finish_document_upload", { p_id: reserved.id });
      form.reset();
    }, "Document uploaded into quarantine. It cannot be downloaded or reviewed until scan release.");
  }
  async function download(d: Row) {
    await action(async () => {
      if (!isDocumentReleased(d))
        throw Error(
          "This document is quarantined pending scan release and cannot be downloaded.",
        );
      const path = await rpc("document_download_path", { p_id: d.id });
      const r = await db!.storage.from("poem-private-documents").download(path);
      if (r.error) throw r.error;
      const verdict = await verifyDownloadedHash(d, await r.data.arrayBuffer());
      if (verdict === "mismatch")
        throw Error(
          "Downloaded bytes do not match the pinned sha256 hash. The file was not saved; report this to a FieldLance admin.",
        );
      const url = URL.createObjectURL(r.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = d.file_name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, "Download requested.");
  }
  async function remove(d: Row) {
    if (
      !window.confirm(
        `Remove ${d.file_name}? The file bytes will be deleted. Document history remains.`,
      )
    )
      return;
    await action(async () => {
      const path = await rpc("begin_document_delete", { p_id: d.id });
      const r = await db!.storage.from("poem-private-documents").remove([path]);
      if (r.error) throw r.error;
      await rpc("finish_document_delete", { p_id: d.id });
    }, "Document removed.");
  }
  return (
    <section className="panel detail">
      <h2>Private documents</h2>
      <p>
        Visible only to the volunteer and authorized FieldLance admins. NGO profile
        sharing does not include these files. PDF, JPG or PNG; maximum 5 MiB
        each, 20 current files. New uploads are hash-pinned and quarantined
        until a malware scan passes or an authorized reviewer manually
        releases them with a recorded reason; quarantined files cannot be
        downloaded or reviewed.
        {!REAL_ID_INTAKE_ENABLED &&
          " Real identity-document intake is OFF: the identity type is optional supporting evidence only and is never required."}
      </p>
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
      {owner && (
        <form className="upload-form" onSubmit={upload}>
          <label className="field">
            Document type
            <select name="kind">
              {["cv", "education", "training", "reference", "identity"].map(
                (k) => (
                  <option key={k}>{k}</option>
                ),
              )}
            </select>
          </label>
          <label className="field">
            Choose file
            <input
              type="file"
              name="file"
              required
              accept=".pdf,.jpg,.jpeg,.png"
            />
          </label>
          <button disabled={busy} className="primary">
            {busy ? "Please wait…" : "Upload document"}
          </button>
        </form>
      )}
      {loading && <p role="status">Loading documents…</p>}
      {rows.map((d) => (
        <article className="document-row" key={d.id}>
          <div className="document-heading">
            <div>
              <strong>{d.file_name}</strong>
              <small>
                {d.kind} · {(d.byte_size / 1024).toFixed(0)} KiB · {d.state}
              </small>
            </div>
            <span
              className={
                "badge " +
                (d.review_status === "accepted"
                  ? "verified"
                  : d.review_status === "rejected"
                    ? "correction_required"
                    : "pending")
              }
            >
              {d.review_status}
            </span>
          </div>
          <p>{quarantineLabel(d)}</p>
          {d.sha256_hash && (
            <p className="fine">sha256 {d.sha256_hash.slice(0, 16)}…</p>
          )}
          {d.quarantine_release_reason && (
            <p>Quarantine release reason: {d.quarantine_release_reason}</p>
          )}
          {d.review_note && <p>FieldLance review: {d.review_note}</p>}
          <div className="document-actions">
            {isDocumentReleased(d) && (
              <button
                disabled={busy}
                className="secondary"
                onClick={() => download(d)}
              >
                Download
              </button>
            )}
            {isQuarantined(d) && (
              <span className="fine">
                Download blocked while quarantined.
              </span>
            )}
            {owner && d.state === "uploading" && (
              <button
                disabled={busy}
                className="secondary"
                onClick={() =>
                  action(
                    () => rpc("finish_document_upload", { p_id: d.id }),
                    "Upload finalized.",
                  )
                }
              >
                Finalize uploaded file
              </button>
            )}
            {owner && (
              <button
                disabled={busy}
                className="secondary"
                onClick={() => remove(d)}
              >
                {d.state === "deleting" ? "Retry removal" : "Remove file"}
              </button>
            )}
          </div>
          {reviewer && isQuarantined(d) && (
            <form
              className="document-review"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                action(async () => {
                  const r = await rpc("release_document_from_quarantine", {
                    p_id: d.id,
                    p_reason: String(f.get("reason")),
                  });
                  if (
                    r &&
                    typeof r === "object" &&
                    !Array.isArray(r) &&
                    r.released === false
                  )
                    throw Error(
                      "Release refused: hash mismatch flagged. The document stays quarantined.",
                    );
                }, "Document released from quarantine (manual release recorded).");
              }}
            >
              <label className="field">
                Manual release reason (required, audited)
                <input name="reason" minLength={5} maxLength={1000} required />
              </label>
              <button disabled={busy} className="primary">
                Release from quarantine
              </button>
            </form>
          )}
          {reviewer && isDocumentReleased(d) && (
            <form
              className="document-review"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                action(
                  () =>
                    rpc("review_document", {
                      p_id: d.id,
                      p_status: String(f.get("status")),
                      p_note: String(f.get("note")),
                      p_version: d.version,
                    }),
                  "Document review saved.",
                );
              }}
            >
              <label className="field">
                Review decision
                <select name="status">
                  <option value="accepted">Accept document</option>
                  <option value="rejected">Reject / replace required</option>
                </select>
              </label>
              <label className="field">
                Review note
                <input name="note" minLength={3} maxLength={2000} required />
              </label>
              <button disabled={busy} className="primary">
                Save document review
              </button>
            </form>
          )}
        </article>
      ))}
      {!loading && !rows.length && (
        <div className="empty">
          <h3>No documents uploaded</h3>
          <p>
            Upload supporting evidence if FieldLance requests it. Identity documents
            are optional.
          </p>
        </div>
      )}
      <p className="fine">
        An incomplete upload can be finalized if its bytes were saved, or
        removed and uploaded again. Downloads are untrusted attachments:
        quarantined files stay blocked until scan pass or an audited manual
        release, and legacy files are labelled unscanned.
      </p>
      <IdentityPanel userId={userId} owner={owner} reviewer={reviewer} />
    </section>
  );
}
