# Device vocabulary pronunciation

Implemented locally December 20, 2026 using `expo-speech ~58.0.4`, installed with
`npx expo install expo-speech` for SDK 58. No unrelated dependencies changed.

## Usage and coverage

A speaker button and compact speed control appear on Today’s three cards, Past
Words, Vocabulary cards/detail, Explore results/concept detail, and photo review.
Tap the speaker to play or stop; tap **1× / 0.75×** to switch normal/slow playback.
There is no autoplay. Controls have accessible labels, 44–48-point touch targets,
preparing/playing feedback, and retryable sanitized error messages.

One shared controller stops the previous utterance before starting another. Rapid
taps cannot queue stale words. Old voice/language lookups and callbacks cannot
replace the latest request. Speech stops on navigation blur, unmount, backgrounding,
word changes or account changes. Native lookup/stop waits and missing completion
callbacks are bounded. A failed stop does not admit another utterance.

## Language and data

Speak the unchanged target term using its own snapshot language, never the device
locale or the learner’s current target preference. English prefers `en-CA`; French
prefers `fr-FR`, matching the approved editorial conventions. Explicit regional
language codes retain that region. Discover voices at runtime, prefer an exact
region, then enhanced quality; fall back only to another voice of the same language.
A missing language or matching voice produces a helpful message instead of an
incorrect-language default. Retry discovers newly installed voices again.

Today and Vocabulary RPCs already return historical language IDs; their frontend
parsers now retain those fields. Explore uses its authenticated catalog language or
an assignment snapshot. Photo review already carries the snapshot language.
Past Words omits the ID, so a tap makes one cancellable, session-pinned SELECT of
`daily_challenge_words.target_language_id` using existing owner-only RLS. There are
no per-card background requests, new RPCs, schema changes or permission changes.
Language IDs resolve through the existing account language catalog. English/French
work in either learning direction; the logic also supports future catalog language
codes when the device provides an appropriate voice.

Vocabulary, translations, guidance and review decisions are unchanged. Pronunciation
does not affect selection, completion, uploads, XP, Learning Journey or notifications.
No microphone/location permissions, recordings, paid APIs, generated audio files,
Storage objects or hosted speech services are added.

## Platform limits and release

- On physical iPhones, Expo documents that speech may be inaudible in silent mode.
  Turn silent mode off and check media volume/output (including Bluetooth).
- Voice availability, pronunciation quality and perceived speed vary by OS/engine.
  Users may need to download a language voice in system settings. System engines
  may require connectivity for some voices; this is not an offline guarantee.
- Web depends on browser speech-synthesis support, voice loading and user-gesture
  policies. Missing services or delayed voices show an error and allow retry.
- OS interruptions can stop speech. Feedback confirms the engine lifecycle, not
  that the listener actually heard sound. No custom audio-session policy is imposed.

A new native TestFlight build is required because `expo-speech` is newly linked;
Build 3 cannot acquire this native module through a JavaScript-only change. No
Supabase deployment, EAS configuration, signing credential or infrastructure change
is required. No build has been started and no commit/push performed.

Physical acceptance still needs English/French accent checks, both speeds, silent
mode/volume/Bluetooth, missing/downloading voices, rapid taps across words,
backgrounding/navigation/account switching, VoiceOver/TalkBack, narrow screens and
web browser testing. Production export is not a device audio test.

## Verification

Tests cover voice/language selection, regional fallback, both speeds, unknown
languages, missing voices, stop/discovery/
speech errors, rapid replacement, stale callbacks, cancellation, timeouts, accessible
controls, screen wiring, historical language parsing and the existing RLS read.

December 20 local verification:

- `npm run check`: TypeScript, lint, formatting and **1,162 tests / 103 suites** pass.
- `npm run doctor`: **20/20**; `npx expo install --check`: compatible.
- Production `npm run export:check -- --clear --source-maps`: iOS, Android and web pass.
- `npm run db:test:past-words`: existing lifecycle and new owner-only language-read
  assertions pass against local Supabase only.
- `node --test scripts/audit-policy.test.mjs`: **22/22** pass.
- `node scripts/audit-policy.mjs --scope unsigned-ci --bundles dist`: passes,
  **0 critical / 0 high / 23 existing moderate findings** reported. No exceptions
  added; only the reviewed package/lock fingerprints and review date changed.
- Credential scan passes, including both decoded Hermes bundles; `git diff --check` passes.
- Existing notification edits and saved vocabulary review progress remain unchanged.

Reference: [Expo SDK 58 Speech](https://docs.expo.dev/versions/v58.0.0/sdk/speech/).

## Changed files

- `package.json`, `package-lock.json`: add only `expo-speech ~58.0.4`.
- `scripts/audit-exceptions.json`: reviewed dependency fingerprints/date only; no exceptions.
- `src/features/pronunciation/{playback.ts,pronunciation-button.tsx,vocabulary-pronunciation.tsx}`:
  shared playback, accessible controls and snapshot-language resolution.
- `src/services/pronunciation.ts`: on-demand owner-protected assignment language read.
- `src/services/{challenges,vocabulary}.ts`: retain language IDs already returned by existing RPCs.
- `src/features/challenges/today-screen.tsx`, `src/features/past-words/past-word-card.tsx`,
  `src/features/vocabulary/vocabulary-screen.tsx`, `src/features/explore/{concept-screen,word-results}.tsx`,
  `src/features/photos/photo-preview.tsx`: add the shared control outside navigation targets.
- New `tests/pronunciation.test.ts`, `tests/pronunciation-ui.test.tsx`,
  `tests/pronunciation-service.test.ts`; expanded challenge/vocabulary/Past Words/screen tests.
  The existing camera-background test now broadcasts to all mounted AppState listeners,
  matching React Native rather than keeping only the last registered listener. Its
  camera-unmount/resume assertions remain unchanged.
- `scripts/test-past-words-integration.mjs`: verify the existing language read is owner-only.
- This runbook. Previously uncommitted notification work remains separate and unchanged.
