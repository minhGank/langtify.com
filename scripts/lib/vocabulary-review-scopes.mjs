// Local review migration only. Never creates a new approval from a guidance refresh.
import { digest, reviewHash, vocabularyHash } from './vocabulary-catalog.mjs';
export function upgradeReview(current, now = new Date().toISOString()) {
  if (current.schema_version === 2) return current;
  if (current.schema_version !== 1) throw Error('Unsupported saved review version.');
  const state = structuredClone(current);
  state.vocabularyEvidence = {};
  state.guidanceDecisions = {};
  state.guidanceFlags = {};
  state.guidanceConflicts = {};
  for (const c of state.manifest.concepts) {
    const d = state.decisions[c.concept_key];
    if (!d || d.decision !== 'approved') continue;
    const g = state.guidance.concepts.find((g) => g.concept_key === c.concept_key);
    if (d.content_sha256 !== reviewHash(c, g))
      throw Error('Stale legacy approval; review was not changed.');
    state.vocabularyEvidence[c.concept_key] = {
      concept_key: c.concept_key,
      content_sha256: vocabularyHash(c),
      decision_sha256: digest(d),
      scope: 'vocabulary',
      provenance:
        'Existing owner decision re-scoped by explicit owner clarification; no photo approval inferred.',
    };
  }
  state.schema_version = 2;
  state.revision++;
  state.history.push({ action: 'separate_approval_scopes', at: now, previous_schema_version: 1 });
  return state;
}
export function syncPhotography(c, g) {
  const en = g.locales.en;
  Object.assign(c.photography, {
    guidance: en.primary_idea,
    mode: en.representation_mode,
    alternative: en.alternative_idea,
    alternative_mode: en.alternative_mode,
    accessibility: en.accessibility_guidance,
    safety: en.safety_guidance,
  });
}
export function refreshGuidance(current, files, refresh, now = new Date().toISOString()) {
  if (
    refresh?.schema_version !== 1 ||
    refresh.base_source_sha256 !== current.source_sha256 ||
    !Array.isArray(refresh.entries) ||
    refresh.entries.length !== current.manifest.concepts.length ||
    new Set(refresh.entries.map((e) => e.concept_key)).size !== current.manifest.concepts.length ||
    refresh.entries.some(
      (e) => !current.manifest.concepts.some((c) => c.concept_key === e.concept_key),
    )
  )
    throw Error('Guidance refresh does not match this exact review source.');
  const hash = digest(refresh);
  if (current.guidanceRefresh?.sha256 === hash) return current;
  if (current.guidanceRefresh)
    throw Error('A different refresh is already applied; explicit reconciliation required.');
  const state = structuredClone(current);
  for (const entry of refresh.entries) {
    const key = entry.concept_key;
    if (
      !['practical', 'conditional', 'impractical'].includes(entry.practicality) ||
      (entry.practicality !== 'practical' && !entry.reason)
    )
      throw Error('Invalid practicality assessment.');
    const c = state.manifest.concepts.find((c) => c.concept_key === key);
    const g = state.guidance.concepts.find((g) => g.concept_key === key);
    const base = files.guidance.concepts.find((g) => g.concept_key === key);
    const conflicts = [];
    for (const lang of ['en', 'fr']) {
      if (!entry.locales?.[lang]) throw Error('Both refresh locales are required.');
      for (const field of Object.keys(entry.locales[lang]).filter((f) => f !== 'review')) {
        if (digest(g.locales[lang][field]) === digest(base.locales[lang][field]))
          g.locales[lang][field] = entry.locales[lang][field];
        else
          conflicts.push({
            locale: lang,
            field,
            preserved: g.locales[lang][field],
            proposed: entry.locales[lang][field],
          });
      }
      g.locales[lang].review = { status: 'draft', reviewer: null, reviewed_at: null };
    }
    // Mode pairs are linked by the existing validator. Preserve both on an edit conflict.
    for (const field of ['representation_mode', 'alternative_mode']) {
      const conflict = conflicts.find((x) => x.field === field);
      if (conflict) for (const lang of ['en', 'fr']) g.locales[lang][field] = conflict.preserved;
    }
    syncPhotography(c, g);
    state.guidanceFlags[key] = { status: entry.practicality, reason: entry.reason };
    state.guidanceConflicts[key] = conflicts;
    state.guidanceDecisions[key] = {
      decision: 'pending',
      at: now,
      reason: 'Rewritten guidance needs explicit owner review.',
    };
  }
  state.guidanceRefresh = { revision: refresh.revision, sha256: hash, at: now };
  state.revision++;
  state.history.push({
    action: 'refresh_photo_guidance',
    at: now,
    refresh_sha256: hash,
    concepts: refresh.entries.length,
    preserved_user_fields: Object.values(state.guidanceConflicts).reduce((n, c) => n + c.length, 0),
  });
  return state;
}
