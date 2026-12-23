# J1-A-R1-D — Application stabilization candidate

Baseline: R1-C-R1, 957 source files. This is a local source overlay, not release authorization. All 101 migration files, financial implementation, upgrade and recovery runners, lockfile and application version remain unchanged. The certification plan adds a mandatory application-stabilization gate.

## Changes

- Workspace operations share a serialized lifecycle; foreground refresh coalesces; bootstrap failure can be retried. Unmount and authority/navigation generations prevent obsolete async writes.
- Permission context is derived from current account, RPC scopes, active memberships, eligible project assignments and readable projects. Role changes as well as membership/scope changes invalidate dependent state. Failed authority reads fail closed; ancillary notification/audit failure cannot restore stale authority. Active survey drafts use the existing owner-bound flush before authority remount, without blocking revocation. A failed flush cannot guarantee persistence of the latest unsaved edit.
- Directory requests apply tenant/own-user filters appropriate to workspace authority; complete pagination and count checks are retained, stale cache completions rejected, partial/error state is visible with retry, UI page is reset/clamped when context changes. This is not a new server-side search API or a transactional snapshot of a changing directory. All authorized rows may still be loaded; production-scale memory and network cost remain to be qualified.
- Survey collection header is non-sticky, with mobile scroll spacing and accessible consent target. Survey form and encrypted draft storage implementation are unchanged.
- New pure lifecycle tests and expanded existing Playwright fixture tests cover request ordering, retry, authority changes, account/project switches, page boundaries and consent hit testing. Existing browser offline workflow is retained in the combined command. Asset measurement reports static build inventory, estimated gzip sizes and precache bytes; actual cold/warm transfer and device memory are separate runtime measurements.

## Acceptance

Run `npm run check`, a local `npm run build` with non-production placeholder config, `npm run test:application-stabilization-j1`, `npm run measure:application-j1`, `node scripts/test-certification2431h.mjs`, and `node scripts/test-release-controls2431hr1.mjs`. Review all browser test outputs. Use the project's installed pinned dependencies and local Chromium; no dependency upgrades. No application connection to hosted data is authorized.

Builder verification covers source syntax, standalone strict type checking of pure helpers, pure unit checks and source contracts; full project TypeScript, production-mode build, browser runtime and actual asset measurement require WSL verification. Browser fixture acceptance is not authenticated Supabase RLS acceptance. Existing open R1-C operational gates, legacy paid 00600 incompatibility, 00650 historical paid-accrual adoption, hosted-clone recovery and full integrated certification remain release-blocking where applicable. No Git commit/push, hosted migration or production activation.
