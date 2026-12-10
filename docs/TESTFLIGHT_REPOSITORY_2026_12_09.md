# TestFlight repository preparation — 2026-12-09

This records repository preparation only. No hosted database, Render configuration,
Apple credential, EAS build or TestFlight submission was changed.

## Dependencies and CI

Expo 57.0.34 and Router 57.0.32 match the current SDK 57 recommendations. Compatible
Expo patches and required Gesture Handler/Reanimated/Worklets peers are included.
Non-forced `npm audit fix --ignore-scripts` additionally updated the compatible
TypeScript ESLint tooling family from 8.70.0 to 8.75.0 and its dependency graph.
No overrides, SDK/Jest major upgrades or forced fixes were used.

The expired October exceptions are removed. The policy permits an empty exception
list, continues reporting every finding, and rejects all high/critical findings.
The reviewed lock/configuration fingerprints remain enforced, including EAS scope
exclusion. Committing these fixes does not make the remaining audit failure green.

The current application audit reports **0 critical, 3 high and 32 moderate**.
The high chain is `expo-router -> query-string -> decode-uri-component`:
`query-string` 7.1.3 requires `^0.2.2`, while the fixed decoder is 0.5.1. The latest
Router 57 patch still uses this chain. The registry's suggested Router 58 upgrade
is outside this SDK-compatible task. See
[GHSA-qr28-fpjm-wq7f](https://github.com/advisories/GHSA-qr28-fpjm-wq7f).

This decoder is shipped application code, unlike the remaining glob/minimatch
findings in build/lint/test tooling. Tests show the configured iOS linking paths
use URLSearchParams rather than the vulnerable fallback; this is not physical-device
proof or permission to waive the advisory. No runtime exception was added.

Apple signing is a separate dependency tree. The project still pins EAS CLI
24.11.0. An isolated December 9 audit of candidate CLI 28.2.0 reported 3 high,
15 moderate and 2 low findings, including tar/ws and node-forge 1.4.3. It was not
installed into this project or used to create credentials. Neither application
tests nor this repository commit clear the signing toolchain.

## Vocabulary and source organization

The local tool, 300-concept draft sources, bilingual guidance refresh and tests
are versioned separately from dependency work. The immutable v0.4.0 sources retain
the existing review-file identity; the guidance overlay retains separate word and
photo decisions. No source concept was replaced, imported or activated.

Personal progress and its backup remain under the Git-ignored
`.local/vocabulary-review/` directory. The preserved queue has 102 approved,
3 rejected, 26 skipped and 169 undecided words. All 300 photo-guidance decisions
remain pending. These counts are a checkpoint, not approval of draft source files.

`package.json` contains both dependency declarations and review commands. Commit
separation stages those changes independently and updates the exact package
fingerprint with each corresponding reviewed state. No working changes are reset.

## Production build configuration

The production profile remains store distribution / Release, uses EAS production,
requires `EXPO_NO_DOTENV=1`, and targets only `lfdgjewypbhukjrtwsef`. The bundle ID is
`com.langtify.app`; the confirmed owner-supplied Apple Team ID is `4MK77MH5GL`.
The notifications plugin remains enabled and Personal Team entitlement removal is
forbidden in production. Local introspection emits the plugin's default development
APS entitlement. The signed distribution archive must be inspected for production
APS entitlement and the correct team/profile before testing push delivery; Apple
documents that Xcode derives this from the provisioning profile:
[APS environment](https://developer.apple.com/documentation/bundleresources/entitlements/aps-environment).
No signing profile or APNs delivery was verified by this local inspection.

Remaining before a security-cleared build: resolve/review the decoder and signing
toolchain risk, confirm the App Store Connect record and explicitly approve signing
credential setup. Cleanup acceptance and account-deletion Production deployment
remain before tester invitations, not prerequisites to compiling an archive.

## Local verification before push

- `npm run check`: TypeScript, ESLint, formatting and 1,058 tests / 93 suites pass.
- CI setup and audit-policy regressions pass; all 11 focused vocabulary review tests pass.
- All-platform exports with source maps and credential scanning pass (643 files and
  two decoded Hermes bundles at this checkpoint).
- Expo Doctor: 21/21; SDK compatibility and `npm ls --all` pass.
- Edge Function typecheck, lint and tests pass.
- SQL/RLS: 1,844 assertions across 32 files pass, using the documented temporary
  Docker-shared test mirror.
- All 19 sequential bootstrap/Auth/database/Storage integration commands from CI
  pass; local database lint reports no warnings or errors.
- The final audit gate exits 1 for exactly `decode-uri-component`, `expo-router`
  and `query-string`; moderate findings remain reported. No check was bypassed.
- Personal review JSON, pre-refresh backup and sample progress hashes are unchanged.

These are local checks, not a signed native build, physical-device verification or
hosted deployment test. GitHub's new run must be checked separately after pushing.
