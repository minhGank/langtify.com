// Pure local review operations. No Supabase or hosted execution capability.
import { validateManifest, normalize, LEVELS } from './vocabulary-manifest.mjs';
import { validateGuidance, meaningHash } from './vocabulary-guidance.mjs';
import {
  digest,
  reviewHash,
  validateOwnerReview,
  vocabularyHash,
  photoReviewHash,
} from './vocabulary-catalog.mjs';
import { upgradeReview, syncPhotography } from './vocabulary-review-scopes.mjs';
const clean = (s) => normalize(s).replace(/^(le|la|les|l|un|une|des|the|a|an) /, '');
const words = (c, lang) =>
  [c.terms[lang].lemma, c.terms[lang].display, ...c.terms[lang].aliases].map(clean);
export function duplicateReasons(c, others) {
  return others.flatMap((other) => {
    const reasons = [];
    if (c.concept_key === other.concept_key) reasons.push('same concept key');
    if (normalize(c.definition) === normalize(other.definition)) reasons.push('same definition');
    for (const lang of ['en', 'fr'])
      if (words(c, lang).some((w) => words(other, lang).includes(w)))
        reasons.push(`${lang} term/alias overlap`);
    return reasons.length ? [`${other.concept_key}: ${reasons.join(', ')}`] : [];
  });
}
export function initialReview(manifest, guidance, grammar) {
  return {
    schema_version: 2,
    vocabularyEvidence: {},
    guidanceDecisions: {},
    guidanceFlags: {},
    guidanceConflicts: {},
    source_sha256: digest({ manifest, guidance, grammar }),
    revision: 0,
    cursor: manifest.concepts[0].concept_key,
    filter: 'all',
    reviewer: 'Project owner',
    manifest: structuredClone(manifest),
    guidance: structuredClone(guidance),
    grammar: structuredClone(grammar),
    decisions: {},
    history: [],
  };
}
export function reviewValidation(state, options, active) {
  const validation = validateManifest(state.manifest, {
    ...options,
    grammar: state.grammar,
    collection: true,
  });
  return {
    ...validation,
    errors: [...validation.errors, ...validateGuidance(state.manifest, state.guidance)],
    duplicates: Object.fromEntries(
      state.manifest.concepts.map((c) => [
        c.concept_key,
        duplicateReasons(c, active)
          .map((r) => `Active catalog — ${r}`)
          .concat(
            duplicateReasons(
              c,
              state.manifest.concepts.filter((p) => p !== c),
            ).map((r) => `Candidate batch — ${r}`),
          ),
      ]),
    ),
  };
}
function exactKeys(value, keys) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).sort().join(',') !== [...keys].sort().join(',')
  )
    throw Error('Unexpected edit fields.');
}
export function changeReview(current, request, options, active, now = new Date().toISOString()) {
  if (request.revision !== current.revision)
    throw Error('STALE: another tab changed this review. Reload before continuing.');
  const state = structuredClone(upgradeReview(current, now));
  const concept = state.manifest.concepts.find((c) => c.concept_key === request.key);
  if (!concept) throw Error('Unknown concept.');
  const localized = state.guidance.concepts.find((g) => g.concept_key === concept.concept_key);
  if (request.action === 'navigate') {
    if (!['all', 'unresolved', 'guidance_pending'].includes(request.filter))
      throw Error('Invalid filter.');
    state.cursor = request.key;
    state.filter = request.filter;
  } else if (['keep_guidance', 'adopt_guidance'].includes(request.action)) {
    const conflicts = state.guidanceConflicts[request.key] || [];
    if (!conflicts.length) throw Error('No preserved guidance edits to reconcile.');
    if (request.action === 'adopt_guidance') {
      for (const x of conflicts) localized.locales[x.locale][x.field] = x.proposed;
      syncPhotography(concept, localized);
    }
    state.history.push({
      action: request.action,
      key: request.key,
      at: now,
      preserved_edits: conflicts,
    });
    state.guidanceConflicts[request.key] = [];
    state.guidanceDecisions[request.key] = { decision: 'pending', at: now };
  } else if (request.action === 'guidance_approved') {
    if (state.guidanceConflicts[request.key]?.length)
      throw Error('Resolve preserved guidance edits first.');
    if (state.guidanceFlags[request.key]?.status === 'impractical')
      throw Error('No practical photo opportunity identified. Edit the guidance before approving.');
    if (
      state.guidanceFlags[request.key]?.status === 'conditional' &&
      (request.practicality_confirmed !== true || !request.note?.trim())
    )
      throw Error('Confirm a practical everyday opportunity and record a short explanation.');
    if (
      typeof request.reviewer !== 'string' ||
      !request.reviewer.trim() ||
      request.reviewer.length > 120 ||
      typeof request.note !== 'string' ||
      request.note.length > 2000
    )
      throw Error('Enter a reviewer and a valid note.');
    const errors = reviewValidation(state, options, active).errors;
    if (errors.length) throw Error(errors.join('\n'));
    const d = {
      concept_key: request.key,
      scope: 'photo_guidance',
      decision: 'approved',
      reviewer: request.reviewer.trim(),
      note: request.note.trim(),
      at: now,
      content_sha256: photoReviewHash(concept, localized),
    };
    state.guidanceDecisions[request.key] = d;
    state.history.push(d);
  } else if (request.action === 'edit') {
    const oldVocabulary = vocabularyHash(concept);
    const oldGuidance = digest(localized);

    exactKeys(request.edit, ['terms', 'locales']);
    exactKeys(request.edit.terms, ['en', 'fr']);
    exactKeys(request.edit.locales, ['en', 'fr']);
    for (const lang of ['en', 'fr']) {
      const t = request.edit.terms[lang];
      exactKeys(t, ['lemma', 'display', 'cefr', 'grammar']);
      if (![...LEVELS, null].includes(t.cefr)) throw Error('Invalid CEFR.');
      const old = concept.terms[lang];
      concept.terms[lang] = {
        ...old,
        ...t,
        cefr_review_band: t.cefr === null ? old.cefr_review_band || 'A2' : null,
        cefr_rationale:
          t.cefr === old.cefr
            ? old.cefr_rationale
            : 'Provisional owner estimate entered in the local reviewer; no independent certification.',
      };
      exactKeys(request.edit.locales[lang], [
        'primary_idea',
        'representation_mode',
        'alternative_idea',
        'alternative_mode',
        'accessibility_guidance',
        'safety_guidance',
      ]);
      localized.locales[lang] = {
        ...request.edit.locales[lang],
        review: { status: 'draft', reviewer: null, reviewed_at: null },
      };
    }
    syncPhotography(concept, localized);
    // Grammar supplied by the owner is metadata, not an independently verified lexicon.
    const fr = concept.terms.fr;
    state.grammar.forms[fr.lemma] = { ...fr.grammar, part_of_speech: concept.part_of_speech };
    const errors = reviewValidation(state, options, active).errors;
    if (errors.length) throw Error(errors.join('\n'));
    if (oldVocabulary !== vocabularyHash(concept)) {
      state.decisions[request.key] = { decision: 'pending', at: now };
      delete state.vocabularyEvidence[request.key];
    }
    if (oldGuidance !== digest(localized) || oldVocabulary !== vocabularyHash(concept)) {
      state.guidanceDecisions[request.key] = { decision: 'pending', at: now };
      if (
        oldGuidance !== digest(localized) &&
        state.guidanceFlags[request.key]?.status === 'impractical'
      )
        state.guidanceFlags[request.key].status = 'conditional';
    }
    state.history.push({
      key: request.key,
      action: 'edit',
      at: now,
      content_sha256: reviewHash(concept, localized),
    });
  } else {
    if (!['approved', 'rejected', 'skipped'].includes(request.action))
      throw Error('Unknown action.');
    if (
      typeof request.reviewer !== 'string' ||
      !request.reviewer.trim() ||
      request.reviewer.length > 120
    )
      throw Error('Enter your reviewer name.');
    if (typeof request.note !== 'string' || request.note.length > 2000)
      throw Error('Review note is too long.');
    if (request.action === 'approved') {
      const result = reviewValidation(state, options, active);
      if (result.errors.length) throw Error(result.errors.join('\n'));
      if (result.duplicates[request.key].length)
        throw Error('Duplicate blocked: ' + result.duplicates[request.key].join('; '));
      if (
        !['en', 'fr'].every((l) => LEVELS.includes(concept.terms[l].cefr) && localized.locales[l])
      )
        throw Error('Both translations, CEFR levels and guidance locales are required.');
    }
    const decision = {
      concept_key: request.key,
      decision: request.action,
      reviewer: request.reviewer.trim(),
      note: request.note.trim(),
      at: now,
      scope: 'vocabulary',
      content_sha256: vocabularyHash(concept),
    };
    state.reviewer = decision.reviewer;
    state.decisions[request.key] = decision;
    state.vocabularyEvidence[request.key] = {
      concept_key: request.key,
      scope: 'vocabulary',
      content_sha256: vocabularyHash(concept),
      decision_sha256: digest(decision),
    };
    state.history.push(decision);
  }
  state.revision++;
  return state;
}
export function exportReview(state, options, active, now = new Date().toISOString()) {
  const keys = state.manifest.concepts
    .filter(
      (c) =>
        state.decisions[c.concept_key]?.decision === 'approved' &&
        state.guidanceDecisions[c.concept_key]?.decision === 'approved' &&
        !state.guidanceConflicts[c.concept_key]?.length &&
        state.guidanceFlags[c.concept_key]?.status !== 'impractical',
    )
    .map((c) => c.concept_key);
  if (!keys.length)
    throw Error(
      'Approve vocabulary and photo guidance separately for at least one concept before exporting.',
    );
  const manifest = {
    ...state.manifest,
    status: 'draft',
    expected_concepts: keys.length,
    concepts: state.manifest.concepts.filter((c) => keys.includes(c.concept_key)),
  };
  const guidance = {
    ...state.guidance,
    concepts: state.guidance.concepts.filter((g) => keys.includes(g.concept_key)),
  };
  const result = reviewValidation({ ...state, manifest, guidance }, options, active);
  if (result.errors.length || Object.values(result.duplicates).some((d) => d.length))
    throw Error('Export blocked by validation or duplicates.');
  const ownerReview = {
    schema_version: 2,
    kind: 'local_owner_review',
    exported_at: now,
    independent_linguistic_certification: false,
    independent_accessibility_certification: false,
    content_sha256: digest({ manifest, guidance }),
    decisions: keys.map((k) => state.decisions[k]),
    vocabulary_evidence: keys.map((k) => state.vocabularyEvidence[k]),
    guidance_decisions: keys.map((k) => state.guidanceDecisions[k]),
  };
  const errors = validateOwnerReview(manifest, guidance, ownerReview);
  if (errors.length) throw Error(errors.join('\n'));
  return {
    schema_version: 1,
    kind: 'langtify_review_bundle',
    manifest,
    guidance,
    grammar: state.grammar,
    ownerReview,
    approval: {
      schema_version: 1,
      scope: 'concept_identity_and_meaning',
      manifest_version: manifest.version,
      approved_by: 'project_owner',
      approved_at: now.slice(0, 10),
      concepts: manifest.concepts.map((c) => ({
        concept_key: c.concept_key,
        meaning_sha256: meaningHash(c),
      })),
    },
    validation: {
      coverage: result.coverage,
      readiness: result.readiness,
      remaining_release_blockers: result.blockers.filter(
        (b) => b.includes('no feasible') || b.includes('CEFR unresolved'),
      ),
    },
  };
}
