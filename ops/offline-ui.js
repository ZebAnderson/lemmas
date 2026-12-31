const referenceLink =
  '<p class="tiny">Source · David Barina (2025). DOI 10.1007/s11227-025-07337-0.</p>';
const exportLink = () => btn('export', 'Save Lean file', 'link');
const offlineKey = 'lemmas:offline:completions';
S = { user: { handle: 'offline' }, lessons: lessonData, completed: [], lean: false };
try {
  const done = JSON.parse(storage.read(offlineKey) || '[]');
  if (Array.isArray(done))
    S.completed = lessonData.filter((l) => done.includes(l.id)).map((l) => ({ lesson: l.id, xp: l.xp }));
} catch {}
let exportBody = '';
function navigation() {
  const name = location.hash.split('/')[1] || '';
  $('nav').innerHTML = [
    ['', 'Challenges'],
    ['map', 'Proof map'],
    ['horizon', 'Collatz'],
    ['probability', 'Probability'],
    ['library', 'Library'],
    ['guide', 'Guide'],
  ]
    .map(([id, title]) => go(id, title, id === name || (name === 'proof' && !id) ? 'active' : ''))
    .join('');
  $('#identity').innerHTML = `<span class="tag">Offline</span><strong class="xp">${xp()} XP</strong>`;
}
async function refresh() {
  navigation();
}
async function api(path, b) {
  if (path !== 'attempt') throw Error('Only practice is available offline.');
  const result = kernel.check(b.lesson, b.proof),
    l = get(b.lesson);
  const earned = result.ok && !finished(l.id) ? l.xp : 0;
  if (earned) {
    S.completed.push({ lesson: l.id, xp: earned });
    storage.set(offlineKey, JSON.stringify(S.completed.map((c) => c.lesson)));
  }
  exportBody = result.ok ? kernel.leanSource(l.id, b.proof) : '';
  return { result, earned, replay: { status: 'unavailable' }, lean: exportBody };
}
function router() {
  const [, route = '', id = ''] = location.hash.split('/');
  navigation();
  if (route === 'proof' && get(id)) {
    proof(get(id));
  } else if (route === 'map') mapPage(get(id) || get('even-plus-even'));
  else if (route === 'horizon') horizon();
  else if (route === 'probability') probabilityLab(probabilityEngine);
  else if (route === 'library')
    main.innerHTML =
      header('Proof library', 'Open a lesson and expand its worked example to study each step.') +
      '<div class="cols">' +
      S.lessons.map((l) => card(l, 'proof')).join('') +
      '</div>';
  else if (route === 'guide')
    main.innerHTML = `<div class="article stack">${header('The proof atlas', 'The four orbits on the home page correspond to four subjects. Each hollow marker opens a lesson. Solve it to light its star.')}<div class="box stack"><h2>Try your first proof</h2><p>Open One plus one. Choose <code>rfl</code> and press Check proof. Both sides simplify to the same value. In harder lessons, use the hints and worked examples to learn each new step.</p><h2>What gets checked?</h2><p>Lemmas validates each step against the lesson goal using a restricted set of practice rules. It cannot run arbitrary programs. You can download the reconstructed Lean 4 source after solving a goal. This edition does not run Lean itself.</p>${probabilityGuide()}<h2>Where is my work?</h2><p>Progress and drafts stay in this browser when local storage is available. They never sync to a server. Download any proof you want to keep. Accounts and publishing require the hosted edition.</p><div>${go('proof/one-plus-one', 'Start practicing')}</div></div></div>`;
  else board();
  document.title = (main.querySelector('h1')?.textContent || 'Practice') + ' · Lemmas';
  window.scrollTo(0, 0);
  main.focus({ preventScroll: true });
}
document.addEventListener('click', (ev) => {
  if (ev.target.closest('.skip')) {
    ev.preventDefault();
    main.focus();
    return;
  }
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  const { act, value } = el.dataset;
  if (act === 'clear') {
    topic = 'All';
    level = 'All levels';
    status = 'All progress';
    query = '';
    reward = 'All XP';
    board();
  }
  if (act === 'topic') {
    topic = value;
    rows();
  }
  if (['insert', 'erase', 'use'].includes(act)) {
    const e = $('#editor');
    if (act === 'insert') {
      const before = e.value.slice(0, e.selectionStart),
        after = e.value.slice(e.selectionEnd);
      e.setRangeText(
        (before && !before.endsWith('\n') ? '\n' : '') + value + (after.startsWith('\n') ? '' : '\n'),
        e.selectionStart,
        e.selectionEnd,
        'end',
      );
    } else e.value = value;
    if (act === 'use') e.form.elements.assistance.value = 'guided';
    saveDraft();
    e.focus();
  }
  if (act === 'export' && exportBody) {
    const a = document.createElement('a');
    a.download = $('#editor').form.dataset.id + '.lean';
    a.href = URL.createObjectURL(new Blob([exportBody], { type: 'text/plain' }));
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
});
document.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = ev.target;
  const error = f.querySelector('.error');
  error.textContent = '';
  try {
    await grade(f, data(f));
  } catch (e) {
    error.textContent = message(e);
  }
});
window.addEventListener('hashchange', router);
router();
