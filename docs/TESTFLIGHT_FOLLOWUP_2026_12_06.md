# TestFlight follow-up — 2026-12-06

No infrastructure, credentials, builds, hosted database writes, commits or pushes
were performed. Vocabulary review state remains unchanged. This supplements the
[December 3 investigation](TESTFLIGHT_PREFLIGHT_2026_12_03.md).

## Confirmed identities and current blockers

- The owner confirms paid Apple Developer Program Individual membership, Team ID
  **4MK77MH5GL**, and bundle ID **com.langtify.app**. This is owner-provided evidence,
  not a new Apple portal inspection. Use this exact team during future signing setup.
- The standard EAS Production configuration resolves successfully without manually
  exporting public variables: store distribution, Release configuration, EAS
  production environment, `EXPO_NO_DOTENV=1`, and the exact Production backend.
  Project ID remains `38e4505e-b9cf-42d0-a1b3-5e44a5186b65` under `minhgank`.
- `ios.appleTeamId` is not currently pinned in app config. Do not infer a configured
  signing team from the bundle ID. Select the confirmed paid team and verify the
  resulting certificate/profile before a build; no credentials manager was opened.
- Fresh Supabase management metadata still reports **Langtify Production,
  lfdgjewypbhukjrtwsef, INACTIVE**. Owner resume is required before live backend
  checks. Do not mistake local test success for hosted availability.
- The owner confirms the Production cleanup worker **has not been deployed**.
  Hosting and monitoring must be commissioned before account-deletion deployment.

## Hosting recommendation

For lowest ongoing administration, recommend **one Render Cron Job plus two
Healthchecks.io checks**, with a small reviewed container/entry-point adapter.
This is a proposal, not an implemented or deployed replacement for the existing
DigitalOcean/systemd package.

Render provides per-job single-run execution and scheduled runs. Its minimum is
**US$1/month per cron service**, with usage-based compute billing. Budget roughly
**US$1–3/month** for this small hourly job, subject to measured runtime, selected
compute, bandwidth, workspace charges and taxes; it is not a fixed quote. There
is no persistent disk, which is acceptable because retries live in Supabase.
[Render documentation](https://render.com/docs/cronjobs).

Use two free Healthchecks checks, one per bucket. The free plan permits 20 checks
and retains 100 log entries per check, so hourly history is only about four days.
[Healthchecks pricing](https://healthchecks.io/pricing/).

The existing **US$6/month DigitalOcean 1 GiB Droplet** remains the quickest path
with the current packaging: its service, lock and timer already exist. It requires
OS/Node patching and host recovery, making it less attractive for the owner's
low-maintenance preference. [DigitalOcean pricing](https://www.digitalocean.com/pricing/droplets).

### Required Render adaptation and commissioning

1. Reuse the unchanged cleanup adapters and worker logic. Add an isolated image
   containing only worker files and its exact dependency lockfile. Use a supported,
   patched Node runtime, a non-root runtime user and a five-minute process-group
   timeout. Audit the image and dependency graph before use.
2. The current executable requires systemd's `/run/credentials/` mount and cannot
   be pointed directly at Render. Add a separate fixed-path entry point that reads
   `/etc/secrets/cleanup.json`, calls the existing configuration validator and
   worker, and preserves safe status-only errors. The platform supports runtime
   secret files; never bake credentials into the image or expose them to dependency
   installation. [Secret files](https://render.com/docs/configure-environment-variables#secret-files).
3. Configure exactly one Production job at `0 * * * *` UTC. No second scheduler,
   one-off jobs, Mac runner or Dev credentials. Disable automatic deploys until
   releases are explicitly reviewed. Render manual triggering cancels an active
   run: never use it as a concurrent retry; wait for completion and settlement of
   bounded in-flight work first. Durable queues remain the recovery authority.
4. Set Production-only server credentials and separate private photos/avatars
   heartbeat URLs through the service's secret-file UI. Restrict dashboard access.
   No secret belongs in Expo, EAS public configuration, Git or logs.
5. Configure both external checks hourly UTC with ten-minute grace, recurring
   failure reminders and recovery notifications. Prime the checks, verify actual
   alert receipt, then test missed runs and recovery. Existing full-batch alerts
   signal capacity pressure; they are not exact queue-growth/oldest-age monitoring.
6. After separate deployment authorization and Production resume, verify RPC grants,
   private buckets and guards, then commission disposable cleanup fixtures in both
   buckets, failed-removal retries and two scheduled runs. Only afterward consider
   the separate account-deletion migration and end-to-end deletion verification.

The owner will need a Render billing account/service, two Healthchecks checks and
verified alert recipient, securely provisioned Production worker configuration,
and an explicit deployment approval. None was created in this task.

## Security and verification

Fresh application audit: **0 critical / 3 high / 32 moderate**. The high root remains
`decode-uri-component`; Router and query-string inherit it. New moderate tooling
reports include glob **GHSA-c6wh-w8c3-cv3g** in Jest/coverage and minimatch
**GHSA-c859-jr93-m5j4**, in addition to the earlier findings. Do not mechanically
apply audit's Jest/Expo major-version suggestions. No exception or dependency change
was made. The isolated worker lockfile audit reports **zero vulnerabilities**.

The December 3 EAS CLI signing-toolchain findings remain unresolved; this pass did
not re-audit or select a replacement signing CLI. Paid membership does not clear
those findings. Preserve the physical-device and trusted-credential verification
plan in the previous report. No Apple credential creation/upload is authorized.

Fresh focused checks: 48 config/linking tests pass; 10 cleanup-worker tests pass,
with the Linux-only lock test skipped on macOS. Expo Doctor is **21/21**, and SDK
compatibility passes. `npm run check` passes TypeScript, lint, formatting and
**1,058 tests / 93 suites**. The first sandboxed run could not bind the disposable
review-test HTTP server (`listen EPERM 127.0.0.1`); rerunning with loopback access
passed without source changes. The actual review state remains byte-for-byte intact.

The fresh Production iOS export passes; its Hermes bundle is byte-identical to the
scanned bundle. Credential scanning passes for 636 source/config/export files and
two decoded Hermes bundles. The unsigned-CI audit gate correctly exits 1 on the
three unexcepted high findings, while reporting all moderate findings. Therefore
CI is not green. No database integration rerun was needed for this documentation-
only follow-up; December 3 local results are historical, not new hosted evidence.

Before the first internal build: resume and verify Production, commission cleanup
and account deletion in that order, resolve/review runtime and signing security,
then approve EAS-managed distribution credentials for **4MK77MH5GL** and verify the
profile's bundle/entitlements. Build approval remains separate. Sign in with Apple
and store disclosures remain submission work, not part of this hosting proposal.
