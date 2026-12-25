# Upgrade to FieldLance 2.45.0

2.45.0 is the Identity, Consent & Privileged Security release on top of
2.44.0. WP-1..WP-8 are complete code-side; the frontend degrades
gracefully until the hosted steps in `docs/RELEASE-2.45.0-EXIT.md` are
done. **Real-ID intake, real GPS and real money stay OFF** — nothing in
this release enables them (D-245-5 still pending).

## What changed

- WP-1 (SEC-03/SEC-04): MapLibre bundled exact-pinned, unpkg removed
  from CSP; frontend env allowlist fails closed on unknown `VITE_*`.
- WP-2 (SEC-06): session revocation scopes (`others`/`global`) in UI.
  PKCE (SEC-02) is **not** in this release — it needs the hosted
  coordination steps in the exit checklist and its own follow-up change;
  `flowType` stays `"implicit"` until then (no half-migrated auth).
- WP-3: TOTP MFA + AAL2 step-up for finance/accounts/memberships/
  platform/workspace-finance capabilities, 14-day enrollment grace,
  admin-verified recovery. Migration `20261013000760_mfa_audit_recovery.sql`.
- WP-4 (FE-09): append-only per-subject consent ledger, retention
  policies/legal holds/deletion proofs, service-role enforcement
  (dry-run default). Migration `20261013000770_consent_ledger_retention.sql`.
- WP-5: document quarantine state + sha256 pinning + manual/scan-pass
  release; scanning provider deferred (D-245-1), legacy documents
  labelled unscanned. Migration `20261013000780_document_quarantine.sql`.
- WP-6: identity lifecycle (reviewer-gated, never self-verified,
  hash-only duplicate matching, no raw CNIC stored, no ID-number field).
  Migration `20261013000790_identity_lifecycle.sql`.
- WP-7 (SEC-05/TEST-05): client auth throttling, non-enumerating
  errors, honeypot/timing on the two public forms, server miss-rate
  limit on the sole anonymous RPC, one Node 24.x statement.
  Migration `20261013000800_public_rpc_abuse_limits.sql`.
- WP-8: this packaging — version 2.44.0 → 2.45.0, certification report
  dir `.fieldlance-certification/2.45.0` from the release constant,
  owner exit checklist. No migration.

Migration head: 00800, 109 migrations total (unchanged by WP-8).

## Hosted upgrade order (owner-run)

Full checklist: `docs/RELEASE-2.45.0-EXIT.md`. Summary:

1. Confirm 00730/00740/00750 state on hosted (never apply 00740
   without 00750); back up and verify the restore path.
2. Apply 00760, 00770, 00780, 00790, 00800 in order. Frontend is
   already deployed and degrades gracefully before each apply; after
   00780, stale cached clients fail document upload closed until
   refresh — intended.
3. Enable hosted Auth TOTP MFA; set hosted Auth rate limits; export
   hosted Auth config as D-245-4 evidence.
4. Schedule retention enforcement + identity-expiry sweeps and the
   storage cleanup job; verify each with a dry run / synthetic data.
5. Run the synthetic production verification scripts in the exit
   checklist. PKCE and real-ID intake remain separate, later decisions.
