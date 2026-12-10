# TestFlight readiness — 2026-12-02

**Not ready for a safe Production TestFlight build yet.** SDK compatibility is
fixed locally, but the audit gate still correctly blocks a shipped decoder
vulnerability. Production is currently inactive, and Apple signing is not configured.
No build, deployment, hosted mutation, commit or push was performed.

## Current checkout and preserved work

Fetched `origin/main`: local `main` and remote both point to
`5ba7a948211d9c95b6f07d67d9fd906e0219f87f` (0 ahead / 0 behind).
Git identity is Minh Nguyen / nhatminhnk2004@gmail.com.
[Latest GitHub run](https://github.com/minhGank/langtify.com/actions/runs/40397108238)
failed its audit, Doctor and SDK checks; the backend job passed. This is observed
job/step metadata, not a new CI run. No push means GitHub has not tested this patch.

Pre-existing local work consists of the 300-concept manifest/guidance/grammar and
refresh overlay, local review server/browser UI, separate vocabulary/guidance
approval persistence, importer/validator support, tests and documentation. The
existing review file remained byte-for-byte unchanged: revision 267, 102 approved,
3 rejected, 26 skipped vocabulary decisions, with separate guidance records.
No concept, translation, guidance copy or user decision was edited in this audit.
`.local/vocabulary-review/`, environment files, generated native folders and exports
are Git-ignored; without an `.easignore`, EAS uses `.gitignore` for upload exclusions.
Review approvals are local records; they do not import or activate hosted vocabulary.

## Local fixes

| Direct Expo dependency | Before   | After    |
| ---------------------- | -------- | -------- |
| expo                   | ~57.0.30 | ~57.0.34 |
| expo-auth-session      | ~57.0.16 | ~57.0.17 |
| expo-constants         | ~57.0.22 | ~57.0.25 |
| expo-dev-client        | ~57.0.20 | ~57.0.22 |
| expo-image-manipulator | ~57.0.21 | ~57.0.23 |
| expo-image-picker      | ~57.0.20 | ~57.0.22 |
| expo-linking           | ~57.0.13 | ~57.0.14 |
| expo-notifications     | ~57.0.23 | ~57.0.26 |
| expo-router            | ~57.0.28 | ~57.0.32 |
| expo-splash-screen     | ~57.0.10 | ~57.0.12 |

Used `npx expo install`, retaining SDK 57, React 19.2.3, React Native 0.86.3 and
Jest 29. Existing auto-installed native peers are now explicit SDK-compatible
requirements: Reanimated 4.5.1, Worklets 0.10.1 and Gesture Handler ~2.32.0.
This prevents npm selecting Reanimated 4.8 / Gesture Handler 3.5 through broad peer
ranges. A full installed-package comparison against Expo's SDK map has zero mismatches.

In-range security resolutions include cross-spawn 7.1.2, node-forge 1.4.4,
ws 7.5.14 / 8.23.1, terser 5.51.4 and glob 14.0.7. Expo's patched dependency
requirements account for newer config/build packages. ESLint's sole Zod consumer
explicitly accepts `^3.25.0 || ^4.0.0`; its resolved version is now patched 4.6.7.
No application Zod API was migrated. No forced install, peer-check bypass, overrides,
SDK upgrade or Jest upgrade was used. The generic audit-fix preview was not applied;
it proposed wider changes, so compatible targeted updates were used instead.

Expired October 21 exceptions were **removed**, not renewed. The policy now accepts
an explicitly empty exception list while retaining lock/config fingerprints,
unsigned-CI isolation, complete reporting, and failure on every high/critical,
malformed audit, network failure or invalid evidence. Regression tests cover the
empty-list behavior, inherited highs, EAS rejection and historical midnight expiry.
The runtime notice no longer incorrectly describes a high finding as only moderate.

Files changed by this audit: `package.json`, `package-lock.json`,
`scripts/audit-exceptions.json`, `scripts/audit-policy.mjs`,
`scripts/audit-policy.test.mjs`, and this report. The two existing review commands
in `package.json` were retained. Other dirty files predate this audit.

## Remaining dependency risks

Fresh audit: **1 critical / 7 high / 13 moderate → 0 critical / 3 high / 8 moderate**.
Counts include inherited package findings, not that many distinct vulnerabilities.

- **Runtime / CI blocker:** `decode-uri-component@0.2.2`, through
  `query-string@7.1.3` and `expo-router@57.0.32`.
  [GHSA-qr28-fpjm-wq7f](https://github.com/advisories/GHSA-qr28-fpjm-wq7f) is high;
  GHSA-vcc3-ghjq-m6fr remains visible as moderate. Fresh source maps include the
  decoder in iOS, Android and web. The normal Router parser uses URLSearchParams,
  but the bundled React Navigation fallback calls the vulnerable parser. Existing
  tests demonstrate this distinction; they do not prove the fallback unreachable
  under all native entry points. Fixed decoder 0.5.1 is outside the parent's
  `^0.2.2` range. Registry inspection found no newer 7.x query-string or 57.x Router
  fix. Require a supported upstream backport or separately reviewed SDK upgrade;
  no runtime exception or unsupported override was introduced.
- **Build/lint tooling:** minimatch 10.2.6, GHSA-g3hv-75wg-m249 and
  GHSA-c859-jr93-m5j4, through Expo fingerprint and TypeScript ESLint. All eight
  moderate package findings remain printed. Current 10.x has no fixed release;
  glob's separate supported 11.x instance is updated. No minimatch source was
  found in the three production source maps. Do not feed untrusted glob patterns
  to these tools; track supported parent updates. No exception is needed at the
  unchanged high threshold.
- **Apple signing toolchain remains separate:** the pinned EAS CLI 24.11.0 has its
  own node-forge 1.4.0. Source inspection confirms its iOS P12 parser invokes
  `asn1.fromDer` and `pkcs12FromAsn1`; project node-forge 1.4.4 does not replace it.
  EAS 24.14.0 still pins 1.4.0; inspected EAS 28.0.0 metadata pins 1.4.3, which
  itself still has a low-severity multi-prime RSA advisory. No CLI upgrade or
  signing credential creation was attempted. The separate cached CLI lockfile audit
  reports **1 critical / 8 high / 15 moderate / 1 low**. Direct advisory roots
  include cross-spawn (Windows command injection), Joi, minimatch, nanoid, node-forge,
  tar, ws and Zod. Those counts are separate from the mobile repository audit;
  reachability varies by CLI operation and cannot be waived as unsigned tooling
  when certificate handling is involved. Freeze and separately audit a chosen
  supported CLI and remote build image before signing; do not import untrusted
  P12/certificates. See the [verification plan](RELEASE_SECURITY_VERIFICATION_PLAN.md),
  treating its October versions/advisories as historical.

No new exceptions are proposed for the shipped high finding. **CI remains red.**

## EAS, Apple and permissions

The standard read-only `eas config --platform ios --profile production` resolves
without manually exported variables: `@minhgank/langtify`, project ID
`38e4505e-b9cf-42d0-a1b3-5e44a5186b65`, bundle ID `com.langtify.app`, store
distribution, Release configuration, EAS production environment and
`EXPO_NO_DOTENV=1`. Profile values select only
`https://lfdgjewypbhukjrtwsef.supabase.co` with the reviewed public publishable key.
The remote environment reports the three expected public variable names; profile
values take precedence. No privileged credential is supplied to the mobile bundle.
Guard tests reject Dev/local/missing URLs, non-publishable keys, skipped bundling and
Personal Team push removal. Local development remains Dev-targeted.

Read-only `eas credentials --platform ios`, selecting production and declining
Apple login, reports **“No credentials set up yet!”** No credential was generated,
changed or downloaded. Apple membership is user-confirmed; paid Team ID, App ID
registration, distribution certificate/profile and App Store Connect app record
still need verification/setup during an explicitly authorized signing step.

Production config introspection gives version 0.1.0 / build 1, camera/photo-library
purpose strings, no microphone purpose string, and the notifications plugin's
`aps-environment=development` template. That template is not the signed IPA: verify
Production APNs entitlement after App Store distribution signing. Configure an APNs
key only if remote push will be tested. The SDK dev-launcher plugin strips its
local-network discovery strings from non-Debug builds; verify the final archive.
A default Face ID string exists, although no biometric-auth feature is implemented.
No associated-domain entitlement is required for the current custom-scheme callback.

Sign in with Apple is absent (no provider UI, dependency or Apple entitlement).
Google sign-in is present. Before App Store submission, provide an equivalent
privacy-preserving login option; Sign in with Apple is the natural implementation
under [Apple guideline 4.8](https://developer.apple.com/app-store/review/guidelines/#login-services).
This does not require adding it merely to compile the first internal test binary.
Implement Apple token revocation/account-deletion handling when that provider is added.

Local Xcode is 26.6 / iOS SDK 26.5. A remote EAS image has not been selected or built;
verify its Xcode/SDK and archive. Apple's current upload minimum is
[Xcode 26 / iOS 26 SDK](https://developer.apple.com/support/upcoming-requirements/requirement-20260428a/).
Export compliance has not been answered (`usesNonExemptEncryption` is unset); make
an accurate declaration instead of guessing. Use unique subsequent build numbers.

## Production backend: live evidence and limits

Management API/CLI currently identifies `lfdgjewypbhukjrtwsef` as **Langtify Production,
INACTIVE**; Dev is ACTIVE_HEALTHY. The targeted read-only database snapshot failed.
Production was not resumed. Its migration history, current vocabulary/eligibility,
RLS, Storage guards and actual Auth/OAuth/SMTP settings could not be reverified.
Earlier successful vocabulary activation reports are not current availability proof.

Management metadata still lists `photo-authority` and `avatar-authority`, both
ACTIVE, version 1, gateway JWT verification enabled. Only built-in Supabase secret
names were returned. This proves deployment metadata, not successful invocation
against a paused database. No scheduler/cleanup Edge Function is deployed there.
An external VM cleanup worker cannot be inferred from Edge Function metadata.

The current app exposes Delete Account. Local caller/session checks, cascades,
retry behavior and both-bucket cleanup are tested. Production account-deletion
migration/worker commissioning remain unverified; the local runbook records them
as deferred. Do not describe deletion as operational or invite ordinary testers
until a trusted cleanup worker and the actual hosted RPC are verified together.
The runbook's systemd/Healthchecks solution is implemented locally, not proof of a
running Production service or delivered alerts.

After the owner resumes Production, perform a fresh read-only check of migration
history, active EN/FR catalog, v2 selection, private buckets/limits/guards, Auth
redirects/providers, signup email template vs public code-length setting, recovery,
and cleanup monitoring. Then separately authorize disposable-user smoke tests for
signup/login/Google/recovery, three-word generation/replacement, private/public
photo and avatar uploads, deletion, eventual object removal and observer isolation.
No real accounts should be used for destructive testing.

## Submission work and physical acceptance

No in-app privacy-policy/support link was found. Before submission, publish an
accurate policy, add an accessible in-app link, complete App Privacy disclosures
(email/identifiers, photos and other user content, learning/social data and actual
provider retention), and review the final SDK privacy manifests/required API reasons.
A generated local manifest is not an App Privacy disclosure or signed-archive audit.
[Apple privacy requirements](https://developer.apple.com/app-store/review/guidelines/#privacy).

Prepare App Store Connect app record, support/privacy URLs, screenshots, description,
age-rating answers for user-generated content, review contact/demo access, moderation
operations and export-compliance answers. Existing reporting/blocking code does not
prove operator response coverage. Screenshots and public listing polish can wait
until submission; internal TestFlight uses App Store Connect internal testers.
[Internal TestFlight](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/).

Before broader testing/submission, test a physical iPhone: cold/warm auth callbacks,
password recovery, malformed/oversized links under watchdog limits, camera/library
permissions denied and granted, upload interruption/restart, stale-account isolation,
delete-account retry and eventual file cleanup. Inspect the signed IPA's bundle ID,
Team ID, distribution profile, APNs entitlement and privacy resources. Device tests
and Apple signing/security clearance have not been claimed in this pass.

## Verification

- Clean `npm ci --no-audit --no-fund` succeeds; final installed SDK map has no mismatches.
- `npm run check`: TypeScript, lint, formatting, **1,049 tests / 92 suites pass**.
- CI setup/audit-policy tests: **26 pass**. Review-tool regression suite: **11 pass**;
  persistence and decisions remain unchanged.
- Expo Doctor **21/21**; `npx expo install --check` passes.
- Production-profile iOS/Android/web exports with source maps pass.
- Credential scan: **634 source/config/export files and two decoded Hermes bundles** pass.
- Local SQL/RLS: **1,844 assertions / 32 files pass**; local database lint has no errors.
- Edge Function typecheck/lint and **33 tests pass**.
- Fresh audit policy exits **1**, correctly blocking decoder / query-string / Router highs.
- All **19 sequential local integration commands pass**: Auth/account deletion, DB integration, challenges, submissions, bootstrap/replay, photo audit, progress, vocabulary, Discover, ratings, safety, notifications/sender, social, avatars, inbox, Explore, Past Words and cleanup.

Initial sandbox runs could not reach Expo/npm and could not bind the local review
server; reruns with the necessary network/loopback access passed those checks.
The first SQL invocation found no files at an old temporary path; the fresh mirror
of current repository tests passed. One integration attempt coincided with the clean
install and failed module resolution before running assertions; it was rerun after
installation. None of these attempts touched hosted state.
