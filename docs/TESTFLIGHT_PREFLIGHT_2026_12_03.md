# Internal TestFlight preflight — 2026-12-03

**Not cleared to build yet.** This follow-up rechecked current hosted metadata,
traced the installed Router, and audited a fresh isolated EAS CLI installation.
No hosted writes, credential creation/upload, EAS build, commit or push occurred.

## 1. Production availability and cleanup

`lfdgjewypbhukjrtwsef` still identifies as **Langtify Production, INACTIVE**.
The read-only public Auth-settings request could not connect. The owner must
resume it; no resume operation was attempted. Current Auth configuration, database
migration history, active vocabulary, challenge generation, uploads and account
removal cannot be verified while the backend is unavailable.

Management metadata lists `photo-authority` and `avatar-authority`, both ACTIVE,
version 1 with JWT verification enabled. Built-in Supabase secret **names only**
were checked. Deployment metadata is not proof of functioning uploads/signing.

The Production cleanup worker's **operational status is unverified**, not asserted
running or absent. The repository supplies a DigitalOcean/systemd runner with two
Healthchecks monitors; no operator-provided host or monitoring evidence is available.
The absence of a cleanup Edge Function says nothing about an external VM worker.
Do not deploy account deletion until both buckets' worker, durable retries,
non-overlap, alert delivery and missed-heartbeat detection are commissioned.

After resume, recheck the existing migration history and catalog before proposing
any changes. Verify `delete_my_account()` deployment/grants separately; do not
infer it from the app's Delete Account button. Read-only schema inspection cannot
prove an entire write flow. Disposable-account login/challenge/upload/deletion
smoke tests require separate authorization because they write hosted records.

## 2. URL-decoder investigation

Installed graph: Router 57.0.32 → query-string 7.1.3 → decode-uri-component 0.2.2.
Registry inspection still finds Router 57.0.32 as the latest 57.x release and
query-string 7.1.3 as the latest 7.x release. Its decoder range is `^0.2.2`;
fixed decoder 0.5.1 is outside it. No supported in-range fix was found.
[High advisory](https://github.com/advisories/GHSA-qr28-fpjm-wq7f).
The earlier moderate GHSA-vcc3-ghjq-m6fr also remains reported.

Actual installed-source call paths:

| Entry                             | Installed path                                                                                                                    | Finding                                                                                                  |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| iOS cold link                     | Expo linking URL → `getLinkingConfig.getInitialURL` → real `+native-intent` hook → URL extraction → configured `getStateFromPath` | Router fork parses query parameters with URLSearchParams.                                                |
| iOS warm link                     | Expo Linking subscription → `redirectSystemPath` → native `useLinking` callback → configured parser                               | Same explicit parser; generic React Navigation parser is a default only if the custom parser is omitted. |
| Auth/recovery callback            | Real native-intent hook queues the callback and returns `/auth/callback`                                                          | Codes/tokens do not become Router query state; existing session admission remains unchanged.             |
| Internal Router navigation        | Global store/getNavigationAction uses `store.linking.getStateFromPath`                                                            | Same configured fork. No direct query-string/decoder import in Langtify app/source code.                 |
| Outbound route serialization      | Router getPathFromState → query-string.stringify                                                                                  | Stringification does not invoke this decoder.                                                            |
| Notification tap                  | Auth/account-checked `router.replace('/(tabs)')`                                                                                  | Fixed internal route, no caller-provided URL.                                                            |
| Generic React Navigation fallback | Bundled default getStateFromPath → query-string.parse → decoder                                                                   | Vulnerable decoder is invoked; existing sentinel regression confirms it.                                 |

Added `tests/release-linking-paths.test.ts`: nine regressions exercise Expo's real
linking-config factory, Langtify's real native-intent hook, cold/warm subscription,
auth sanitation and reverse serialization. Synthetic valid/invalid UTF-8 and
percent escapes up to 16 KiB use a throwing decoder sentinel. Together with the
five prior parser tests, **14 focused tests pass**. These are Jest route fixtures,
not a full physical-device execution of the app.

Separately invoking the real installed decoder in isolated Node child processes
reproduced the hazard: repeated malformed `%FE` input at 255 bytes took about
109 ms; approximately 1 KiB, 4 KiB and 16 KiB each exceeded a two-second timeout.
These host timings demonstrate decoder susceptibility, **not** an exploitable
path through Langtify or iPhone performance. No hostile input was sent to a device.

**Conclusion:** no decoder invocation was observed on the tested configured iOS
paths. The vulnerable fallback remains bundled, and device/cold-start edge cases
are not cleared. This evidence narrows reachability; it does not justify deleting
or suppressing the npm finding. The unchanged audit gate still blocks the three
inherited high findings (decoder, query-string, Router).

Safest fix: a supported SDK 57 Router/query-string backport. If none is published,
review an SDK upgrade separately, with all native/auth regressions. No incompatible
override, copied decoder, hidden patch or blanket audit exception was introduced.
A native-intent URL-length filter could provide additional protection for external
links but would not patch the bundled parser, cover every internal/web path, or
clear this audit; it was not presented as a complete fix or added speculatively.

## 3. EAS signing tooling and Apple access

The project still pins EAS CLI 24.11.0. Its cached audit from the readiness pass
reported 1 critical / 8 high / 15 moderate / 1 low, including node-forge 1.4.0.
The app lockfile's fixed node-forge is a separate installation.

On this check the npm **stable tag** resolved to **27.11.0**. Installed that exact
candidate only under `/private/tmp/langtify-eas-security-20261203/`, with install
scripts disabled and without executing it against Apple. The project pin and EAS
configuration were not changed. A published higher version number from the prior
metadata check is not assumed to be the current stable tag.

Fresh candidate audit: **0 critical / 3 high / 13 moderate / 2 low**.
The high advisory roots are tar and ws; eas-cli also inherits high severity.
These are tooling findings, not mobile-bundle findings.

| Exact candidate dependency       | Scope and remaining problem                                                                                                                                                                                                                                                                                           |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| tar 7.5.22 (EAS exact pin)       | Archive extraction/traversal/availability advisories, including GHSA-mhqm-9wj8-w7r4 and GHSA-25mm-r35j-6hgm. EAS downloads/extracts archives and creates build archives; do not dismiss it as test-only.                                                                                                              |
| ws 8.21.1 (EAS exact pin)        | GHSA-37g9-w4hg-h9qr, high; WebSocket handling in CLI subscriptions/simulator tooling.                                                                                                                                                                                                                                 |
| node-forge 1.4.3 (EAS exact pin) | Earlier reviewed highs are fixed, but GHSA-w73w-hhm4-q25p remains low. Multi-prime RSA key handling can disclose a factor when signing. EAS P12 parsing still calls ASN.1 and PKCS#12 functions. Trusted ordinary Apple credentials reduce exposure but do not justify accepting arbitrary imported P12/key material. |
| Other moderate/low roots         | glob, minimatch, ts-deepmerge, uuid and diff remain visible in the isolated full audit. No exclusions were used.                                                                                                                                                                                                      |

A fresh stable CLI install alone is **not a clean security fix**. Exact upstream
pins prevent an in-range lockfile repair of the three pinned dependencies above.
Do not adopt an unsupported override or downgrade suggested mechanically by audit.
Before changing the project pin, select and review a supported upstream release
with fixes, or explicitly review the exact credential/build operations and residual
risks. Audit the remote EAS build image separately; the CLI audit does not cover it.

Apple team access is **not verified**. Browser access was unavailable/stalled; no
Apple portal login or account changes were attempted. Local Xcode selected-team
metadata was unavailable. Expo account ownership and the configured bundle ID
`com.langtify.app` do not establish ownership of that identifier in Apple's paid team.
The prior read-only EAS credential screen reported no configured iOS credentials.
Refreshing that screen was blocked by automatic approval review because the
interactive credentials manager can also create, upload or revoke credentials.
It was not retried, so the earlier screen is not fresh credential verification.
The owner was asked for the paid Team ID and any existing worker/monitoring location;
no missing identity was guessed.

### Credential setup prepared, not executed

1. Verify the paid Team ID, role permitted to manage certificates/profiles, active
   membership and any outstanding Apple agreements in the owner's Apple session.
   Confirm that **com.langtify.app** belongs to that team. Viewing is read-only;
   registration/capability changes or accepting agreements need their own approval.
2. Finish the supported EAS CLI review above; freeze its exact version/lockfile and
   verify normal Production config resolution before supplying Apple credentials.
3. Obtain explicit approval for EAS-managed storage of an Apple Distribution
   certificate/private key and App Store provisioning profile. Then use the
   approved CLI's `eas credentials --platform ios`, select production and the
   verified paid team. Prefer newly managed credentials over unknown P12 imports;
   reuse only reviewed valid credentials. Never revoke shared certificates casually.
4. Validate Team ID, bundle ID, certificate expiry and profile type/entitlements.
   The notifications entitlement requires a matching capability/profile; an APNs
   sending key is separate and is not required merely to sign an app. Defer its
   creation unless push testing is requested. No App Store Connect API key is
   necessary just to compile the first build.
5. Verify an App Store Connect app record, unique build number and export-compliance
   answer before TestFlight upload. No build or submission is part of this approval.

This follows [EAS managed credentials](https://docs.expo.dev/app-signing/managed-credentials/)
and [Apple team permissions](https://docs.expo.dev/app-signing/apple-developer-program-roles-and-permissions/).

## Verification and preservation

Only a new linking regression test and documentation were added in this follow-up.
Existing dependency fixes, local edits and review progress remain intact. No new
exception, runtime application change or production credential was added.

- `npm run check`: TypeScript, lint, formatting and **1,058 tests / 93 suites pass**.
- Expo Doctor **21/21** and SDK compatibility pass.
- Production-profile iOS/Android/web exports with source maps pass.
- CI setup/audit-policy regressions: **26 pass**. Edge Function typecheck/lint and **33 tests pass**.
- Credential scan: **636 source/config/export files and two decoded Hermes bundles pass**.
- Audit gate exits 1 as intended: **0 critical / 3 high / 8 moderate**; no exceptions applied.
- Review file revision 267 remains byte-for-byte unchanged, including all vocabulary/guidance decisions and edits.
- Local SQL/RLS: **1,844 assertions / 32 files pass**; all **19 sequential Auth/DB/Storage integration commands pass**, including cleanup. Local database lint reports no schema errors. These checks use only the local development services.

### Physical-device acceptance still required

On an explicitly approved signed candidate, record the build hash, iOS version
and device model. Test cold launch, foreground and background delivery of normal
photo links, unknown routes and synthetic malformed percent/UTF-8 queries. Increase
query sizes gradually (256 bytes, 1 KiB, 4 KiB, then 16 KiB), stop on a hang, and
record responsiveness/crashes without logging real callback URLs or tokens. Test
normal Google/recovery returns separately with disposable accounts once hosted
smoke testing is authorized. Also check internal navigation and fixed notification
taps. Jest success does not substitute for these Hermes/native lifecycle checks.

For signing, verify the chosen CLI's dependency audit, trusted certificate origin,
team/profile/entitlement match and successful installation of the approved artifact;
do not feed hostile P12 files to production credentials tooling. Device installation
cannot by itself establish that a vulnerable signing parser is safe.

## Before the first internal TestFlight build

- Owner resumes Production; recheck availability, actual deployed schema/Auth,
  catalog/selection, private Storage and existing functions.
- Identify and verify the Production cleanup worker and both monitored buckets;
  only then approve any needed account-deletion rollout and disposable smoke tests.
- Resolve the shipped decoder finding through a supported fix; retain the new
  reachability tests and perform bounded cold/warm link tests on the first approved
  physical-device candidate before wider distribution.
- Review/fix the chosen EAS CLI and remote build toolchain; no signing clearance yet.
- Confirm the paid Apple Team ID / bundle registration, then explicitly approve
  credential creation/storage. Build/upload approval remains separate.
