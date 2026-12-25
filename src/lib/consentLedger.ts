// Consent ledger + retention (2.45.0 WP-4, FE-09, D-245-3).
//
// Per-subject, append-only consent events (migration 00770): granting and
// withdrawing are both new rows with the consent version pinned at capture;
// history is never updated or deleted by the client. Retention periods
// (D-245-3): identity documents 90 days after the verification decision,
// consent records life-of-consent + 1 year after withdrawal, attendance/GPS
// raw coordinates 12 months then aggregate-only, finance never auto-deleted.
// Enforcement runs server-side (service-role/cron); the client only reads
// policy/proof state and can ask for an admin dry-run preview.
//
// Hosted may not have migration 00770 applied yet: every loader degrades to
// a clear "not available yet" result instead of crashing.

export const CONSENT_PURPOSES = [
  "survey_participation",
  "project_policy",
  "identity_verification",
  "document_processing",
  "gps_attendance",
  "communications",
  "data_sharing",
] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

export const CONSENT_PURPOSE_LABELS: Record<ConsentPurpose, string> = {
  survey_participation: "Survey participation",
  project_policy: "Project policy",
  identity_verification: "Identity verification",
  document_processing: "Document processing",
  gps_attendance: "GPS attendance evidence",
  communications: "Communications",
  data_sharing: "Data sharing with organizations",
};

// Purposes a signed-in user manages for themself in the privacy panel.
export const SELF_SERVICE_PURPOSES: ConsentPurpose[] = [
  "gps_attendance",
  "document_processing",
  "identity_verification",
  "communications",
  "data_sharing",
];

export const CURRENT_CONSENT_VERSION = "consent-v1-2026-12";

export type ConsentEventType = "granted" | "withdrawn";
export type ConsentSubjectType = "account" | "beneficiary" | "organization";
export type ConsentCaptureChannel =
  | "web" | "field_app" | "survey_form" | "paper" | "admin_recorded" | "api";

export interface ConsentLedgerEvent {
  id: number;
  subject_type: ConsentSubjectType;
  subject_id: string;
  organization_id: string | null;
  purpose: ConsentPurpose;
  event_type: ConsentEventType;
  consent_version: string;
  capture_channel: ConsentCaptureChannel;
  actor_id: string;
  related_record_type: string | null;
  related_record_id: string | null;
  created_at: string;
}

export interface ConsentState {
  purpose: ConsentPurpose;
  status: ConsentEventType | "never_recorded";
  consentVersion: string | null;
  updatedAt: string | null;
}

// Latest event per purpose wins; version stays pinned to that event.
export function currentConsentStates(events: ConsentLedgerEvent[]): ConsentState[] {
  const latest = new Map<ConsentPurpose, ConsentLedgerEvent>();
  for (const event of events) {
    const prior = latest.get(event.purpose);
    if (!prior || event.created_at > prior.created_at
      || (event.created_at === prior.created_at && event.id > prior.id)) {
      latest.set(event.purpose, event);
    }
  }
  return CONSENT_PURPOSES.map((purpose) => {
    const event = latest.get(purpose);
    return {
      purpose,
      status: event ? event.event_type : "never_recorded",
      consentVersion: event ? event.consent_version : null,
      updatedAt: event ? event.created_at : null,
    };
  });
}

export interface RetentionPolicy {
  data_class: string;
  description: string;
  retention_days: number | null;
  automated: boolean;
}

// Mirrors the retention_policies seed in migration 00770; shown when the
// hosted table is not reachable yet so the policy is never invisible.
export const RETENTION_POLICY_FALLBACK: RetentionPolicy[] = [
  { data_class: "identity_documents", description: "Identity documents deleted 90 days after the verification decision, unless a legal hold applies.", retention_days: 90, automated: true },
  { data_class: "consent_records", description: "Consent records retained for the life of the consent plus 1 year after withdrawal; active consent is never auto-deleted.", retention_days: 365, automated: true },
  { data_class: "attendance_gps_raw", description: "Attendance/GPS raw coordinates nulled after 12 months; session and aggregate quality/permission state preserved.", retention_days: 365, automated: true },
  { data_class: "finance", description: "Finance records retained per accounting law. No automated finance deletion.", retention_days: null, automated: false },
];

export interface RetentionProof {
  id: number;
  run_id: string;
  data_class: string;
  action: string;
  record_count: number;
  record_ids_hash: string;
  dry_run: boolean;
  executed_by: string;
  created_at: string;
}

export interface RetentionRunResult {
  run_id: string;
  dry_run: boolean;
  batch_limit: number;
  identity_documents: number;
  attendance_gps_raw: number;
  consent_records: number;
  finance: number;
}

type DbError = { message: string; code?: string } | null;
export interface ConsentClient {
  from(table: string): {
    insert(row: Record<string, unknown>): PromiseLike<{ error: DbError }>;
    select(columns: string): {
      eq(column: string, value: string): {
        order(column: string, opts: { ascending: boolean }): {
          limit(n: number): PromiseLike<{ data: unknown[] | null; error: DbError }>;
        };
      };
      order(column: string, opts: { ascending: boolean }): {
        limit(n: number): PromiseLike<{ data: unknown[] | null; error: DbError }>;
      };
    };
  };
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: DbError }>;
}

// PostgREST reports a missing table/function (migration not hosted yet) as
// PGRST205/PGRST202 or a "does not exist" message. That is degradation, not
// a crash; every other error is surfaced.
export function isConsentLedgerUnavailable(error: DbError): boolean {
  if (!error) return false;
  return error.code === "PGRST205" || error.code === "PGRST202"
    || /does not exist|could not find the (table|function)/i.test(error.message);
}

export const CONSENT_UNAVAILABLE_MESSAGE =
  "Consent and retention records are not available on the hosted service yet (migration 00770 pending). Nothing was recorded; your existing access is unchanged.";

export async function recordConsentEvent(
  client: ConsentClient,
  input: {
    subjectType: ConsentSubjectType;
    subjectId: string;
    organizationId?: string | null;
    purpose: ConsentPurpose;
    eventType: ConsentEventType;
    consentVersion?: string;
    captureChannel?: ConsentCaptureChannel;
    actorId: string;
    relatedRecordType?: string | null;
    relatedRecordId?: string | null;
  },
): Promise<void> {
  const { error } = await client.from("consent_ledger").insert({
    subject_type: input.subjectType,
    subject_id: input.subjectId,
    organization_id: input.organizationId ?? null,
    purpose: input.purpose,
    event_type: input.eventType,
    consent_version: input.consentVersion ?? CURRENT_CONSENT_VERSION,
    capture_channel: input.captureChannel ?? "web",
    actor_id: input.actorId,
    related_record_type: input.relatedRecordType ?? null,
    related_record_id: input.relatedRecordId ?? null,
  });
  if (error) {
    throw new Error(isConsentLedgerUnavailable(error) ? CONSENT_UNAVAILABLE_MESSAGE : error.message);
  }
}

export async function loadOwnConsentHistory(
  client: ConsentClient,
  userId: string,
): Promise<{ available: boolean; events: ConsentLedgerEvent[] }> {
  const { data, error } = await client.from("consent_ledger")
    .select("id,subject_type,subject_id,organization_id,purpose,event_type,consent_version,capture_channel,actor_id,related_record_type,related_record_id,created_at")
    .eq("subject_id", userId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) {
    if (isConsentLedgerUnavailable(error)) return { available: false, events: [] };
    throw new Error(error.message);
  }
  const events = ((data ?? []) as ConsentLedgerEvent[])
    .filter((e) => e.subject_type === "account" && e.subject_id === userId);
  return { available: true, events };
}

export async function loadRetentionPolicies(
  client: ConsentClient,
): Promise<{ available: boolean; policies: RetentionPolicy[] }> {
  const { data, error } = await client.from("retention_policies")
    .select("data_class,description,retention_days,automated")
    .order("data_class", { ascending: true })
    .limit(20);
  if (error) {
    if (isConsentLedgerUnavailable(error)) return { available: false, policies: RETENTION_POLICY_FALLBACK };
    throw new Error(error.message);
  }
  return { available: true, policies: (data ?? []) as RetentionPolicy[] };
}

export async function loadRetentionProofs(
  client: ConsentClient,
): Promise<{ available: boolean; proofs: RetentionProof[] }> {
  const { data, error } = await client.from("retention_deletion_proofs")
    .select("id,run_id,data_class,action,record_count,record_ids_hash,dry_run,executed_by,created_at")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) {
    if (isConsentLedgerUnavailable(error)) return { available: false, proofs: [] };
    throw new Error(error.message);
  }
  return { available: true, proofs: (data ?? []) as RetentionProof[] };
}

// Admin-only dry-run preview (server enforces platform admin; never applies).
export async function runRetentionPreview(client: ConsentClient): Promise<RetentionRunResult> {
  const { data, error } = await client.rpc("retention_preview", { p_batch_limit: 500 });
  if (error) {
    throw new Error(isConsentLedgerUnavailable(error) ? CONSENT_UNAVAILABLE_MESSAGE : error.message);
  }
  return data as RetentionRunResult;
}
