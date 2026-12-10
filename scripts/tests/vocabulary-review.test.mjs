import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import {
  initialReview,
  changeReview,
  exportReview,
  reviewValidation,
  duplicateReasons,
} from '../lib/vocabulary-review.mjs';
import { loadReviewFiles, createReviewServer } from '../vocabulary-review-server.mjs';
import {
  buildCatalogPlan,
  catalogImportSql,
  digest,
  validateOwnerReview,
} from '../lib/vocabulary-catalog.mjs';
import { validateManifest } from '../lib/vocabulary-manifest.mjs';
import { meaningHash } from '../lib/vocabulary-guidance.mjs';
import { fixture } from './helpers/vocabulary-catalog.mjs';
const files = loadReviewFiles();
const active = JSON.parse(readFileSync('data/vocabulary/pilot.v0.2.0.json')).concepts;
const fresh = () => initialReview(files.manifest, files.guidance, files.grammar);
function decide(s, key, action = 'approved') {
  return changeReview(
    s,
    {
      revision: s.revision,
      key,
      action,
      reviewer: 'Synthetic owner test',
      note: 'Test fixture only',
    },
    files.options,
    active,
  );
}
function edit(s, key) {
  const c = s.manifest.concepts.find((c) => c.concept_key === key),
    g = s.guidance.concepts.find((c) => c.concept_key === key);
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
test('sample reuses existing identities; active collisions, aliases and batch duplicates are blocked', () => {
  const state = fresh(),
    v = reviewValidation(state, files.options, active);
  assert.deepEqual(v.errors, []);
  assert.equal(state.manifest.concepts.length, 7);
  assert.ok(v.duplicates.BED.length);
  assert.throws(() => decide(state, 'BED'), /Duplicate blocked/);
  const renamed = structuredClone(active.find((c) => c.concept_key === 'BED'));
  renamed.concept_key = 'RENAMED';
  assert.ok(duplicateReasons(renamed, active).length);
  const patch = edit(state, 'SOFA');
  patch.terms.en.lemma = 'table';
  patch.terms.en.display = 'table';
  assert.throws(
    () =>
      changeReview(
        state,
        { revision: 0, key: 'SOFA', action: 'edit', edit: patch },
        files.options,
        active,
      ),
    /duplicate/,
  );
  assert.equal(state.revision, 0);
});
test('decisions, rejection, skip, revision guards and edits preserve identity and invalidate approval', () => {
  let s = decide(fresh(), 'TABLE');
  s = decide(s, 'SOFA', 'rejected');
  s = decide(s, 'BLANKET', 'skipped');
  assert.equal(s.decisions.TABLE.decision, 'approved');
  assert.equal(s.decisions.SOFA.decision, 'rejected');
  assert.equal(s.decisions.BLANKET.decision, 'skipped');
  assert.throws(
    () => changeReview(s, { revision: 0, key: 'TABLE', action: 'skipped' }, files.options, active),
    /STALE/,
  );
  const patch = edit(s, 'TABLE');
  patch.terms.en.cefr = 'A2';
  patch.locales.fr.primary_idea = 'Photographiez votre table sans documents privés.';
  const before = s.manifest.concepts[0].definition;
  s = changeReview(
    s,
    { revision: s.revision, key: 'TABLE', action: 'edit', edit: patch },
    files.options,
    active,
  );
  assert.equal(s.decisions.TABLE.decision, 'pending');
  assert.equal(s.manifest.concepts[0].definition, before);
  assert.equal(s.history.length, 4);
  assert.throws(() => exportReview(s, files.options, active), /Approve vocabulary/);
  patch.terms.fr.display = 'le table';
  assert.throws(
    () =>
      changeReview(
        s,
        { revision: s.revision, key: 'TABLE', action: 'edit', edit: patch },
        files.options,
        active,
      ),
    /agreement/,
  );
});
test('approved-only export retains owner evidence and runs through existing import planner without release bypass', () => {
  let s = decide(fresh(), 'TABLE');
  s = decide(s, 'SOFA', 'rejected');
  s = decide(s, 'BLANKET', 'skipped');
  assert.throws(() => exportReview(s, files.options, active), /photo guidance separately/);
  s = decide(s, 'TABLE', 'guidance_approved');
  const b = exportReview(s, files.options, active);
  assert.equal(b.manifest.concepts.length, 1);
  assert.equal(b.manifest.concepts[0].concept_key, 'TABLE');
  assert.equal(b.ownerReview.independent_linguistic_certification, false);
  assert.equal(b.ownerReview.independent_accessibility_certification, false);
  assert.equal(b.manifest.concepts[0].editorial.reviewer, null);
  assert.equal(b.manifest.status, 'draft');
  assert.deepEqual(
    validateManifest(b.manifest, { ...files.options, grammar: b.grammar, collection: true }).errors,
    [],
  );
  assert.ok(
    validateManifest(b.manifest, { ...files.options, grammar: b.grammar }).errors.length,
    'fixed pilot rule stays strict by default',
  );
  const snapshot = fixture().snapshot;
  const input = {
    manifest: b.manifest,
    guidance: b.guidance,
    approval: b.approval,
    ownerReview: b.ownerReview,
    options: { ...files.options, grammar: b.grammar, collection: true },
    snapshot,
    projectRef: snapshot.project_ref,
    reconciliation: {
      project_ref: snapshot.project_ref,
      snapshot_sha256: digest(snapshot),
      reviewer: 'Synthetic fixture',
      reviewed_at: '2026-11-02',
      concepts: b.manifest.concepts.map((c) => ({
        concept_key: c.concept_key,
        meaning_sha256: meaningHash(c),
        existing_id: null,
      })),
    },
  };
  const staged = buildCatalogPlan({ ...input, mode: 'inactive-staging' });
  assert.deepEqual(staged.blockers, []);
  assert.equal(staged.inserts.concepts.length, 1);
  assert.match(catalogImportSql(staged, staged.plan_sha256), /true,false/);
  const release = buildCatalogPlan(input);
  assert.ok(release.blockers.every((b) => b.includes('no feasible')));
  assert.throws(() => catalogImportSql(release, release.plan_sha256), /blocked/);
  const changed = structuredClone(b);
  changed.manifest.concepts[0].terms.en.cefr = 'C2';
  assert.ok(validateOwnerReview(changed.manifest, changed.guidance, changed.ownerReview).length);
  assert.throws(
    () => exportReview(s, files.options, [...active, s.manifest.concepts[0]]),
    /duplicates/,
  );
  s.manifest.concepts[0].terms.en.cefr = 'C2';
  assert.throws(() => exportReview(s, files.options, active), /stale|invalid/);
});
test('HTTP server persists restart, protects writes and rejects stale tabs and arbitrary paths', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'langtify-review-test-'));
  let app = createReviewServer({ files, dataDir, port: 0 });
  const close = async () => {
    app.server.closeAllConnections();
    await new Promise((resolve) => app.server.close(resolve));
  };
  try {
    let port = await app.listen(),
      origin = `http://127.0.0.1:${port}`;
    let s = await (await fetch(origin + '/api/state')).json();
    assert.equal(statSync(app.statePath).mode & 0o777, 0o600);
    const body = {
      revision: s.revision,
      key: 'TABLE',
      action: 'approved',
      reviewer: 'Synthetic owner test',
      note: 'Fixture only',
    };
    const post = (headers, payload = body) =>
      fetch(origin + '/api/change', { method: 'POST', headers, body: JSON.stringify(payload) });
    assert.equal((await post({ 'Content-Type': 'application/json' })).status, 403);
    assert.equal(
      (
        await post({
          'Content-Type': 'application/json',
          Origin: 'https://attacker.invalid',
          'X-Review-Token': s.token,
        })
      ).status,
      403,
    );
    const headers = {
      'Content-Type': 'application/json',
      Origin: origin,
      'X-Review-Token': s.token,
    };
    assert.equal((await post(headers)).status, 200);
    assert.equal((await post(headers)).status, 409);
    assert.equal((await fetch(origin + '/.env.local')).status, 404);
    assert.throws(() => createReviewServer({ files, dataDir, port: 0 }), /already has/);
    const saved = JSON.parse(readFileSync(app.statePath));
    assert.equal(saved.decisions.TABLE.decision, 'approved');
    await close();
    app = createReviewServer({ files, dataDir, port: 0 });
    port = await app.listen();
    origin = `http://127.0.0.1:${port}`;
    s = await (await fetch(origin + '/api/state')).json();
    assert.equal(s.decisions.TABLE.decision, 'approved');
    assert.equal(s.revision, 1);
    assert.equal(
      (
        await fetch(origin + '/api/export', {
          method: 'POST',
          headers: { ...headers, Origin: origin },
          body: JSON.stringify({ revision: 1 }),
        })
      ).status,
      403,
      'old process token expires',
    );
  } finally {
    await close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
test('DOM flow supports approval, skip, previous, edit, filtering, errors and export without HTML injection', async () => {
  const require = createRequire(import.meta.url);
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM(readFileSync('tools/vocabulary-review/index.html', 'utf8'), {
    url: 'http://127.0.0.1:4318',
    runScripts: 'outside-only',
  });
  const w = dom.window;
  let state = fresh(),
    exported = null;
  const view = () => ({
    ...state,
    token: 'test',
    progressFile: '/synthetic/progress.json',
    validation: reviewValidation(state, files.options, active),
  });
  w.fetch = async (path, opts) => {
    try {
      if (path === '/api/state') return { ok: true, json: async () => view() };
      const r = JSON.parse(opts.body);
      if (path === '/api/export') {
        exported = exportReview(state, files.options, active);
        return { ok: true, json: async () => exported };
      }
      state = changeReview(state, r, files.options, active);
      return { ok: true, json: async () => view() };
    } catch (e) {
      return { ok: false, json: async () => ({ error: e.message }) };
    }
  };
  w.URL.createObjectURL = () => 'blob:test';
  w.URL.revokeObjectURL = () => {};
  w.HTMLAnchorElement.prototype.click = function () {};
  w.eval(readFileSync('tools/vocabulary-review/app.js', 'utf8'));
  const settle = () => new Promise((r) => setTimeout(r, 10));
  const click = async (id) => {
    w.document.getElementById(id).click();
    await settle();
  };
  try {
    await settle();
    assert.match(w.document.getElementById('title').textContent, /table/);
    await click('approve-guidance');
    await click('approve');
    assert.equal(state.decisions.TABLE.decision, 'approved');
    assert.equal(state.cursor, 'SOFA');
    await click('skip');
    assert.equal(state.decisions.SOFA.decision, 'skipped');
    await click('previous');
    assert.equal(state.cursor, 'SOFA');
    await click('edit');
    w.document.getElementById('fr-primary_idea').value = '<img src=x onerror=alert(1)>';
    await click('save');
    assert.equal(state.decisions.SOFA.decision, 'skipped');
    assert.equal(w.document.querySelectorAll('img').length, 0);
    await click('reject');
    const filter = w.document.getElementById('filter');
    filter.value = 'unresolved';
    filter.dispatchEvent(new w.Event('change'));
    await settle();
    assert.equal(state.filter, 'unresolved');
    await click('export');
    assert.deepEqual(
      exported.manifest.concepts.map((c) => c.concept_key),
      ['TABLE'],
    );
    const wordsBefore = structuredClone(state.decisions.TABLE);
    const update = edit(state, 'TABLE');
    update.locales.en.primary_idea = 'Photograph your table during an ordinary meal.';
    state = changeReview(
      state,
      { revision: state.revision, key: 'TABLE', action: 'edit', edit: update },
      files.options,
      active,
    );
    state = changeReview(
      state,
      { revision: state.revision, key: 'TABLE', action: 'navigate', filter: 'guidance_pending' },
      files.options,
      active,
    );
    await click('reload');
    assert.deepEqual(state.decisions.TABLE, wordsBefore);
    assert.match(w.document.getElementById('status').textContent, /approved/);
    assert.match(w.document.getElementById('guidance-status').textContent, /needs review/);
    assert.equal(
      w.document.getElementById('en-primary_idea').value,
      update.locales.en.primary_idea,
    );
    assert.equal(w.document.getElementById('filter').value, 'guidance_pending');
    assert.equal(w.document.getElementById('export').disabled, true);
  } finally {
    w.close();
  }
});
