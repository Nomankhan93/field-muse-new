# Validation contract — FieldLance 2.43.1-G

G acceptance requires:

- FC-A12 reports CLOSED in strict financial contract enforcement;
- eligibility is filtered before the bounded sweep limit;
- authoritative envelope release is append-only/audited and legacy sweep does not release records backing offered/active/completed assignments;
- repeated sweeps are safe and concurrent workers use deterministic `SKIP LOCKED` selection;
- funding/release/offer/amendment/payable/closure screens use server state rather than inferred zero/covered claims;
- closure correction uses fresh `closure_version` and the audited reopen RPC;
- finance-restricted closure data remains restricted;
- 639px mobile layout and accessible live/error states are preserved;
- database function types include the G sweep preview RPC;
- source check, targeted regressions and production build pass locally before H.

H remains the production certification boundary.
