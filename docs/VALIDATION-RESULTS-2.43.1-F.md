# Validation results — FieldLance 2.43.1-F build artifact

Build environment result only; not production certification.

| Gate | Result |
| --- | --- |
| `node scripts/test-closure2431f.mjs` | PASS — 15 source-contract scenarios |
| `node scripts/test-closure-ui2431f.mjs` | PASS — 5 caller/UI scenarios |
| `node scripts/test-financial-contract2431a.mjs` | PASS — 13/14 matrix scenarios closed; FC-A12 remains phase G |
| `npm run release:consistency` | PASS — 7 release/metadata scenarios |
| JavaScript syntax checks for F test scripts and updated phase 2.26 regression | PASS |
| `test-closure-db2431f.mjs` | INCLUDED — not executed here (artifact has no installed dependencies) |
| `test-closure-concurrency2431f.mjs` | INCLUDED — not executed here (Docker unavailable in build container) |
| TypeScript / `npm run check` / build | NOT EXECUTED — dependencies are absent; standalone `tsc --noEmit` stops at missing `vite/client` types |
| Local Supabase migration `00690` | NOT APPLIED here |
| Hosted Supabase | UNCHANGED |

Do not convert an unexecuted gate into a pass. Run `docs/UPGRADE-2.43.1-F.md` in the normal WSL2/Node 24 development environment before accepting F locally. H still owns populated-clone rehearsal and coordinated release certification.
