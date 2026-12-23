# FieldLance 2.43.1-C-r1 — Validation

Required targeted gates:

```bash
npm run test:paid-rpc-signatures-2431cr1
npm run test:paid-rpc-signatures-db-2431cr1
npm run test:paid-publication-envelope-2431c1
npm run test:paid-offer-reservation-2431c2
npm run test:paid-funding-db-2431c
npm run test:financial-reservation-2431b
npm run test:financial-reservation-db-2431b
npm run types:generate
npm run types:check
npm run check
npm run build
git diff --check
npm run release:consistency
```

Acceptance requires one catalog function per corrected RPC name and no duplicate identifiers after real catalog-derived type generation. The existing C UI must keep sending finite caps, expiry and paid request identities. Historical preflight failures unrelated to C-r1 should be recorded separately rather than weakening this gate.
