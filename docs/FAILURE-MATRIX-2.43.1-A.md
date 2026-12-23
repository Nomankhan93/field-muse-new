# FieldLance 2.43.1-A Failure Matrix

## How to read this matrix

This is a living characterization of the 2.43.0-r1 baseline, not a claim that 2.43.1 funding integrity is already implemented.

Run:

```bash
npm run test:financial-contract-2431a
```

The command reports each row as `GAP` or `CLOSED` and succeeds when the specification/matrix are structurally valid. It is safe for normal CI during development.

Run strict final acceptance with:

```bash
npm run test:financial-contract-enforce-2431a
```

Strict mode fails while any detector still reports `GAP`. It is intentionally not part of the normal Phase-A green gate. Later 2.43.1 phases should make rows close without rewriting historical migrations.

## Matrix

| ID | Current 2.43.0-r1 condition characterized | Required 2.43.1 outcome | Closure phase |
|---|---|---|---|
| FC-A01 | Paid opportunity guard contains a missing-RESERVED-account compatibility bypass. | Missing funding infrastructure cannot represent coverage for a new paid publication. | C1 |
| FC-A02 | Offer exposure is effectively rate × required workers and has no daily/survey payable-unit cap. | Finite server maximum uses explicit compensation-unit semantics. | C1 |
| FC-A03 | One aggregate commitment is unique to an opportunity and can become active as a whole. | Envelope capacity transfers atomically to individual contract protection without double counting. | C1/C2 |
| FC-A04 | `create_work_assignment` does not create/transfer an authoritative contract funding reservation. | Every paid application/invitation-formal-offer/direct-shortlist path is protected. | C2 |
| FC-A05 | `respond_work_assignment` does not verify the same funding hold/version at acceptance. | Acceptance activates the existing hold exactly once; expiry/acceptance race has one winner. | C2 |
| FC-A06 | `release_project_funding` checks raw RESERVED balance, not authoritative free reserve after liabilities. | Release is limited to server-derived free reserve and respects legacy/unresolved protection. | D |
| FC-A07 | Rate amendment schema/RPC has no payable-unit cap or incremental funding hold. | Increased rate/cap is protected before offer; decline/expiry releases only the incremental hold. | D |
| FC-A08 | `reserve_project_funding` requires active project status, preventing ordinary resolution top-up after collection closes. | Resolution-only top-up is authorized without reopening recruitment/collection. | D |
| FC-A09 | Payable finance bridge is not linked to contract-reservation consumption. | Realization atomically moves liability representation while existing ledger bridge moves RESERVED → COMMITTED once. | E |
| FC-A10 | Fixed entitlement depends on manual claim; closure does not explicitly detect unclaimed fixed completion. | Fixed completion deterministically realizes entitlement or blocks settlement/closure until resolved. | E/F |
| FC-A11 | Closure reconciliation calls PKR explicitly and `p_version` is not an effective stale-write guard. | Closure is all-currency, versioned and rechecked under shared locks. | F |
| FC-A12 | Expired commitment sweep bounds generic pending rows before full release eligibility, allowing eligible later rows to starve. | Eligibility is filtered before deterministic bounded locking/release. | G |
| FC-A13 | No explicit `max_payable_days` / `max_payable_survey_units` contract authorization exists. | New paid contracts store explicit finite liability authorization separate from operational target. | C1/C2 |
| FC-A14 | Formal offer/amendment creation lacks payload-bound request identity for financial intent. | Same request/same payload reuses outcome; same request/different payload rejects. | B/C2/D |

## Required additional behavioral acceptance cases

The static detectors above are only source characterization. Later phases must add executable behavioral/concurrency scenarios for:

- fixed, daily and per-survey exact/insufficient/zero coverage;
- application, invitation/formal-offer and direct shortlist paths;
- offer acceptance versus expiry;
- rate and cap amendment increase/decrease;
- capacity delta and opportunity rollover;
- release versus offer/amendment/accrual;
- cancellation with earned unpaid and pending-review work;
- duplicate source event and payable reversal semantics;
- PKR, USD and mixed-currency closure;
- stale closure version;
- late evidence/correction/reopening;
- interrupted/rerun backfill;
- worker, organization, project manager, platform finance and unrelated-tenant authorization;
- real PostgreSQL multi-session races and deadlock verification.

## Acceptance discipline

A detector changing from `GAP` to `CLOSED` is necessary but not sufficient. The implementing phase must also add behavioral tests proving the new rule, relevant authorization checks and concurrency evidence where applicable.
