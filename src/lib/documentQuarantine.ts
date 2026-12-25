// Document quarantine (2.45.0 WP-5, D-245-1): quarantine state first,
// scanning provider deferred. New volunteer-document uploads enter
// state='quarantined' with a client-computed sha256 pin and
// scan_status='pending'; they cannot be downloaded, shared, or reviewed
// until a scan pass (future provider, service-role RPC) or an authorized
// reviewer's manual release with a reason. Existing documents are
// grandfathered as scan_status='legacy_unscanned' and labelled as such --
// never silently presented as scanned.
//
// REAL-ID INTAKE STAYS OFF. The optional 'identity' document kind remains
// exactly as before (optional supporting evidence); nothing here enables
// real identity-document intake, requires it, or verifies identity from
// it. Enabling intake needs WP-3..WP-6 verification plus the owner's
// explicit D-245-5 yes, and flipping this flag in its own change.
export const REAL_ID_INTAKE_ENABLED = false;

export type ScanStatus =
  | "pending"
  | "pass"
  | "fail"
  | "manual_release"
  | "legacy_unscanned";

export interface QuarantineFields {
  state: string;
  // Absent while hosted migration 00780 is pending: rows then behave as
  // legacy (pre-quarantine) and are labelled that way.
  scan_status?: string | null;
  sha256_hash?: string | null;
  hash_mismatch?: boolean | null;
  scanner?: string | null;
  scanned_at?: string | null;
  quarantine_released_at?: string | null;
  quarantine_release_reason?: string | null;
}

export function scanStatusOf(doc: QuarantineFields): ScanStatus {
  const s = doc.scan_status;
  if (
    s === "pending" ||
    s === "pass" ||
    s === "fail" ||
    s === "manual_release" ||
    s === "legacy_unscanned"
  )
    return s;
  return doc.state === "quarantined" ? "pending" : "legacy_unscanned";
}

export function isQuarantined(doc: QuarantineFields): boolean {
  return doc.state === "quarantined";
}

/** Download/share/review-as-ready is allowed only for released or
 *  grandfathered-legacy documents, and never after a hash mismatch. */
export function isDocumentReleased(doc: QuarantineFields): boolean {
  if (doc.state !== "ready" || doc.hash_mismatch) return false;
  const s = scanStatusOf(doc);
  return s === "pass" || s === "manual_release" || s === "legacy_unscanned";
}

export function quarantineLabel(doc: QuarantineFields): string {
  if (doc.hash_mismatch)
    return "Quarantined — hash mismatch flagged; download blocked";
  switch (scanStatusOf(doc)) {
    case "pending":
      return "Quarantined — awaiting malware scan; download blocked";
    case "fail":
      return "Quarantined — scan failed; download blocked";
    case "pass":
      return `Scan passed${doc.scanner ? ` (${doc.scanner})` : ""}`;
    case "manual_release":
      return "Released from quarantine by reviewer (manual release, no scan)";
    case "legacy_unscanned":
      return "Legacy document — uploaded before quarantine, not scanned";
  }
}

export const QUARANTINE_UNAVAILABLE_MESSAGE =
  "Document quarantine is not available on the hosted service yet " +
  "(migration 00780 pending). Uploads follow the previous flow and are " +
  "treated as legacy unscanned until quarantine is hosted.";

/** True when an RPC error means hosted migration 00780 is not applied yet
 *  (unknown function / missing column), so the UI can degrade gracefully
 *  instead of failing the upload. Real validation errors return false. */
export function isQuarantineUnavailable(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { message?: string; code?: string };
  if (e.code === "PGRST202" || e.code === "42883" || e.code === "42703")
    return true;
  const m = (e.message || "").toLowerCase();
  return (
    m.includes("begin_document_upload") &&
    (m.includes("does not exist") ||
      m.includes("could not find") ||
      m.includes("schema cache"))
  );
}

/** SHA-256 hex digest via WebCrypto (browser and Node >= 19 global). */
export async function sha256Hex(
  data: ArrayBuffer | Uint8Array,
): Promise<string> {
  const bytes =
    data instanceof Uint8Array
      ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
      : data;
  const digest = await crypto.subtle.digest("SHA-256", bytes as ArrayBuffer);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function sha256OfFile(file: {
  arrayBuffer(): Promise<ArrayBuffer>;
}): Promise<string> {
  return sha256Hex(await file.arrayBuffer());
}

export function isSha256Hex(value: string | null | undefined): boolean {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

/** Verify downloaded bytes against the pinned hash. Legacy documents have
 *  no pin (null) and verify as 'unpinned', never as a pass. */
export async function verifyDownloadedHash(
  doc: QuarantineFields,
  data: ArrayBuffer | Uint8Array,
): Promise<"match" | "mismatch" | "unpinned"> {
  if (!isSha256Hex(doc.sha256_hash)) return "unpinned";
  return (await sha256Hex(data)) === doc.sha256_hash ? "match" : "mismatch";
}
