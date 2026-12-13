# Learning journey

Build 2 preparation, 2026-12-12. Implemented and verified locally; the additive
migration is deployed to Dev (December 12) and Production (December 13). No new
native build has been started; building and distribution require separate approval.

Today and Profile show **Your learning journey**, **Keep showing up.**, and three
cards. Cards sit horizontally, stacking on narrow screens or large text settings.
Daily completion (n/3) remains separate. XP and account levels are removed from
these screens, public profiles, Past Words incentives, photo acknowledgements and
deletion copy. CEFR language levels remain. Existing photo guidance simplification
and the app.json encryption declaration are preserved; app.json is formatted.

## Calculation and authority

- **Active days:** count of permanent, unique `(user_id, local_date)` practice-day
  records. A trusted finalized daily or historical/Past Words photo creates the
  record in the same transaction as completion. Multiple photos count once.
- **Day streak:** consecutive recorded dates ending today or yesterday in the
  account's saved IANA timezone. It stays visible all day without a new photo,
  becomes zero after a completely missed day, and restarts at one. Dates later
  than the current local date (after timezone travel) do not inflate the streak.
- **Words practiced:** count of the existing permanent `private.completed_concepts`
  records. Different languages, repeat captures and deletion/reupload cannot count
  a semantic concept twice.

Private or public photos count equally. Pending uploads, button taps, failed byte
verification and rolled-back transactions cannot create credit. Historical photos
count on their completion date, not their old assignment date. Photo deletion and
moderation do not erase earned activity/concept credit. Account deletion cascades
these personal records. No device-local storage or new concept ledger is used.

Existing daily facts retain their original recorded dates, including their legacy
snapshot approximation where already recorded. For older historical captures that
have no timezone snapshot, the owner explicitly approved conversion using the
currently saved timezone on 2026-12-12. This is a documented approximation, not a
claim about the historical timezone. The one-time backfill freezes those dates;
migration replay and later timezone changes cannot reinterpret them. A positive
word XP source with no surviving daily/historical source fact stops first install
with `practice_day_history_requires_review` rather than silently inventing a date.

Future completions use the saved account timezone at finalization, even when an
upload started earlier or on another device. Existing backend owner locks serialize
finalization and profile changes. Unique day/concept keys make concurrent retries
idempotent. Travel can change what “today” means; old dates never move or disappear.

The existing `get_my_progress(uuid)` RPC adds `active_days`, `day_streak`, and
`words_practiced`. Its ownership checks, grants, legacy response fields and locking
remain intact. Private activity data has RLS and no anon/authenticated/service-role
read or write grants. Client parsing rejects missing or invalid metrics instead of
inventing zeros. Existing account/session-scoped caching and invalidation remain.

The existing STREAK_AT_RISK claim and final authorization predicates now read
practice days, so a historical photo or later photo deletion cannot produce a
contradictory reminder. No new notification type, remote-send attempt, schedule,
preference, credential, token binding or provider retry behavior is introduced.
All legacy XP, milestones, completion bonuses, XP reversal and level calculations
remain unchanged. The unused legacy XP receipt component/API remains for backwards
compatibility; no current application route renders it.

## Deployment and recovery

New additive migration: `20261212000000_learning_journey.sql`. Prerequisites are
the existing daily progress, Past Words, permanent completed-concept and notification
migrations. No vocabulary/catalog change is needed. Dev and Production verification are
complete (below). Any future rollout must recheck project identity, migration
history, source availability and RPC definitions before scoped, migration-tracked
execution.
The migration locks profiles before submissions and performs its backfill atomically.
Run during a quiet window and inspect history/backfill errors before retrying.

Deploy the migration before distributing this app version. Older app builds still
receive their original fields. New builds against an older backend show a progress
load error. No Edge Function deployment is required. Do not use an unscoped database push:
Production may deliberately omit unrelated Dev-only migrations.

For rollback, use the prior mobile build; retain the additive day records and
legacy XP structures. Do not delete practice-day or completed-concept history.
A new TestFlight binary is needed to distribute the changed interface through the
current build workflow; none was started here.

Physical iPhone acceptance: verify narrow layouts and Dynamic Type, screen-reader
labels, one-shot Photo added feedback, account switching, completing a Past Word,
photo deletion retaining metrics, and next-day streak behavior. Automated export
and metadata fixtures do not replace real-device validation.

## Local verification

- `npm run check`: TypeScript, lint, formatting and 1,075 tests / 94 suites pass.
  The review-tool HTTP fixture required localhost access outside the restricted
  sandbox; the complete rerun passed without changing tests or real review data.
- SQL/RLS mirror (`supabase test db`): 1,910 assertions / 33 files pass.
- `npm run db:test:bootstrap`: nonempty migration/backfill/replay, missing-history
  abort, frozen legacy timezone dates and unchanged XP checks pass.
- All 18 sequential CI Auth/database/Storage integration commands pass, including
  real photo concurrency/retry/deletion, social/privacy, historical captures,
  avatars, notification admission and both cleanup adapters. Notification provider
  calls are fixture-controlled; no real push delivery is claimed.
- Local and disposable database lint: no warnings/errors.
- iOS/Android/web exports and credential scan pass, including both Hermes bundles.
- CI setup/audit-policy regressions: 27 pass. The unsigned audit gate passes with
  no exceptions: zero high/critical, 22 moderate findings still reported.
- The reviewed lockfile, package.json and app.json fingerprints were refreshed.
  Audit thresholds, unsigned-only scope and the empty exceptions list are unchanged.
- Expo Doctor: **20/20**; live SDK compatibility check passes. Expo's supported
  installer updated only the five requested direct dependencies and their required
  transitive dependencies; no overrides, forced fixes or SDK-major upgrade.

| Package          | Before  | After   |
| ---------------- | ------- | ------- |
| expo             | 58.1.2  | 58.1.3  |
| expo-camera      | 58.0.14 | 58.0.15 |
| expo-dev-client  | 58.0.22 | 58.0.23 |
| expo-file-system | 58.0.17 | 58.0.18 |
| expo-router      | 58.0.35 | 58.1.0  |

Router 58.1 exposed a protected-route admission regression in the real navigation
integration tests: Profile rendered its Auth fallback username but the delayed
Router focus wrapper missed the first focus event and never loaded its summary.
The shared server-query hook now imports the same focus-effect API through Expo's
[supported navigation entry point](https://docs.expo.dev/router/migrate/sdk-55-to-56/),
`expo-router/react-navigation`, which subscribes immediately. No Router internals
or dependencies are patched. Existing blur, background, cancellation and stale-session
checks remain; isolated tests use their existing focus fixtures at the new entry
point. Navigation tests additionally wait for the fetched summary, not its fallback.
Cold session restoration and returning to Profile still need physical-device review.

The 22 moderate audit findings originate in glob/minimatch and their build/test
consumers; all remain reported. There are zero high/critical findings, no exceptions,
and no query-string/decode-uri-component in the lockfile or exported native bundles.
Unsigned audit success is not Apple signing-toolchain or release-security clearance.

## Dev deployment verification — 2026-12-12

- Target explicitly verified: `ssuyyrfncvyqsgkirvpq`, Langtify Dev,
  `ACTIVE_HEALTHY`. All 35 prior migration versions and the three replaced RPC
  definitions matched the reviewed repository sources.
- No missing historical completion sources or legacy timezone records were found.
  A rollback-only rehearsal applied the migration twice and validated backfill
  idempotency against existing Dev data before deployment.
- Applied **only** `20261212000000_learning_journey`, with source SQL stored in
  migration history in the same transaction. History now contains 36 migrations.
- Backfill: **6 unique activity days / 2 users**. Progress responses for all
  **4 onboarded accounts** matched independently calculated day/streak/concept
  counts, and all legacy response fields were unchanged.
- Existing table row counts and server-side hashes, old RLS/policies, function ACLs,
  and existing triggers were checked before commit and remained unchanged. The
  10 daily completion facts, 1 historical capture and 10 permanent concept facts
  were preserved. No photo, vocabulary or Auth record was deleted or updated.
- Fresh post-commit verification confirmed migration source hash, RLS, all three
  new triggers and denied direct table/helper access for anon/authenticated/service_role.
  The owner-only progress RPC and service-only notification RPC permissions remain.
- Reviewed migration SHA-256:
  `8ba2ff2a4942f1249de03924cac4cee31eb30a5f1e44ab5a6f90cb7cfa5cd07b`.

This validates existing hosted history and database authority. New real-device photo
uploads and actual notification delivery were not exercised against hosted Dev;
local Auth/Storage integrations cover those paths with disposable fixtures.
Vocabulary review state, local credentials and configurations were fingerprinted
before/after and preserved. No Production writes, Render changes, signing operations,
EAS build or TestFlight submission were performed.

## Production deployment verification — 2026-12-13

Applied **only** `20261212000000_learning_journey.sql` to
`lfdgjewypbhukjrtwsef` at **07:17:53 UTC / 02:17:53 EST**. Production remains
`ACTIVE_HEALTHY`. Migration history now contains **34** entries, with the reviewed
migration body registered in the same transaction as its schema/backfill changes.
The source SHA-256 matches the Dev deployment recorded above.

The [December 13 encrypted backup](PRODUCTION_BACKUP_2026_12_13.md), separate key,
recovery documentation and prior isolated restore verification were revalidated.
All five encrypted artifacts authenticated/decrypted, and recovery-tool hashes and
owner-only permissions matched. Read-only preflight found the expected 33 prior
migrations, no schema/permission/data drift across 80 tables, no missing historical
sources/timezones, and no conflicting locks or long-running transactions.

The preceding attempt stopped before executing migration SQL because its local
verifier tried to parse PostgreSQL boolean text (`t`/`f`) as JSON. It rolled back
without changing Production. The retry tested the corrected explicit `to_jsonb`
serialization against real true/false values, the absent-table/permission guards,
and the migration-hash string before applying any migration.

Deployment used a five-second lock timeout, bounded statements and the migration's
ordered profile/submission locks. The transaction completed in approximately
16 seconds, after all preservation checks passed:

- Backfill: **1 unique activity day / 1 user**, exactly matching existing trusted
  source dates. No legacy historical captures required timezone approximation.
- Dashboard RPC exercised under the authenticated database role with the existing
  owner's transaction-local Auth claims: **Active days 1, Day streak 1, Words
  practiced 1**. All legacy fields were unchanged, including **10 total XP**.
  No login/session or user record was created for this verification.
- Existing table counts and row-content hashes matched before commit. The only
  existing-table write was the explicitly verified migration-history insertion.
  A fresh read-only post-commit comparison confirmed all 80 original tables,
  including that expected history entry, matched their verified transaction state.
- The Auth account, profile, 60 concepts, 120 terms, 120 guidance rows, submission,
  permanent completed-concept fact, XP ledger and existing private records remain.
- Existing RLS, policies, grants, constraints/indexes, function security and triggers
  were preserved outside the reviewed additions and three replaced RPC bodies.
  The new table has RLS, two columns, its primary key/check/FK and three enabled
  lifecycle triggers. Direct table/column and helper execution privileges remain
  denied to anon, authenticated and service_role. The owner-only progress and
  service-only notification RPC permissions are unchanged.
- Both private Storage bucket definitions and all object metadata are unchanged.
  A post-deployment authenticated **GET only** verified the existing object's
  **465,336 bytes and SHA-256** against the encrypted backup. No Storage object was
  uploaded, deleted or modified.
- Notification function bodies and permissions match the reviewed migration.
  No notification claim/send was invoked; actual provider delivery is not claimed.

Neither `20261003000000_storage_cleanup_coordination` nor
`20261012000000_account_deletion` was deployed. No vocabulary import/activation,
Dev write, hosted service reconfiguration, Edge Function deployment, EAS build,
commit or push occurred. Temporary database credentials were removed afterward.

The **Learning Journey backend prerequisite for TestFlight Build 2 is satisfied**.
Creating/distributing the new binary and the physical iPhone acceptance checks
above remain separate steps; this database verification is not Apple signing or
App Store security clearance.

## TestFlight Build 2 preparation — 2026-12-13

Release configuration now explicitly sets iOS build number **2**, retaining app
version **0.1.0**, bundle ID `com.langtify.app`, the existing EAS project and CLI
28.2.0. EAS uses the existing local version source without automatic increment.
Only the reviewed `app.json` audit fingerprint changed; no exceptions or security
thresholds were added or relaxed.

The standard Production EAS configuration resolves without manually exporting
variables: environment `production`, `EXPO_NO_DOTENV=1`, Production Supabase
`lfdgjewypbhukjrtwsef` and its public publishable key. Notifications remain enabled;
no entitlement, signing credential or hosted setting was changed. The current app
includes Learning Journey on Today/Profile and only the primary/alternative photo
ideas in the expandable guidance. The stored accessibility/safety guidance and
backend protections are unchanged.

Final local checks passed: TypeScript, lint, formatting, 1,075 tests / 94 suites,
27 CI/audit-policy regressions, Expo Doctor 20/20, SDK compatibility, Production
iOS/Android/web exports with source maps and the source/Hermes credential scan.
The unsigned audit gate passes with no exceptions: zero high/critical findings and
22 moderate glob/minimatch/build/test-tooling findings remain reported. This is
not a claim that all dependency findings or Apple signing risks have disappeared.

A local `eas build:inspect --stage archive` inspection confirmed the exact app and
release configuration are included. `.gitignore` excludes `.env.local`, personal
vocabulary review progress, generated native folders and export artifacts. Only
the safe `.env.example` is included. Review-progress file hashes were preserved.
Archive inspection did not submit an EAS build or change credentials.

A fresh **read-only** Production query confirmed the registered Learning Journey
migration source, expected metric fields, RLS, RPC grants and private buckets. No
Production writes occurred during Build 2 preparation. The deployment and backup
reports are release records; encrypted artifacts and keys remain outside Git.
