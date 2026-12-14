# Architecture

## QA35/36 additions

Device timezone synchronization is session-bound, foreground-only and guarded by a
persisted manual/automatic preference plus server compare-and-set. Photo composition
uses revisioned pending-upload RPC writes and bounded owner/Discover text projections;
JPEG verification and completion authority remain unchanged. See
[QA35_36_TIMEZONE_PHOTO_COMPOSITION.md](QA35_36_TIMEZONE_PHOTO_COMPOSITION.md).

The authorized [QA3 search and native navigation pass](QA3_SEARCH_NAVIGATION.md)
adds catalog Search/Explore and controlled public examples, a native post route,
compact semantic rating and profile/comment presentation corrections. Existing
privacy, signing, learning and remote-push authority remain unchanged. Physical
acceptance is pending; Phase 11 has not started.

The remaining [QA2 connection lists and in-app Notification Center](QA2_CONNECTIONS_INBOX.md)
add controlled follow projections and private, server-generated inbox events. Remote
push remains limited to DAILY_WORDS and STREAK_AT_RISK. Physical acceptance is pending.

The authorized [product/UX pass](PRODUCT_UX_PASS.md) adds controlled social/profile
RPCs, private avatar authority and bounded session-scoped server caching. The [QA2 policy](QA2_CORRECTIONS.md) supersedes earlier cache-age/focus polling: loaded metadata and downloaded pixels survive navigation; capabilities retain their fixed expiry. Eligibility and mutation authority remain unchanged.
New UI lives in `src/features/social/` and `src/features/profile/`; cache code lives
in `src/lib/server-cache.ts`, `src/lib/image-memory.ts` and `src/hooks/use-server-query.ts`.

Langtify uses Expo SDK 58, React Native, strict TypeScript, npm, and Expo Router.
The supplied wordmark lives in `assets/branding/`; shared `BrandLogo` renders
local light/dark PNG derivatives without a native SVG dependency. Native icon,
splash and favicon paths are explicit in `app.json`. See the asset README for
conversion and rebuild instructions; no runtime branding network request is used.
Root `app/` contains routes/layouts; `src/` contains implementation. Metro and
Babel retain Expo defaults; `@/` maps to `src/`. iOS and Android are primary, with
web-compatible components and a shared `expo-router/js-tabs` layout.

## Product copy and authentication feedback

Interface terminology follows [COPY_GUIDE.md](COPY_GUIDE.md). Auth signup responses
without a session, including known duplicate-account errors, share the same neutral
confirmation screen. Its manual resend uses Supabase `resend({ type: 'signup' })`
through the existing serialized Auth mutation boundary; it never inspects returned
identities or installs a fabricated session. Late unmounted responses are ignored.
The Google entry remains mounted across form/confirmation presentation changes.

Password guidance mirrors the verified server byte bounds with plain-language copy
and live length feedback, without adding character classes or changing sign-in rules.
Raw Auth refresh errors cannot reach username-editing UI. Typed service errors remain
controlled, and moderation enum values are translated only for display. Vocabulary
snapshots, database enums and all privacy/learning authority stay unchanged.
The root route's custom error boundary offers retry without rendering thrown
messages, stacks or route parameters and does not depend on authenticated state.
See [AUTH_COPY_AUDIT.md](AUTH_COPY_AUDIT.md) for hosted verification limitations.

QA #25 adds explicitly gated signup code entry and reuses guarded session admission
for an isolated, nonpersistent verification candidate. Link mode remains default
until the matching hosted email template is configured. No code/token/email enters
routes or durable pending markers. See [QA25_AUTH_EMAIL_CODES.md](QA25_AUTH_EMAIL_CODES.md).

## Motion and native feedback

QA #14–17 reuses `/explore-concept` for Today. An optional owned assignment ID loads
immutable word/translation/CEFR context through `get_assignment_photo`, cross-checked
against the requested concept. Public examples keep the saved-target projection;
private history links to the existing Vocabulary detail. The snapshot's language
and the public-example language remain explicit if settings changed during the day.

`/post` now resolves immutable owner/assignment linkage with one session-pinned,
owner-RLS query, otherwise using the existing public projection. Both paths render
`PostDetail`. Owner lifecycle/signing stays in `photoGateway`/`useAssignmentPhoto`;
public rating summaries, comments and sharing are shown only after Discover
eligibility, even if an owner's saved visibility is public. No RLS or backend
progression changes are needed. A confirmed finalize seeds its authoritative row
and exact uploaded JPEG pixels in bounded session memory, then replaces `/photo`
with `/post`. Recovery can navigate without creating a success marker. Only a
fresh explicit acknowledgement enables a four-second server-receipt notice; no
receipt, photo URI or reward flag enters Router parameters. See
[QA14_17_TODAY_PHOTO_FLOW.md](QA14_17_TODAY_PHOTO_FLOW.md).

`src/lib/motion.ts` centralizes restrained timing/spring values. `MotionView` and
`usePressMotion` use React Native Animated's native driver for opacity/transform,
without layout animation, blocking interaction handles or list entrance loops.
`useReducedMotion` shares one OS preference subscription, starts conservatively,
and rejects stale preference answers. Active custom movement stops on background
or Reduce Motion changes. Native stack/selection-sheet transitions respect that
preference without changing routes, back gestures or cache lifetimes.

`src/lib/haptics.ts` wraps SDK-compatible Expo Haptics with foreground/native-only,
best-effort calls. Ordinary controls remain silent; account/focus-guarded accepted
mutations select their own feedback. Photo success uses an ephemeral acknowledged
completion marker, never cached/restored completion or a client XP calculation.
The existing authoritative receipt supplies reward tiers. Onboarding progressively
discloses the same five fields and retains one serialized, backend-gated final save.
See [MOTION_POLISH.md](MOTION_POLISH.md) for triggers, native rebuild and acceptance.

QA #26/#27 gives onboarding a fixed progress header and keyboard-aware footer
around scrolling, scalable single-step content. `SetupChoices` presents existing
language/CEFR values; `TimezoneField` has an optional setup presentation with the
same selector. No new fields, routes, validation rules or save requests are added.
`PreparationState` is mounted only for account restoration and uncached initial
challenge preparation. It selects one sourced fact from `src/data/language-facts.ts`
per mount, reserves its natural text height, and reveals it after 1.5 seconds.
On web the random text enters the tree only after hydration, avoiding an SSR mismatch.
Its timer never starts or delays data work. Unmounting removes the timer; no fact
rotation, remote content, polling or persistence is introduced. See
[QA26_27_ONBOARDING_LOADING.md](QA26_27_ONBOARDING_LOADING.md).

## Phase 10 boundaries

- `src/components/ui/`: typed, accessible shared presentation primitives.
- `src/features/auth/`: session lifecycle, password/Google forms, navigation authority.
- `src/features/auth/oauth/`: PKCE staging, callback validation, guarded admission and browser/link adapters.
- `src/features/onboarding/`: validation and onboarding presentation.
- `src/features/challenges/`: Today cards, request lifecycle and safe error states.
- `src/features/photos/`: camera, metadata stripping, normalized drafts, preview and submission lifecycle.
- `src/features/vocabulary/`: bounded library/detail pages, account-scoped reads and photo expiry.
- `src/features/profile/`: account summary, progress and sign out.
- `src/features/ratings/`: typed semantic scale, validated summaries and rating controls.
- `src/features/discover/`: bounded public feed and account-scoped photo lifecycle.
- `src/features/progress/`: backend progress reads, display and XP receipt feedback.
- `src/lib/`: validated public configuration and a typed Supabase client.
- `src/services/`: database operations, including transactional onboarding and challenge RPCs.
- `src/types/`: database types matching migrations.
- `supabase/`: local Auth/Storage configuration, versioned migrations, seed and SQL tests.
- `supabase/functions/photo-authority/`: Auth-verified JPEG attestation and fixed-lifetime preview signing.
- `scripts/cleanup-submissions.mjs`: server-only scheduled Storage cleanup; never imported by the app.
- `tests/`: behavior tests outside route discovery.

Supabase/PostgreSQL is the authoritative backend. RLS and database constraints
protect user-owned data even if a client bypasses navigation. No custom backend,
Redux, or other global state package is needed. A small React context owns the
session/profile lifecycle; no client flag permanently marks onboarding complete.

## Session and route authority

Supabase Auth persists sessions using AsyncStorage on native and the Supabase
browser storage adapter on web. Refresh runs while the native app is foregrounded.
Startup restores the session and reloads the profile and learning record before
unlocking routes. Loading, configuration errors, and recoverable backend errors
have explicit screens. Failed reads do not imply onboarding completion.

Protected routes separate signed-out auth, incomplete onboarding, and
completed main tabs. Account changes and sign out invalidate pending profile
reads so a late response cannot restore another account's state. Onboarding is
saved in one PostgreSQL transaction, then authoritative records are reloaded.

The explicit session restore result controls startup; Supabase's `INITIAL_SESSION`
event is not treated as proof that restoration succeeded. Same-user refresh events
update the token and revalidate the account without unmounting an active screen.
New-user events clear the account; generation checks discard stale responses.
Onboarding form instances are keyed by user ID. Each save pins that session's JWT
in the request header and ignores completion after the form unmounts.

## Configuration and security

Only the Supabase URL and public anon/publishable key belong in `EXPO_PUBLIC_*`.
Never ship a service-role/secret key. Local `.env` files are ignored. Missing
configuration shows a setup state instead of starting a client with fake values.
Supplied invalid configuration stops Expo config/Metro/export before public env
inlining. Node-side `app.config.js` and runtime `env.ts` share a small checked
JavaScript validator without an additional config-loader dependency. Hosted URLs
require HTTPS; HTTP is limited to local/private development addresses.

Profile creation follows `auth.users` insertion. Owners can read/update their own
profile and learning record. Completion timestamps are server-controlled; direct
writes cannot claim completion without a valid learning record. Languages are
readable to authenticated users and editable only through privileged administration.
Deferred constraint checks also prevent deletion/transfer of the learning record
from leaving a completed profile, including during privileged maintenance. Seed
replay preserves catalog edits and deactivations. Database-validated timezones are
not rejected at the route gate merely because device timezone data is older.

AsyncStorage is persistent but not encrypted; never treat it as a vault. RLS,
token expiry/refresh and server validation remain the security boundary. Browser
storage requires normal XSS precautions before any future web release.

## Challenge authority

The owner-checked challenge payload optionally includes concept-level photo guidance.
A private helper resolves complete instruction locales; the current English UI adds
a collapsed Photo idea disclosure without another request or selection changes.
See [Vocabulary photo guidance](VOCABULARY_PHOTO_GUIDANCE.md) for localization,
permissions and editorial approval boundaries.

`get_or_create_today_challenge()` accepts no configuration or identity arguments.
`replace_daily_challenge_word(active_assignment_id)` accepts only the assignment ID.
Both verify `auth.uid()`, require completed onboarding and serialize on the owner's
profile row. Generation additionally locks the learning row before the challenge.
Uniqueness and deferred constraints protect the one-per-date and three-slot invariants.
All elevated helpers stay private with revoked client execution and empty search paths.

Shared concept/term tables provide linked language equivalents and independent
CEFR levels. Policy v2 plans three levels jointly with bounded fallback; v1 keeps
exact slots. Candidate selection uses versioned eligibility, excludes all concepts in
the current challenge's history and the owner's durable `private.completed_concepts`
index, and orders remaining concepts by unseen/oldest assignment. V2 breaks ties
with category variety and a stable hash. See `DAILY_SELECTION_V2.md`.
The private `(user_id, concept_id)` primary key avoids scanning photo/XP history for
each candidate. A successful pending-to-completed photo transition records the first
verified source in the same transaction, for both daily and historical captures.
This compact fact survives revocation and trusted photo/challenge hard deletion;
only account erasure removes it. It has no client read/write grant or public RPC.

Selection shares the existing owner lock with finalization and advances the existing
progress-account revision before reading candidates. At normal isolation it sees a
preceding finalization; stronger-isolation writers with an old snapshot abort with a
serialization failure. A challenge already selected before a later completion keeps
its immutable assignments. No reward is written or progression rule changed by this
revision fence. Selection holds catalog row locks until commit to avoid assigning terms that
are concurrently deactivated. Transactions roll back partial creation/replacement. Composite foreign keys protect
used term meaning/language identities, including concurrent catalog edits at stronger
isolation levels. Individual assignment deletion is blocked while its challenge remains.

The client uses typed, token-bound RPC services and validates response ownership
and complete card shape. User/profile/configuration changes remount Today state;
generation checks ignore obsolete requests. Today reuses loaded state until invalidation or a calendar-day refresh hint. A next-local-midnight timer requests the authoritative server challenge; there is no minute polling or client date authority.
Background reads cannot swallow a Replace tap: a write supersedes their response.
Foreground/resume refreshes wait for a pending write to settle and then reload;
a token refresh reconciles that write through the latest same-account gateway. A lost replacement response is recovered
by refreshing; it does not blindly replace the next active word.

## Photo authority and recovery

The authorized current-day library option reuses installed Expo ImagePicker and
the same JPEG preparation, preview, reserve/upload/finalize and XP path as camera.
The system image-only picker needs no broad library permission preflight. Existing
owner RPCs `get_assignment_photo` and argument-free `get_my_progress` gate selection
using the server's current challenge/date; no device date or route flag is authority.
Selection is revalidated on return and before a new gallery upload. Local drafts
retain library provenance solely for this UI admission check; it grants no backend
rights and creates no new database source field. Already-uploaded recovery remains
available after midnight. See [lifecycle details](CURRENT_DAY_LIBRARY.md).

The protected `/photo` route takes only an assignment ID. Its account-keyed content
loads the owner/assignment relationship from an RPC before showing camera controls.
A separate non-persisting Supabase client pins all photo RPC/Storage calls to the
submitting JWT. Late responses cannot populate another account; unmount stops
subsequent upload stages. Camera mounts only while focused/foregrounded. Foreground
recovery waits for a write to settle. Completed previews reuse downloaded pixels; unfinished operations still reconcile on return.

Database and Storage operations form a recoverable sequence, not a distributed
transaction: reserve -> upload -> finalize. SQL and partial uniqueness control
completion; a private, version-bound receipt proves that the Supabase function decoded
the stored JPEG, bounded its dimensions/memory, and rejected metadata before completion. Storage inserts require the exact owner reservation; a commit-time trigger rechecks
that lease even for elevated Storage writes and old signed upload capabilities; completed images
cannot be overwritten or directly deleted. Delete intent revokes upload access,
then Storage API removal precedes database retirement. A private durable queue and
orphan scan repair interrupted deletion, abandoned uploads and account cascades.
The server-only cleanup command must be scheduled hourly; see README and the cron
example. It uses a privileged key outside Expo, counts-only logging and retryable jobs. Failed jobs rotate behind unattempted work,
so a poison job cannot monopolize later cleanup batches.

The bucket stays private for both visibility values. Database records contain object
paths; the owner receives a 60-second signed URL from the Auth-verified function.
Direct Storage signing is denied, so a caller cannot extend that lifetime. The function
returns only the signed relative path; the app resolves it against its validated API
URL, including a reachable LAN URL during local phone testing. Phase 7 adds a controlled feed RPC and signing action; no broader Storage or table RLS policy is added. The camera normalizes orientation, caps dimensions, re-encodes JPEG and strips
all APP/comment segments before preview/upload. Cancelled camera/preprocessing work cannot replace or delete newer drafts.
Native draft cache is account scoped;
web retains pre-upload previews only in memory. No location permission is requested.

Unfinished photos on Today also lists owner-only pending/deleting operations from
earlier dates, so restart or midnight does not strand an uploaded photo. This
recovery read is independent of current challenge generation; it is not a gallery
or feed.

## Progress authority

The submission status trigger records immutable completion-time facts and reconciles
XP inside the same transaction as verified finalization or finished deletion. A
failure rolls back both completion and XP. Source balances are private projections;
public append-only signed events are the authoritative total. There is no client
XP mutation endpoint or client-generated reward amount. Owner-only RLS protects
history; empty-search-path definer reads expose only the caller's summary/receipt.

Writers serialize on the owner profile and update an owner progress revision row.
The latter makes stale REPEATABLE READ writers fail with a serialization error
instead of reconciling old facts. Cleanup acquires owner/assignment locks in the
same order as finalization. Source revision uniqueness and private source balances
prevent duplicate credits. Retrying the existing lifecycle RPCs is sufficient;
no asynchronous XP worker or distributed credit transaction is needed.

Distinct active completion dates are grouped into consecutive date runs. Milestone
candidates retain qualifying windows and are reconciled against those runs. Sources
can be credited, reversed and restored; the signed sum remains authoritative.
Read operations derive the current streak using server time and the latest saved
timezone, with historical completion dates unchanged. Details are in PRODUCT.md.

Token-bound progress services validate response ownership and numeric shape.
Account-keyed panels discard superseded/unmounted reads and reuse loaded metadata until mutation, explicit refresh or justified long-background recovery. Failures show retry state rather than invented zero XP. Photo receipts do not optimistically award XP. Modest static feedback and
an accessible progress bar need no animation or global-state dependency.

## Future boundaries

Likes, friends, DMs, remote social notifications, leaderboards, achievements,
subscriptions and AI image validation remain out of scope. Controlled comments,
follows and the limited in-app inbox belong to the authorized product/UX and QA2
passes above. Phase 11 has not started.

## Google OAuth and session admission — Phase 5.5

The Google button asks a per-attempt Supabase client for
`signInWithOAuth({ provider: 'google', options: { skipBrowserRedirect: true } })`.
Expo AuthSession generates the redirect; Expo WebBrowser opens the system auth
session on native. Native Crypto supplies secure random bytes and SHA-256 if
WebCrypto is missing; authorization must use S256. There is no native Google SDK.
The SDK's explicit flow ID selects the saved verifier on code exchange, including
cold starts. It is kept locally so the callback stays exactly allowlisted.

`OAuthCoordinator` owns one pending login, a ten-minute technical expiry, durable
one-time exchange claims, in-memory generation guards, cancellation and safe errors.
Native attempts use namespaced AsyncStorage; web uses per-tab sessionStorage and
a full-page redirect. This short-lived expiry protects login state, not any product
calendar/date rule. Only the expected scheme/host/path and a single code are
accepted; implicit tokens, fragments and unexpected parameters are rejected.
The authorization URL must match this project's Supabase origin and Google endpoint.

`+native-intent.tsx` forwards callback input to the root bridge while returning a
clean Router path. The bridge accepts warm links and initial URLs; duplicate
delivery shares one exchange. Web removes callback query parameters on receipt.
The callback route is public solely for processing/login recovery; the original
protected groups still control onboarding and account screens.

Staging Auth persists PKCE material but discards its session writes. Its events are
never used by the UI. Only a current exchange with no existing main session may
call the main client's `setSession`. Password auth, sign-out and OAuth installation
share a mutation queue. The adapter withholds installation events until admission;
cancellation rolls back only the candidate account. A committing marker survives
interruption/failed rollback, quarantines its events and is cleaned on restoration.
Errors do not display SDK payloads or callback strings. Verifier cleanup is scoped
to an attempt; an obsolete response cannot delete a newer attempt's state.

The existing `useSessionState`, account loader, native foreground refresh and RLS
remain authoritative. Google metadata cannot mark onboarding complete. There are
no database/schema changes or client identity-merging rules. Native session
storage retains its existing AsyncStorage security characteristics; this phase
does not add encrypted storage or change password/email confirmation behavior.

## Phase 5.5 audit hardening

`index.js` loads the existing URL polyfill and `web-entry.web.ts` before Expo Router
captures its initial URL. Native uses the no-op adapter and `+native-intent` sanitation.
Malformed credential-bearing native links never enter Router parameters. Final root
bridge unmount invalidates its exchange; normal callback navigation preserves it.

`auth-session-storage.ts` guards SDK session writes/removals during OAuth admission.
Recovery identifies the Auth `session_id` so a newer login of the same UUID survives.
Cancelled pending records are marked invalid before deletion; auth mutations await
that cleanup. Pre-audit records without session IDs retain conservative recovery.
The normal native AsyncStorage adapter and browser localStorage/memory fallback
remain; token claims used for coordination do not replace server validation.

Web app auth mutations share a Web Lock and non-secret intent/commit metadata in
localStorage. Verifiers remain per-tab. SDK broadcasts wait for admission/rollback
and reload current session state before entering the provider; a surviving tab can
recover a terminated tab's partial install. Google requires secure browser storage
and Web Locks. See `PHASE55_AUDIT.md` for findings, regressions and acceptance limits.

## Personal dictionary reads — Phase 6

`get_my_vocabulary` is a stable, security-invoker RPC over completed submissions
joined to immutable assignment snapshots. It uses `auth.uid()` plus existing RLS;
there is no owner argument, definer elevation or new completion table. A single
statement returns total unique concepts, a latest-capture summary, a bounded page
and `has_more`. Concept ID changes the page from grouped concepts to individual
captures. Cursor ordering is `(submitted_at, id)` descending, with one extra row
for continuation. Concurrent changes are seen at each request's database snapshot;
refresh returns to latest rather than pretending pages share a frozen snapshot.

`photo-authority` adds `previews` for 1–24 distinct submission UUIDs: one owner/RLS
query and one Storage `createSignedUrls` request. Only completed owned rows qualify.
No path, transform, download option or TTL is accepted from callers. Unknown,
unavailable and foreign IDs all return a null preview. Individual missing objects
do not discard available images. Existing finalize/single-preview behavior remains.
The URL lifetime is fixed at 60 seconds; relative paths resolve against validated
public config and are checked against the account and submission path in the app.

The token-pinned gateway does not consult provider identity. Account/session and
query keys partition bounded metadata pages. Navigation reuses them; background
masks images. Relevant mutations, explicit refresh and actual long-background
recovery reconcile state. JPEG bytes are downloaded through the session image
cache while the fixed capability is valid; there is no periodic photo renewal.
Signed URLs are never persisted or put in Router params. The detail route requires
the existing ready/onboarded gate.

Photo management returns through the navigation stack so dictionary screens can
refresh after visibility/deletion. It retains a Today fallback for direct entry.
No auth, XP, Storage policy, cleanup, dependency or provider-linking changes occur.

### Phase 6 audit lifecycle hardening

Read admission checks both foreground/focus and the current gateway identity.
Initial background mounts and token changes stay empty until active; obsolete
callbacks cannot issue a fresh old-query read. AbortSignals cancel RPC and function
requests on supersession, background, blur or unmount, in addition to generation
checks on responses. This preserves the provider-independent account boundary.

Preview elapsed time uses monotonic `performance.now()`, so changing the device
wall clock cannot admit an expired capability. Explicit retry can create a fresh image instance; pagination preserves existing instances. Downloaded pixels are distinct from signed access and may outlive its expiry in bounded session memory. Direct concept entry has a Vocabulary return fallback and normalizes UUID case.
Batch signing matches and deduplicates UUIDs case-insensitively, as PostgreSQL does.
No database schema, RLS, server TTL, grouping or filter rules changed. See
`PHASE6_AUDIT.md` for reproductions, tests and remaining live-pagination limits.

### QA #19/#22 owner profile and visibility

Profile shares one existing progress read between the Level summary and the
expandable progress details. It no longer mounts a public-feed grid. My photos
navigates to the existing Vocabulary tab; learning settings stay on their existing
route. Other users' public-profile components and public projections are unchanged.

The optional `requested_visibility` argument to `get_my_vocabulary` filters captures
before grouping/counts/latest selection. The RPC remains a security invoker with
Auth-derived ownership and existing source RLS. It reuses the existing owner-history
index, 12-item client pages (24 maximum), immutable snapshots and owner-only batch
photo signing. No new table, index, Edge Function, policy or write path is introduced.

Visibility joins account/session, concept, search and CEFR in the memory-only cache
key. Each filter retains its own cursor and cached page. Rendered data/pixels are
masked immediately when the query changes, before effect-driven loading; obsolete
requests remain cancelled/ignored. Navigation reuses cached data, mutations retain
existing invalidation, and no elapsed-time refresh is added. See
[QA19_22_PROFILE_VISIBILITY.md](QA19_22_PROFILE_VISIBILITY.md).

## Controlled public reads — Phase 7

`src/services/discover.ts` uses a nonpersistent client pinned to the active JWT.
`get_discover_feed` derives viewer identity from Auth and the target language from
saved onboarding data. A private eligibility view joins completed public submissions,
assignment snapshots, valid profiles/Auth accounts, version-bound verification and
Storage object metadata. Empty-search-path security-definer RPCs expose an explicit
minimal projection without broadening source-table RLS. No additional business
projection, dependency, state library or lifecycle mutation was introduced.

One query returns 12 rows plus `has_more` from a bounded lookahead. The exact server
microsecond timestamp and UUID form the next cursor. The feed retains a sliding
window of at most 24 rows; Load more evicts the oldest loaded page from memory (the
newest rows in feed order). Refresh returns to the beginning. FlatList anchors the
visible content during eviction; verify scrolling on both phones. Pages are live
reads, not a frozen snapshot: newly published earlier rows require refresh.

One `photo-authority` `feed-previews` request revalidates and signs the whole window.
The verified Auth user is passed to a service-only target lookup with the saved
language assertion; clients cannot call that lookup or choose an owner/path/TTL.
The function returns refreshed public metadata only for still-eligible signed IDs.
The client validates viewer/target, requested IDs, bucket/path and origin, and removes
ineligible items. Public signed paths are bearer capabilities that necessarily encode
the Storage object address; the feed RPC never exposes raw paths or owner UUIDs.

The screen is keyed by viewer/session and target. Focus, foreground and JWT gateway
guards, request generations and AbortController reject obsolete work. Returning to
a loaded screen reuses metadata, cursor and local pixels. No elapsed-age or photo
renewal timer issues browsing requests. Fresh controlled signing is required for
missing pixels; explicit refresh rechecks current eligibility. QA2 documents the
five-minute actual-background reconciliation and bounded memory policy.

Public launch requires deployment, device acceptance and operational readiness of
the Phase 9 moderation, blocking and reporting controls described below.
Hosted deployment must apply the migration before deploying the matching function
and app. The private bucket and existing cleanup worker remain unchanged.

### Phase 7 audit hardening

The additive `20260915010000_phase7_audit_pagination.sql` keeps the same API and
eligibility while expressing a direct tuple bound for initial and later pages.
This lets a generic prepared plan seek the existing newest-feed index rather than
filtering all entries ahead of a deep cursor. The internal first-page infinity
sentinel is never accepted as a caller cursor. No data backfill, RLS or write changes.

Batch projection treats a missing/failed Storage signature for an eligible row as
503/retry, rather than silently advancing pagination without displaying that row.
Rows excluded by the authoritative eligibility lookup are still omitted normally.
Focus-local callback lifetime checks prevent queued obsolete AppState events or
interval callbacks from clearing or restarting a newer focus/gateway session.
See `PHASE7_AUDIT.md` for reproductions, final checks and remaining limits.

If revalidation empties a previously loaded window, retain its cursor and `has_more`
until Load more or explicit refresh. Renewal must not silently replay page one.

## Semantic rating authority — Phase 8

The new relational rating table is server-owned and RLS-protected with no client
raw-history or write grants. `rate_submission(submission_id,score)` derives Auth
identity and validates an exact integer 1–5 before storage. A private trigger locks
the submission row, then rechecks the shared Discover candidate view and saved
viewer target. This serializes votes against existing visibility/deletion writes
without changing those lifecycle functions or their profile/assignment lock order.
It also enforces self-rating denial, immutable rating identities and server timestamps.

No cached aggregate counters exist. One grouped query of current ratings restricted
to bounded page/window submission IDs supplies average/count/viewer score and a
`can_rate` flag. The composite primary key supports submission lookups and the rater
index supports Auth cascades. The feed retains its indexed timestamp/UUID keyset,
12-item pages and at most 24 retained cards; batch signing revalidates the same
summaries with its fixed 60-second capabilities. No per-card read/signing request.

`useDiscover` owns rating mutations alongside read generations so an older page or
signature cannot overwrite a newly saved score. Only one write runs at a time;
explicit refresh queues behind it. The submitting score is intent only; aggregate
values come from the RPC. After an uncertain error, revalidation can recognize a
committed vote without resending an older intent. Unavailable content clears to an
explicit refresh state. Downloaded pixels can remain while a write stalls; no expired URL is reused.
A 20-second transport deadline aborts and settles the local mutation even if the
transport ignores cancellation. It releases queued reads and follows the same
uncertain-response reconciliation, without replaying a score or changing vote policy.
Gateway/account/target/focus invalidation aborts and discards old responses. A server
transaction already admitted may still commit after network cancellation; later
reads reconcile it. Across devices, database serialization decides the current vote.

Deploy the Phase 8 migration before the updated photo-authority function (including
feed-photos.ts) and app. The function return projection gains only four rating fields.
No dependencies, authentication, Storage policies, XP or challenge authority change.

The Phase 8 audit also checks the actual nested feed query plan in a disposable
database: one indexed aggregate under a generic plan with 50,000 unrelated votes.
The bound applies to selected submissions; work for a heavily rated photo still
grows with its vote count. See [Phase 8 audit](PHASE8_AUDIT.md).

## Phase 9 safety boundary

Migration `20260917000000_phase9_safety.sql` adds private account revision/restriction,
moderator-membership and submission-removal tables plus RLS-protected blocks,
reports and immutable audit events. Ordinary table privileges are revoked; controlled
security-definer functions derive actors from Auth and use empty search paths.
Moderator claims from client metadata are never consulted. Operational provisioning
and revocation are documented in `MODERATION.md`.

Mutating safety operations acquire account revision locks in UUID order. Rating
admission obtains the same locks before its submission lock. Restrictions and public
removal serialize with rating/block writes; revision changes reject obsolete
Repeatable Read transactions. The audited finalize/visibility bodies are moved into
private functions, with public admission wrappers acquiring account locks before
existing profile/assignment/submission locks. Wrappers leave private learning and
completion semantics intact; existing session tokens do not bypass restrictions.

The shared candidate view excludes restricted owners and removed submissions.
Viewer admission denies restricted callers; feed and signing add indexed mutual
block checks. No raw profile/submission/Storage RLS is widened. Page fields stay
minimal, timestamp/UUID cursors stay deterministic and existing grouped ratings
are retained. Public removal never calls deletion or modifies XP sources.

Reports accept a public submission context and submission/user target kind; the
owner is resolved server-side without adding owner UUIDs to feed cards. Open-report
uniqueness prevents duplicate active cases. Moderator mutations use scoped request
UUIDs and immutable events; reusing an old action ID cannot undo a later restore.
Queue, block list and audit reads return at most 20 rows plus bounded lookahead.
Reports/audit identifiers intentionally survive hard account/content deletion.

`photo-authority` adds only `moderation-preview`: verified Auth caller, backend role
check, existing report context and version-verified completed image. A service-only
lookup returns the eligible path, and the function fixes a 60-second signature.
It may review a previously reported photo now private/removed. No caller path,
viewer override, TTL or arbitrary private photo is accepted. Existing public and
owner signing paths remain distinct and retain prior authority.

`src/features/safety` implements Discover action dialogs, blocked-user management,
backend-gated moderator navigation and case review. `src/services/safety` pins the
captured JWT, validates viewer/target/page/capability responses and rejects already
cancelled follow-up calls. `useSafetyTask` serializes local work, bounds waits to 20
seconds and discards obsolete account/focus/background results. No automatic write
replay. Moderator action retries preserve request UUID and immutable intent. Photo
expiry uses an independent monotonic deadline; role availability is rechecked while
the moderator screen is active. Each user/token has a separate component lifetime.
Queue rows and their cursor clear before changing status/page or refreshing, so an
uncertain response cannot mix filters. Image-error and expiry callbacks are bound
to their exact preview instance and cannot clear a newer one. See `PHASE9_AUDIT.md`.

Deploy the migration before the matching function and app. No new dependencies or
custom backend. Public launch still requires deployment, device/admin acceptance,
moderator provisioning and operational readiness rather than merely passing exports.

## Notification sender and beta recovery — Phase 10

`src/features/notifications` owns permission/token adapters, account-scoped installation
registration, fixed Today navigation and settings. `src/services/notifications.ts`
pins JWT identity; it never accepts a user override. Expo Notifications, Device and
SecureStore provide native capabilities, physical-device detection and durable
installation secrets/revisions. Registration/foreground refresh can replace a
provider-invalidated binding; old receipts cannot clear newer revisions/accounts.

The server-only `notification-scheduler` authenticates its dedicated job secret and
requires configured Expo access credentials before consuming work. Its store invokes
service-only RPCs; its transport uses fixed Expo HTTPS endpoints, deadlines and no
send retry SDK. `claim_notification_attempts` checks at most 10 due accounts per job
(RPC maximum 50), yielding at most two types each. It serializes workers and delegates
challenge generation to existing authority, atomically consuming unique attempts.
No provider I/O happens inside a SQL transaction.

A one-use `authorize_notification_attempt` immediately before each call verifies the
current account/binding/session/preferences/date/streak under existing lock authority.
The sender then posts one recipient per HTTP call with at most four concurrent calls.
Separate requests isolate malformed/foreign-project tokens from other recipients.
A committed claim or authorization with a lost response is never recoverable send
work: it may be missed, exactly as the approved contract permits. There is no claim
lease that returns a notification to a sendable state.

Results move from attempting to accepted ticket, rejection or uncertainty; private
state-transition events preserve history. Receipt polling starts after 15 minutes,
retries only reads, and expires unresolved tickets after 24 hours. Crash recovery
marks attempts older than 10 minutes uncertain without resending. DeviceNotRegistered
invalidates only the same owner/installation/revision/token hash. Provider acceptance
means handoff acceptance, not device delivery. No free-form provider message/token
is logged or stored in errors. See [operations](NOTIFICATIONS.md).

Migrations preserve earlier blocked history, which is never automatically dispatched.
The old preparation RPC loses service access. Sender authority is not exported to
ordinary Auth clients, raw tables or app bundles. Public restrictions still permit
private learning; public/social content and XP/streak rules are unchanged.

All mobile Supabase clients use bounded fetch: 20 seconds normally, 90 seconds for
Storage object mutations. Auth restoration/account loading time out after 15 seconds
while preserving session/generation guards. Notification registration has a 15-second
deadline; settings reuse the focused 20-second task hook. No mutation is automatically
replayed; uncertain writes use existing backend reconciliation. Today/recovery reads
defer while backgrounded, and progress admits only the current focused loader.
Physical OS APIs, device performance and accessibility still require acceptance.

The Phase 10 audit makes installation scope revocation precede fallible native
permission/token lookup, so lookup failure cannot retain the previous account's
binding. Scheduler claim and final authorization compare the same resolved IANA
timestamp used by next-check scheduling. Rejected provider response bodies are
cancelled. See [audit evidence and acceptance limits](PHASE10_AUDIT.md).

The bounded scheduler batch acquires Auth-user locks for all candidates, then profile
locks, then learning locks in UUID order before processing any preference row. This
prevents a three-transaction cycle with cross-account installation rebinding and
send admission. Candidate due order and all per-user eligibility rechecks remain.

## Past Words authority

The existing photo pipeline receives immutable server-owned daily/historical mode.
Separate private historical facts share the assignment XP entitlement while daily
facts alone drive streaks and completion metrics. A derived indexed owner read
projection provides missing-first keyset pages; it never grants rewards. No new
Edge Function or Storage access is added. See [PAST_WORDS.md](PAST_WORDS.md).

## Semantic color system

QA #18/#20/#21 shares `QuickRating` between feed and canonical detail. `Comments`
still owns its existing request IDs, pagination and reconciliation, exposing thread
and composer slots so `PostLayout` can keep the composer outside the scrolling
conversation with a single keyboard-avoidance container. One-shot post feedback
stays outside the eligibility-dependent conversation layout to survive initial
public-activity loading without replay. `PostAuthor` uses the username plus the
approved nullable current-avatar reference. Discover deduplicates references across
its bounded window and reuses `useConnectionAvatars` for batch signing and downloaded
pixels; canonical public post detail uses the same cache. Missing/failed avatars
keep initials. There are no per-row profile/signing reads. Avatar resolution occurs
after SQL pagination and the existing photo-signing revalidation forwards the
reference. See [QA20_DISCOVER_AVATARS.md](QA20_DISCOVER_AVATARS.md).
Sharing stays within existing owner/safety menus and retains the safe text payload.
See [QA18_20_21_POST_POLISH.md](QA18_20_21_POST_POLISH.md).

`src/lib/theme.ts` owns the light/dark semantic palette consumed by `useAppTheme`.
Brand actions are separate from reward, streak and completion. Shared controls
use readable pressed/disabled states; `AccentBadge` pairs bright energy/reward
fills with accessible ink. Static native splash backgrounds are kept in sync by
a regression test. No data/cache/backend authority changes. See
[COLOR_SYSTEM.md](COLOR_SYSTEM.md); physical iPhone review remains pending.

## QA #23/#24 avatar identity and media state

All avatar surfaces share `useAvatarRows` and the existing bounded avatar pixel cache.
A session-scoped `ownAvatarEntry` holds the authoritative current self-avatar receipt;
cached feed/profile/comment hints cannot replace it. Mutation reconciliation removes
old pixels, publishes the new pointer (including null for removal) and invalidates
only matching avatar-access batches. List metadata/cursors remain intact. Self-avatar
reads coalesce through the same entry; other author references are signed in batches.

Vocabulary and post use static stable photo placeholders until native Image loading
completes. Initial loading has no retry action; refresh preserves usable downloaded
pixels and context. Owner transport/server failures may retain completed cached
content; identity/Auth/lifecycle errors cannot. See `QA23_24_AVATARS_MEDIA.md`.

## QA #28–31 projections and inbox admission

`get_explore_concept` supplies owned completed-capture existence in the same read;
Today's immutable assignment path retains its existing bounded cached history read.
Public-profile projection returns only `level`, computed by the existing signed
ledger/level helper. It does not call the owner-progress RPC or expose its fields.

Blocked recognition is a separate purpose from public profile admission. Rows carry
only owner-visible block ID, username and nullable current avatar ID. The existing
`avatar-authority` function accepts `blocked-previews`, authenticates the real viewer,
and uses a service-only lookup requiring an outgoing block plus active/unrestricted
avatar owners. Ordinary signing still denies blocks. Batches are at most 24 IDs;
recognition pixels have a separate bounded session cache namespace and the existing
60-second signed capabilities/55-second download admission remain.

The inbox route generates one idempotency UUID per mount. `open_notification_inbox`
records a private durable server cutoff, updates existing eligible unread rows in
one transaction, and returns the authoritative summary plus at most 60 displayed
row states. A repeated UUID does no read-state write. Captured database-snapshot
membership excludes initially uncommitted events even when their timestamps precede
the cutoff. A server admission is the time boundary; no device timestamp is accepted.
Opening an already mounted route after a child post, token refresh, pagination or
foreground does not create another opening. Fresh route entry does.

Client reconciliation cancels obsolete badge reads, checks cache revisions and
account/session scope, retains loaded history and an independent keyset cursor,
and never assumes unread count zero. Explicit refresh fetches history without a
new cutoff. Unblock affects only scoped social eligibility and blocked-list caches,
including uncertain-response recovery; private progress/history are preserved.
See `QA28_31_PROFILES_INBOX.md` for local verification results and rollout order.
Hosted rollout and physical iPhone acceptance are separate, unperformed steps.

### QA #32 shared level curve

`private.level_progress(bigint)` is the sole total-XP-to-level formula. Both
`get_my_progress` and `private.public_profile_level` read it; no stored level or
client formula exists. Migration `20260928000000_qa32_level_progression.sql` replaces
only that read helper. Existing XP, milestones and lifecycle transactions are untouched.
Clients validate safe integers and consistent returned progress, then render
`xpIntoLevel / xpForNextLevel XP to Level (L + 1)`. Public responses expose Level only.

Progress, profile and relationship caches remain bounded, session-only and cleared
on account changes/app restart. Finalize/deletion invalidates the originating
session's owned public-profile/connection summaries (and unknown pending subjects),
so late reads cannot retain a stale Level; other loaded users remain cached. No
elapsed-time polling is added. Deploy the migration before updated client JS and
relaunch for acceptance. Passive level/XP read animation is removed; only existing
confirmed-finalize feedback may animate. See `QA32_LEVEL_PROGRESSION.md`.

## Social notification extension (local)

Versioned inbox/comment RPCs preserve older TestFlight clients. Server-side friendship
and reply events feed the existing private push delivery ledger, installation binding
and one-use authorization; new social push categories default off. Foreground and
cold-start taps resolve an inbox UUID server-side before navigation. See
[SOCIAL_NOTIFICATIONS.md](SOCIAL_NOTIFICATIONS.md) for bounded batches, locks and rollout.
