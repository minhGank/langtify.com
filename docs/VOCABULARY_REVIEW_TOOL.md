# Local vocabulary review

Start from the repository root:

```sh
npm run vocabulary:review
```

Open **http://127.0.0.1:4318**. This is a separate Node web tool, not an Expo route.
It has no Supabase credentials, database connection, import or activation endpoint.
It binds only to the loopback address. No extra packages or services are required.

## Try the sample

The default sample contains six existing v0.1 draft meanings (table, sofa, blanket,
mirror, clock and towel), plus the already-active BED identity to demonstrate
duplicate blocking. English/French guidance is local sample copy. None is newly
approved, imported or activated by starting the tool. The active pilot files are
never edited. These sample meanings are for testing the workflow, not a proposed
return to the earlier household-only curriculum.

Enter your reviewer name and use Approve, Reject or Skip; these save immediately
and move forward when another card is available. Previous/Next revisit cards.
The unresolved filter includes remaining and skipped cards. Counts are disjoint:
remaining means undecided; skipped cards remain available for later review.

Edit enables translations, per-language CEFR and bilingual photo guidance. French
display text includes the article; grammar metadata supports nouns and non-nouns.
If you change a French lemma, check its gender/article or inflected forms too.
Save edits runs structural/grammar checks and preserves the key and definition.
Word edits require fresh vocabulary review; guidance-only edits preserve word decisions. Cancel discards only unsaved changes. The previous
decision remains in local history. Notes and source uncertainties stay visible;
Approve vocabulary records your acceptance of words and translations, not photo guidance or independent expertise.

## Resume and load another manifest

Progress, edited drafts, cursor/filter and decision history are saved to:

```text
/Applications/langtify.com/.local/vocabulary-review/<source-sha256>.json
```

This directory is Git-ignored. Files are owner-only, written atomically; the server
acknowledges a decision only after saving. Close the browser or stop with Ctrl+C,
then run the same command to resume. A changed source manifest/guidance/grammar gets
a separate progress file; previous progress is retained. A lock prevents two
servers writing one review, and revision checks reject stale browser tabs. Reload
saved progress if another tab has changed it. Do not edit the progress JSON while
the server is running. Back it up locally if you want a second copy.

For your own existing-format candidates:

```sh
npm run vocabulary:review -- \
  --manifest /absolute/path/candidates.json \
  --guidance /absolute/path/candidate-guidance.json \
  --grammar /absolute/path/french-grammar.json
```

Use schema_version 2 and the existing manifest/localized-guidance structures.
Collections may contain 1–600 concepts and need not cover all nine categories.
The default fixed 60-concept pilot validator is unchanged. `--grammar` is optional
for words covered by the combined existing grammar baselines; new lemmas need
their metadata supplied. Metadata is not a claim of independent lexical review.
`--port 4319` changes the local port; `--data-dir /local/path` relocates progress.
Only trusted local paths are accepted from the startup command, never the browser.

## Export and existing import pipeline

Export approved downloads `vocabulary-review.bundle.json` with:

- `manifest`: existing-format manifest containing **only currently approved** cards;
- `guidance`: matching English/French photo guidance;
- `grammar`: the review's grammar metadata;
- `approval`: content-bound identity/meaning approval;
- `ownerReview`: reviewer, timestamp, note and content hashes per approved card,
  explicitly denying independent linguistic/accessibility certification;
- `validation`: coverage estimates and remaining coverage/CEFR release limitations.

The manifest's independent-review fields remain draft/unset; owner evidence is
separate. Changes invalidate only the affected approval scope. No rejected, skipped, undecided or photo-unreviewed concept is exported. Export reruns validation and duplicate detection.
An empty approved set or stale evidence fails rather than emitting a release file.

The existing **offline** catalog planner accepts the bundle:

```sh
node scripts/import-vocabulary-catalog.mjs \
  --review-bundle /absolute/path/vocabulary-review.bundle.json \
  --snapshot /absolute/path/read-only-catalog.json \
  --project-ref ssuyyrfncvyqsgkirvpq \
  --reconciliation /absolute/path/target-reconciliation.json \
  --mode inactive-staging
```

This command only plans against supplied files; it neither connects nor writes to
Supabase. Existing target reconciliation, UUID/conflict checks, migration checks,
inactive inserts and hash-bound SQL generation remain intact. Owner evidence
satisfies missing editorial-record checks only for its exact content. Structural
errors, incomplete translations, missing locales and coverage shortages still
block where applicable. Default release-reviewed planning retains coverage gates.
Exporting or approving a card is not permission to deploy or activate it.

## Duplicate and safety boundaries

Every approval/export compares against the checked-in active 60-concept pilot and
the candidate batch: keys, normalized definitions, bilingual labels and aliases.
The existing seed exclusions and grammar/guidance validators also run. A known
collision cannot be approved or exported. This is an offline baseline, not a live
hosted catalog check. Differently worded synonyms or overlapping meanings still
need your judgment and the existing target reconciliation before an eventual import.

The server checks Host/Origin and a per-process request token, serves only three
fixed UI assets and escapes candidate text through DOM text/value APIs. It does
not read environment files. No cloud sync or telemetry is added.

## Verification

`scripts/tests/vocabulary-review.test.mjs` covers decisions, edit invalidation,
duplicates, approved-only exports, existing planner compatibility, restart
persistence, filesystem permissions, stale tabs, request protections, browser DOM
controls and HTML-injection resistance. It runs through `npm run check` as well.
HTTP tests use disposable local directories and loopback servers only. Browser
automation was unavailable in the implementation session; visual browser acceptance
remains a manual check. No hosted data was changed.

## New 300-concept queue

Use `npm run vocabulary:review:300` to open the separate v0.4.0 draft collection
on the same loopback URL. Stop the previous server first, then reload the browser.
It starts with 300 undecided cards and preserves the sample's separate progress.
See [the queue notes](../data/vocabulary/review-300/README.md) for provisional CEFR
counts, semantic boundaries and source files. Nothing is automatically approved.

## Separate word and photo approval (current workflow)

**Approve vocabulary** covers the vocabulary meaning and translations; CEFR remains
provisional. **Approve photo guidance** is an independent decision about the bilingual
photo instructions. The top counts are vocabulary decisions; photo progress is shown
separately. “Photo guidance needs review” includes already-approved words.

Guidance-only edits no longer clear a vocabulary decision. Word/meaning changes
invalidate the vocabulary evidence and any dependent photo approval. A release export
contains only concepts with both approvals and valid content hashes; it never treats
word approval as photo approval. Historical local exports without separate guidance
evidence must be re-exported after review. No independent certification is claimed.

The 300 queue loads `guidance-refresh.v1.json` as the current guidance revision over
its immutable v0.4.0 source. The original source files remain solely as the baseline
for identifying user edits and retaining the same progress-file identity. Launch
with `npm run vocabulary:review:300` to apply this revision. It is not a new queue.

On first load, the server validates existing evidence, saves an owner-only
`.before-guidance-<random>.bak` beside the progress file and migrates its scopes in
place. Original decisions, notes, history, cursor and word edits remain intact.
A restart does not apply the refresh again or clear later photo decisions.

The refresh uses a field-by-field comparison with the original source. User-edited
photo fields stay intact; a rewritten proposal appears beside them. “Keep my edits”
or “Use rewritten suggestions” explicitly resolves that conflict, with preserved
text recorded in local history. Neither choice approves guidance automatically.

Impractical ideas cannot be photo-approved until edited to offer a real opportunity.
Conditional ideas require confirmation and a short note about the practical context.
These flags do not reject or unapprove the vocabulary itself. No staged scenes,
props, artificial symbolism or manufactured situations are requested in the current
revision. Any older vocabulary editorial notes about hypothetical examples are
historical; the current photo instructions and practicality flags govern review.
