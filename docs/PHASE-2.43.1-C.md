# FieldLance 2.43.1-C — Paid Publication Envelope & Paid Offer Reservation

## Status

2.43.1-C combines the C1 and C2 development boundaries into one coordinated implementation increment. C1 activates finite-liability paid publication envelopes; C2 activates authoritative per-contract reservations for every formal paid offer path. They are packaged together so an intermediate deployment cannot publish with the new envelope model while offers still use the old aggregate commitment model.

Package marker: `2.43.1-C`.

Database head after this phase:

- `20261013000630_paid_publication_envelope.sql`
- `20261013000640_paid_offer_reservation.sql`

Expected migration count: **93**.

This remains an intermediate 2.43.1 development phase. D/E/F/G/H are still required before production certification.

## C1 — Paid Publication Envelope

### Authoritative cap source

Paid project compensation now includes `compensation_max_payable_units`.

- fixed assignment: exactly one payable unit;
- daily rate: explicit maximum payable days;
- per verified survey: explicit maximum payable surveys;
- `target_surveys` remains operational scheduling guidance and is never reused as a financial cap.

The server computes `max_contract_amount = round(rate × max_payable_units, 4)`. New paid publication cannot proceed without a finite cap.

### Funding-required publication state

Paid opportunity snapshots now store:

- `max_payable_units_per_contract`;
- `max_contract_amount`;
- `funding_state` (`awaiting_cap`, `awaiting_funding`, `funded`, `legacy_review_required`, or `not_required`).

A paid automatic listing remains hidden/draft until the project has finite terms, no unresolved unprotected legacy paid contract in scope, and enough authoritative free reserve to fund the recruitment capacity. `awaiting_cap` is a valid paid draft state with null cap/maximum; only `awaiting_funding`/`funded` rows may carry a finite cap snapshot, and only funded rows may publish.

### Recruitment envelope

Publishing a paid opportunity creates one authoritative `project_recruitment_envelopes` owner for the maximum remaining recruitment exposure:

```text
authorized envelope = max contract amount × remaining recruitment capacity
```

Creating the envelope is an ownership allocation inside the existing RESERVED ledger. It does not post another finance journal and does not move cash twice.

### Capacity delta and rollover

Changes to compensation version or required volunteer capacity roll the automatic marketplace listing forward. The old envelope keeps allocations already transferred to contract reservations and releases only its unallocated remainder. The replacement listing must independently prove current finite terms and funding.

Historical paid opportunities are not rewritten with invented caps. Existing paid assignments without authoritative contract reservations are treated as legacy review blockers for **all** new paid offer sources, including direct shortlist. Existing compatible envelopes count toward current publication coverage so a later remaining-capacity refresh never demands duplicate funding.

### Concurrency safety

Canonical finance mutations still acquire the B project/currency advisory boundary before lower-order rows. Existing project AFTER triggers may already hold the survey-project row when marketplace synchronization runs, so C1 uses a non-blocking same-scope advisory acquisition in trigger paths. If a canonical finance mutation already owns the scope, the project update fails with `FINANCIAL_CONCURRENCY_RETRY` instead of waiting in the inverse row/advisory order and risking a deadlock.

## C2 — Every Paid Offer Protected

### Formal offer sources

The current paid `create_work_assignment` path covers:

- application-derived offers;
- accepted-invitation-derived offers;
- direct shortlist offers.

Compensation terms remain server-derived from the authorized opportunity snapshot or current project default. Client compensation values are compatibility/display inputs, not authority.

### Contract reservation at offer issuance

Every new paid formal offer requires:

- finite `max_payable_units`;
- server-derived `max_contract_amount`;
- explicit offer expiry;
- payload-bound request UUID.

If the offer comes from the current funded recruitment opportunity, protection transfers atomically:

```text
recruitment envelope remaining ↓
recruitment envelope allocated ↑
contract reservation remaining ↑
```

No second RESERVED debit is created.

A direct shortlist or eligible **historical/closed** source without a current envelope may acquire protection directly from authoritative free reserve. A live funded opportunity that should have an envelope but does not is `FUNDING_REVIEW_REQUIRED`, not silently repaired by taking unrelated reserve. Envelope allocation also enforces its snapshotted worker-slot capacity independently of money, so a lower per-offer cap cannot manufacture extra positions from monetary leftovers.

### Acceptance

Worker acceptance verifies the exact live offered reservation, including rate, currency, payable-unit cap, maximum amount and assignment offer version. Acceptance changes the same reservation from `offered` to `active`; it does not reserve again.

### Decline, withdrawal and expiry

Decline, organization withdrawal and explicit offer expiry release only an `offered` contract reservation. If its source envelope is still the live funded opportunity, allocation returns to that envelope; otherwise the released amount returns to free reserve while preserving audit history.

Concurrent acceptance/expiry is serialized by the project/currency request boundary plus assignment/contract row locks, so only one terminal transition can commit.

### Active cancellation

C2 does **not** decide earned/unresolved liability on an active paid contract. Cancellation moves the reservation to `terminal_protected`, retaining the remaining protection until Phase E performs the obligation assessment. Cancellation therefore does not imply release.

### Cached client safety

Old paid-client signatures fail closed and ask for a refreshed client. Volunteer compatibility remains available. This prevents cached clients from creating or responding to paid offers without the new cap/request contract.

## UI integration

The project compensation workspace now captures the finite payable-unit cap and reports the funding state. Finance shows recruitment-envelope, contract-reservation, amendment-hold and free-reserve values. Formal offer UI shows the financial cap, maximum contract amount and expiry separately from the operational survey target. Actionable funding/cap/expiry/concurrency failures are surfaced instead of a generic recruitment error.

## Security

Direct authenticated INSERT/UPDATE/DELETE remains denied on reservation state. C1 drops only the recruitment-envelope shadow guard; C2 drops only the contract-reservation shadow guard. Amendment holds remain shadow-only until D.

Private allocation/release helpers keep execute revoked from `public`, `anon` and `authenticated`; clients use guarded public RPCs.

## Known remaining 2.43.1 gaps

After C1/C2, the Phase-A living matrix should close FC-A01 through FC-A05 plus FC-A13. These remain open:

- FC-A06 — release limited to authoritative free reserve (D);
- FC-A07 — amendment incremental hold (D);
- FC-A08 — resolution top-up after collection close (D);
- FC-A09 — reservation-to-payable realization handoff (E);
- FC-A10 — fixed entitlement/closure protection (E/F);
- FC-A11 — all-currency closure + closure version (F);
- FC-A12 — bounded eligible sweep (G);
- FC-A14 — amendment request identity remains incomplete until D.

Do not interpret a green C1/C2 gate as production-certified 2.43.1.

## Next phase

`FieldLance 2.43.1-D — Amendments & Funding Mutation Safety`.
