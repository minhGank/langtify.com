const $ = (id) => document.getElementById(id);
let state,
  editing = false,
  busy = false;
const elements = {};
function el(tag, text) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  return e;
}
function message(text = '') {
  $('message').textContent = text;
}
function visible() {
  return state.manifest.concepts.filter(
    (c) =>
      state.filter === 'all' ||
      (state.filter === 'guidance_pending'
        ? state.guidanceDecisions?.[c.concept_key]?.decision !== 'approved'
        : !['approved', 'rejected'].includes(state.decisions[c.concept_key]?.decision)),
  );
}
function current() {
  return state.manifest.concepts.find((c) => c.concept_key === state.cursor);
}
function field(parent, label, value, key, { type = 'text', choices, rows = 3 } = {}) {
  const wrapper = el('label', label),
    input = el(choices ? 'select' : type === 'textarea' ? 'textarea' : 'input');
  if (choices) {
    for (const choice of choices) {
      const option = el('option', choice || 'Unresolved');
      option.value = choice;
      input.append(option);
    }
  } else if (type === 'textarea') input.rows = rows;
  else input.type = type;
  input.value = value ?? '';
  input.id = key;
  wrapper.append(input);
  parent.append(wrapper);
  elements[key] = input;
  return input;
}
const guidanceFields = [
  ['primary_idea', 'Primary photo idea'],
  ['alternative_idea', 'Alternative photo idea'],
  ['accessibility_guidance', 'Accessibility'],
  ['safety_guidance', 'Privacy & safety'],
];
function render() {
  const list = visible();
  if (!list.some((c) => c.concept_key === state.cursor) && list.length)
    state.cursor = list[0].concept_key;
  const counts = { approved: 0, rejected: 0, skipped: 0, remaining: 0 };
  for (const c of state.manifest.concepts) {
    const d = state.decisions[c.concept_key]?.decision;
    counts[d in counts ? d : 'remaining']++;
  }
  $('counts').replaceChildren(
    ...Object.entries(counts).map(([label, count]) => {
      const box = el('div');
      box.append(el('strong', count), el('span', label[0].toUpperCase() + label.slice(1)));
      return box;
    }),
  );
  $('progress').max = state.manifest.concepts.length;
  $('progress').value = counts.approved + counts.rejected;
  $('filter').value = state.filter;
  $('reviewer').value = state.reviewer;
  $('storage').textContent = 'Saved on this computer: ' + state.progressFile;
  $('card').hidden = !list.length;
  $('empty').hidden = Boolean(list.length);
  const photoApproved = state.manifest.concepts.filter(
    (c) => state.guidanceDecisions?.[c.concept_key]?.decision === 'approved',
  ).length;
  const ready = state.manifest.concepts.filter(
    (c) =>
      state.decisions[c.concept_key]?.decision === 'approved' &&
      state.guidanceDecisions?.[c.concept_key]?.decision === 'approved',
  ).length;
  $('guidance-counts').textContent =
    `Photo guidance: ${photoApproved} approved · ${state.manifest.concepts.length - photoApproved} needs review · ${ready} ready for export`;
  $('export').disabled = !ready || busy || editing;
  if (!list.length) return;
  const c = current(),
    g = state.guidance.concepts.find((g) => g.concept_key === c.concept_key);
  $('position').textContent = `${list.findIndex((x) => x === c) + 1} / ${list.length} in this view`;
  $('status').textContent = state.decisions[c.concept_key]?.decision || 'remaining';
  $('title').textContent = c.terms.en.display + ' / ' + c.terms.fr.display;
  $('identity').textContent = [
    c.concept_key,
    c.category.replaceAll('_', ' '),
    c.part_of_speech,
    g.locales.en.representation_mode,
  ].join(' · ');
  $('definition').textContent = c.definition;
  const photoStatus = state.guidanceDecisions?.[c.concept_key]?.decision;
  $('guidance-status').textContent =
    'Photo guidance: ' + (photoStatus === 'approved' ? 'approved' : 'needs review');
  const flag = state.guidanceFlags?.[c.concept_key];
  $('practicality').hidden = !flag || flag.status === 'practical';
  $('practicality').textContent = flag?.reason || '';
  $('practicality-label').hidden = flag?.status !== 'conditional';
  $('practicality-confirmed').checked = false;
  const conflicts = state.guidanceConflicts?.[c.concept_key] || [];
  $('guidance-conflicts').hidden = !conflicts.length;
  $('guidance-proposals').textContent = conflicts
    .map(
      (x) =>
        `${x.locale}/${x.field}\nYour saved text: ${x.preserved}\nRewritten suggestion: ${x.proposed}`,
    )
    .join('\n\n');
  $('approve-guidance').disabled =
    busy || editing || Boolean(conflicts.length) || flag?.status === 'impractical';
  $('keep-guidance').disabled = busy || editing;
  $('adopt-guidance').disabled = busy || editing;
  const duplicates = state.validation.duplicates[c.concept_key] || [];
  $('duplicate').hidden = !duplicates.length;
  $('duplicate').textContent = 'Approval blocked: possible duplicate.\n' + duplicates.join('\n');
  $('languages').replaceChildren();
  for (const lang of ['en', 'fr']) {
    const section = el('section');
    section.className = 'language';
    section.append(el('h3', lang === 'en' ? 'English' : 'Français'));
    field(section, 'Word / lemma', c.terms[lang].lemma, lang + '-lemma');
    const inline = el('div');
    inline.className = 'inline';
    section.append(inline);
    field(inline, 'Display (French includes article)', c.terms[lang].display, lang + '-display');
    field(inline, 'CEFR estimate', c.terms[lang].cefr, lang + '-cefr', {
      choices: ['', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'],
    });
    for (const [key, label] of guidanceFields)
      field(section, label, g.locales[lang]?.[key], lang + '-' + key, {
        type: 'textarea',
        rows: key.includes('idea') ? 3 : 2,
      });
    if (lang === 'en') {
      field(section, 'Primary representation', g.locales.en.representation_mode, 'mode', {
        choices: ['literal', 'interpretive'],
      });
      field(
        section,
        'Alternative representation',
        g.locales.en.alternative_mode,
        'alternative-mode',
        { choices: ['literal', 'interpretive'] },
      );
    } else {
      const input = field(
        section,
        'French grammar metadata (gender/article/forms)',
        JSON.stringify(c.terms.fr.grammar, null, 2),
        'fr-grammar',
        { type: 'textarea', rows: 5 },
      );
      input.className = 'grammar';
    }
    $('languages').append(section);
  }
  const notes = [
    ...c.editorial.concerns,
    ...['en', 'fr'].map((l) => `${l.toUpperCase()} level: ${c.terms[l].cefr_rationale}`),
    ...c.editorial.translation_evidence,
    ...Object.values(c.editorial.cefr_evidence).flat(),
  ];
  $('concerns').replaceChildren(...notes.map((t) => el('p', t)));
  $('note').value = state.decisions[c.concept_key]?.note || '';
  $('previous').disabled = list.indexOf(c) === 0 || busy || editing;
  $('next').disabled = list.indexOf(c) === list.length - 1 || busy || editing;
  $('approve').disabled = Boolean(duplicates.length) || busy;
  $('fields').disabled = !editing;
  $('decisions').hidden = editing;
  $('editing').hidden = !editing;
}
async function request(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Review-Token': state.token },
    body: JSON.stringify(body),
  });
  const value = await res.json();
  if (!res.ok) throw Error(value.error);
  return value;
}
async function run(task) {
  if (busy) return;
  busy = true;
  message();
  const buttons = [...document.querySelectorAll('button')];
  buttons.forEach((b) => (b.disabled = true));
  try {
    await task();
  } catch (e) {
    message(e.message);
  } finally {
    busy = false;
    buttons.forEach((b) => (b.disabled = false));
    if (!editing) render();
    else {
      $('export').disabled = true;
      $('previous').disabled = true;
      $('next').disabled = true;
    }
  }
}
async function change(body) {
  state = await request('/api/change', { revision: state.revision, key: state.cursor, ...body });
}
function navigationAllowed() {
  if (editing) {
    message('Save or cancel your edits before navigating.');
    return false;
  }
  return true;
}
for (const action of ['approve', 'reject', 'skip'])
  $(action).onclick = () =>
    run(async () => {
      const list = visible(),
        index = list.findIndex((c) => c.concept_key === state.cursor),
        next = list[index + 1]?.concept_key;
      await change({
        action: { approve: 'approved', reject: 'rejected', skip: 'skipped' }[action],
        reviewer: $('reviewer').value,
        note: $('note').value,
      });
      if (next) await change({ action: 'navigate', key: next, filter: state.filter });
      message('Decision saved.');
    });
for (const [id, delta] of [
  ['previous', -1],
  ['next', 1],
])
  $(id).onclick = () => {
    if (!navigationAllowed()) return;
    run(async () => {
      const list = visible(),
        next = list[list.findIndex((c) => c.concept_key === state.cursor) + delta];
      if (next) await change({ action: 'navigate', key: next.concept_key, filter: state.filter });
    });
  };
$('filter').onchange = () => {
  if (!navigationAllowed()) {
    $('filter').value = state.filter;
    return;
  }
  run(() => change({ action: 'navigate', filter: $('filter').value }));
};
$('edit').onclick = () => {
  editing = true;
  message(
    'Guidance-only edits preserve your vocabulary decision. Word changes require vocabulary review again.',
  );
  render();
  elements['en-lemma'].focus();
};
$('cancel').onclick = () => {
  editing = false;
  message('Unsaved edits discarded.');
  render();
};
$('save').onclick = () =>
  run(async () => {
    const c = current(),
      g = state.guidance.concepts.find((g) => g.concept_key === c.concept_key),
      edit = { terms: {}, locales: {} };
    for (const lang of ['en', 'fr']) {
      const value = (key) => elements[lang + '-' + key].value.trim().normalize('NFC');
      edit.terms[lang] = {
        lemma: value('lemma'),
        display: value('display'),
        cefr: value('cefr') || null,
        grammar: lang === 'fr' ? JSON.parse(elements['fr-grammar'].value) : null,
      };
      edit.locales[lang] = { ...g.locales[lang] };
      delete edit.locales[lang].review;
      for (const [key] of guidanceFields) edit.locales[lang][key] = value(key);
      edit.locales[lang].representation_mode = elements.mode.value;
      edit.locales[lang].alternative_mode = elements['alternative-mode'].value;
    }
    await change({ action: 'edit', edit });
    editing = false;
    message('Edits saved. Only the affected approval scope needs review again.');
  });
async function load() {
  const res = await fetch('/api/state');
  if (!res.ok) throw Error('Cannot load local review.');
  state = await res.json();
  render();
}
$('reload').onclick = () => {
  if (navigationAllowed()) run(load);
};
$('export').onclick = () =>
  run(async () => {
    const bundle = await request('/api/export', { revision: state.revision });
    const download = (data, name) => {
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' }),
      );
      const a = el('a');
      a.href = url;
      a.download = name;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10000);
    };
    download(bundle, 'vocabulary-review.bundle.json');
    message(
      `Exported ${bundle.manifest.concepts.length} approved concepts with owner evidence and localized guidance. Coverage limitations are included in the bundle.`,
    );
  });
$('approve-guidance').onclick = () =>
  run(async () => {
    await change({
      action: 'guidance_approved',
      reviewer: $('reviewer').value,
      note: $('note').value,
      practicality_confirmed: $('practicality-confirmed').checked,
    });
    message('Photo guidance approved separately. Vocabulary decision unchanged.');
  });
for (const [id, action] of [
  ['keep-guidance', 'keep_guidance'],
  ['adopt-guidance', 'adopt_guidance'],
])
  $(id).onclick = () =>
    run(async () => {
      await change({ action });
      message('Guidance edits reconciled; photo approval still required.');
    });
$('editor').onsubmit = (e) => e.preventDefault();
window.addEventListener('beforeunload', (e) => {
  if (editing || busy) {
    e.preventDefault();
    e.returnValue = '';
  }
});
load().catch((e) => message(e.message));
