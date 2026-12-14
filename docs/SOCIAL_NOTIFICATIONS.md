# Friend requests, replies and notifications

Local implementation only. No hosted migrations, scheduler deployment, provider
sends, Apple credential changes or builds are authorized by this task.
QA #35/#36 migrations and vocabulary review data are preserved.

## Product behavior

The owner explicitly approved actual friend requests and one-level comment replies
on December 13, 2026. Semantic photo ratings remain; there are no likes or messages.
Friendship is separate from following and does not grant access to private photos.
Public profiles offer Add friend, Cancel, Accept/Decline and Remove friend. Crossing
requests require explicit acceptance. Requests are limited to 20 per sender per
rolling day and a seven-day cooldown after that sender's previous request changed.
Blocks cancel pending requests and remove friendships; unblocking does not restore
these relationships. Account deletion cascades requests.

Comments can reply to an existing visible root comment on the same eligible post.
Replies cannot have replies. The existing 500-character limit, request-ID retry
semantics, author deletion, reports and moderation remain. A deleted, removed or
blocked parent hides its replies. The conversation route reads an authorized root
and selected reply; View photo opens the canonical post. This is not a messaging
system or a new private sharing entitlement.

The existing inbox, timestamps, unread badge, durable open receipts, bounded pages
and scoped caches are reused. Mark read/unread controls are now exposed. Opening
an inbox retains the existing mark-read receipt behavior. Verified events create:

- Daily words ready: the existing single event per complete three-word challenge.
- Friend request: once per request, visible while pending to its recipient.
- Photo rating: the existing anonymous first-rating event; rating edits do not alert.
- Comment: to the post owner, excluding the author.
- Reply: to the parent author, excluding the replier. If the parent author owns the
  post, only the reply event is created for that recipient.

Follows still work and their existing inbox events remain. New follower push alerts
are not added. No friendship acceptance alert or friends directory is introduced.

Settings retains daily/streak preferences and saved-timezone scheduling. Friend
requests, ratings, and comments/replies each have an inbox switch and a separate
push switch. Inbox categories default on; new push categories default off, including
for existing accounts. The master switch controls push only. System denial never
blocks inbox access or asks new questions during signup. Category opt-out suppresses
new events and hides existing events in the new inbox; no historical backfill is run.

## Delivery and privacy

The existing notification scheduler, installations, one-use authorization, Expo
transport, durable results and receipt polling are reused. Old daily and streak
admission behavior remains. The updated worker claims up to four due learning
accounts (up to eight attempts) and four social recipients per invocation, with
four concurrent sends. Store calls time out after eight seconds and provider calls
after ten seconds. The normal bounded worst-case calls fit under the 150-second
Edge limit; capacity must be checked against actual backlog before scaling.

Social alerts are generic: “New activity in Langtify” / “Open Langtify to see your
updates.” Payloads contain only a recognized category, recipient UUID and inbox
UUID. No username, photo, comment, path, signed URL or caller navigation is sent.
The existing Android notification channel is reused. Revision-bound installation
capabilities restrict social pushes to new clients. Older registration calls cannot
retain this capability after revision changes; their daily/streak pushes continue.

At most one social attempt per recipient/category/saved local date, with a
15-minute gap between social attempts and a 24-hour event eligibility window.
Read events are not pushed. Extra activity remains in the inbox; it is not a
notification backlog to replay. No immediate historical push is synthesized.
One recipient's privacy rejection consumes the admitted attempt without sending.

Authorization rechecks live session/installation revision, preferences, timezone,
recipient/actor status, mutual blocks, current post eligibility and parent-comment
visibility. Ordered social/user and post locks serialize admission with relevant
mutations. Opening a notification reauthorizes the target; inaccessible targets
return to the inbox. Responses from obsolete account sessions cannot navigate.
Authorization cannot retract an OS/provider message already admitted before a
later privacy change. Generic lock-screen copy limits that unavoidable exposure.

Consumed attempt IDs survive erasure of the source notification/actor so deletion
cannot free the daily send slot. Recipient account deletion still erases its
attempts and bindings. Failed/uncertain sends are never automatically resent,
matching the existing at-most-one-provider-attempt contract. Receipt reads retry;
provider acceptance is not a claim of device delivery. Daily work can still run if
a social claim fails. A scheduler crash after admission may miss an alert.

## Migration and deployment order (not executed on hosted projects)

1. Existing approved core migrations including Learning Journey.
2. `20261213000000_photo_composition.sql` — unchanged QA #36.
3. `20261213010000_device_timezone.sql` — unchanged QA #35.
4. `20261213020000_social_notifications.sql` — friendships, one-level replies,
   event sources, category settings and versioned inbox/comment RPCs.
5. `20261213030000_social_push.sql` — extend the existing private delivery ledger
   and add service-only bounded social claim/authorization.
6. Deploy the updated `notification-scheduler` only after the migrations, then
   distribute a new app build. Neither step is performed in this local task.

Versioned `_v2` inbox/read/resolve APIs ensure old clients never receive an unknown
notification kind. Old comment pages return root comments; old creation still
works. Old preference saves preserve new settings. The old scheduler continues
claiming daily/streak work only until the updated scheduler is deployed. No new
raw table grants, Storage policies, learning/XP rules or photo authority are added.

Before any approved hosted rollout: verify project identity, current migration
history, recoverable backup, replay evidence and lock timeout plan. Table alterations
need brief catalog locks; assess active transactions and table sizes. Roll back
application/worker deployment if needed and keep additive data; do not drop history.
Pause scheduled social dispatch or turn off the new push categories through a
separately authorized operation if recovery is needed. Do not replay unknown sends.

## Hosting and monitoring prerequisites

Reuse the existing APNs/FCM credentials and Expo project token registration. No new
Apple entitlement or signing key is required for additional notification categories.
Server-only `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `EXPO_ACCESS_TOKEN` and
`NOTIFICATION_JOB_SECRET` remain required by the scheduler. Never put these in Expo
public environment variables or mobile code. Enable Expo push access-token security
as required by the existing runbook; inspect deployed configuration before claiming
readiness.

A trusted external scheduler should call the fixed `notification-scheduler` endpoint
approximately every minute with the dedicated job header. Keep it separate from the
Storage cleanup worker and its credentials. Do not enable the previously deferred
pg_net credential-queue approach. This task does not configure a hosted scheduler.
Monitor counts-only job failures, preparation/record/receipt failures, persistent
uncertain/rejected attempts, overdue receipts and due-user/event backlog. Alert on
missed scheduler runs. Review capacity before increasing the bounded batch sizes.

## Verification

Local verification completed December 14, 2026:

- `npm run check`: TypeScript, ESLint and Prettier pass; **1,121 application tests /
  99 suites** pass.
- SQL/RLS mirror (`supabase test db` with the documented Docker file-sharing
  fallback): **2,033 assertions / 36 files**, including 71 new social-notification
  assertions. Both QA #35/#36 migrations retain their original hashes.
- `npm run db:test:bootstrap`: ordered install and nonempty replay pass, preserving
  existing submissions, learning settings, practice dates, XP, comments, notification
  preferences, inbox records and delivery attempts. Local database lint is clean.
- All 18 existing sequential Auth/DB/Storage integration commands pass, including
  the expanded `db:test:inbox` concurrency/privacy/legacy-client checks and existing
  `db:test:notifications`, `db:test:notification-sender` and `db:test:cleanup`.
- `functions:check`, `functions:lint` and `functions:test`: pass; **36 tests**,
  including generic social payloads and partial-claim failure handling.
- Production-configured unsigned iOS/Android/web exports pass. Credential scan:
  **737 files and both decoded Hermes bundles** pass.
- `expo install --check` passes; Expo Doctor **20/20**. The unchanged unsigned audit
  gate passes with **0 critical, 0 high, 22 moderate tooling findings** reported.
  All **27** CI setup/audit-policy tests pass; no exceptions or thresholds changed.
- Protected local vocabulary review files are byte-for-byte unchanged;
  `git diff --check` passes. Nothing was staged, committed or pushed.

Tests use only local Docker Supabase, disposable accounts/photos, or mocked
transports; no real push is sent. The local CLI's broad migration command initially
stopped on pre-existing missing history entries for two older vocabulary migrations;
only the two new notification files were subsequently applied/tracked locally with
scoped transactions. No hosted migration history was inspected or modified. The
new registration capability was then installed locally before its API integration
checks; the final SQL, replay and integration runs pass.

Hosted delivery and physical-device acceptance are not established by these tests.
The SDK API reference used is [Expo SDK 58 Notifications](https://docs.expo.dev/versions/v58.0.0/sdk/notifications/).

Physical iPhone acceptance before release:

- Two accounts: send/cancel/accept/decline, duplicate taps, crossing requests,
  unfriend and block/unblock. Confirm private photos never become visible.
- Three accounts: root comment, one-level reply, owner-as-parent deduplication,
  retry after a lost response, deleted/moderated parent and mutual blocks.
- Foreground, background and cold-start taps for each category; a selected reply
  opens its authorized conversation. Try removed content and account switching.
- System permission denied: inbox and per-category switches still work. Explicit
  push opt-in: check real APNs receipt and device arrival separately.
- Mark unread/read, leave/reopen, multiple devices, opt-out after claim, session
  revocation/rebinding, and account deletion. Confirm no stale-account navigation.
- Saved timezone changes (automatic and manual), midnight and DST: one daily word
  notification and existing streak behavior; frozen historical activity days stay.
- Notification centre/lock screen must show generic social text, never a photo,
  caption, comment, vocabulary term or actor identity.
