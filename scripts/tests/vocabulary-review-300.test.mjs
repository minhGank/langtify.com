import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadReviewFiles } from '../vocabulary-review-server.mjs';
import {
  initialReview,
  reviewValidation,
  changeReview,
  exportReview,
} from '../lib/vocabulary-review.mjs';
const base = 'data/vocabulary/review-300/';
const files = loadReviewFiles({
  manifestPath: base + 'manifest.v0.4.0.json',
  guidancePath: base + 'guidance.v0.4.0.json',
  grammarPath: base + 'grammar.v0.4.0.json',
});
const active = JSON.parse(readFileSync('data/vocabulary/pilot.v0.2.0.json')).concepts;
test('300 draft concepts validate against seed, active catalog, grammar and bilingual guidance', () => {
  const state = initialReview(files.manifest, files.guidance, files.grammar);
  const result = reviewValidation(state, files.options, active);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(Object.values(result.duplicates).flat(), []);
  assert.equal(files.manifest.concepts.length, 300);
  assert.equal(new Set(files.manifest.concepts.map((c) => c.concept_key)).size, 300);
  assert.equal(files.guidance.concepts.length, 300);
  assert.equal(new Set(files.manifest.concepts.slice(0, 9).map((c) => c.category)).size, 9);
  for (const c of files.manifest.concepts) {
    assert.equal(c.editorial.status, 'draft');
    assert.equal(c.editorial.reviewer, null);
    assert.equal(c.editorial.reviewed_at, null);
    assert.match(c.editorial.concerns.join(' '), /no independent linguistic/);
    assert.ok(['en', 'fr'].every((l) => /Provisional/.test(c.terms[l].cefr_rationale)));
    const g = files.guidance.concepts.find((g) => g.concept_key === c.concept_key);
    assert.deepEqual(Object.keys(g.locales).sort(), ['en', 'fr']);
    for (const locale of Object.values(g.locales)) assert.equal(locale.review.status, 'draft');
  }
  assert.deepEqual(state.decisions, {});
  assert.ok(result.blockers.length > 0, 'unreviewed candidates must retain approval gates');
  assert.equal(result.coverage.fr.C2, 0, 'do not invent French C2 coverage');
  assert.equal(
    Object.values(result.coverage.en).reduce((a, b) => a + b, 0),
    300,
  );
  assert.equal(
    Object.values(result.coverage.fr).reduce((a, b) => a + b, 0),
    300,
  );
});
test('new queue is isolated from sample progress and exports only an explicitly reviewed card', () => {
  const old = loadReviewFiles();
  const sample = initialReview(old.manifest, old.guidance, old.grammar);
  const before = JSON.stringify(sample);
  const state = initialReview(files.manifest, files.guidance, files.grammar);
  assert.notEqual(state.source_sha256, sample.source_sha256);
  let reviewed = changeReview(
    state,
    {
      revision: 0,
      key: 'RESOURCEFULNESS',
      action: 'approved',
      reviewer: 'Synthetic test owner',
      note: 'Test only',
    },
    files.options,
    active,
    '2026-11-02T12:00:00.000Z',
  );
  assert.throws(() => exportReview(reviewed, files.options, active), /photo guidance separately/);
  reviewed = changeReview(
    reviewed,
    {
      revision: reviewed.revision,
      key: 'RESOURCEFULNESS',
      action: 'guidance_approved',
      reviewer: 'Synthetic test owner',
      note: 'Photo review only',
    },
    files.options,
    active,
  );
  const bundle = exportReview(reviewed, files.options, active);
  assert.equal(bundle.manifest.concepts.length, 1);
  assert.equal(bundle.manifest.concepts[0].concept_key, 'RESOURCEFULNESS');
  assert.equal(bundle.ownerReview.independent_linguistic_certification, false);
  assert.equal(JSON.stringify(sample), before);
  assert.deepEqual(state.decisions, {});
});
