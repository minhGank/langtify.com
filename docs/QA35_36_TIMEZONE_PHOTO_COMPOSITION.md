# QA35/36 — Automatic timezone and photo composition

Local implementation only. No hosted deployment, commit, push or EAS build is part
of this task. Existing photo guidance simplification and Learning Journey remain.

## Timezone behavior

Signup has four choices: reference language, learning language, CEFR and username.
At the single final save, detect the device IANA timezone using Expo SDK 58
`expo-localization.getCalendars()`, with a fresh `Intl` read as the fallback.
If neither provides a valid zone, use UTC. No GPS or location permission is used.
The module is autolinked; its optional locale/RTL configuration plugin is not needed
for calendar reads, so existing native locale/RTL settings stay unchanged.

The owner explicitly chose **automatic device following unless manually overridden**.
New signup saves `timezone_automatic=true` atomically with the existing onboarding
transaction. On app start/foreground, sync a detected change using a pinned session,
cancellation and server compare-and-set. Detection failure never replaces an existing
saved timezone with UTC. Offline errors retry on a later foreground. With two devices
in different zones, a subsequently refreshed active device can become authoritative;
choose manual mode to keep one fixed timezone across devices.

Settings → Learning preferences exposes automatic mode and the existing manual
selector. Saving manual mode disables future automatic sync across devices. Existing
accounts default to manual: the database cannot distinguish an earlier explicit
selection from an earlier device suggestion. They can opt into automatic mode.
The older Settings RPC also selects manual mode, preserving older-client intent.

All writes use the existing profile → learning → notification lock order and timezone
validator. Existing notification rescheduling remains active. Existing challenges,
frozen practice dates, permanent completed concepts and XP are not rewritten. Travel
can change which calendar day is current, exactly as an explicit timezone change did.
A signup retry cannot overwrite an already completed account's later preferences.

## Photo composition and privacy

The existing camera/library preview is the composition screen, before **Add photo**.
Optional title (80 Unicode characters) and description (1,000) are plain text.
The description has a larger input and an English/French prompt quoting the assigned
term, without inventing a grammatically unreliable example for arbitrary words.
The assignment's saved target language determines the prompt, including Past Words.
Photo-only submissions remain valid. Text shares the photo's visibility and existing
post reporting/moderation controls; no markup is rendered.

`set_submission_copy` derives the owner from Auth, takes existing owner/assignment
locks, and accepts text only while the upload is pending and unexpired. It normalizes
whitespace/line endings, rejects controls and bounds length. A revision check rejects
stale edits; the same text is retry-safe after a lost acknowledgement. The client
saves text before uploading bytes. A failed text save blocks upload/finalization;
failed uploads retain server-saved text. Unsaved text before Add photo stays in the
current screen's memory; photo-file drafts retain their existing recovery behavior.
A conflict preserves local text until the user chooses **Review saved text**.

Finalization, trusted JPEG verification, Storage deletion guards, signing, privacy,
cleanup, XP and practice-day authority are unchanged. Completed text is immutable in
this scope. A retake preserves composition; discarding/deleting clears it.

`get_submission_copy` reads up to 24 IDs per batch. Owners can read completed private
photos; other viewers require the existing saved-target Discover eligibility,
verified object, visibility, moderation and mutual-block checks. Anonymous/service
calls have no EXECUTE grant. No raw cross-user SELECT or UPDATE grant is added.
Feed, public profiles, canonical posts and owner photo history display the text.
Additional reads are bounded per page/signing batch, never per card. The existing
moderator-only report detail also includes the reported photo text, so text complaints
can be reviewed even after a photo is hidden; report-based authorization is unchanged.

## Migration and release order

Pending local migrations, after `20261212000000_learning_journey.sql`:

1. `20261213000000_photo_composition.sql`: three additive submission columns,
   constraints, pending-copy guard and two authenticated RPCs.
2. `20261213010000_device_timezone.sql`: one additive preference column, atomic
   automatic signup/settings/sync RPCs and backwards-compatible manual Settings API.

Both preserve existing rows and are replay-safe. The photo migration replaces the
existing submission guard while retaining every lifecycle/identity/Storage check.
Neither changes existing RLS policies, vocabulary, buckets or physical files.
Both take table DDL locks, and constraint validation scans existing submissions.
Preflight row counts/locks and use bounded lock/statement timeouts. Approve and
validate Dev first, then independently approve Production with the normal
backup/preflight checks. No Edge Function
redeployment is required: existing finalization returns the submission composite.

Deploy both migrations before releasing this client: its new signup, Settings and
photo-text RPCs must exist. Older clients remain compatible. Do not roll back by
dropping columns containing user text; an app rollback can leave additive schema in
place. A new native TestFlight build is required for `expo-localization` and the UI.

## Manual device acceptance

- Fresh iPhone/Android signup in a non-UTC zone; no timezone step or location prompt.
- Change device timezone, foreground the app and verify saved timezone updates in
  automatic mode. Toggle manual, repeat and verify the explicit choice remains.
- Offline foreground, reconnect and foreground again; no fallback overwrites settings.
- Verify today's challenge identity, yesterday's streak and frozen old dates after
  travel; check notification scheduling using disposable Dev users, not real sends.
- Camera and library photos, daily and Past Words: blank fields, French accents,
  multiline text, keyboard/large text, private/public visibility and canonical post.
- Interrupt upload after text save, restart and finish. Try competing text edits on
  two devices; inspect conflict recovery. Confirm no duplicate photo credit.
- Verify text in Discover/profile/history, hidden after blocking/private visibility.

Automated verification results are recorded after the local run below.

### Local verification — 2026-12-13

- `npm run check`: TypeScript, lint, formatting and **1,102 tests / 97 suites** pass.
- SQL/RLS: **1,962 assertions / 35 files** pass using the documented temporary
  Docker test mirror. Both additive migrations were exercised locally only.
- `db:test:bootstrap` passes nonempty install/replay checks: existing photos,
  learning settings, practice dates and XP remain unchanged.
- All 18 sequential local Auth/DB/Storage integration commands from CI pass,
  including submissions, photo audit, Past Words, safety, notifications/sender,
  avatars and cleanup. Real authenticated tests verify automatic signup,
  competing timezone sync, manual overrides, competing text edits, lost-response
  replay, failed uploads, restart and trusted finalization. Local DB lint is clean.
- Edge Function typecheck/lint and **33 tests** pass; no runtime function code changed.
- Expo SDK compatibility passes; Expo Doctor **20/20**. Only `expo-localization`
  **58.0.5** and its `rtl-detect` dependency were added, using `expo install`.
- Production-configured unsigned iOS/Android/web exports pass. Credential scan:
  **723 files and both decoded Hermes bundles**, no privileged credentials or
  server implementation in the app exports.
- Audit gate and **27 CI setup/policy tests** pass. **0 high, 0 critical, 22 moderate**
  tooling findings remain visible. Only reviewed package/lock fingerprints changed;
  no exception, severity threshold or scope was broadened. This is not Apple signing
  or release-toolchain certification.
- `git diff --check` passes. Vocabulary data, local review decisions, environment
  files, release configuration and hosted systems were not changed. Review-server
  regression tests use isolated temporary progress stores.

The local Edge Function test server was stopped afterward; the existing local
Supabase stack remains available. Physical-device acceptance and approved Dev /
Production migration rollout are still required before releasing this client.
