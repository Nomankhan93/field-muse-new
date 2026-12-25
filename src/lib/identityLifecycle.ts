// Identity lifecycle (2.45.0 WP-6): worker/beneficiary identity states,
// reviewer verification, duplicate matching and expiry -- machinery only.
//
// REAL-ID INTAKE STAYS OFF (REAL_ID_INTAKE_ENABLED=false in
// documentQuarantine.ts; owner gate D-245-5). Nothing here solicits a CNIC
// or any raw national ID, and the UI never sends an identifier fingerprint:
// fingerprints are salted hashes computed only by a backend/test path with a
// server-side salt. Migration 00790 stores hash-only fingerprints, withholds
// them (and duplicate_flag) from authenticated SELECT, and allows state
// changes only through reviewer-gated RPCs (never self-verify).
export type IdentityState =
  | "unverified"
  | "pending_review"
  | "verified"
  | "rejected"
  | "expired"
  | "revoked";

export type IdentityMethod =
  | "document_review"
  | "in_person"
  | "manual_attestation"
  | "third_party_provider";

/** Columns authenticated may SELECT (fingerprint/duplicate_flag withheld). */
export const IDENTITY_RECORD_COLUMNS =
  "id,subject_type,subject_id,organization_id,state,verification_method," +
  "document_id,verified_by,verified_at,expires_at,decided_by,decided_at," +
  "decision_reason,created_at,updated_at,version";

export interface IdentityRecordView {
  id: string;
  subject_type: string;
  subject_id: string;
  organization_id: string | null;
  state: IdentityState;
  verification_method: string | null;
  document_id: string | null;
  verified_by: string | null;
  verified_at: string | null;
  expires_at: string | null;
  decided_by: string | null;
  decided_at: string | null;
  decision_reason: string | null;
  created_at: string;
  updated_at: string;
  version: number;
  /** Reviewer-queue RPC only; absent from direct SELECT. */
  duplicate_flag?: boolean;
}

const TRANSITIONS: Record<IdentityState, IdentityState[]> = {
  unverified: ["pending_review"],
  pending_review: ["verified", "rejected", "unverified"],
  verified: ["revoked", "expired"],
  rejected: ["pending_review"],
  expired: ["pending_review"],
  revoked: ["pending_review"],
};

export function canTransitionIdentity(
  from: IdentityState,
  to: IdentityState,
): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export function identityStateLabel(state: string | null | undefined): string {
  switch (state) {
    case "verified":
      return "Identity verified";
    case "pending_review":
      return "Identity verification pending review";
    case "rejected":
      return "Identity verification rejected";
    case "expired":
      return "Identity verification expired";
    case "revoked":
      return "Identity verification revoked";
    default:
      return "Identity not verified";
  }
}

/** A verified record past expires_at is not current, even before the
 *  service-role expiry sweep flips its state. */
export function isIdentityCurrent(
  record: Pick<IdentityRecordView, "state" | "expires_at"> | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!record || record.state !== "verified") return false;
  return !record.expires_at || new Date(record.expires_at) > now;
}

/** Salted-hash fingerprint format (backend/test path only). The browser
 *  never computes this from a raw ID while intake is OFF. */
export function isIdentifierFingerprint(
  value: string | null | undefined,
): boolean {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

export const IDENTITY_INTAKE_OFF_NOTICE =
  "Real identity-document intake is OFF. Identity verification is not " +
  "required, no national ID number is collected, and this status only " +
  "records reviewer decisions on optional supporting evidence.";

export const IDENTITY_UNAVAILABLE_MESSAGE =
  "Identity lifecycle is not available on the hosted service yet " +
  "(migration 00790 pending). No identity status is recorded until it is hosted.";

/** True when an error means hosted migration 00790 is not applied yet
 *  (unknown RPC/table/column), so the UI degrades gracefully. Real
 *  validation/permission errors return false. */
export function isIdentityLifecycleUnavailable(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { message?: string; code?: string };
  if (e.code === "PGRST202" || e.code === "42883" || e.code === "42P01")
    return true;
  const m = (e.message || "").toLowerCase();
  return (
    (m.includes("identity") || m.includes("submit_identity")) &&
    (m.includes("does not exist") ||
      m.includes("could not find") ||
      m.includes("schema cache"))
  );
}
