# Phase 10 data model

## QA35/36 additive schema

`user_language_profiles.timezone_automatic` defaults false for existing explicit
preferences; automatic onboarding opts in atomically. New authenticated Settings/sync
RPCs retain existing timezone validation and notification triggers. Historical dates
are never recalculated. `submissions.photo_title`, `photo_description` and
`photo_copy_revision` add optional plain-text composition, bounded to 80/1,000
characters and writable only through an owner-derived pending-upload RPC. Completed
text reads reuse owner/Discover visibility, blocks and moderation. See
[QA35_36_TIMEZONE_PHOTO_COMPOSITION.md](QA35_36_TIMEZONE_PHOTO_COMPOSITION.md).

The authorized [QA3 search and native navigation pass](QA3_SEARCH_NAVIGATION.md)
adds catalog Search/Explore and controlled public examples, a native post route,
compact semantic rating and profile/comment presentation corrections. Existing
privacy, signing, learning and remote-push authority remain unchanged. Physical
acceptance is pending; Phase 11 has not started.

The remaining [QA2 connection lists and in-app Notification Center](QA2_CONNECTIONS_INBOX.md)
add controlled follow projections and private, server-generated inbox events. Remote
push remains limited to DAILY_WORDS and STREAK_AT_RISK. Physical acceptance is pending.

The subsequent [product/UX pass](PRODUCT_UX_PASS.md#database-and-privacy) adds
`profiles.public_id`, `user_follows`, `submission_comments`, comment cases/audits and
private avatar reservation/current/cleanup records. See it for exact RPC authority,
bounds, indexes and lifecycle. Existing learning, challenge, submission, rating,
XP and notification semantics remain unchanged.

Supabase/PostgreSQL is authoritative. Vocabulary and challenges join the existing identity schema.
Phase 4 adds submissions and private photo storage. Email stays in Auth.

## Tables

- `profiles`: auth user UUID primary/foreign key; nullable username before
  onboarding; created/updated timestamps; nullable server-owned completion time.
  Usernames are trimmed and lowercase, 3–30 ASCII letters/digits/underscores,
  starting with a letter or digit. A unique index on lowercase username enforces
  case-insensitive uniqueness. This is an explicit validation choice for Phase 2.
- `languages`: UUID key, stable unique language code, name, native name, active
  flag and creation time. Seed English (`en`) and French (`fr`).
- `user_language_profiles`: UUID key, unique user ID (one profile in V1), reference
  and target language FKs, CEFR A1–C2, IANA timezone, created/updated timestamps.
  Languages must differ and must be active when chosen. PostgreSQL validates
  timezone names against its timezone catalog; the stored value is authoritative.

## Ownership and atomic completion

All three tables use RLS. Authenticated users read/update their own profile and
read/insert/update their own learning record. Language reads require authentication.
No anonymous, cross-user, client catalog-write or client delete policy is granted.
Column grants protect IDs, timestamps and completion metadata from client writes.

A signup trigger creates the profile. A narrowly scoped `complete_onboarding` RPC
uses `auth.uid()` (never a caller-supplied user ID), validates inputs, locks the
user's profile, upserts the learning record, and marks completion in one transaction.
It also recovers a missing profile for accounts predating the trigger. A failure
rolls back every write; a retry is safe. Completion requires a username and learning
record. Errors after commit are resolved by reloading persisted state.

`20260912010000_phase2_audit_invariants.sql` adds a deferred constraint trigger on
learning-record deletion/update. It checks final transaction state under a profile
row lock, preventing a completed profile from losing its learning record. Atomic
replacement and cascading Auth-user deletion remain possible. Installation locks
both affected tables and refuses inconsistent existing data; it does not silently
clear completion timestamps or manufacture learning preferences. Apply migrations
transactionally in version order; the original schema migration remains unchanged.

The language seed inserts missing codes only. Replaying it cannot reactivate or
rename an administratively edited language. Active-language validation applies
when a learning record is written; deactivating a catalog entry does not erase
existing users' stored selections or revoke their completion.

## Shared vocabulary

Concept-level localized photo guidance is optional and independently permissioned; see
[Vocabulary photo guidance](VOCABULARY_PHOTO_GUIDANCE.md) for its schema, editorial
gates and retrieval contract. It does not change selection or assignment snapshots.

- `vocabulary_concepts`: semantic key (unique), category, active/photographable flags,
  timestamps. `BANK_FINANCIAL` and `BANK_RIVER` are separate meanings.
- `vocabulary_terms`: concept/language foreign keys, term, independent CEFR A1–C2,
  part of speech, active flag and timestamps. Unique `(concept_id, language_id)`
  permits one primary term per meaning/language. Identical spelling across distinct
  concepts is allowed. Reference equivalents are resolved through the concept.

## Daily challenge snapshots and history

- `daily_challenges`: owner and learning-profile foreign keys; unique
  `(user_language_profile_id, local_challenge_date)`; saved language pair, configured
  CEFR, IANA timezone and server creation time. Configuration/date are immutable.
  Immutable `selection_policy_version` defaults/backfills to 1; new public generation
  explicitly uses 2 for joint bounded fallback. Existing days retain v1 exact slots.
- `daily_challenge_words`: challenge FK, review/target/stretch slot, saved CEFR,
  target/reference term FKs, concept FK, language/text snapshots, assignment/replacement times.
  Unique `(daily_challenge_id, concept_id)` covers active and replaced history.
  A partial unique index allows at most one active assignment per slot. Deferred
  constraints require three active assignments when the transaction commits. V2 also
  checks the bounded level window and at most one word above the learner; saved
  CEFR is always the actual term level, including C2 B2 consolidation.

Assignment insertion validates catalog eligibility against the challenge snapshot
and copies text/meaning from backend records. An update can only retire an active
assignment once. Replacements retire then insert atomically, so a pool failure
leaves the old assignment active. Historical active IDs remain owned by their
original user; the RPC does not introduce an unrequested age/replacement limit.
Today displays only the challenge returned for the current server-derived date.

Ordinary users can read the shared catalog and only their own challenges/history.
They cannot directly mutate any Phase 3 table. The two authenticated RPCs are the
only client write entry points. Private helpers are not directly callable. Catalog
FKs restrict deleting referenced terms/concepts; deactivation or text edits do not
rewrite saved cards. Deleting an Auth account cascades through its challenges.

The additive `20260912020000_phase3_challenges.sql` migration preserves both Phase 2
migrations. Use the migration runner once per version, not repeated raw schema DDL.
The development seed inserts missing semantic keys and language terms without
rewriting catalog administration. It contains 36 concepts and 72 English/French
terms: six French examples per level, with an intentional cross-language CEFR
variation. Production level assignments and vocabulary licensing need separate review.

## Phase 3 audit invariants

### Permanent completed-concept eligibility

`20260928010000_completed_concept_exclusion.sql` adds private `completed_concepts`:
`user_id`, `concept_id` (composite primary key), `first_submission_id` and
`first_completed_at`. The source ID intentionally has no photo FK so provenance
survives trusted hard photo/challenge deletion. The concept FK protects semantic
identity; the profile FK cascades on account erasure. RLS is enabled with no client
policies/grants. A mutation guard prevents updates or deletion while its owner exists.

Only the existing verified pending-to-completed submission transition inserts a
fact, atomically with finalization/XP. Daily and Past Words captures qualify; a
retry/reupload conflicts harmlessly on the primary key. Photo deletion, revocation,
visibility and moderation cannot restore new-concept eligibility. Both selection
paths use the same private helper and indexed anti-join. Existing assignments and
the reversible XP entitlement are unchanged.

Backfill uses retained `submitted_at` (including deleted photos) and positive durable
word-XP events joined to their owned assignment. First installation refuses unresolved
positive word events whose submission AND assignment were already hard-deleted;
operators must review genuine legacy evidence instead of guessing semantic identity.
Replay preserves original provenance and all XP/photo/assignment records. The migration
locks profiles then submissions while installing/backfilling; schedule it for a quiet
Dev window and review backfill duration before a large production rollout.

### Original Phase 3 integrity audit

`20260912030000_phase3_audit_integrity.sql` adds target/reference language snapshots
on assignment rows and composite foreign keys linking each term ID to its original
concept/language and each assignment to its challenge language pair. Used terms
cannot be moved to another meaning or language. Text, CEFR and activation can still
be edited without rewriting historical cards; unused term identities can be corrected.
These relational checks remain safe under concurrent/repeatable-read catalog edits.

Assignment history cannot be deleted individually while the parent challenge exists.
Parent challenge/account deletion still cascades; no retention or replacement policy
was added. Invalid or missing internal CEFR/slot inputs now fail instead of defaulting
to C2. The new migration explicitly brackets its backfill and DDL in a transaction,
locks affected tables, and refuses existing semantic/language-link inconsistencies
without guessing repairs. Previously saved text, concepts, levels and dates are preserved.

The older Phase 2 audit migration received only an explicit BEGIN/COMMIT wrapper
after its initial LOCK statement was reproduced failing under the installed CLI.
Its original SQL body and migration version remain unchanged. The original Phase 2
identity and Phase 3 schema files remain unchanged by this audit. Respect transaction
boundaries supplied by each file when applying migrations manually.

## Submissions and private photo storage

The current-day library addition changes no schema, RPC, Storage policy or XP source.
Camera/library bytes use identical verified submissions and existing ledger keys.
Image provenance cannot be securely inferred from uploaded bytes and is not a
server authority claim. Existing owner progress/assignment reads constrain the
client's new library flow; historical pending-upload recovery remains unchanged.

`20260912040000_phase4_submissions.sql` is additive and explicitly transactional.
All previously applied migration files are unchanged by Phase 4. It configures a
private `challenge-submissions` bucket accepting `image/jpeg`, limited to 5 MiB.

`submissions` contains a UUID, owner, challenge/assignment IDs, concept/target/reference
term references and text snapshots, unique storage path, visibility (database default
`private`), lifecycle status, created/updated/expiry/submitted/deleted timestamps.
Composite foreign keys preserve assignment identity and challenge ownership. A
trigger derives identity/text/path from the assignment, protects immutable columns
and validates transitions. A partial unique index permits one non-deleted row per
assignment. Submission insertion/finalization requires an active assignment. An
assignment with any non-deleted submission cannot be replaced, including through
direct privileged assignment updates checked by the trigger.

| State       | Object                                             | Assignment behavior                                   |
| ----------- | -------------------------------------------------- | ----------------------------------------------------- |
| `pending`   | May not yet exist                                  | Not completed; finish or discard before replacement.  |
| `completed` | Decoded and attested for its exact Storage version | Completed; no duplicate submission or replacement.    |
| `deleting`  | Removal pending or in progress                     | Reserved until Storage removal and retirement finish. |
| `deleted`   | Absent at retirement                               | Incomplete; new photo/replacement allowed.            |

Owners can select their rows through RLS but cannot directly insert/update/delete.
Public RPCs are `get_assignment_photo`, `reserve_submission`, `finalize_submission`,
`set_submission_visibility`, `begin_submission_deletion`, and
`finish_submission_deletion`. They derive ownership from `auth.uid()` and lock in
profile/assignment/submission order. Visibility is validated, and finalization is
idempotent. The audit additionally requires trusted byte verification before completion. Completion is represented by persisted submission state, not a client
flag. Today payloads include only minimal submission ID/status information.

Storage policies permit inserting only the exact unexpired owner reservation path,
selecting only the owner's live rows, and deleting only after deletion intent.
Custom object metadata is rejected; there is no UPDATE/upsert/move policy. `public` visibility grants no additional direct table/Storage access; Phase 7 controlled reads are described below. The boolean upload-policy helper locks its reservation while Storage
inserts. Private definer helpers have empty search paths and revoked client access.

`private.photo_cleanup_queue` retains object paths across submission/account/challenge
cascades. Only service-role callers execute `claim_photo_cleanup` and
`finish_photo_cleanup`. The worker expires 24-hour pending leases, retries deleting
rows, removes objects through Storage API, and retires rows only after metadata is
absent. A sweep finds orphan or late objects lacking a live submission. Queue attempt times
rotate failing jobs fairly; already-queued rows do not starve discovery of new work. Soft-deleted
rows preserve idempotency/history; no retention duration beyond this lifecycle was
invented. Operational cleanup scheduling is required; see README.

## Phase 4 audit enforcement

`20260912050000_phase4_audit_storage.sql` adds `private.photo_verifications`: one
receipt per submission, with immutable object ID/version, SHA-256, bounded dimensions,
and server verification time. Only the trusted Supabase function can invoke the
service-only target/attestation RPCs. The ordinary owner finalization RPC still checks
identity, active assignment, expiry and Storage presence; its transition now also
requires the matching receipt. Receipt creation and finalization can be retried
independently after uncertain responses. No fake verification backfill is performed.
The migration fails transactionally if unverified preexisting completed photos exist.

A narrowly scoped `storage.objects` trigger protects only `challenge-submissions`:
commit-time inserts require the same pending unexpired owner reservation, content
identity cannot be updated, and physical deletion requires a deleting/deleted/missing
submission. The deletion check also protects a valid image from a stale cleanup job.
Standard upload/read/delete operations retain owner RLS; reusable upload signing,
copy and client-selected signing lifetimes are denied. The Auth-verified function
alone issues preview URLs with a fixed 60-second TTL. The bucket remains private.

## Future concepts

Community interactions remain unimplemented. Phase 5 progress is described below.

## Phase 5 progress and XP

- `private.word_completions`: one fact per submitted photo, with owner, assignment,
  challenge, server completion timestamp, persisted IANA timezone snapshot, derived
  local date and nullable revocation time. A partial unique index permits at most
  one unrevoked completion per assignment; foreign keys preserve identity links.
  Source provenance distinguishes new server snapshots from legacy backfill.
- `private.progress_accounts`: per-owner revision mutex; actual row updates force
  stronger-isolation stale writers to abort. It does not store a trusted XP total.
- `private.qualified_days_seen`: durable owner/date identities, retained after photo
  deletion so replay cannot create additional milestone candidates.
- `private.streak_milestones`: owner, threshold, exact qualifying start/end dates,
  source submission and creation time. Unique owner/threshold/end-date and checked
  window width. All six thresholds and rewards are fixed in backend code.
- `private.xp_awards`: unique owner/source key, immutable kind/reward, current balance
  (zero or full reward), monotonically increasing revision and most recent cause.
  This is the reconciliation projection, not a client-editable XP integer.
- `public.xp_events`: immutable signed credits/reversals, owner, event kind, durable
  source key/revision, cause submission UUID and timestamp. Unique owner/source/
  revision; checked amounts and event kinds. Source keys are `word:<assignment>`,
  `challenge:<challenge>` and `milestone:<threshold>:<window-end>`. Ordinary accounts
  may SELECT their own events, never INSERT/UPDATE/DELETE. No anonymous access.

Every source adjustment writes an event and projection in one transaction. Total
XP is `sum(xp_events.amount)`; never sum only positive entries as lifetime XP.
Retired photo IDs remain explainable in history. Cause IDs intentionally are not
cascade foreign keys: parent challenge maintenance must not erase XP reasons.
Account erasure cascades personal XP history; an immutable-ledger trigger permits
that only once its owning profile has been removed. Challenge/assignment cascades
reconcile lost facts while the profile remains. Backend-only tables/helpers have
no anon/authenticated privileges.

`get_my_progress(challenge_id default null)` validates optional challenge ownership
and returns the caller's daily count, signed XP total, derived level/thresholds,
current/longest streak and valid word/full-challenge totals. It never creates a
challenge. `get_submission_xp(submission_id)` exposes the currently credited word,
challenge and milestone amounts last caused by that owned photo; it is feedback,
not an award endpoint. The ledger remains the full historical explanation.

Migration `20260913000000_phase5_progress.sql` locks submission writes, creates the
schema and chronologically replays existing verified completion/deletion events in
one transaction. Phase 4 did not record a finalization-time timezone: legacy facts
use the challenge's saved timezone and `legacy_challenge_snapshot` provenance.
This is an explicit approximation if the user changed timezone before finalizing.
New photos snapshot the learning timezone at finalization. The migration does not
rewrite photos or infer timestamps from clients. Supabase migration tracking makes
normal reruns a no-op; raw SQL is intentionally not blindly replayable over history.

## Phase 5 audit integrity

`20260913010000_phase5_audit_integrity.sql` preserves the original Phase 5 migration
and all existing events. Milestone source formatting explicitly uses a timestamp
without timezone and `YYYY-MM-DD`, avoiding session DateStyle/TimeZone aliases.
Level calculation verifies its numeric square-root estimate against exact integer
thresholds, including the upper bigint range.

Before replacing the functions, the migration checks canonical milestone sources
and agreement between source balances/revisions and signed event history. Ambiguous
legacy aliases or inconsistent projections abort the migration atomically for
reviewed reconciliation; the migration never guesses dates, rewrites events or
silently erases credit. Valid existing history and replay are tested unchanged.
See PHASE5_AUDIT.md for reproductions, coverage and deployment limits.

## Phase 5.5 identity behavior (no schema changes)

All ownership remains anchored to the Supabase `auth.users.id`, regardless of
password or Google identity. Supabase may automatically link a compatible OAuth
identity to the same user for a safely verified email. The app consumes the
resulting authenticated UUID and never queries/matches application accounts by
provider email. No manual linking, merge function, Google-specific profile or
second user table is introduced. Existing profile creation runs on `auth.users`
insertion; repeated login to the same UUID only reloads existing data. Provider
metadata does not populate required onboarding fields or grant completion.

XP, challenges, submissions, private Storage and RLS remain unchanged. PKCE pending
records are local technical state and confer no database authorization; server-
validated Supabase JWTs still authorize every account-bound request.

## Phase 6 vocabulary history projection

Migration `20260914000000_phase6_vocabulary_history.sql` adds only a partial index
on completed `submissions(user_id, concept_id, submitted_at DESC, id DESC)` and
`get_my_vocabulary(requested_concept, search_text, requested_level, before_time,
before_id, page_size)`. It is transactional and can replay without changing rows.
There are no new completion/history tables or lifecycle triggers. Generated public
TypeScript types include the RPC.

The RPC defaults to 12 items, validates 1–24, limits search to 100 characters,
validates CEFR and a paired finite timestamp/UUID cursor. It derives the owner from
`auth.uid()`, executes as invoker with an empty search path, and is granted only to
authenticated users. Source RLS still applies to submissions and assignments.
Text/meaning comes from submission snapshots; CEFR and language IDs come from
assignment snapshots, never mutable catalog text. Count and latest selection group
by concept UUID, including across language pairs. Detail also returns its latest
summary independently of the current capture page. Empty or foreign concept IDs
produce no personal history.

Search/filter apply to the latest capture in the grouped library. Literal `%` and
`_` cannot broaden substring search. Total concepts is unfiltered (for detail it
is 0 or 1). A bounded cursor page returns rows plus `has_more`; response size is
bounded, but computing exact counts/latest still scans the owner's eligible history.
Monitor query plans/latency at production scale before adding any projection.

Dictionary reads exclude `deleting` as well as `pending`/`deleted`; no photo is
shown while physical removal is underway. Existing completion and XP transitions
remain unchanged. A disappearing newest capture exposes the previous valid one;
no surviving capture means no learned-concept row. Private/public both stay owner-only in this dictionary RPC.

## Phase 7 public projection

Migration `20260915000000_phase7_discover.sql` adds no product tables or write
triggers. `private.discover_candidates` joins immutable submission/assignment
snapshots to a currently onboarded username, a nondeleted/unbanned Auth owner and
an existing Storage object matching its private verification receipt's ID/version,
bucket and path. Only completed, public, unreplaced captures qualify. No catalog
join rewrites historical words or CEFR. No grouping collapses repeated captures.

- Partial `submissions_discover_newest` index: `(submitted_at DESC, id DESC)` for
  completed/public rows, including assignment and owner join keys.
- `challenge_words_discover_language`: `(target_language_id, id)` for language joins.
- Private `discover_target(viewer)` verifies saved onboarded learning state and
  active Auth account; neither helper nor eligibility view is client-accessible.
- Authenticated `get_discover_feed(before_time, before_id, page_size)` derives the
  caller and target internally. Page size is 1–24 (default 12); cursor fields must
  be paired and time finite. `(submitted_at,id) < cursor` prevents tied duplicates.
- Envelope: caller's own `viewer_id`, saved `target_language_id`, `items`, `has_more`.
  Each item contains exactly `id`, `target_term`, `reference_term`, `cefr_level`,
  `username`, `submitted_at`. No submitter UUID, challenge ID, raw path, email,
  timezone, learning profile or XP history is returned.
- Service-only `get_discover_photo_targets(viewer, expected_target, submission_ids)`
  checks the verified viewer against saved target, accepts 1–24 distinct UUIDs and
  uses the same eligibility view. Only this privileged internal result includes
  paths. Edge Function projects public fields and 60-second signed capabilities.

Both RPCs are stable security definers with empty search paths and explicit grants.
Existing submission/profile/Storage/XP RLS and mutation permissions are unchanged.
Anonymous feed access is denied. Visibility and deletion changes are reflected at
read snapshots; no lock is held across external Storage signing. Existing signed
capabilities retain their original expiry. Migration replay does not backfill or
change photo, challenge, XP or streak history.

### Phase 7 audit pagination plan

`20260915010000_phase7_audit_pagination.sql` only replaces the feed RPC body with
an indexable `(submitted_at,id)` upper bound, using an internal infinity/max-UUID
sentinel for the initial page. External cursor validation and the exact public
projection are unchanged. The old migration remains intact. Replay tests preserve
feed results, submissions and the complete XP ledger over nonempty data.

## Phase 8 semantic ratings

`20260916000000_phase8_ratings.sql` adds `submission_ratings` with composite primary
key `(submission_id,rater_user_id)`, score SMALLINT CHECK 1–5, created/updated server
timestamps and FKs cascading on hard submission/Auth-rater deletion. A rater index
supports account cleanup. RLS is enabled with no ordinary table privileges or read
policies; clients receive only controlled public summaries and their own score.

`private.prepare_submission_rating` prevents key transfer and self-rating, locks the
submission row and verifies current shared Discover eligibility for the rater's
saved target. Same-score upserts preserve timestamps. Owner identity comes from the
existing immutable submission ownership relationship. Missing/invalid references,
invalid scores and duplicate rows are rejected by database constraints or triggers.

Authenticated `rate_submission(uuid,numeric)` accepts only submission and score.
It rejects null, fractional, nonfinite and out-of-range scores before casting to
SMALLINT, derives `auth.uid()`, and atomically upserts the current vote. Response:
`{viewer_id,target_language_id,item:{id,average_rating,rating_count,viewer_rating,can_rate}}`.
All helpers have fixed empty search paths and revoked ordinary execution privileges.
The public mutation grants only authenticated execution.

`private.discover_rating_stats` groups ratings for at most 24 submission IDs. The
feed invokes it after page selection, and service-only signing after eligibility
selection. Average is null at zero votes; count is zero; viewer score is null when
absent. `can_rate` conveys owner exclusion without returning an owner UUID. Raw
individual votes and rater identities never enter the public projection. There are
no mutable aggregate columns to forge or counters to repair after FK cascades.

Votes remain durable through private visibility and soft submission retirement,
with no public exposure during either state. Republish restores them. Permanent
submission/owner or rater deletion cascades applicable rows; summaries derive from
the surviving set. New submission IDs do not inherit votes. No XP/history backfill
occurs. Transactional migration replay preserves existing votes, summaries and XP.

Phase 8 audit: no schema changes were required. Expanded database tests cover
pending/unknown IDs, nonfinite input, invalid raters and mismatched object versions;
integration tests cover stale transaction rejection after visibility changes and
unchanged feed order. The existing primary key supports the bounded aggregate
under the tested generic plan without scanning unrelated ratings.

## Phase 9 safety model

- `private.safety_accounts(user_id, restricted, revision)`: one per Auth user,
  backfilled and initialized on signup. Revision updates serialize safety admission.
- `private.moderators(user_id, provisioned_at, provisioned_by)`: trusted operational
  membership only; ordinary metadata/role flags have no authority.
- `private.submission_moderation(submission_id, removed)`: public-removal flag,
  cascading only when the underlying submission is hard-deleted.
- `user_blocks(id, blocker_user_id, blocked_user_id, created_at)`: unique directed
  pair, self-block CHECK, Auth FKs/cascades and forward/reverse/paging indexes.
- `safety_reports`: UUID case, reporter, target kind/ID, subject user and context
  submission IDs, username/word snapshots, controlled reason, details CHECK ≤500,
  open/resolved/dismissed status, server timestamp. Partial unique index on reporter,
  kind and target for open cases; status/timestamp/UUID index for queue paging.
  Historical identity fields intentionally have no cascading Auth/submission FK.
- `moderation_audit`: immutable identity event, moderator UUID, request UUID, report
  FK, controlled action, target kind/ID, reason CHECK ≤500 and server time. Unique
  moderator/request pair; report and target indexes. UPDATE/DELETE trigger rejects
  changes, and ordinary table access is denied. Hard account deletion never erases
  audit history. No client aggregate or XP columns are introduced.

All new sources have RLS with no ordinary raw table access. Public Auth-derived
RPCs: `get_safety_access`, `block_submission_user`, `unblock_user`,
`get_blocked_users`, `report_public_content`. Moderator-gated RPCs:
`get_moderation_queue`, `get_moderation_report`, `get_moderation_history`,
`moderate_report`. Role checking is repeated server-side for every read/write;
mutation admission also holds the operational membership row against revocation.
Only `get_moderation_photo_target(viewer, report_id)` grants service execution;
its viewer must come from Edge Function Auth verification. Other users cannot call
private helpers or submit rater/reporter/owner identity overrides.

Blocks use opaque ID cursors; queues use ascending server timestamp/UUID; audits use
descending event IDs. Pages replace prior pages in the client, at most 20 rows.
The audit cursor is emitted as decimal text to avoid JSON precision loss; the client
rejects a cursor beyond its safe numeric RPC range instead of rounding it.

The migration is transactional and replay-safe, preserving nonempty case/block/audit
and XP history. The original finalize/visibility implementations remain private;
public wrappers enforce restriction admission before prior ownership/locking logic.
No destructive backfill or photo/XP reinterpretation occurs.

## Phase 10 notifications and durable attempt history

`20260918000000_phase10_notifications.sql` introduces preferences/installations and
historical blocked preparation. Additive `20260918010000_phase10_sender.sql` implements
the explicitly approved at-most-one-attempt contract. Replay does not erase or reset
blocked/attempted history, receipts, events or XP.

| Table                                 | Invariants and purpose                                                                                                                                                                                                                                |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `public.notification_preferences`     | Auth owner PK, booleans and minute-only 08:00/19:00 defaults; due index and next-check timestamp; own RPC read/save only                                                                                                                              |
| `private.push_installations`          | Installation UUID/secret hash, durable positive revision, unique validated Expo token, Auth-derived owner/session and platform; no raw client access                                                                                                  |
| `private.notification_deliveries`     | Unique owner/type/local date, immutable generated content, timezone/challenge snapshots, consumed-attempt and one-use authorization timestamps, attempted binding identity/revision/token hash, ticket UUID, safe result/error and receipt-check time |
| `private.notification_attempt_events` | Private timestamped state transitions, unique notification/state; RPCs append transitions and never rewrite them                                                                                                                                      |

States are historical `blocked`, `attempting`, `uncertain`, `send_rejected`,
`ticket_accepted`, `provider_accepted`, `provider_rejected`, `receipt_unavailable`.
Constraints require attempt identity/hash/timestamp for nonblocked states and ticket
identity for receipt states. Unique ticket IDs and due indexes bound receipt/recovery
reads. No state called delivered exists. Raw tables have RLS and no ordinary/service
mutation grants; narrow security-definer RPCs use an empty search path. Account deletion
cascades owned notification records/events and clears bindings while retaining
installation capability tombstones. No user can mutate or read another user's history.

Own preference RPCs derive the actor and saved timezone, with strict booleans/HH:MM.
`sync_push_installation` requires Auth plus a live session to register; capability-only
anonymous access can revoke. Same-revision replay requires identical content; old
revisions fail. Timezone/preference/registration changes request reevaluation without
resetting a consumed attempt. Definite invalid-token results clear only an exact
matching binding, preserving newer registrations and account changes.

Service-only `claim_notification_attempts(1..50)` takes the job lock, then Auth user,
profile, learning and preference locks. It selects one most-recent eligible installation,
uses DB-local date, calls existing challenge generation and consumes a row before
returning its private payload. Per-user failures roll back challenge/attempt together
and defer the next check 15 minutes. Historical blocked rows are terminal; no backlog.

`authorize_notification_attempt` takes Auth user → profile → learning → installation
→ preference → notification locks and consumes a one-use authorization after current
eligibility checks. This preserves registration/deletion/lifecycle ordering and rejects
work invalidated while waiting. No database lock spans provider I/O; a change after
admission cannot retract a request already in flight.

`record_notification_result` and `record_notification_receipt` are idempotent metadata
writes, not send authority. They lock Auth user → installation → notification and
ignore stale terminal-state downgrades. Only whitelisted error codes are retained.
`claim_notification_receipts(1..100)` leases bounded receipt reads for 15 minutes;
missing/unavailable receipts can be looked up again, but no send is retried. At 24
hours they become receipt_unavailable. Attempts left by crashed workers become
uncertain after 10 minutes. Lost acknowledgements never reopen the source key.

`20260918020000_phase10_audit.sql` aligns claim and send authorization with the
resolved local schedule timestamp, correcting early sends during DST gaps/folds.
It replaces functions only, preserves service-only grants and rewrites no attempt,
binding, event or XP data. Its nonempty replay and rolled-back clock fixtures are
covered by the [Phase 10 audit](PHASE10_AUDIT.md).

`20260918030000_phase10_lock_order.sql` replaces only the claim function: take the
whole bounded candidate batch's Auth, profile and learning locks in ordered stages
before processing preferences. This closes the reproduced cross-candidate cycle
with token rebinding and send authorization. No table/backfill or source reset.

## QA2 public-profile submissions projection

`20260922000000_public_profile_submissions.sql` adds
`get_public_profile_submissions(profile_id, before_time, before_id, page_size)`
and a partial `(user_id, submitted_at DESC, id DESC)` completed/public index.
The Auth-derived saved-target Discover projection is narrowed by opaque public
profile ID. It retains verified-object, block, restriction and moderation checks,
bounded timestamp/UUID keysets and grouped rating summaries. It exposes no raw
owner identity or new Storage access. Existing batch `feed-previews` signing
rechecks eligibility. No table/backfill, reward or submission lifecycle changes.

## Historical Past Words captures

`20260923000000_past_words.sql` adds constrained immutable
`submissions.capture_kind`, private `historical_captures` source/revocation facts
and derived `past_word_entries` with owner/captured/date/assignment paging index.
New RPCs: `get_my_past_words`, `reserve_historical_submission`. Existing daily
reservation and assignment context now enforce/return server-local admission.
Progress reconciles the same `word:<assignment>` entitlement across daily and
historical facts; only daily facts enter streaks, bonuses and completion metrics.
Existing rows remain daily. See [PAST_WORDS.md](PAST_WORDS.md) for constraints,
concurrency, replay, deletion and rollout details.

## QA #20 Discover author avatars

`20260926000000_discover_author_avatars.sql` adds only nullable `avatar_id` to
`get_discover_feed`, `get_discover_submission` and the service-only
`get_discover_photo_targets` projection. No tables, indexes, Storage policies or
public profile grants change. The internal owner UUID is removed before JSON
serialization. `private.current_avatar_id` verifies the current lifecycle and
Storage object identity/version using the existing partial unique index; it runs
only for the bounded eligible page/batch. Feed order and timestamp/UUID cursors
remain unchanged. The signing-target return type is replaced transactionally and
its service-only grant is restored. Replay preserves photos, avatars and XP.

An avatar ID is a reference, not a read capability. `avatar-authority` still verifies
the caller and current social/block/moderation eligibility, signs at most 24 IDs
per request for 60 seconds and accepts no caller path or TTL. Removed or replaced
IDs cannot receive new signatures. Private profile fields remain owner-only.

## QA #19 owner visibility filter

`20260926010000_owner_history_visibility.sql` replaces the six-argument
`get_my_vocabulary` signature with a single seven-argument signature whose final
`requested_visibility text` defaults to null. Existing callers omit it and retain
All behavior. Only null, `public` and `private` are accepted. The old overload is
dropped transactionally so PostgREST resolution stays unambiguous; authenticated
execution is restored and anonymous execution remains denied. Security-invoker,
empty search path and owner-derived identity remain unchanged.

Visibility filters completed owned captures before ranking, concept counts, latest
capture selection, search/CEFR and cursor paging. This retains older matching photos
when the newest photo has the other visibility. `total_concepts` is scoped to
visibility, still independent of search/CEFR. Grouped counts and detail summaries
use the same filtered set. Deleting/deleted/pending captures remain excluded.

No new table, index, raw grant, RLS/Storage policy or signing endpoint. The existing
`submissions_vocabulary_history` index bounds reads to the owner. Exact counts and
latest-per-concept selection still process that owner's eligible history as before;
responses remain bounded to 24 rows. Bootstrap verifies indexed owner restriction
under an authenticated generic plan among 25,000 unrelated captures.

## QA #23 author avatar read projection

`20260926020000_author_avatar_references.sql` adds nullable `avatar_id` to the existing
bounded comment and inbox JSON projections. Comments include the current verified
author avatar; only NEW_FOLLOWER inbox rows include it. Anonymous ratings and daily
words retain null. Resolution occurs after paging/eligibility, using the existing
current-avatar index. No Auth UUID/path/private profile field is added, and no
write, RLS, grant, Storage, event or pagination authority changes. Old clients ignore
the additive field; new clients accept absent fields during staged deployment.

## QA #28–31 projection and inbox admission migration

Migration: `20260927000000_qa28_31_profile_safety_inbox.sql`, applied to persistent
local Supabase on 2026-09-28 with explicit approval. No hosted migration was
performed; see verification results in QA28_31_PROFILES_INBOX.md.

- `get_explore_concept` adds owned `has_captures` via the completed owner-history index.
- `get_public_profile` and the existing follow/connection profile projection add
  `level` only. `private.public_profile_level` sums signed ledger entries through
  the existing owner index and shared level helper; it is not client executable.
- `get_blocked_users` adds nullable `avatar_id`; new `get_blocked_profile(block_id)`
  is Auth-derived and only admits the viewer's outgoing block. Both return exactly
  block ID/username/avatar ID. Existing block pagination uses the owner/ID index.
- `get_blocked_avatar_targets(viewer,avatar_ids)` is service-only and returns only
  current, version-matching avatar objects for that viewer's outgoing blocks.
  Existing public avatar access, private buckets and Storage RLS are unchanged.
- `private.inbox_openings` has `(user_id,request_id)` primary key, finite server
  `opened_at`, profile FK/cascade, RLS and no client/service-role table grants.
  `open_notification_inbox(request_id,displayed_ids)` accepts at most 60 unique IDs,
  accepts no caller cutoff/recipient, locks the owner's Auth row before notification
  rows, serializes openings per viewer and updates snapshot-selected eligible rows
  once. Durable receipts survive retries/replay; deletion of the account removes
  receipts. No time-based receipt purge is introduced because it would admit old
  retries again. The existing owner/unread indexes scope read-state work.
- `resolve_notification_target` adds canonical `submission_id` for rating targets;
  the old assignment ID remains for compatibility. Old manual-read RPCs remain
  available to older clients, while the new UI never invokes them.

The transactional migration is additive and replay-preserving. It does not alter
XP, completion, challenge selection, visibility, moderation or notification events.
Projection response sizes remain bounded; exact level and inbox summary computations
still process only the applicable owner's indexed history/unread rows.

## QA #32 — derived Level 1 progression

Migration **`20260928000000_qa32_level_progression.sql`** replaces only
`private.level_progress(total_xp bigint)`. The private, read-only, empty-search-path
helper returns the same JSON fields; no public RPC signature/generated type, table,
column, RLS policy or grant is added. Its formula is `10 × (L - 1) × (L + 2)`, L ≥ 1.
Both owner and eligible public-profile reads inherit the formula immediately.
No XP, source balance, streak, completion, notification or account history is rewritten.

Use a numeric square-root estimate followed by exact numeric threshold comparisons.
Products and next thresholds are numeric to support the full nonnegative bigint
input range, including a next threshold beyond bigint maximum; the resulting level
fits PostgreSQL integer. Null/negative XP is rejected. The app keeps safe-integer
validation: unrepresentable JSON totals/thresholds show unavailable progress rather
than rounded numbers. This is a transport limit, not a gameplay level cap; supporting
such totals would require a future string/bigint transport contract. No such totals
are plausible under the unchanged reward system. Migration replay preserves history.

## Learning journey (2026-12-12)

`20261212000000_learning_journey.sql` adds `private.practice_days(user_id,local_date)`
with a composite primary key, profile-deletion cascade, finite dates, RLS and no
client/service-role table grants. Completion-source insert triggers record days
atomically; an immutability guard retains them after photo deletion. Initial daily
backfill preserves existing dates; legacy historical timestamps use the saved
account timezone once, with replay preserving the result.

`get_my_progress(uuid)` retains its owner boundary, signature, ACL and old payload,
adding `active_days`, `day_streak`, `words_practiced`. The private helper counts
practice days and the existing permanent completed_concepts ledger. Existing
STREAK_AT_RISK claim/authorization now consult practice days; other notification
and XP behavior is unchanged. See [LEARNING_JOURNEY.md](LEARNING_JOURNEY.md).

## Friendship/reply notifications (pending deployment)

`friend_requests` stores Auth-linked request identity and explicit lifecycle state;
no raw client grants. `submission_comments.parent_comment_id` admits only a root
comment on the same eligible photo. Notification source references and category
preferences are additive. Private delivery attempts retain consumed social IDs after
source deletion. See [the local migration plan](SOCIAL_NOTIFICATIONS.md).
