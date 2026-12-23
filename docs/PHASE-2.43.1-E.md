# FieldLance 2.43.1-E — Payable Realization, Cancellation & Settlement

Baseline: validated 2.43.1-D (96 migrations). One forward migration: `20261013000680_payable_realization_contract_settlement.sql` (97 total). Applied migration history is unchanged. Development candidate; F–H remain production gates.

## Realization and conservation

The existing immutable finance journal remains monetary authority. Per-unit realized exposure is `max(net approved entitlement, net paid amount)`, equivalent to committed plus spent. Approval moves protected reserve into realized exposure in the same transaction as the existing bridge journal. Payment moves committed into spent without consuming protection again. Approval withdrawal below an already paid amount retains the paid exposure. A reversal restores contract protection; it does not make that amount freely releasable.

Each first approved unit receives a persistent authorization token bounded by its immutable effective-date cap snapshot. Withdrawal/reversal does not recycle that token into another unit; correction reuses the original unit. Cap failures roll back direct accounting actions while retaining the submitted payable. Each linked monetary movement uses its immutable payable event as reservation-event identity. Replay preserves journal and reservation conservation.

## Cancellation, completion and evidence

Accepted cancellation retains remaining protection; unaccepted offer withdrawal retains the C release behavior. Completion also retains protection. Fixed completion automatically exposes a pending entitlement; fixed cancellation on/after the accepted work start exposes an unclaimed-entitlement blocker until a claim is independently reviewed. Claims remain bounded by accepted dates. No cancellation percentage or entitlement is invented. Pending/disputed units, unpaid/overpaid balances, unresolved attendance or survey evidence, unbridged monetary events and pending amendments block settlement.

Workers acknowledge that work evidence and outstanding claims have been disclosed. This acknowledgment is not a waiver. It is tied to a server evidence revision, invalidated by payable, event, attendance, response or amendment changes. An independent NGO Admin reviews the same current revision and settles only a terminal protected contract with no blockers. Only unused remaining protection is released. This bookkeeping release does not transfer money; the existing guarded funding-release RPC remains separate.

Late evidence reopens a settled contract into financial review even if previously released funds are no longer available. Source evidence is retained; restoration requires enough same-currency free funding to reacquire the full released protection. Top up, restore protection, reconcile any unbridged events, review evidence, obtain a fresh acknowledgment, then settle again. Restoration is conservative: even a reversing adjustment can require funding before reconciliation. Unknown legacy adoption cannot be repaired by the late-evidence restoration RPC.

Operational source corrections can retain their immutable adjustment when a recognized financial coverage/review failure prevents bridging. A visible finance exception blocks new exposure, funding releases and settlement. Direct `act_work_payable` accounting commands instead fail atomically if their own bridge fails. Lock-contention errors are retriable errors, not finance exceptions; the source client must retry its retained evidence.

## Concurrency and permissions

Direct payable actions and settlement acquire the shared project/currency scope before dependent rows. Source-trigger paths can already own source/unit rows and therefore try the same scope without waiting; contention aborts with `FINANCIAL_CONCURRENCY_RETRY`, avoiding an inverted blocking cycle. Accounts lock in stable order. No separate ledger or provider payout path is introduced.

Only the assigned worker acknowledges evidence. Only an independent active NGO Admin settles, restores protection or executes manager payable actions. Existing read authorization, RLS and actor-bound request identities remain enforced. New state, authorization and exception tables grant authenticated SELECT through existing payable visibility, with no direct client writes. Private helpers and the renamed original payable RPC are not client-executable.

An offered D amendment remains acceptable after ordinary realization changes the reservation version: acceptance checks its frozen protected authorization instead of rejecting a balance-only version change. The one-pending-amendment rule, effective-date/expiry checks and funded-hold checks remain intact.

## Upgrade and UI

Migration adoption derives current exposure from immutable pre-E bridge links and moves protection into realized state without reposting journals. Inconsistent, over-cap or uncovered historical exposure is explicitly review-required; no missing caps or money are invented. Existing unprotected legacy assignments remain blocked for new exposure/release by the existing legacy policy.

The Payables workspace shows remaining, realized and released amounts, settlement blockers, worker acknowledgment, manager settlement, restoration and reconciliation actions. Unknown values remain unavailable. Requests retain stable identity while the workspace is mounted; after reload, inspect current state/history before retrying an uncertain action. Source-contract UI tests are not browser interaction certification.

## Next phase

2.43.1-F must connect contract settlement and unclaimed entitlement blockers to all-currency, versioned project final closure, and implement audited correction/reopening. Existing project closure is not certified by E. G covers eligible bounded sweeps/operational completion; H covers populated production rehearsal and final certification. No hosted migration/push is part of this patch.
