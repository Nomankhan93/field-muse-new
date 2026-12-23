# FieldLance 2.43.1-G validation results

Build date: 2026-10-15. Scope: Operational UX, Sweep & Integration Completion.

This build environment validated source contracts and integration wiring. It did **not** deploy or mutate hosted Supabase.

## Passed here

| Gate | Result |
|---|---|
| G operational integration source contract | **12/12 PASS** |
| Phase-A strict financial matrix | **14/14 CLOSED; 0 GAP** |
| F closure source contract | **15/15 PASS** |
| F closure UI contract | **5/5 PASS** |
| 2.42.11 dashboard/table/form/dialog consistency regression | **15/15 PASS** |
| Workforce Marketplace regression | **10/10 PASS** |
| Modified TypeScript/TSX parser check | **8/8 PASS** |
| Release consistency | **7/7 PASS** |

## Environment-limited gates

| Gate | Status | Reason |
|---|---|---|
| `test:sweep-db-2431g` | **NOT EXECUTED** | The container could not complete dependency installation; `@electric-sql/pglite` was unavailable. |
| `test:sweep-concurrency-2431g` | **NOT EXECUTED** | Docker/PostgreSQL is unavailable in this build container. |
| Full `npm run check` | **NOT EXECUTED** | Project dependencies could not be installed in this container. Modified TS/TSX files were parser-checked with TypeScript 5.8.3 instead. |
| Production `npm run build` | **NOT EXECUTED** | Project dependencies could not be installed in this container. |
| Hosted migration / production smoke | **NOT RUN BY DESIGN** | Phase H owns hosted dry-run, coordinated activation and production smoke validation. |

Dependency installation failed in the build container because external npm DNS/package retrieval was unavailable; this is recorded as an environment limitation, not a passing product gate.

## Mandatory local acceptance before H

Run under the project's pinned Node 24 environment with the F local database baseline through migration 00690:

```bash
npm ci
npm run test:operational-finance-2431g
npm run test:sweep-db-2431g
npm run test:sweep-concurrency-2431g
npm run test:financial-contract-enforce-2431a
npm run test:closure-2431f
npm run test:payable-realization-2431e
npm run test:amendment-funding-2431d
npm run test:ui-consistency-24211
npm run check
npm run build
git diff --check
```

Do not push migration 00700 to hosted Supabase as an isolated financial activation. Phase H remains the certification and coordinated activation boundary.
