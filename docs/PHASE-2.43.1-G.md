# FieldLance 2.43.1-G — Operational UX, Sweep & Integration Completion

## Scope

G finishes the operator-facing integration of the coordinated 2.43.1 financial model. It does not introduce a competing ledger or weaken C1/C2/D/E/F invariants.

Implemented in this increment:

- funding workspace status, release guidance, expired-protection preview and bounded sweep action;
- compensation UI with one shared funding-state vocabulary and explicit payable-unit/max-liability copy;
- paid offer review with funding-state gating and rate × authorized-unit maximum-liability disclosure;
- amendment preview/status recovery copy and accessible live feedback;
- payable settlement blocker guidance, late-evidence recovery wording and finance error normalization;
- all-currency closure blocker guidance, server-provided resolution context and audited reopen/correction UI;
- 639px mobile behavior and minimum 44/48px financial controls retained;
- generated Supabase function type registration for `project_funding_sweep_status`;
- FC-A12 bounded sweep correction.

## Sweep contract

`project_funding_sweep_status(project)` is read-only and finance-permission protected. It reports eligible authoritative recruitment envelopes and eligible legacy commitment records by currency without changing balances.

`sweep_expired_project_funding_commitments(project, limit)` now:

1. validates project funding-management authority;
2. acquires the project-global closure lock;
3. locks all candidate currencies in deterministic order;
4. **filters full release eligibility before applying the bounded limit**;
5. processes deterministic rows with `FOR UPDATE ... SKIP LOCKED`;
6. returns remaining authoritative recruitment-envelope protection to free reserve through an append-only reservation event;
7. releases only eligible legacy commitment records that have no offered/active/completed assignment;
8. records an audit event; and
9. is naturally retry-safe because released rows no longer satisfy the candidate predicate.

The sweep releases protection, not cash. Returning free project reserve to organization availability remains the separate `release_project_funding` operation and is still server-capped by authoritative free reserve.

## UX rules

The UI must not use `shortfall === 0` alone as a claim that funding is ready. `funding_state`, server-derived caps, reservation state, closure blockers and role permissions are presented separately.

Recoverable financial/version errors preserve the operator's intent and direct the user to refresh authoritative state. Financial amounts are never exposed through operational-only closure permission.

Late evidence is never silently discarded. Financial-final states expose the audited `reopen_project_closure` correction route only to finance-finalization authority.

## Production activation rule — mandatory

> **A–H may be implemented as separate reviewable patches/commits, but C1/C2/D/E/F financial semantics must not be independently activated in production unless the resulting intermediate system satisfies the same conservation, ownership, release, and concurrency invariants.**

G is therefore not production activation authorization. H must rehearse the populated upgrade and certify the assembled release before coordinated activation.
