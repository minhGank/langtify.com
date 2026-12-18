# Dev notification delivery

Local safety implementation: December 16, 2026. Nothing in this task deploys a
function/migration, changes secrets, creates a scheduler, toggles Expo security,
sends notifications, creates credentials or starts a native build.

On December 18, the owner chose Production TestFlight Build 3 for the first
physical-device test instead of a separate Dev build. The Dev preparation below
remains available but does not authorize recipient activation or a scheduler.

## Dev device-test preparation — December 17, 2026

The subsequent authorized preparation verified Dev `ssuyyrfncvyqsgkirvpq` healthy.
The guarded sender is v6 after the approved secret updates; its source matches the
reviewed implementation. The dedicated job key and Expo token remain server-only.
The token is account-scoped with `VIEW` permission: authentication/project reading
passed, but push-specific authorization still requires the controlled device test.
Enhanced push security remains off. Production was not changed.

- Database scope remains **paused**, allowlist **empty**, delivery rows **zero**,
  and notification Cron jobs **zero**. All 15 paused RPC checks pass. Missing/wrong
  job keys return 401; the correct key reaches the paused guard and returns 503.
  Notification preferences/scheduling state are unchanged. No provider send ran.
- A separate **Langtify Dev Notifications** Healthchecks monitor uses a one-minute
  period and four-minute grace, with the existing owner email integration enabled.
  Monitor-only pings tested a real missed heartbeat and an explicit failure;
  both produced down transitions and Healthchecks reported email delivery.
  Inbox receipt was not independently inspected. The monitor is now **paused**.
  These events do not prove sender execution or device delivery. Existing Production
  cleanup checks were not changed. No recurring notification scheduler was created.
  Find the check in the owner's [Healthchecks project dashboard](https://healthchecks.io/projects/983a1c2a-2a26-40c9-b177-d3da572d1395/checks/).
  Its ping URL remains in Healthchecks; do not put it in Git or public app variables.
- EAS project `38e4505e-b9cf-42d0-a1b3-5e44a5186b65` now has the three public backend
  variables in **development only**. The existing Dev publishable key was retrieved
  through Supabase's project configuration and authenticated against the Dev API.
  Production/account-wide variables and existing credentials are unchanged.
  `build.development.env` also supplies those public values plus `EXPO_NO_DOTENV=1`,
  because initial app-config evaluation precedes EAS cloud-variable loading.
  Local `expo start` behavior and `.env.local` are unchanged. The Production profile
  is unchanged. Only the reviewed `eas.json` audit fingerprint was updated; no audit
  exception or threshold was changed.
- The standard `npx eas-cli@28.2.0 config --platform ios --profile development
--non-interactive --json` resolves without manually exporting backend variables:
  Dev URL, bundle `com.langtify.app`, internal distribution, Debug development client.
  Do not paste its full JSON into public logs. Unsigned introspection includes
  `aps-environment=development`, with Personal Team push removal disabled.
- Read-only EAS metadata associates the existing APNs key and App Store profile with
  Apple team `4MK77MH5GL`. EAS lists **zero registered devices** and no internal/ad-hoc
  provisioning profile. No Apple login, device registration, credential replacement
  or build was performed. Actual signed entitlements/profile compatibility remain
  a build-artifact/device check; unsigned introspection alone does not prove them.

Next manual device step:

```sh
cd /Applications/langtify.com
npx eas-cli@28.2.0 device:create
```

Choose the existing account/team `4MK77MH5GL` and website registration. Open its URL
or QR code in Safari on the test iPhone and follow the device-registration profile
instructions. Confirm registration with
`npx eas-cli@28.2.0 device:list --apple-team-id 4MK77MH5GL`.
Registration with EAS is distinct from adding the device to Apple's provisioning
profile. The later approved internal build needs an ad-hoc profile including that
device; reuse the existing distribution certificate and APNs key where valid.
Do not create/revoke credentials or start a build in this preparation task. See
[Expo internal distribution](https://docs.expo.dev/build/internal-distribution/).

The Dev and TestFlight profiles currently share `com.langtify.app`; they cannot be
installed side by side on one iPhone. Plan the switch deliberately, use disposable
Dev credentials, and verify the Dev target before exercising notifications. The
test still requires an approved native build, verified signed entitlements,
disposable-recipient enrollment and a short explicitly approved delivery window.
Resume this monitor only for that test; use its ping URL with the existing invoker.
No recurring job is required for the first one-shot push/receipt test.

Verification: `npm run check` passes (1,123 tests / 100 suites), including the new
Dev early-config regression. The initial sandboxed run could not bind the local
vocabulary test server; the complete rerun with loopback access passed. Expo Doctor
passes 20/20, SDK dependencies are compatible, and Dev iOS/Android/web exports with
source maps pass. Credential scanning covers 750 source/config/export files and two
decoded Hermes bundles. Seven invoker/migration-plan tests and 22 audit-policy tests
pass. The unchanged unsigned audit gate passes with **0 critical, 0 high and 23
moderate** findings reported (glob/minimatch/semver and affected tooling parents).
This is not signing/release-security clearance. Review progress and protected local
environment files remain unchanged; no commit or push was performed.

## Implemented boundary

`20261216000000_notification_delivery_safety.sql` follows the four QA35/36/social
migrations. It adds private, RLS-protected delivery control, expiring test-recipient
membership and one counts-only monitor baseline. API roles, including service_role,
have no direct table access. Only trusted operator SQL can configure/enroll users.
Migration replay preserves that configuration, membership and existing data.

- `standard` preserves existing ordinary sender behavior. This is the migration's
  compatibility default, **not the Dev rollout setting**. The prepared Dev install
  pauses delivery in the same transaction as schema installation/history registration.
- `paused` rejects claims, authorization, result writes and receipt sweeps, including
  calls from an older sender. This is the rollback/maintenance setting.
- `dev-test` requires the fixed Dev project binding and an unexpired control window.
  The recipient set is limited to 50 unexpired explicit UUID entries. Each account
  must also have an email matching `notification-test-<UUID>@example.invalid`.
  Merely enrolling an ordinary account UUID does not make it eligible. Individual
  memberships have a maximum seven-day lifetime; use a short test window.

Daily candidate selection filters by recipient **before** LIMIT, account locks,
challenge generation and `next_check_at` updates. Social selection filters before
candidate locks/attempt creation. Receipt leasing, interrupted-attempt recovery,
one-use authorization and result/receipt writes use the same boundary. Old service
RPCs are guarded too. Existing RLS, grants, preferences, visibility, blocking,
moderation, session/revision checks, date caps and immutable consumed attempts remain.
Only authorization already committed before revocation can be in flight; no system
can recall a push already handed to the provider.

The service-only `dispatch_test_notification` RPC exposes a fixed set of operations
with fixed batch sizes. It rejects standard/paused/expired/empty scopes and caller
recipient/project/batch overrides. There is no global fallback. Membership is checked
again for each operation; account deletion cascades membership and delivery data.
Expiry/revocation may leave a consumed attempt unresolved rather than admitting an
outside-scope write or resending it. Preserve that history for investigation.

The Edge entry point requires explicit `NOTIFICATION_DELIVERY_MODE`:

| Mode         | Required built-in `SUPABASE_URL`           |
| ------------ | ------------------------------------------ |
| `dev-test`   | `https://ssuyyrfncvyqsgkirvpq.supabase.co` |
| `production` | `https://lfdgjewypbhukjrtwsef.supabase.co` |

Missing/unknown mode, cross-environment combinations, localhost, alternate hosts and
lookalikes fail before database access. Production cannot enter the test path.
Production mode also refuses a database configured for test/paused delivery.
The database project binding is trusted operator configuration, not an independent
way to discover the hosting project: verify the actual connection during deployment.
API roles cannot change the binding, and the Edge check uses the platform URL, not
request headers. No new client permission or sender authorization is introduced.

## Monitoring

The sender adds receipt-rejection, missing-receipt and provider-credential failure
counters. `notification_delivery_health` reports nine numeric fields only:
`dueLearning`, `dueSocial`, `oldestDueSeconds`, `staleAttempts`, `overdueReceipts`,
`recentSendFailures`, `recentReceiptFailures`, `credentialFailures`, `backlogGrowing`.
Dev counts cover only its current disposable cohort. Social backlog excludes
ineligible/read events, consumed daily caps and the 15-minute cooldown. Learning
backlog counts due enabled accounts with completed onboarding and live token-bound
sessions. Monitoring is service-only; no recipient IDs, tokens, message contents,
raw errors, keys or timestamps are returned.

The dependency-free invoker in `scripts/invoke-dev-notifications.mjs`:

- Pins the exact Dev endpoint and Dev mode; never accepts an arbitrary endpoint.
- Makes one authenticated POST without retry, rejects redirects, bounds the body
  and validates the complete numeric response. HTTP 200 alone is insufficient.
- Fails for immediate send/receipt/preparation/record/credential failures; durable
  failure events from the last 15 minutes; attempts stuck for ten minutes; receipt
  reads overdue by five minutes or still unresolved after 30 minutes; pending work
  older than five minutes; or backlog rising for three successive samples with at
  least three pending items. Samples must be at least 45 seconds apart; concurrent
  invocations cannot inflate growth. A cohort change resets the trend.
- Reports a missing receipt as a count during the normal polling window, rather
  than declaring that Expo has rejected it. Receipt reads remain retryable; sends
  never retry. Provider acceptance is not proof of device arrival.
- Sends only validated counts to Healthchecks success or `/fail`. It requires the
  actual `OK` acknowledgement, because an unknown/rate-limited check may return HTTP
  200 with a different body. Errors print only fixed status labels/counts.
- Bounds job HTTP work at 165 seconds and monitoring at eight seconds, including
  response reads. A monitor outage or invalid configuration exits nonzero. A lost
  HTTP acknowledgement must never cause an immediate resend.

Missed executions require an independent service: configure a dedicated Healthchecks
check with **one-minute period, four-minute grace and an operator alert channel**.
No run means no success heartbeat, so the external check detects process/scheduler
outages. Enable Render failure alerts too. Actual missed-run/failure alert delivery
must be tested after configuration is approved; local mocks do not establish it.
See [Healthchecks ping API](https://healthchecks.io/docs/http_api/).

Use a separate Render Cron Job `langtify-dev-notifications`: Node, Ohio, smallest
instance, schedule `* * * * *` UTC, auto-deploy off. Render serializes runs; slow runs
delay the next tick. Do not manually trigger over an active run (that cancels it).
The DB still provides the at-most-once boundary if a remote invocation outlives a
client timeout. [Render Cron Jobs](https://render.com/docs/cronjobs) has a $1 monthly
minimum plus metered runtime. This task does not create the job or monitor.

## Credentials and last hosted observations

The **December 14 read-only audit**, not a fresh hosted audit in this task, found:

- Dev `ssuyyrfncvyqsgkirvpq` healthy with all four QA35/36/social migrations, an older
  daily/streak-only sender v3, `NOTIFICATION_JOB_SECRET` present by name and no
  `EXPO_ACCESS_TOKEN`. No notification database cron; only paused Storage cleanup.
- Production `lfdgjewypbhukjrtwsef` healthy with Learning Journey, no notification
  sender or job/Expo secret, and none of the four QA35/36/social migrations.
- Both databases had zero nonempty push tokens and zero delivery records. Zero
  tokens is not a recipient-isolation mechanism. External jobs were not inventoried.
- The shared Expo project `38e4505e-b9cf-42d0-a1b3-5e44a5186b65` had both project and
  account enhanced push-security flags disabled. This is not a Dev-only setting.

After approval, create a dedicated restricted Expo access token in the owner
account's dashboard. Prefer a robot identity with the least supported role, or a
named limited personal token restricted to the owning account. Verify push access;
do not assume the token is push-only or Dev-only. Store it in the owner's password
manager and Dev Edge secrets as `EXPO_ACCESS_TOKEN`, using masked dashboard entry.
Do not reuse the EAS build token, print it, put it in shell arguments/history,
repository files, Render invoker configuration or mobile public variables.
See [Expo programmatic access](https://docs.expo.dev/accounts/programmatic-access/).

Preserve Dev's existing 64-character lowercase-hex `NOTIFICATION_JOB_SECRET` and
verify the external invoker uses the identical value privately. The earlier audit
verified its name only. If its secure operator copy is unavailable, coordinated
rotation requires separate approval; listing secret names cannot recover it.
Supabase supplies the function's URL/service key. Those stay inside the Edge runtime.

Keep enhanced security off until separately approved. Inventory all senders for the
shared Expo project before toggling it; unauthenticated senders would be rejected.
The worker already adds the Bearer token to both Expo send and receipt requests.
[Expo push security](https://docs.expo.dev/push-notifications/sending-notifications/#additional-security)
does not distinguish this app's Dev and Production backends.

## Exact future Dev deployment order

These steps require separate hosted-execution approval. No Production action is
included. Keep all existing dispatchers disabled throughout preparation.

1. Recheck the actual Dev project identity/health, backup/recovery readiness, current
   migration history and source hash. Verify all five dependencies through
   `20261213030000` (Learning Journey plus the four QA migrations). Inventory/pause
   any old external notification dispatcher before credentials are added. An Expo
   token would make the old deployed sender capable of claiming global work.
2. Save fresh read-only metadata outside Git as JSON with `project_ref` and
   `migrations` (the complete applied version string array). Use the explicitly
   targeted Dev Management API/verified connection, not a hand-labeled Production
   query. Prepare a new owner-only SQL artifact:

   ```sh
   node scripts/prepare-dev-notification-migration.mjs \
     --snapshot /private/tmp/dev-notification-preflight.json \
     --output /private/tmp/dev-notification-install.sql
   ```

   Review its SHA-256 and exact diff. The preparer cannot connect or execute. It
   rejects Production, unknown/duplicate versions, missing prerequisites and an
   already-applied safety migration. The artifact checks the entire expected
   history under a lock, applies **only** `20261216000000`, binds/pauses Dev, and
   registers migration version/name/statements in one transaction with 5-second
   lock and 60-second statement timeouts. Execute this reviewed artifact through
   the already established trusted SQL connection explicitly verified as Dev.
   Do not run a broad migration push. Stop on drift/timeouts; do not repair history
   or bypass the guard. Verify registration, `mode='paused'`, RLS and grants.

3. Create fresh disposable users through trusted Auth administration, with confirmed
   email `notification-test-<random UUID>@example.invalid` and private test passwords.
   No real account may be relabeled as a fixture. Onboard/sign in normally on the
   test device. Keep the sender paused while registering tokens and preferences.
4. Enroll only those reviewed UUIDs with trusted Dev SQL. Replace the placeholder
   locally, not in Git. Verify count/email pattern against the disposable-account
   creation record before enabling. This does not opt users into notifications:

   ```sql
   begin;
   set local lock_timeout='5s';
   select singleton from private.notification_delivery_control where singleton for update;
   insert into private.notification_test_recipients(user_id,expires_at)
   values ('<DISPOSABLE_AUTH_UUID>'::uuid,clock_timestamp()+interval '2 hours');
   commit;
   ```

   The role used by the sender cannot enroll users or change mode. Do not extend
   existing memberships silently; renew explicitly after checking the fixture IDs.

5. Privately provision the Dev Edge token/job secret and set
   `NOTIFICATION_DELIVERY_MODE=dev-test`. Leave database control paused. Deploy only:

   ```sh
   npx supabase functions deploy notification-scheduler \
     --project-ref ssuyyrfncvyqsgkirvpq --no-verify-jwt
   ```

   Verify deployed source/version and built-in Dev URL. JWT gateway verification
   is intentionally disabled; the dedicated job header remains mandatory. Mode,
   token and job-secret validation fail closed before claims. No client token is
   job authority and request bodies cannot change recipients.

6. Prepare the separate Render service/Healthchecks check without enabling scheduled
   execution. Root Directory: repository root (blank). Build Command:
   `node --version`. Start Command:
   `node --experimental-strip-types scripts/invoke-dev-notifications.mjs`.
   Use a supported Node version satisfying repository engines (at least 22.13).
   No npm install/app build is needed. The checkout must contain the scripts and
   `supabase/functions/notification-scheduler/counts.ts`.

   Private service environment:
   - `NOTIFICATION_PROJECT_REF=ssuyyrfncvyqsgkirvpq`
   - `NOTIFICATION_DELIVERY_MODE=dev-test`
   - `NOTIFICATION_JOB_SECRET` (existing Dev value)
   - `NOTIFICATION_HEALTHCHECK_URL` (dedicated `https://hc-ping.com/<UUID>` URL)

   No Supabase service key or Expo token belongs in Render's invoker environment.
   Configure missed-run/failure alert recipients and keep auto-deploy off. Do not
   create an active cron job while preparing a one-shot test.

7. At the approved test time, verify all allowlist IDs again and enable only a short
   window in Dev SQL:

   ```sql
   begin;
   update private.notification_delivery_control
   set mode='dev-test',project_ref='ssuyyrfncvyqsgkirvpq',
       expires_at=clock_timestamp()+interval '2 hours'
   where singleton;
   select public.notification_delivery_health('dev-test');
   commit;
   ```

   Empty/expired/invalid membership fails closed. Run the invoker once from the
   protected server environment only when the physical test is approved. Its
   authenticated POST can consume attempts; it is not a read-only health probe.
   Check counts, durable result states and actual iPhone arrival separately. Test
   a missed heartbeat and a controlled monitor failure before authorizing ongoing
   minute execution. Configuration/alert failure blocks scheduled activation.

## Safe rollback

1. Pause the external scheduler, then set `mode='paused'` with trusted Dev SQL:

   ```sql
   begin;
   set local lock_timeout='5s';
   update private.notification_delivery_control set mode='paused' where singleton;
   commit;
   ```

   The update waits for in-progress RPC scope locks; if it times out, do not claim
   the pause succeeded. Inspect current work and retry deliberately. Verify the
   paused value. It blocks new admission, final authorization and receipt writes
   even for older workers. Already admitted provider/OS messages cannot be recalled.

2. Wait for admitted Edge/HTTP work to finish (at least the bounded invocation
   window, and inspect any uncertain execution). Set Edge mode to an invalid/off
   value if an additional disabled entry point is desired. Pause the Healthchecks
   check explicitly only for planned maintenance; do not send synthetic successes.
3. Keep additive schema, migration history, user preferences and consumed attempt
   records. **Never change Dev to `standard` as rollback**, drop the guard, reset
   delivery rows or downgrade to an unguarded migration. A later run may poll eligible
   receipts but must not replay a send. Restore a reviewed guarded sender only.
4. Remove/expire allowlist entries once no test work remains. Delete fixture accounts
   only through the normal account/Storage cleanup lifecycle and separately approved
   fixture IDs. Pause before credential rotation and update both job-key locations.

## Physical iPhone acceptance

The existing `development` EAS profile targets Dev and a development client;
`production` targets Production. Verify the cloud development environment's matching
public Supabase key before a separately approved build. Use a physical iPhone:
Langtify gates registration to real devices. Expo Go is not this acceptance target.

The December 14 EAS audit found team `4MK77MH5GL`, bundle `com.langtify.app` and an
APNs key association. It returned an active App Store profile, not a verified
internal/ad-hoc profile or device registration. Verify those before building;
do not replace existing credentials just for added notification categories.
Signed entitlements must match the provisioning profile; unsigned introspection
alone is not signing or delivery evidence. A Dev build can replace TestFlight on
the same phone because the bundle ID is shared; prefer a dedicated test phone.

After approval, the command is
`npx eas-cli@28.2.0 build --platform ios --profile development`, followed by
`npm run start:dev` for the development server. No build is started in this task.

Use two disposable accounts (three for reply/owner deduplication), opt in only the
recipient device, and generate friend requests, semantic ratings, root comments
and one-level replies through normal authenticated flows. Test daily words and
streaks using saved timezone and genuine qualifying test history. Respect one
attempt/category/local date and the 15-minute social gap; never reopen attempts to
speed up tests. Verify foreground/background/cold-start taps, wrong-account taps,
blocked/private/deleted content, permission denial with usable inbox, opt-out,
account deletion, session changes and generic social lock-screen text. Photo tests
must include camera/library, optional title/description persistence and failed-upload
recovery. Tickets, receipts, device arrival and navigation are separate evidence.

## Verification

Local verification on 2026-12-16:

- Application check: TypeScript, ESLint, formatting and 1,122 tests / 100 suites.
- SQL/RLS: 2,068 assertions / 37 files. All 19 sequential Auth/DB/Storage
  integration commands passed, including the new recipient-isolation suite.
- Disposable bootstrap/replay passed, including the prepared migration's atomic
  paused installation, registration, history-drift rejection and existing-data
  preservation. Database lint reported no warnings/errors.
- Edge typecheck/lint and 39 tests passed. Seven invoker/migration-plan tests and
  27 CI setup/audit-policy tests passed.
- Expo Doctor: 20/20; SDK compatibility and unsigned Production-configured
  iOS/Android/web exports passed. Credential scan passed across 750 files and both
  decoded Hermes bundles. Six protected local files retained their prior hashes.
- Unsigned audit gate passed without exceptions: zero high/critical, 23 moderate
  findings still reported. This is not signing/release-security clearance.

All provider and Healthchecks calls in automated tests are mocked or redirected
to a loopback fixture. No hosted send/monitor alert, device delivery or native
build is claimed. Hosted deployment, credentials, scheduling and physical-device
acceptance remain separately authorized steps.
