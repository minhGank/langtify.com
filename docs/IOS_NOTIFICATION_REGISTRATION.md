# iOS notification registration — Build 3 investigation

Reviewed December 20, 2026. No hosted configuration, account, preference, vocabulary,
signing credential or notification delivery was changed during this investigation.
The existing uncommitted Production scheduler work is preserved separately.

## Finding

No prompt immediately after installing or signing into Build 3 is expected. Startup,
Auth changes and foreground recovery inspect permission; they do not request it.
Build 3 requests permission only through **Profile → Notification settings → Allow
notifications**. This works for an existing onboarded account; signup is unnecessary.
Apple does not present the original prompt again after an authorization decision;
a denied permission must be changed in iOS Settings.

There was a usability gap: saving **Allow push notifications** enabled the account
preference without initiating device permission/registration. The separate device
permission button was easy to miss. Also, the Profile **Settings** route contained
account deletion but no notification-settings shortcut.

## Local fix

- After an explicit successful save with push enabled, request permission if still
  undetermined and refresh token registration. Loading settings, signing in, opting
  out and failed saves never prompt. Previously denied permissions still use
  **Open Settings**. Category preferences remain unchanged unless the user edits them.
- Add the existing notification-settings route to Profile → Settings for onboarded
  accounts; retain the existing direct Profile shortcut.
- Interpret iOS-specific authorization, including provisional/ephemeral permission,
  using the supported Expo SDK 58 API. A non-requestable permission directs the user
  to Settings. Preserve Personal Team disabling, Android and no-nag behavior.
- Resolve the EAS project from the public override, then `extra.eas.projectId`, then
  the EAS runtime configuration. An invalid explicit ID still fails closed.

The latter two are covered edge cases, not proof of the permission state on the
owner's iPhone. No automatic launch prompt or preference opt-in was added.

## Build and backend evidence

The downloaded, existing EAS artifact for version **0.1.0 / iOS 3**, build
`35e89f39-e20a-4c44-8846-6014b799b368`, is based on `15aadb47a278c8ddcfd3d063557839510bc39c47`.
Both its signed app entitlements and embedded provisioning profile contain:

- Bundle/application identity: `4MK77MH5GL.com.langtify.app`.
- Apple team: `4MK77MH5GL`.
- `aps-environment=production`; `get-task-allow=false`.
- Embedded EAS project: `38e4505e-b9cf-42d0-a1b3-5e44a5186b65`.
- Personal Team push disabling is false; the JS bundle includes the Production
  Supabase reference `lfdgjewypbhukjrtwsef`.

Local Expo introspection initially emits a development push entitlement; this is
normal before distribution signing. The actual signed Build 3 entitlement above
is the relevant evidence. Read-only artifact inspection needed unsandboxed access
for Apple's code-signature/CMS tools; sandbox diagnostics were not treated as an
artifact defect.

Production was ACTIVE_HEALTHY. Counts-only inspection found zero registered tokens,
zero live token bindings and zero enabled notification preferences. The v2 registration
RPC exists, authenticated clients can execute it, and clients cannot read the private
token table. Production delivery remains paused; device opt-in does not activate its
scheduler.

After permission, the app obtains an Expo token for the linked EAS project and calls
`sync_push_installation_v2` through the configured Production Supabase client. The
existing live-session, installation-capability and monotonic-revision guards remain
unchanged. Cold start/account changes revoke the old binding before native lookups.
Registration/native failures are caught and displayed as a sanitized error with
**Try again** in Notification settings; they are not silently treated as success.
Raw provider errors, tokens and credentials are not logged. A saved preference or
successful token registration never claims that a push was delivered.

## Verification and device steps

- `npm run check`: TypeScript, lint, formatting and 1,137 tests across 100 suites pass.
  The first sandboxed run could not bind the vocabulary tool's local test server;
  the complete rerun with loopback access passed without changing that tooling.
- Expo Doctor: 20/20; SDK compatibility: up to date.
- Production iOS/Android/web exports and credential scan pass, including both
  decoded Hermes bundles.
- Unchanged audit policy passes: zero critical/high findings, 23 visible moderate
  findings; no new exceptions or dependency changes.
- Local `db:test:notifications`, `db:test:notification-sender` and
  `db:test:notification-isolation` all pass sequentially.
- `git diff --check` passes. Five protected vocabulary-review/environment files
  retain their prior hashes. No commit, push or EAS build was performed.

Regression coverage includes
existing-account opt-in, no launch prompt, failed saves, opt-out, provisional iOS
permission, EAS project fallbacks, sanitized native/database failures, retry and
account-change revocation. Existing backend registration/sender/isolation integration
suites use local disposable accounts and mocked/loopback provider traffic only.

On the currently installed Build 3:

1. Open **Profile → Notification settings → Allow notifications** and allow iOS access.
   If access was previously denied, use **Open Settings** instead, then return to Langtify.
2. Enable **Allow push notifications**, choose daily/social categories and save.
   Social push categories remain opt-in; in-app inbox availability is independent.
3. Check for a registration error and use **Try again** if needed. No account reset,
   reinstall or signup is required.

A new TestFlight build is required to receive these local Settings/permission fixes.
The existing Build 3 can request permission through the original button. No database
migration or credential replacement is needed for this patch. Actual iPhone permission,
registered-token creation, lock-screen arrival and cold/warm notification taps remain
physical-device checks. Remote delivery additionally requires separately verifying the Production
scheduler. This app release does not configure or activate hosted delivery.

References: [Apple authorization behavior](https://developer.apple.com/documentation/usernotifications/asking-permission-to-use-notifications)
and [Expo SDK 58 notification permissions](https://docs.expo.dev/versions/v58.0.0/sdk/notifications/#interpret-the-ios-permissions-response).
