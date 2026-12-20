# TestFlight 0.1.0 — iOS Build 4

Prepared December 20, 2026. No EAS build or submission was started.

## Release scope

- Device vocabulary pronunciation through SDK-compatible `expo-speech ~58.0.4`:
  Today, Past Words, Vocabulary, Explore/detail and photo review; normal/slow
  playback, snapshot-language selection and safe cancellation/error handling.
  See [pronunciation](PRONUNCIATION.md).
- Existing-account notification opt-in in Settings: saving enabled preferences
  also requests device permission when appropriate, with iOS authorization and
  EAS project resolution fixes. No automatic launch prompt or preference opt-in.
  See [notification registration](IOS_NOTIFICATION_REGISTRATION.md).
- Only the iOS build number changes from 3 to 4; app version stays 0.1.0.
  Audit fingerprints reflect the reviewed dependency and build-number changes;
  no exceptions or thresholds change.

Separate local Production notification scheduler adapters, their tests and
operational notes are outside this app release. Personal vocabulary review
progress, environment files, credentials, backups and generated exports stay out
of Git. No Supabase, Render or notification infrastructure was modified.

## Configuration and signing

The resolved EAS `production` profile uses `distribution=store`, environment
`production`, `EXPO_NO_DOTENV=1` and Supabase `lfdgjewypbhukjrtwsef`. Existing
Production public configuration and release guards are unchanged. Bundle ID is
`com.langtify.app`; EAS project is `38e4505e-b9cf-42d0-a1b3-5e44a5186b65`.

Read-only EAS credential metadata on December 20 confirms team `4MK77MH5GL`, an
active App Store provisioning profile and a Distribution certificate valid until
December 10, 2027, 14:27:56 UTC. An APNs key is associated with the same team.
The previously inspected signed Build 3 contains `aps-environment=production`
and the correct team/application identity. No credential was downloaded, created,
replaced or revoked during this release preparation. Apple portal revocation was
not independently rechecked; EAS performs signing validation during the next build.

## Checks and next action

Final local verification passed:

- `npm run check`: TypeScript, lint, formatting and 1,162 tests / 103 suites.
- CI setup and audit-policy regressions: 27 tests.
- Expo Doctor: 20/20; SDK compatibility: dependencies up to date.
- Production iOS, Android and web exports with source maps.
- Credential scan: 766 source/config/export files and both decoded Hermes bundles.
- Unchanged audit policy: 0 critical, 0 high and 23 moderate findings reported;
  no exceptions. The first run correctly rejected a pre-formatting app fingerprint;
  the final formatted build-number diff was reviewed and fingerprinted.
- `git diff --check`; Production configuration and protected local-file hashes unchanged.

GitHub must pass both its App and exports and Supabase and Edge Functions jobs for
the pushed release commit. Automated checks do not establish physical delivery.

When approved, from the clean release checkout:

```sh
npx eas-cli@28.2.0 build --platform ios --profile production
```

Keep existing remote signing credentials. This command starts a native build;
submission is a separate later action. `expo-speech` requires that new binary.
No database migration is needed for either app fix.

## Device acceptance still required

- English/French pronunciation, both speeds, rapid taps and navigation/background
  cancellation. Check iPhone silent mode, media volume, Bluetooth and VoiceOver.
- Existing-account notification settings: explicit permission, denial/Settings
  return, registration retry, account switching and saved category preferences.
- Actual remote push arrival and cold/warm notification taps require an operational
  Production delivery scheduler and a registered device. They were not exercised
  in this release preparation; passing builds do not prove delivery.
