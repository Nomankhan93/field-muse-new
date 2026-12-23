# FieldLance 2.43.1-C-r2 — Paid Offer Acceptance, Retry & Upgrade Correction

Baseline: uploaded 2.43.1-C-r1, 94 migrations through 00650. New forward migration: `20261013000660_paid_offer_retry_correction.sql`; total 95.

## Changes

- Fix the shared reservation transition trigger: branch on the table before referencing table-specific NEW/OLD fields. Behavioral testing found paid acceptance failed with `record "new" has no field "opportunity_id"`. Immutability, allowed transitions and shadow amendment restrictions remain enforced.
- Replay committed paid offer requests before time-dependent expiry validation or mutable source lookup, after checking current project authorization and original actor/intent. Serialize same-key offer requests before deriving defaults. Original C/C-r1 requests with explicit expiry retain compatible replay; legacy calls that omitted expiry cannot reconstruct their original input and fail safely on mismatch.
- Retain the offer request key in memory across uncertain network outcomes for identical form payloads. A changed payload uses a new key. A successful result clears its key. Reloading/unmounting does not persist keys or financial terms.
- Show the shared unit cap, maximum amount, expiry and extension/evidence policy before inline worker acceptance and in assignment details. Missing values display review-required text.
- Volunteer offer submission no longer parses a nonexistent paid expiry field.
- Add a local, history-aware pending-00630 preparation script. Applied migration files are preserved; pending migration classification is moved before constraint validation only after exact baseline hash verification.
- Add populated-upgrade, real PGlite RPC lifecycle and rendered-summary/retry tests. Keep final financial enforcement separate and explicitly failing until D–G are implemented.

## Boundaries

No new public RPC signature or table column; generated database types remain unchanged. No ledger redesign, D amendment funding, E realization/settlement or F closure implementation. No hosted deployment performed or authorized by this package. C-r2 is a development correction, not production financial certification.

The trigger correction also exercises shadow amendment updates, without activating amendment holds. Existing recruitment consent, eligibility checks, tenant boundaries and reservation monetary constraints remain in place.

## Next increment

2.43.1-D — Amendments & Funding Mutation Safety. Complete free-reserve release, incremental amendment holds, closed-project resolution top-ups and competing mutation controls. Coordinate production activation with E/F and H certification.
