# FieldLance 2.43.1-C-r1 — Public RPC Signature & Generated Types Correction

## Scope

This is a narrow corrective release on top of 2.43.1-C. It does not change recruitment-envelope accounting, contract-reservation allocation, capacity rules, offer source semantics, or paid acceptance/cancellation behavior.

C introduced richer arguments through PostgreSQL overloads for four public RPC names. PostgreSQL accepts those overloads, but Supabase catalog type generation emits duplicate `Functions` properties. C-r1 replaces each overloaded surface with one canonical function whose compatibility arguments are trailing defaults.

## Corrected RPCs

- `set_project_compensation_defaults`: historical argument prefix retained; `p_max_payable_units` becomes the optional trailing argument. Paid work still requires a finite cap.
- `create_work_assignment`: `p_max_payable_units`, `p_offer_expires_at`, and `p_request` are trailing defaults. Omitted expiry uses the existing bounded 48-hour default. Paid offers still require finite cap and request identity.
- `respond_work_assignment`: `p_request` is trailing/defaulted; paid responses still require it.
- `cancel_work_assignment`: `p_request` is trailing/defaulted; paid cancellation still requires it.

## Compatibility rule

Defaulted parameters preserve cached volunteer calls. They do not preserve unsafe cached paid mutations: the canonical C bodies retain all paid fail-closed checks.

## Database change

Forward migration only: `20261013000650_paid_rpc_signature_unification.sql`. Applied 00630/00640 migrations are not rewritten.

## Completion gate

Catalog must contain exactly one function for each corrected public RPC name, generated Supabase types must contain one corresponding `Functions` key with optional defaulted arguments, and TypeScript must accept the existing C UI payloads.
