# FieldLance 2.43.1-A — Validation Results

Date: 2026-10-12

## Completed in the build workspace

### Financial contract characterization

Command:

```bash
npm run test:financial-contract-2431a
```

Result: **PASS**.

- 5 specification/harness checks passed.
- 14 documented financial-integrity scenarios were detected as `GAP` against the retained 2.43.0-r1 runtime baseline.
- 0 scenarios were falsely reported as closed.
- Characterization mode exited successfully by design.

### Strict future enforcement

Command:

```bash
npm run test:financial-contract-enforce-2431a
```

Result: **EXPECTED NON-ZERO (exit 1)**.

All 14 known scenarios remain open because Phase A intentionally does not modify runtime/database behavior. This confirms that the strict command is not producing a false production-ready green result.

### Release/metadata consistency

Commands:

```bash
npm run metadata:generate
npm run release:consistency
```

Result: **PASS**.

- metadata outputs regenerated successfully;
- metadata check passed;
- release consistency: 7/7 scenarios passed;
- package/lockfile/current-doc release marker: `2.43.1-A`.

### Database baseline preservation

Result: **PASS**.

- migration count: 89;
- migration head: `20261013000600_data_integrity_reporting_security_fix.sql`;
- baseline-vs-Phase-A recursive comparison of `supabase/migrations/`: no differences;
- baseline-vs-Phase-A recursive comparison of `src/`: no differences.

Combined SHA-256 over the ordered Phase-A migration file hashes during validation:

```text
05effa15c3848cd04106cf106a94523aaa4d1fe8990f4f5fa4f49c785255b6e1
```

### Whitespace/diff validation

A temporary Git repository was created from the supplied clean baseline, then the Phase-A working tree was overlaid and checked with:

```bash
git diff --check
```

Result: **PASS**.

## Dependency-backed checks not executed in this sandbox

A clean `npm ci --ignore-scripts` was attempted, but dependency installation did not complete in the build sandbox (empty npm cache/network install timeout). The partial install was removed.

Therefore the following dependency-backed commands were **not claimed as executed here**:

```bash
npm run test:funding-assurance
npm run test:finance-payables-2428
npm run test:project-lifecycle-24115
npm run test:data-integrity-2430
npm run check
npm run build
```

They remain required local validation commands in `docs/VALIDATION-2.43.1-A.md`. Because Phase A changes no TypeScript source, SQL migration, RLS, grant or runtime RPC implementation, this limitation does not convert the Phase-A characterization into production certification; it must still be run in the normal FieldLance WSL2/Node 24 development environment before commit/merge.

## Certification status

**2.43.1-A specification artifact: built and statically validated.**

**FieldLance 2.43.1 production financial-integrity release: not certified.**

Next implementation boundary: **2.43.1-B — Reservation Foundation, Security & Concurrency Protocol**.
