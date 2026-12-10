# 300-concept local review queue — v0.4.0

Created 2026-11-02. **All entries are unapproved AI-authored editorial drafts.**
There are 300 concepts, 600 primary terms and 600 localized guidance entries.
Nothing in this directory is an import, activation or independent certification.
The existing active pilot and existing review decisions are not edited.

## Open and resume

From the repository root, stop any previous local review server with Ctrl+C, then:

```sh
npm run vocabulary:review:300
```

Open <http://127.0.0.1:4318> and reload an already-open tab. The page should show
**300 remaining** before you make decisions. The queue interleaves the nine
categories so that review does not begin with 50 household objects.

Each source bundle has its own persistent file under `.local/vocabulary-review/`.
The earlier sample progress remains separate. To revisit it, stop this server and
run `npm run vocabulary:review`. Switching queues does not clear decisions.
Do not run two servers on port 4318 at once. Export is local and approved-only.

## Source files

- `manifest.v0.4.0.json`: current schema v2; 300 meanings and 600 terms.
- `guidance.v0.4.0.json`: matching English and French instructions, schema v1.
- `grammar.v0.4.0.json`: authored French noun/verb/adjective metadata, schema v2.
  This supplies the validator's lexical input; it is **not** an independent
  dictionary or external grammar certification.

Definitions and guidance are original draft copy. Canadian English and standard
Metropolitan French are primary. Regional aliases are sense-qualified where useful.
Every level is estimated separately by language. The limited dictionary sense
spot-checks are recorded only on the relevant cards; they do not validate all 600
terms or certify CEFR levels. No independent human review is claimed.

## Current photo guidance revision

`guidance-refresh.v1.json` replaces all 300 concepts’ bilingual photo instructions
in the running review queue, including approved words. The v0.4.0 files are retained
as the immutable merge baseline, not the current photo suggestions. No vocabulary
identity, meaning, translation or CEFR value is changed by this revision.

The new copy uses authentic everyday situations only. All **600 localized primary
ideas and 600 alternative-text slots** are rewritten. Where a practical example
cannot be given, the text says so rather than requesting a manufactured scene.
There are **27 impractical** concepts and **29 conditional** opportunities requiring
review (season/access/privacy/context); 244 have ordinary practical suggestions.

Existing vocabulary decisions are preserved; all refreshed guidance needs its own
approval. User-edited fields are preserved through three-way merging and shown next
to new suggestions if they conflict. A local backup precedes the first migration.
The Photo guidance needs review filter includes already-approved words.

## Provisional CEFR distribution

| Language |  A1 |  A2 |  B1 |  B2 |  C1 |  C2 | Total |
| -------- | --: | --: | --: | --: | --: | --: | ----: |
| English  |   5 |  40 | 115 |  88 |  46 |   6 |   300 |
| French   |  13 |  70 | 128 |  74 |  15 |   0 |   300 |

B1–C2 accounts for 255 English terms (85%) and 217 French terms (72.3%).
The six tentative English C2 candidates are **ambivalence, translucent, threadbare,
resourcefulness, serendipity and reciprocity**. Every one carries an explicit
C1-versus-C2 uncertainty note. No French C2 assignments were invented to match
English. French C1/C2 coverage remains limited; a C2 learner would need the existing
policy-v2 C1/B2 fallback. This queue does not alter that policy.

The CEFR is a framework for competence, not proof of a per-word label. See the
[Council of Europe descriptors](https://www.coe.int/en/web/common-european-framework-reference-languages/cefr-descriptors).
Actual owner-reviewed coverage depends on which cards are approved and how their
estimates change. All cards remain draft until reviewed, so these are potential
supply counts, not a production-readiness claim.

## Category balance

| Category                 | Count |
| ------------------------ | ----: |
| Everyday objects         |    50 |
| Animals and plants       |    20 |
| Actions and activities   |    50 |
| Emotions and expressions |    25 |
| Nature and weather       |    20 |
| Places and environments  |    30 |
| Social situations        |    20 |
| Visual descriptions      |    45 |
| Abstract scenes          |    40 |

Current primary examples describe naturally encountered objects, activities and
situations. “Interpretive” now means context drawn from a real experience, never
staging or symbolic props. Existing personal photos may be used. Otherwise skip a
word when an opportunity does not naturally occur. No image proves an internal
mental state or certifies a material property.

## Duplicate and editorial review

The existing validator checks the full batch, active 60 and the 36 Dev seed
exclusions. Normalized keys, definitions, bilingual terms and aliases have **zero
collision errors**. No hosted read or write is needed. The active baseline is the
checked-in `pilot.v0.2.0.json`, not a newly fetched hosted catalog.

During authoring, an insulated-bottle candidate was replaced by FUNNEL to avoid
active BOTTLE; two rain variants were replaced by EROSION and TIDE; a broad welcome
candidate was replaced by POTLUCK to avoid active GREET. Known same-sense synonyms
are aliases rather than separate concepts.

Automated lexical matching cannot prove all semantic distinctions. Cards explicitly
flag finer boundaries for owner review, including:

- Contentment versus active happiness; apprehension versus active worry.
- A ladle versus an eating spoon; a handshake versus the general act of greeting.
- Determination versus perseverance; empathy versus compassion.
- Borrow versus lend (opposite roles); barter versus exchange (specific transaction).
- Fairness versus equality; shade versus cast shadow; ambiguity versus uncertainty.
- Autonomy versus freedom; belonging versus friendship; reciprocity versus exchange.

Translation notes call out context-dependent French terms such as `envie`, `recul`,
`retenue`, `arbitrage`, `cour` and `louer`, and descriptive phrases such as
`obligation de rendre compte` and `alternance des tours`. POTLUCK retains the
bring-a-dish meaning in its definition; `repas partagé` alone is less specific.
Reject or edit a card if the distinction is not useful enough for this curriculum.
This is the existing one-step owner workflow, not an added approval stage.

## Validation

```sh
node --test scripts/tests/vocabulary-review-300.test.mjs
npm run check
npm run security:scan
```

The dataset regression uses the existing manifest/guidance/review validators,
checks exact count, bilingual completeness, exclusions, all-draft evidence and
category diversity. It also exercises an in-memory approval/export and verifies
that the old sample state is unchanged. It never writes a real review decision.
Release validation and target reconciliation still apply to any later import.
