# SDK 58 compatibility migration — 2026-12-10

**Recommendation: ADOPT SDK 58 after reviewing this isolated patch.** Repository
compatibility and the existing unsigned CI security gate pass. The candidate is
ready for code review/merge; it is not yet a compiled, signed or physical-device
validated iOS release. Apple signing and EAS CLI security remain separate checks.

## Isolation

The migration was first implemented and verified in
`/private/tmp/langtify-sdk58-evaluation`, an independent clone based on
`f8190b43a7d143662974de0fe5d6bbe7deff440e`. The owner subsequently authorized its
integration into main, local re-verification, and a normal commit/push. Only the
reviewed project files were transferred; personal vocabulary review state, local
environment files and existing native projects were preserved. No hosted database
changes, vocabulary imports, Apple credential operations or EAS builds are part of
this integration. Generated native files, exports and verification artifacts remain
ignored.

## Versions and supported upgrade path

| Dependency                   | SDK 57 baseline | SDK 58 candidate |
| ---------------------------- | --------------- | ---------------- |
| Expo                         | 57.0.34         | 58.1.2           |
| Expo Router                  | 57.0.32         | 58.0.35          |
| React Native                 | 0.86.3          | 0.88.2           |
| React                        | 19.2.3          | 19.3.0           |
| Notifications                | 57.0.26         | 58.1.11          |
| Jest                         | 29.7.0          | 30.5.2           |
| React Native Testing Library | 13.3.3          | 14.1.1           |
| Supabase JS                  | 2.116.0         | 2.116.0          |

Used the [official Expo upgrade procedure](https://docs.expo.dev/workflow/upgrading-expo-sdk-walkthrough/)
with `npm install expo@^58.0.0`, Expo dependency alignment, and the
[SDK 58 Router migration guide](https://docs.expo.dev/router/migrate/sdk-57-to-58/).
Aligned test dependencies together after the initial mixed-version install hit a
peer conflict. Removed the unused legacy react-test-renderer dependency; Testing
Library 14 uses its supported test-renderer peer. No force, legacy-peer-deps,
unsupported overrides or node_modules source patches were used.

## Compatibility fixes

- React Native instance types for input, scroll and view refs; nullable initial
  AppState handling; list component absence values and tab icon colours retain the
  same existing behavior. Test TypeScript configuration explicitly includes Node.
- Converted render/renderHook/renderRouter, events, act, rerender, unmount and local
  test helpers to supported asynchronous APIs. Replaced removed composite queries
  with host test IDs or accessible queries; preserved assertion intent, including
  stale callbacks, bounded lists, cached views and safe-area behavior.
- Replaced render-time imperative back-state reads with `useCanGoBack`. Native
  stack back/edge-swipe behavior and fixed direct-entry fallbacks remain intact.
  Explicitly retained opaque native headers instead of SDK 58's new transparent
  default. Direct-entry and navigation regressions pass.
- Preserved synchronous photo draft replacement with documented `File.writeSync`.
  New regressions verify that old drafts survive failed writes and are removed only
  after successful replacement. JPEG handling, account cancellation and Storage
  authority are unchanged.
- Preserved foreground notification denial before an account-aware observer starts
  and after it stops. SDK 58 otherwise displays foreground notifications by default.
  New tests verify admission, rejection, cleanup and obsolete callback denial.
  This does not claim control over OS background notification delivery.
- Retained cold/warm malformed-link and auth-callback sanitization tests using the
  SDK 58 linking configuration. Replaced the obsolete vulnerable-fallback assertion
  with a lockfile absence regression; decoder call sentinels remain.
- Fixed the native release guard insertion discovered by generating SDK 58's iOS
  project: the guard must precede the entire quoted bundle command, not appear
  inside its quotes. Executed quoted and unquoted shell fixtures to verify that
  Production succeeds, Dev/local/missing URLs fail before bundling, and Debug keeps
  its intended behavior. Idempotence and Android guard tests still pass.

The previous 1,058 cases remain represented. Added six cases: two draft-write,
two notification-foreground and two native release-guard execution cases. No test
suites were skipped, assertions broadly removed, or lint/type rules suppressed.
No Supabase code, migrations, vocabulary records or selection logic changed.

## Final verification

| Command/check                                                            | Result                                                                  |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| `npm run check`                                                          | TypeScript, ESLint, Prettier and **1,064 tests / 94 suites pass**       |
| `node --test scripts/ci-supabase.test.mjs scripts/audit-policy.test.mjs` | **26 pass**                                                             |
| `npx expo install --check`                                               | Dependencies up to date                                                 |
| `npm run doctor`                                                         | **20/20** checks pass                                                   |
| `npm ls --all --json`                                                    | No dependency problems                                                  |
| Production `npm run export:check -- --source-maps`                       | iOS, Android and static web pass                                        |
| `npm run security:scan`                                                  | **706 files / 2 decoded Hermes bundles pass**                           |
| `node scripts/audit-policy.mjs --scope unsigned-ci --bundles dist`       | **Pass**, no exceptions                                                 |
| Local Production `expo prebuild --platform ios --no-install`             | Pass; generated guard is outside quotes and passes Bash syntax checking |
| `git diff --check`                                                       | Pass                                                                    |

Production exports and native generation used the existing public production
profile, `EXPO_NO_DOTENV=1`, and
`https://lfdgjewypbhukjrtwsef.supabase.co`. Generated bundle identifier remains
`com.langtify.app`. Native generation installs no Pods, compiles nothing and creates
no signing credentials. Generated APNs entitlements are not evidence of a valid
signed distribution entitlement; inspect the eventual signed archive separately.

## Security

| Fresh audit              | Critical | High | Moderate |
| ------------------------ | -------- | ---- | -------- |
| SDK 57 baseline lockfile | 0        | 3    | 27       |
| SDK 58 candidate         | 0        | 0    | 22       |

Neither query-string nor decode-uri-component exists in the installed lockfile or
iOS/Android exported source maps (1,514 and 1,508 modules respectively). The known
runtime decoder chain is removed rather than excepted.

Remaining moderate roots are glob 7.2.3/10.5.0/13.0.7 and minimatch 9.0.9/10.2.6,
propagated through Expo fingerprint and Jest/coverage tooling. Advisories:
GHSA-3g3m-2fjr-6pw4, GHSA-qxr8-q827-836c, GHSA-c6wh-w8c3-cv3g,
GHSA-g3hv-75wg-m249 and GHSA-c859-jr93-m5j4. These modules are absent from native
exports. Their remaining exposure concerns build/test filesystem pattern handling,
not a shipped decoder path. All findings remain printed by the audit gate.

Only reviewed package.json, lockfile and native guard fingerprints were refreshed
in the audit metadata. The resolved decoder record now describes its removal.
There are still **zero exceptions**; all high/critical findings, audit failures,
changed fingerprints and inappropriate workflow contexts continue to fail.
No separate EAS CLI/signing-toolchain clearance is claimed by this app audit.

## Physical iPhone acceptance still required

Use a newly generated SDK 58 native app; do not reuse SDK 57 native build products.
For adoption, regenerate ignored CNG native directories from the reviewed config
while preserving any local-only native customizations separately. EAS's clean
checkout should generate them afresh. The old generated guard must not be reused.

1. Cold/warm email/password, Google PKCE and recovery links; expired/malformed links;
   sign-out/account switching during pending operations; native scene restoration.
2. Today, all tabs, direct post/Explore/Past Words entry, native back and edge swipe;
   keyboard/safe-area/header layout and Reduce Motion.
3. Camera and library captures, portrait orientation, preview, avatar replacement,
   interrupted upload/retry and draft recovery after restart or a failed write.
   Use disposable test accounts under separately authorized testing scope.
4. Foreground notifications before sign-in, for the admitted account and after
   sign-out; cold/warm taps and stale-account rejection. Verify APNs registration
   and signed entitlements in the eventual native build.

These are device/build acceptance requirements, not completed checks. No native
binary compilation, physical-device testing or hosted integration tests were run
in this compatibility task. Database/Edge code was not changed.

Original isolated-checkout evidence logs are local-only in
`/private/tmp/langtify-sdk58-evaluation/node_modules/.cache/langtify-sdk58/`, notably
`verified-check.log`, `verified-export.log`, `verified-audit-policy.log`,
`verified-doctor.log`, `verified-sdk.log`, `verified-policy-tests.log`,
`verified-scan.log` and `ios-prebuild-fixed.log`. Native/export artifacts are in
ignored `ios/` and `dist/`; the earlier generated iOS copy is retained in the cache.

## Main integration verification

Reverified in `/Applications/langtify.com` before committing: all 1,064 application
tests, TypeScript, ESLint, formatting, 26 CI/audit policy tests, 33 local Edge
Function tests, function typecheck/lint, Expo Doctor (20/20), SDK compatibility,
and Production iOS/Android/web exports pass. The credential scan passes for 707
files and two decoded Hermes bundles. The unchanged audit gate passes with zero
critical, zero high and 22 reported moderate findings; no exceptions are enabled.
The installed tree has no dependency problems or decoder chain, and native export
source maps contain neither query-string nor decode-uri-component.

Personal review records/backups, local environment files and existing native
configuration were checked against pre-integration hashes and preserved. Main
verification logs remain outside Git under `/private/tmp/langtify-sdk58-main-*`.

### Clean-runner follow-up

The first GitHub run passed the entire app job but failed the disposable catalog
replay integration test. The local database subprocess helper decoded each Buffer
independently, so split UTF-8 French characters could produce replacement characters
and false content conflicts. A byte-split regression reproduced the corruption.
Both output streams now use stateful UTF-8 decoding; the regression passes, and
replay assertions now identify prerequisite versus content conflicts explicitly.
Only local test infrastructure changed; vocabulary data and importer safety rules
remain unchanged. CI/audit regression coverage now totals 27 tests.
