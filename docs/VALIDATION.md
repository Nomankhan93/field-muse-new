# Current validation — FieldLance 2.45.0

[Phase](PHASE-2.45.0.md) · [Upgrade](UPGRADE-2.45.0.md) · [Validation](VALIDATION-2.45.0.md) · [Exit checklist](RELEASE-2.45.0-EXIT.md)

Migration head 00800 (109 migrations). 2.45.0 code-side complete (WP-1..WP-8); hosted migrations 00760-00800, hosted Auth MFA/rate limits, PKCE coordination and job scheduling remain owner exit items (docs/RELEASE-2.45.0-EXIT.md). Real-ID intake, real GPS and real money stay OFF.

## Previous release H-r1

Current release controls are in [H-r1](RELEASE-2.43.1-H-r1.md).

Current phase: [2.43.1-H — Upgrade Rehearsal, Certification & Coordinated Activation](PHASE-2.43.1-H.md). Validation contract is in [VALIDATION-2.43.1-H-r1.md](VALIDATION-2.43.1-H-r1.md). Migration head remains 00700.

H combines the strict 14-scenario financial matrix with full preflight, real PostgreSQL authorization and D/E/F/G concurrency, transactional interruption/recovery, sanitized populated-clone rehearsal, old/new client compatibility, hosted dry-run, backup/recovery evidence and controlled production smoke. See `VALIDATION-RESULTS-2.43.1-H.md` for what was actually executed in the build environment.

# Historical validation — FieldLance 2.43.1-G

See [VALIDATION-2.43.1-G.md](VALIDATION-2.43.1-G.md) for operational integration and sweep validation.

# Historical validation — FieldLance 2.43.1-E

See [VALIDATION-2.43.1-E.md](VALIDATION-2.43.1-E.md) for payable realization, settlement and late-evidence validation.

# Historical validation — FieldLance 2.43.1-C

See [VALIDATION-2.43.1-C.md](VALIDATION-2.43.1-C.md) for finite-cap/publication-envelope and every-paid-offer reservation validation.

# Historical validation — FieldLance 2.43.1-B

See [VALIDATION-2.43.1-B.md](VALIDATION-2.43.1-B.md) for the reservation-foundation schema/security/concurrency validation.

# Historical validation — FieldLance 2.43.1-A

See [VALIDATION-2.43.1-A.md](VALIDATION-2.43.1-A.md) for the financial-contract specification/characterization gate, targeted funding/payables/closure regressions and the distinction between normal Phase-A characterization and future strict 2.43.1 enforcement. No migration or hosted database deployment is included.

# Historical validation — FieldLance 2.43.0

See [VALIDATION-2.43.0.md](VALIDATION-2.43.0.md) for the dedicated data-integrity regression, Task Center/analytics/cases/project-lifecycle/attendance-finance regressions, build gates and database-release certification guidance.

# Historical validation — FieldLance 2.42.11

See [VALIDATION-2.42.11.md](VALIDATION-2.42.11.md) for the dedicated dashboard/table/form/dialog consistency contract, targeted workspace/analytics/identity/accessibility/mobile regressions, TypeScript/build gates and final preflight guidance.

# Historical validation — FieldLance 2.42.10

See [VALIDATION-2.42.10.md](VALIDATION-2.42.10.md) for the dedicated Offline / Mobile Field contract, device/sync/mobile regressions, TypeScript/build gates and final preflight guidance.

# Historical validation — FieldLance 2.42.9

See [VALIDATION-2.42.9.md](VALIDATION-2.42.9.md) for the dedicated Beneficiary Cases regression, historical case/distribution/assistance/follow-up/ownership checks, Project Workspace/UI/accessibility checks, TypeScript/build gates and final preflight guidance.
