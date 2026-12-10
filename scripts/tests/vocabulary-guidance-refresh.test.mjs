import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, readdirSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadReviewFiles, createReviewServer } from '../vocabulary-review-server.mjs';
import {
  initialReview,
  changeReview,
  reviewValidation,
  exportReview,
} from '../lib/vocabulary-review.mjs';
import {
  upgradeReview,
  refreshGuidance,
  syncPhotography,
} from '../lib/vocabulary-review-scopes.mjs';
import {
  digest,
  reviewHash,
  vocabularyHash,
  validateOwnerReview,
} from '../lib/vocabulary-catalog.mjs';
const b = 'data/vocabulary/review-300/';
const files = loadReviewFiles({
  manifestPath: b + 'manifest.v0.4.0.json',
  guidancePath: b + 'guidance.v0.4.0.json',
  grammarPath: b + 'grammar.v0.4.0.json',
  guidanceRefreshPath: b + 'guidance-refresh.v1.json',
});
const active = JSON.parse(readFileSync('data/vocabulary/pilot.v0.2.0.json')).concepts;
function legacy() {
  const s = initialReview(files.manifest, files.guidance, files.grammar);
  s.schema_version = 1;
  for (const k of ['vocabularyEvidence', 'guidanceDecisions', 'guidanceFlags', 'guidanceConflicts'])
    delete s[k];
  for (const [key, decision] of [
    ['RECEIPT', 'approved'],
    ['BEE', 'rejected'],
    ['FOLD', 'skipped'],
  ]) {
    const c = s.manifest.concepts.find((c) => c.concept_key === key),
      g = s.guidance.concepts.find((g) => g.concept_key === key);
    const d = {
      concept_key: key,
      decision,
      reviewer: 'Synthetic owner',
      note: 'Existing decision',
      at: '2026-11-02T10:00:00.000Z',
      content_sha256: reviewHash(c, g),
    };
    s.decisions[key] = d;
    s.history.push(d);
  }
  s.revision = 8;
  s.cursor = 'FOLD';
  s.filter = 'unresolved';
  return s;
}
const apply = (s) => refreshGuidance(upgradeReview(s), files, files.refresh);
function action(s, key, action, extra = {}) {
  return changeReview(
    s,
    {
      revision: s.revision,
      key,
      action,
      reviewer: 'Synthetic owner',
      note: 'Real everyday opportunity confirmed for test only',
      ...extra,
    },
    files.options,
    active,
  );
}
function edit(s, key) {
  const c = s.manifest.concepts.find((c) => c.concept_key === key),
    g = s.guidance.concepts.find((g) => g.concept_key === key);
  return {
    terms: Object.fromEntries(
      ['en', 'fr'].map((l) => [
        l,
        Object.fromEntries(
          ['lemma', 'display', 'cefr', 'grammar'].map((k) => [k, structuredClone(c.terms[l][k])]),
        ),
      ]),
    ),
    locales: Object.fromEntries(
      ['en', 'fr'].map((l) => {
        const v = structuredClone(g.locales[l]);
        delete v.review;
        return [l, v];
      }),
    ),
  };
}
test('all 300 bilingual refreshes use authentic opportunities, retain vocabulary and need explicit photo review', () => {
  const old = legacy(),
    s = apply(old),
    v = reviewValidation(s, files.options, active);
  assert.deepEqual(v.errors, []);
  assert.deepEqual(Object.values(v.duplicates).flat(), []);
  assert.deepEqual(s.decisions, old.decisions);
  assert.deepEqual(s.history.slice(0, old.history.length), old.history);
  assert.equal(s.cursor, old.cursor);
  assert.equal(s.filter, old.filter);
  assert.deepEqual(s.grammar, old.grammar);
  assert.equal(s.manifest.concepts.length, 300);
  assert.equal(Object.keys(s.guidanceDecisions).length, 300);
  for (const c of s.manifest.concepts) {
    const orig = old.manifest.concepts.find((x) => x.concept_key === c.concept_key);
    assert.equal(vocabularyHash(c), vocabularyHash(orig));
    assert.deepEqual(c.editorial, orig.editorial);
    assert.equal(s.guidanceDecisions[c.concept_key].decision, 'pending');
    const g = s.guidance.concepts.find((g) => g.concept_key === c.concept_key),
      prior = old.guidance.concepts.find((g) => g.concept_key === c.concept_key);
    for (const l of ['en', 'fr']) {
      assert.notEqual(g.locales[l].primary_idea, prior.locales[l].primary_idea);
      assert.notEqual(g.locales[l].alternative_idea, prior.locales[l].alternative_idea);
      assert.doesNotMatch(
        g.locales[l].primary_idea,
        /\b(?:stage|staged|toy|props|paper model|figurine|maquette)\b/i,
      );
      assert.equal(g.locales[l].review.status, 'draft');
    }
  }
  assert.equal(Object.values(s.guidanceFlags).filter((f) => f.status !== 'practical').length, 56);
  assert.throws(() => exportReview(s, files.options, active), /photo guidance separately/);
  assert.equal(apply(s), s, 'restart does not reapply or invalidate later reviews');
  const stale = legacy();
  stale.decisions.RECEIPT.content_sha256 = 'tampered';
  assert.throws(() => apply(stale), /Stale legacy/);
  assert.throws(
    () => refreshGuidance(s, files, { ...files.refresh, revision: 'changed' }),
    /different refresh/,
  );
});
test('refresh preserves edited translations, CEFR, guidance fields, notes and pending decisions', () => {
  const old = legacy();
  const c = old.manifest.concepts.find((c) => c.concept_key === 'RECEIPT');
  const g = old.guidance.concepts.find((g) => g.concept_key === 'RECEIPT');
  c.terms.en.cefr = 'B1';
  c.terms.en.lemma = 'purchase receipt';
  c.terms.en.display = 'purchase receipt';
  g.locales.fr.primary_idea = 'Mon texte personnel conservé.';
  syncPhotography(c, g);
  old.decisions.RECEIPT = { decision: 'pending', at: '2026-11-02T11:00:00.000Z' };
  old.history.push({ action: 'edit', key: 'RECEIPT', note: 'User note retained' });
  const s = apply(old);
  assert.deepEqual(s.decisions, old.decisions);
  assert.deepEqual(s.manifest.concepts.find((c) => c.concept_key === 'RECEIPT').terms, c.terms);
  assert.equal(
    s.guidance.concepts.find((g) => g.concept_key === 'RECEIPT').locales.fr.primary_idea,
    'Mon texte personnel conservé.',
  );
  assert.equal(s.guidanceConflicts.RECEIPT.length, 1);
  assert.match(s.guidanceConflicts.RECEIPT[0].proposed, /Photographiez votre ticket/);
  assert.throws(() => action(s, 'RECEIPT', 'guidance_approved'), /Resolve/);
  const kept = action(s, 'RECEIPT', 'keep_guidance');
  assert.equal(
    kept.guidance.concepts.find((g) => g.concept_key === 'RECEIPT').locales.fr.primary_idea,
    'Mon texte personnel conservé.',
  );
  assert.deepEqual(kept.decisions, old.decisions);
  const adopted = action(s, 'RECEIPT', 'adopt_guidance');
  assert.notEqual(
    adopted.guidance.concepts.find((g) => g.concept_key === 'RECEIPT').locales.fr.primary_idea,
    'Mon texte personnel conservé.',
  );
  assert.equal(
    adopted.history.at(-1).preserved_edits[0].preserved,
    'Mon texte personnel conservé.',
  );
});
test('guidance edits preserve word approval, word edits invalidate it, and export binds both scopes', () => {
  let s = apply(legacy());
  const d = structuredClone(s.decisions.RECEIPT);
  s = action(s, 'RECEIPT', 'guidance_approved');
  let bundle = exportReview(s, files.options, active);
  assert.equal(bundle.manifest.concepts.length, 1);
  assert.deepEqual(bundle.ownerReview.decisions[0], d);
  assert.deepEqual(validateOwnerReview(bundle.manifest, bundle.guidance, bundle.ownerReview), []);
  const patch = edit(s, 'RECEIPT');
  patch.locales.fr.primary_idea = 'Photographiez votre ticket réel sans donnée privée.';
  s = action(s, 'RECEIPT', 'edit', { edit: patch });
  assert.deepEqual(s.decisions.RECEIPT, d);
  assert.equal(s.guidanceDecisions.RECEIPT.decision, 'pending');
  assert.throws(() => exportReview(s, files.options, active), /photo guidance separately/);
  s = action(s, 'RECEIPT', 'guidance_approved');
  bundle = exportReview(s, files.options, active);
  bundle.ownerReview.guidance_decisions[0].content_sha256 = 'bad';
  assert.ok(validateOwnerReview(bundle.manifest, bundle.guidance, bundle.ownerReview).length);
  const wordEdit = edit(s, 'RECEIPT');
  wordEdit.terms.en.cefr = 'B1';
  s = action(s, 'RECEIPT', 'edit', { edit: wordEdit });
  assert.equal(s.decisions.RECEIPT.decision, 'pending');
  assert.equal(s.guidanceDecisions.RECEIPT.decision, 'pending');
  assert.throws(() => action(s, 'ENVY', 'guidance_approved'), /No practical/);
  assert.throws(() => action(s, 'HEDGEHOG', 'guidance_approved'), /Confirm a practical/);
});
test('server upgrades an existing review in place, backs it up owner-only, and restarts without wiping decisions', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'review-refresh-'));
  const old = legacy(),
    path = join(dataDir, old.source_sha256 + '.json');
  const bytes = JSON.stringify(old);
  writeFileSync(path, bytes, { mode: 0o600 });
  let app;
  const close = async () => {
    if (app) {
      app.server.closeAllConnections();
      await new Promise((r) => app.server.close(r));
      app = null;
    }
  };
  try {
    app = createReviewServer({ files, dataDir, port: 0 });
    let port = await app.listen();
    let res = await (await fetch(`http://127.0.0.1:${port}/api/state`)).json();
    assert.deepEqual(res.decisions, old.decisions);
    assert.equal(res.schema_version, 2);
    assert.equal(app.statePath, path);
    const backup = readdirSync(dataDir).find((f) => f.endsWith('.bak'));
    assert.ok(backup);
    assert.equal(readFileSync(join(dataDir, backup), 'utf8'), bytes);
    assert.equal(statSync(join(dataDir, backup)).mode & 0o777, 0o600);
    const first = readFileSync(path, 'utf8');
    await close();
    app = createReviewServer({ files, dataDir, port: 0 });
    port = await app.listen();
    res = await (await fetch(`http://127.0.0.1:${port}/api/state`)).json();
    assert.deepEqual(res.decisions, old.decisions);
    assert.equal(readFileSync(path, 'utf8'), first);
    assert.equal(readdirSync(dataDir).filter((f) => f.endsWith('.bak')).length, 1);
    assert.equal(
      digest(res.vocabularyEvidence.RECEIPT.decision_sha256),
      digest(digest(old.decisions.RECEIPT)),
    );
  } finally {
    await close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
