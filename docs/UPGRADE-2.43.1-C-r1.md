# FieldLance 2.43.1-C-r1 — Upgrade

1. Start from an applied 2.43.1-C local database (migration head `20261013000640_paid_offer_reservation.sql`).
2. Apply `20261013000650_paid_rpc_signature_unification.sql` locally.
3. Run the static and database signature gates.
4. Run `npm run types:generate` against that migrated database; do not hand-edit away duplicate generated declarations.
5. Run `npm run types:check`, `npm run check`, C1/C2/B regressions and build.
6. Regenerate metadata after generated types stabilize.

Do not rewrite 00630/00640 after they have been applied. Do not push C/C-r1 to hosted Supabase yet while Phase D funding-release/amendment/top-up safety remains open.
