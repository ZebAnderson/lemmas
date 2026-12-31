const $ = (s) => document.querySelector(s),
  main = $('main'),
  modal = $('dialog');
const escapeMap = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const h = (x) => String(x ?? '').replace(/[&<>"']/g, (k) => escapeMap[k]);
const symbols = {
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  next: 'M9 5l7 7-7 7',
  back: 'M20 12H4m7-7-7 7 7 7',
  search: 'M17 17l4 4M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0',
  time: 'M12 7v5l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
  close: 'M6 6l12 12M6 18 18 6',
  check: 'm5 12 5 5L20 7',
  tick: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M7 12l3 3 7-7',
  book: 'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
  spark: 'M12 2q1 9 10 10-9 1-10 10-1-9-10-10 9-1 10-10Z',
  edit: 'm14 5 5 5M3 21l5-1L21 7a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L4 16Z',
  copy: 'M8 8h13v13H8zM4 16H3V3h13v1',
  Arithmetic: 'M4 7h16M4 17h16M12 2v10',
  Logic: 'm3 4 9 16 9-16',
  Parity: 'M5 3v18M19 3v18M2 8h20M2 16h20',
  Divisibility:
    'M3 12h18M12 5h.01M12 19h.01M13 5a1 1 0 1 1-2 0 1 1 0 0 1 2 0M13 19a1 1 0 1 1-2 0 1 1 0 0 1 2 0',
  map: 'M7 6h10M6 8v8M8 18h8M18 8v8M8 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M20 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M8 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0M20 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
};
const icon = (k, n = 17) =>
  `<svg aria-hidden="true" class="ic icon-${k}" width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><path d="${symbols[k]}"/></svg>`;
const offline = false;
// Keep the mobile menu out of the tab order when it is collapsed.
const menu = $('#menu');
function expandMenu(open) {
  menu.setAttribute('aria-expanded', String(open));
  $('nav').classList.toggle('expanded', open);
}
menu.addEventListener('click', () => expandMenu(menu.getAttribute('aria-expanded') !== 'true'));
$('nav').addEventListener('click', () => expandMenu(false));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
    expandMenu(false);
    menu.focus();
  }
});
let reward = 'All XP';
let S,
  C,
  generation = 0,
  topic = 'All',
  level = 'All levels',
  status = 'All progress',
  query = '',
  toastTimer;
// Each server refresh replaces its snapshot. Offline completions append only.
let lessonCache, progressCache;
function byLesson() {
  if (lessonCache?.source !== S.lessons)
    lessonCache = { source: S.lessons, index: new Map(S.lessons.map((l, i) => [l.id, i])) };
  return lessonCache.index;
}
function progress() {
  if (progressCache?.source !== S.completed || progressCache.size !== S.completed.length) {
    progressCache = {
      source: S.completed,
      size: S.completed.length,
      ids: new Set(S.completed.map((c) => c.lesson)),
      total: S.completed.reduce((sum, c) => sum + c.xp, 0),
    };
  }
  return progressCache;
}
const get = (id) => S.lessons[byLesson().get(id)];
const finished = (id) => progress().ids.has(id);
const num = (l) => String(byLesson().get(l.id) + 1).padStart(2, '0');
const xp = () => progress().total;
const who = () => S.user?.handle || 'guest';
const draftOwner = () => (S.user ? 'member-' + (S.user.id ?? 'offline') : 'anon');
const label = { human: 'Independent', guided: 'Guided', assisted: 'AI-assisted', agent: 'AI-generated' };
const date = (t) =>
  new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
const message = (e) => {
  if (e.name === 'TypeError') return 'Connection interrupted. Check your network and try again.';
  return e.message;
};
const toast = (msg) => {
  clearTimeout(toastTimer);
  $('#toast').textContent = msg;
  toastTimer = setTimeout(() => ($('#toast').textContent = ''), 4100);
};
const scrub = (x) => h(x).replaceAll('*', '×');
const data = (f) => Object.fromEntries(new FormData(f));
const opt = (v, t = v, sel = false) =>
  `<option value="${h(v)}"${sel ? ' selected' : ''}>${h(t)}</option>`;
const pick = (name, items, val) =>
  `<select aria-label="${name}" id="${name}">${items.map((t) => opt(t, t, val === t)).join('')}</select>`;
const btn = (act, label, cls = 'btn', val = '') =>
  `<button type="button" data-act="${act}" data-value="${h(val)}" class="${cls}">${label}</button>`;
const go = (href, label, cls = 'btn') => `<a class="${cls}" href="#/${href}">${label}</a>`;
const header = (title, sub, kicker = '') =>
  `<div class="pagehead">${kicker ? `<div class="micro">${kicker}</div>` : ''}<h1>${title}</h1><p>${sub}</p></div>`;
const crumb = (name, section = 'Challenges', href = '') =>
  `<div class="crumb">${go(href, section, 'text')} ${icon('next', 13)} ${name}</div>`;
const topicTag = (l) => `<span class="topic">${icon(l.topic, 16)}${l.topic}</span>`;
const levels = ['Beginner', 'Intermediate', 'Advanced'];
const difficulty = (l) =>
  `<span class="level ${l.level}"><span class="lvl" aria-hidden="true">${levels.map((x, i) => `<i class="${i <= levels.indexOf(l.level) ? 'filled' : ''}"></i>`).join('')}</span>${l.level}</span>`;
const lessonOptions = (id = '') =>
  S.lessons.map((l) => opt(l.id, num(l) + ' · ' + l.title, id === l.id)).join('');
// @hosted:start
const referenceLink =
  '<a href="https://pcbarina.fit.vutbr.cz/" class="link" target="_blank" rel="noopener noreferrer">Read the verification log ↗</a>';
const exportLink = (id) =>
  id
    ? `<a href="/api/bundle/${id}" class="link" download>Download proof</a>`
    : btn('signup', 'Save progress', 'link');
async function api(path, body) {
  const r = await fetch(
    '/api/' + path,
    body === undefined
      ? {}
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
  );
  let obj;
  try {
    obj = await r.json();
  } catch {
    throw Error('No response from Lemmas. Please try again.');
  }
  if (!r.ok) throw Error(obj.error || 'Please try again.');
  return obj;
}
async function refresh() {
  S = await api('state');
  navigation();
}
function navigation() {
  const tab = location.hash.split('/')[1] || '';
  const pages = [
    ['', 'Challenges', ['', 'proof']],
    ['map', 'Proof map', ['map']],
    ['horizon', 'Collatz', ['horizon']],
    ['probability', 'Probability', ['probability']],
    ['library', 'Library', ['library', 'work', 'user', 'result']],
    ['contribute', 'Contribute', ['contribute', 'queue', 'projects', 'task']],
  ];
  $('nav').innerHTML = pages
    .map(
      ([u, n, m]) =>
        `<a href="#/${u}" ${m.includes(tab) ? 'class="active" aria-current="page"' : ''}>${n}</a>`,
    )
    .join('');
  $('#identity').innerHTML = S.user
    ? go(
        'me',
        `<span class="xp">${xp()} XP</span> <span class="avatar">${h(who()[0].toUpperCase())}</span><span class="identityName">${h(who())}</span>`,
        'text',
      )
    : btn('login', 'Sign in', 'text') + btn('signup', 'Join Lemmas', 'btn sm');
}
function show(title, body) {
  modal.innerHTML = `<div class="pop"><div class="between"><h2 id="dt">${title}</h2><button type="button" aria-label="Close" class="close" data-act="close">${icon('close', 20)}</button></div>${body}</div>`;
  if (!modal.open) modal.showModal();
  modal.querySelector('input,textarea,select')?.focus();
}
modal.addEventListener('close', () => {
  if (!modal.open) modal.replaceChildren();
});
// @hosted:end
const errorField = '<div class="error" role="alert"></div>';
// @hosted:start
function authForm(type) {
  const sign = type === 'signup',
    recover = type === 'recover',
    title = sign ? 'Join Lemmas' : recover ? 'Recover your account' : 'Welcome back';
  show(
    title,
    `<form data-form="${type}"><p>${sign ? 'Save your proofs, track practice XP and share your work under a public handle.' : recover ? 'Use the backup code you saved when you registered. This signs out all sessions.' : 'Sign in to pick up where you left off.'}</p>
  <label>Handle<input name="handle" required minlength="3" maxlength="24" autocomplete="username" placeholder="e.g. noether42"></label>
  ${recover ? '<label>Recovery code<input name="recoveryCode" required autocomplete="off"></label>' : ''}
  <label>${recover ? 'New password' : 'Password'}<input type="password" autocomplete="${sign || recover ? 'new-password' : 'current-password'}" name="password" minlength="12" placeholder="12 or more characters" required></label>
  ${sign ? `<details ${S.requiresInvite ? 'open' : ''}><summary>${S.requiresInvite ? 'Invitation required' : 'Have an invitation?'}</summary><label>Invite code<input name="invite" autocomplete="off" type="password" ${S.requiresInvite ? 'required' : ''}></label></details>` : ''}
  ${errorField}<button class="btn">${sign ? 'Create account' : recover ? 'Reset password' : 'Sign in'} ${icon('arrow')}</button>
  ${!sign && !recover ? btn('recover', 'Forgot your password?', 'link') : ''}
  <div class="mute">${sign || recover ? btn('login', 'Back to sign in', 'link') : btn('signup', 'Create an account', 'link')}</div></form>`,
  );
}
function secret(title, value, copy) {
  show(
    title,
    `<p>${copy}</p><pre class="snip" id="secret">${h(value)}</pre><div class="between">${btn('copy', icon('copy') + ' Copy', 'text', 'secret')}${btn('close', 'I’ve saved it')}</div>`,
  );
}
// @hosted:end
// Every marker maps to one exercise. Positions on each ellipse are for legibility.
const orbitPositions = [
  [
    [89, 372],
    [130, 269],
    [271, 186],
    [597, 92],
    [747, 123],
    [680, 222],
    [548, 297],
    [273, 382],
  ],
  [
    [174, 151],
    [240, 95],
    [521, 123],
    [585, 163],
    [643, 341],
    [557, 393],
    [372, 385],
    [211, 291],
  ],
  [
    [318, 408],
    [255, 256],
    [358, 113],
    [440, 73],
    [543, 91],
    [574, 204],
    [505, 333],
    [441, 383],
  ],
  [
    [154, 393],
    [174, 337],
    [292, 230],
    [571, 85],
    [669, 111],
    [638, 157],
    [532, 250],
    [240, 399],
  ],
];
const starShape =
  '<path class="glint" d="M0-15Q1-1 12 0Q1 1 0 15Q-1 1-12 0Q-1-1 0-15" fill="currentColor"/>';
const marker = (l, x, y, path, current) => {
  const solved = finished(l.id),
    label = num(l) + ' · ' + l.title + ' · ' + (solved ? 'Solved' : l.topic);
  return `<a href="#/${path}/${l.id}" class="pin${solved ? ' solved' : ''}${current ? ' focusPin' : ''}" data-star="${l.id}" aria-label="${h(label)}"><title>${h(label)}</title><g transform="translate(${x} ${y})">
 <circle r="17" fill="transparent"/><circle class="halo" r="13" fill="none" stroke="currentColor"/><circle r="4" class="point" fill="#101e2b" stroke="currentColor" stroke-width="1.6"/>${starShape}</g></a>`;
};
function orrery(active) {
  const nodes = S.lessons
    .map((l, i) => marker(l, ...orbitPositions[Math.floor(i / 8)][i % 8], 'proof', active?.id === l.id))
    .join('');
  return `<figure class="sky"><svg viewBox="0 0 800 480" role="group" aria-label="Lesson atlas. Each orbit is a subject. Choose a star to open a lesson.">${nodes}</svg>
 <figcaption id="skylabel" data-default="${active ? 'Lesson ' + num(active) + '  /  ' + h(active.title) : '32 lessons solved'}">${active ? 'Lesson ' + num(active) + '  /  ' + h(active.title) : '32 lessons solved'}</figcaption></figure>`;
}
function labelStar(e) {
  const pin = e.target.closest?.('[data-star]'),
    out = $('#skylabel');
  if (!out || !pin) return;
  const l = get(pin.dataset.star);
  out.textContent =
    e.type === 'pointerout' || e.type === 'focusout'
      ? out.dataset.default
      : 'Lesson ' + num(l) + '  /  ' + l.title;
}
for (const ev of ['pointerover', 'pointerout', 'focusin', 'focusout'])
  document.addEventListener(ev, labelStar);
const smallStar = '<span aria-hidden="true" class="sparkle">✦</span>';
const featureLink = () =>
  go('horizon', smallStar + ' The Collatz conjecture ' + icon('arrow'), 'text horizonlink');
function board() {
  const next = S.lessons.find((l) => !finished(l.id)),
    n = S.completed.length,
    first = !n;
  const active = next || S.lessons[0];
  main.innerHTML = `<section class="hero"><div class="heroInner">
 <div class="heroCopy"><div class="eyebrow"><i></i>${first ? 'The proof atlas' : next ? next.topic + ' &nbsp; / &nbsp; Lesson ' + num(next) : 'The proof atlas &nbsp; / &nbsp; Complete'}</div>
 <h1${first ? '' : ' class="continuing"'}>${first ? 'How do we <em>know?</em>' : next ? h(next.title) : 'Every lesson solved'}</h1>
 <p>${first ? 'You know that <b>1 + 1 = 2.</b> Can you prove it?' : next ? 'Prove that <b>' + scrub(next.goal) + '</b>' : 'You’ve solved all 32 challenges. See where the trail of even and odd numbers leads.'}</p>
 <div class="flex">${go(next ? 'proof/' + active.id : 'horizon', (first ? 'Try your first proof' : next ? 'Continue proving' : 'Explore an open question') + icon('arrow', 18), 'btn pale')}
 ${next ? go('map/' + active.id, 'Explore the map', 'skyLink') : ''}</div></div>
 ${orrery(next)}</div></section>
 <div class="between board"><h2>Challenges <span id="count" class="count"></span></h2>
 ${S.user ? `<span class="progress"><span class="ticks" aria-hidden="true">${S.lessons.map((l) => '<i class="' + (finished(l.id) ? 'lit' : '') + '"></i>').join('')}</span> ${n} of ${S.lessons.length} solved</span>` : ''}
 <label class="search">${icon('search', 18)}<input type="search" id="query" aria-label="Search challenges" value="${h(query)}" maxlength="120" placeholder="Search challenges"></label></div>
 <div class="between controls"><div class="tabs">${['All', ...new Set(S.lessons.map((l) => l.topic))].map((t) => btn('topic', (t === 'All' ? '' : icon(t, 15)) + t, 'chip' + (topic === t ? ' on' : ''), t)).join('')}</div>
 <div class="filter">${pick('Reward', ['All XP', '10–20 XP', '25–40 XP', '45+ XP'], reward)}${pick('Difficulty', ['All levels', ...levels], level)}${S.user ? pick('Progress', ['All progress', 'Unsolved', 'Solved'], status) : ''}</div></div>
 <div class="table" id="rows"></div>
 <div class="epilogue"><div><div class="micro">Probability lab</div><h2>Here or elsewhere. Is it 50/50?</h2></div>${go('probability', smallStar + ' Explore spawn chances ' + icon('arrow'), 'text horizonlink')}</div>
 <div class="epilogue"><div><div class="micro">Open question &nbsp; / &nbsp; 01</div><h2>Does every path lead to one?</h2></div>${featureLink()}</div>`;
  rows();
}
function graph(l) {
  const grid = [
    [
      [58, 66],
      [133, 66],
      [207, 115],
      [314, 61],
      [405, 83],
      [497, 55],
      [301, 152],
      [437, 170],
    ],
    [
      [82, 294],
      [206, 312],
      [185, 229],
      [312, 270],
      [442, 259],
      [170, 371],
      [310, 390],
      [403, 345],
    ],
    [
      [470, 99],
      [568, 57],
      [575, 147],
      [656, 97],
      [690, 197],
      [813, 128],
      [649, 274],
      [925, 128],
    ],
    [
      [527, 325],
      [612, 395],
      [689, 338],
      [785, 301],
      [849, 356],
      [819, 216],
      [953, 313],
      [1049, 228],
    ],
  ].flat();
  const ancestry = new Set();
  function add(node) {
    for (const id of node.requires) {
      if (!ancestry.has(id)) {
        ancestry.add(id);
        add(get(id));
      }
    }
  }
  add(l);
  const path = S.lessons
    .flatMap((n, i) =>
      n.requires.map((id) => {
        const j = byLesson().get(id);
        const type = n.id === l.id || ancestry.has(n.id) ? 'before' : id === l.id ? 'after' : '';
        return `<path d="M${grid[j].join(' ')}L${grid[i].join(' ')}" class="edge ${type}"/>`;
      }),
    )
    .join('');
  const labels = ['Arithmetic', 'Logic', 'Parity', 'Divisibility']
    .map(
      (title, i) =>
        `<text x="${i < 2 ? 38 : 1065}" y="${i % 2 === 0 ? 28 : 437}" text-anchor="${i < 2 ? 'start' : 'end'}">${title.toUpperCase()}</text>`,
    )
    .join('');
  const points = S.lessons
    .map((n, i) => {
      const [x, y] = grid[i];
      return `<g class="${ancestry.has(n.id) ? 'ancestor' : ''}">${marker(n, x, y, 'map', n.id === l.id)}<text x="${x + 12}" y="${y - 10}" class="chartNumber">${num(n)}</text></g>`;
    })
    .join('');
  return `<div class="chart"><div class="plotScroll" tabindex="0" aria-label="Scrollable prerequisite chart"><svg viewBox="0 0 1100 460" role="group" aria-label="Proof map. Choose a lesson to highlight its suggested prerequisites.">${labels}${path}${points}</svg></div>
 <div class="legend"><span>◎ Selected</span><span>○ Unsolved</span><span>✦ Solved</span><span class="trail">━ Prerequisites</span><span>┄ Leads to</span></div></div>`;
}
// This exhibits finitely many trajectories. It is separate from the proof checker.
function trajectory(value) {
  if (!/^[1-9][0-9]{0,5}$/.test(String(value))) throw Error('Enter a whole number from 1 to 999,999.');
  const path = [BigInt(value)];
  while (path.at(-1) !== 1n && path.length < 4097) {
    const n = path.at(-1);
    path.push(n % 2n === 0n ? n / 2n : 3n * n + 1n);
  }
  return path;
}
function tracePlot(value) {
  const path = trajectory(value),
    steps = path.length - 1,
    peak = path.reduce((m, x) => (x > m ? x : m)),
    maxIndex = path.indexOf(peak);
  const format = (n) => n.toLocaleString('en-US');
  const pts = path.map((x, i) => [
    +(24 + (852 * i) / Math.max(steps, 1)).toFixed(2),
    +(236 - (202 * Number(x)) / Number(peak)).toFixed(2),
  ]);
  const line = 'M' + pts.map((p) => p.join(' ')).join('L');
  const [x, y] = pts[maxIndex],
    last = pts.at(-1);
  const grid = [34, 84.5, 135, 185.5, 236]
    .map((y) => `<path d="M24 ${y}H876" stroke="#324755" stroke-dasharray="2 5"/>`)
    .join('');
  const summary =
    path.at(-1) === 1n
      ? 'Starting at ' + format(path[0]) + ', the sequence reaches 1 in ' + steps + ' steps.'
      : 'The 4,096-step limit was reached. This run is inconclusive.';
  return `<div class="traceHead"><div><span class="micro">Starting number</span>${format(path[0])}</div><div><span class="micro">Peak value</span>${format(peak)}</div><div><span class="micro">Steps taken</span>${steps}</div></div>
 <svg class="tracePlot" viewBox="0 0 900 260" role="img" aria-label="${summary} Peak value ${format(peak)} at step ${maxIndex}."><defs><linearGradient id="wash" x2="0" y2="1"><stop stop-color="#edc781" stop-opacity=".33"/><stop offset="1" stop-color="#edc781" stop-opacity=".015"/></linearGradient></defs>${grid}
 <path d="${line} L${last[0]} 236H24Z" fill="url(#wash)"/><path d="${line}" fill="none" stroke="#edc781" stroke-width="2.2" stroke-linejoin="round"/>
 <circle r="5" cx="${x}" cy="${y}" fill="#fff0ba"/><circle r="5" cx="${last[0]}" cy="${last[1]}" fill="#fff"/></svg>
 <div class="chartAxes">Number value ↑ <span>Step →</span></div>
 <p class="observation">${summary}</p><details><summary>Inspect all values</summary><p class="terms">${path.map(format).join(' → ')}</p></details>`;
}
function horizon() {
  main.innerHTML = `<section class="field"><div class="eyebrow"><i></i> Open question &nbsp; / &nbsp; 01</div>
 <h1>Does every path lead to <em>one?</em></h1>
 <p>Pick a positive whole number. If it’s even, divide it by two. If it’s odd, multiply it by three and add one. Repeat. Will you always reach 1?</p></section>
 <div class="split"><section class="chart experiment"><form id="sequence"><label>Starting number<input id="seed" type="number" min="1" max="999999" step="1" value="27" required></label><button class="btn pale">Trace path ${icon('arrow')}</button>
 <div class="flex presets"><span>Try</span>${[6, 27, 97, 871].map((n) => `<button type="button" data-seed="${n}">${n}</button>`).join('')}</div></form>
 <div id="trace" aria-live="polite">${tracePlot('27')}</div></section>
 <aside class="stack"><div class="box stack tight"><div class="micro">The Collatz conjecture</div><h2>One number or every number?</h2>
 <p>A calculation can settle the question for 27. No matter how many examples work, a larger number could still behave differently.</p>
 <p>David Barina’s project has checked every positive integer below 2<sup>71</sup>. The general problem remains open.</p>
 ${referenceLink}</div>
 <div class="box stack tight"><div class="micro">A step you can prove</div><h3>Why does an odd number give an even result?</h3>
 <p>If n = 2k + 1, then 3n + 1 = 2(3k + 2). So the next step always divides by two. Could you use that to prove the sequence eventually drops below its starting value for every n greater than 1?</p>${go('proof/odd-plus-odd', 'Practice parity ' + icon('arrow'), 'text')}</div></aside></div>`;
  const run = () => {
    try {
      $('#trace').innerHTML = tracePlot($('#seed').value);
    } catch (e) {
      $('#trace').textContent = e.message;
    }
  };
  const form = main.querySelector('#sequence');
  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    e.stopPropagation();
    run();
  });
  form?.querySelectorAll('[data-seed]').forEach((b) =>
    b.addEventListener('click', () => {
      $('#seed').value = b.dataset.seed;
      run();
    }),
  );
}
const probabilityGuide = () => `<h2>How much evidence is enough?</h2>
  <p>In the ${go('probability', 'probability lab', 'link')}, two possible answers can have very different chances. See how few comparisons can prove an upper bound for a single spawn point. This experiment runs locally, separate from graded proofs.</p>`;

const spot = (i) => String.fromCharCode(65 + i);
const spawnRules = {
  equal: 'All spots equally likely',
  partial: 'Some at least as likely as A',
  chain: 'A chain of comparisons',
  none: 'No comparisons',
};
const spawnClaims = [
  ['Below 50%', 2, true],
  ['At most 50%', 2, false],
  ['Below 25%', 4, true],
  ['Below 10%', 10, true],
];

// Each edge gives a one-way lower bound. Equality needs both directions.
function spawnModel(n, rule, known, claim) {
  if (
    !Number.isInteger(n) ||
    n < 2 ||
    n > 20 ||
    !Object.hasOwn(spawnRules, rule) ||
    !Number.isInteger(known) ||
    known < 1 ||
    known >= n ||
    !Number.isInteger(claim) ||
    !spawnClaims[claim]
  )
    throw Error('Check the spawn settings.');
  const [, denominator, strict] = spawnClaims[claim];
  const edges = [];
  for (let i = 1; i < n; i++) {
    if (rule === 'equal') edges.push([0, i, 1, 1], [i, 0, 1, 1]);
    if (rule === 'partial' && i <= known) edges.push([0, i, 1, 1]);
    if (rule === 'chain') edges.push([i - 1, i, 1, i === 1 ? 2 : 1]);
  }
  return { n, edges, threshold: [1, denominator], strict };
}

// Positions identify outcomes. Only arrows from the checked certificate are lit.
function spawnPlot(n, steps) {
  const used = new Set(steps.map(([, v]) => v));
  const points = Array.from({ length: n }, (_, i) => {
    if (n === 2) return [90 + 180 * i, 180];
    if (!i) return [180, 180];
    const t = (2 * Math.PI * (i - 1)) / (n - 1) - (n === 3 ? 0 : Math.PI / 2);
    return [180 + 145 * Math.cos(t), 180 + 145 * Math.sin(t)];
  });
  const arrows = steps
    .map(([u, v]) => {
      const [x, y] = points[u],
        [a, b] = points[v];
      const angle = Math.atan2(b - y, a - x),
        length = Math.hypot(b - y, a - x) - 20;
      return `<g transform="translate(${x} ${y}) rotate(${(angle * 180) / Math.PI})"><path d="M${u ? 16 : 27} 0H${length}m-7 -4 7 4-7 4"/></g>`;
    })
    .join('');
  const dots = points
    .map(([x, y], i) => {
      const cls = !i ? 'chosen' : used.has(i) ? 'linked' : 'other';
      return `<g class="${cls}" transform="translate(${x} ${y})"><circle r="${i ? 16 : 27}"/><text y="6">${spot(i)}</text></g>`;
    })
    .join('');
  return `<svg class="spawnPlot" viewBox="0 0 360 360" aria-hidden="true" focusable="false">
    <circle class="orbit" cx="180" cy="180" r="145"/>${arrows}${dots}</svg>`;
}

function spawnAnswer(input, engine) {
  const model = { ...input, ...engine.prepareComparisons(input) };
  const result = engine.certify(model);
  if (!engine.verifyCertificate(model, result) || !engine.verifyMinimum(model, result))
    throw Error('The comparisons failed verification. No conclusion is available.');
  const { bound, certificate, proved } = result;
  const steps = certificate.map((i) => model.edges[i]);
  const {
    n,
    strict,
    threshold: [, d],
  } = model;
  // A separate pass for teaching. The certificate only uses the selected comparisons.
  const { lower, upper } = engine.probabilityInterval(model);
  const fraction = ([a, b]) => (b === '1' ? a : a + '/' + b);
  const exact = fraction(lower) === fraction(upper);
  const full = exact
    ? fraction(lower) + (100 % n === 0 ? ' (' + 100 / n + '%)' : '')
    : fraction(lower) + ' to ' + fraction(upper);
  const excluded = strict
    ? BigInt(lower[0]) * BigInt(d) >= BigInt(lower[1])
    : BigInt(lower[0]) * BigInt(d) > BigInt(lower[1]);
  const verdict = proved ? 'Proved' : excluded ? 'Disproved' : 'Unresolved';
  const target = 100 / d;
  // The presets use only unit and half weights, so these percentages are exact.
  const multiple = Number(bound[1]) / Number(bound[0]);
  const count = steps.length;
  const comparisonCount = count + (count === 1 ? ' comparison' : ' comparisons');
  let explanation;
  if (proved && count === 2 && multiple === 3) {
    const [b, c] = steps.map(([, v]) => spot(v));
    explanation = `If A had a ${target}% chance, ${b} and ${c} would each need at least ${target}% too. That adds up to at least ${3 * target}% across three spots.`;
  } else if (proved) {
    const total = target * multiple;
    explanation = `At ${target}%, A and the ${count === 1 ? 'linked spot' : 'linked spots'} would need at least ${total}% in total. ${total === 100 ? 'Any higher would put the total over 100%.' : 'Only 100% is available.'}`;
  } else if (excluded) {
    explanation = `All ${n} spots have equal chances. A’s chance is ${fraction(lower)}, ${n === d ? 'exactly ' + target + '%. The claim requires less.' : 'above ' + target + '%.'}`;
  } else if (!count) {
    explanation = `Counting ${n} spots tells us nothing about their relative chances. We need a rule connecting A to another spot.`;
  } else {
    explanation = `A can have a chance of ${fraction(bound)} or even zero. Both fit the rules. Stronger comparisons could settle the claim.`;
  }
  const links = steps
    .map(([u, v, , den]) => `<li>P(${spot(v)}) ≥ P(${spot(u)})${den === 2 ? ' / 2' : ''}</li>`)
    .join('');
  return `<section class="chart">
    <div class="spawnScene">${spawnPlot(n, steps)}
    <div class="stack">
      <div class="micro">Claim &nbsp; P(A) ${strict ? '&lt;' : '≤'} ${target}%</div>
      <h2>${verdict}</h2>
      <p>${explanation}</p>
      <dl><dt>Bound from ${comparisonCount}</dt><dd>P(A) ≤ ${fraction(bound)}</dd>
      <dt>${exact ? 'Exact chance' : 'Possible range'} using all the rules</dt><dd>${full}</dd></dl>
    </div></div>
    <div class="legend"><span>A · Chosen spot</span>${count ? '<span class="trail">→ Comparison used</span>' : ''}${count < n - 1 ? '<span>○ Unused spot</span>' : ''}</div>
    </section>
    <section class="box stack tight">
    <div class="micro">${proved ? 'Proof using ' : 'Upper bound using '}${comparisonCount}</div>
    <h2>Why this works</h2>
    ${
      count
        ? `<p>Only one spot wins each round. The combined chance of ${count === 1 ? 'these two spots' : 'these ' + (count + 1) + ' spots'} is at least ${multiple} times the chance of A, and at most 1.</p>
    <code>${multiple} × P(A) ≤ 1 &nbsp; ⇒ &nbsp; P(A) ≤ ${fraction(bound)}</code>
    ${excluded ? `<p>To disprove the claim we also need the reverse comparisons. All ${n} chances are equal and add up to 1, so ${n} × P(A) = 1.</p>` : ''}
    <details><summary>Inspect the comparisons</summary><ol>${links}</ol></details>`
        : '<p>Without comparisons, the only upper bound is 1. A could take all the probability.</p>'
    }
    <p class="tiny">Lemmas checks the arithmetic in this browser using exact fractions. ${proved ? 'No smaller set of the supplied comparisons proves this claim.' : 'The full range shows which chances fit the rules.'}</p>
    </section>`;
}

function probabilityLab(engine) {
  const choices = (start, end, selected) =>
    Array.from({ length: end - start + 1 }, (_, i) =>
      opt(start + i, start + i, start + i === selected),
    ).join('');
  main.innerHTML = `<section class="field"><div class="eyebrow"><i></i>Probability lab</div>
  <h1>Here or <em>elsewhere?</em></h1>
  <p>You pick spot A before a round begins. The game chooses one spawn point. Either you land at A or you don’t. Can we rule out a 50/50 chance?</p></section>
  <div class="spawnLayout">
  <section id="spawnSettings" class="box stack" aria-label="Spawn settings">
    <h2>Set the rules</h2>
    <label>Spawn points<select id="spawnN">${choices(2, 20, 20)}</select></label>
    <label>What we know<select id="spawnRule">${Object.entries(spawnRules)
      .map(([key, name]) => opt(key, name))
      .join('')}</select></label>
    <label id="spawnPartial" hidden>Other spots at least as likely as A<select id="spawnKnown">${choices(1, 19, 2)}</select></label>
    <p id="spawnFact">Every spot has the same chance. Each equality gives a comparison in both directions.</p>
    <label>Claim about A’s chance<select id="spawnClaim">${spawnClaims.map(([name], i) => opt(i, name)).join('')}</select></label>
    <hr><p>Try keeping 20 spots and comparing just two of them with A. What can you still prove?</p>
  </section>
  <div class="stack" id="spawnResult" aria-live="polite">${spawnAnswer(spawnModel(20, 'equal', 2, 0), engine)}</div></div>`;
  main.querySelector('#spawnSettings')?.addEventListener('change', (e) => {
    const n = Number($('#spawnN').value),
      rule = $('#spawnRule').value;
    const known = Math.min(n - 1, Number($('#spawnKnown').value));
    if (e.target.id === 'spawnN') $('#spawnKnown').innerHTML = choices(1, n - 1, known);
    $('#spawnPartial').hidden = rule !== 'partial';
    const facts = {
      partial: `${known === 1 ? 'B is' : known === 2 ? 'B and C are' : 'B through ' + spot(known) + ' are'} at least as likely as A. The exact chances are unknown.`,
      chain:
        'B is at least half as likely as A.' +
        (n > 2 ? ' Each spot after B is at least as likely as the previous one.' : ''),
      none: 'The game picks one spot. We know nothing about the weights it uses.',
      equal: 'Every spot has the same chance. Each equality gives a comparison in both directions.',
    };
    $('#spawnFact').textContent = facts[rule];
    try {
      const model = spawnModel(n, rule, known, Number($('#spawnClaim').value));
      $('#spawnResult').innerHTML = spawnAnswer(model, engine);
    } catch (error) {
      $('#spawnResult').innerHTML = `<div class="error" role="alert">${h(error.message)}</div>`;
    }
  });
}
function rows() {
  const q = query.toLowerCase().trim().replaceAll('×', '*');
  const rewards = {
    'All XP': () => true,
    '10–20 XP': (v) => v <= 20,
    '25–40 XP': (v) => v >= 25 && v <= 40,
    '45+ XP': (v) => v >= 45,
  };
  const items = S.lessons.filter(
    (l) =>
      rewards[reward](l.xp) &&
      (topic === 'All' || l.topic === topic) &&
      (level === 'All levels' || l.level === level) &&
      (!S.user || status === 'All progress' || finished(l.id) === (status === 'Solved')) &&
      [num(l), l.title, l.topic, l.goal, l.statement, l.description, ...l.rules]
        .join(' ')
        .toLowerCase()
        .includes(q),
  );
  $('#count').textContent = items.length;
  document.querySelectorAll('[data-act=topic]').forEach((b) => {
    const on = b.dataset.value === topic;
    b.setAttribute('aria-pressed', on);
    b.classList.toggle('on', on);
  });
  $('#rows').innerHTML = items.length
    ? `<div class="row heads"><span>#</span><span>Challenge</span><span>Goal</span><span>Topic</span><span>Difficulty</span><span>Reward</span><span></span></div>` +
      items
        .map((l) =>
          go(
            'proof/' + l.id,
            `<span class="ord">${finished(l.id) ? '<span class="done" title="Solved" aria-label="Solved">' + icon('tick', 18) + '</span>' : num(l)}</span><span class="title">${h(l.title)}</span><span class="math">${scrub(l.goal)}</span>${topicTag(l)}${difficulty(l)}<span class="xp">${l.xp} XP</span>${icon('next', 15)}`,
            'row',
          ),
        )
        .join('')
    : `<div class="empty">No matches. ${btn('clear', 'Clear all filters', 'link')}</div>`;
}
const storage = {
  read(k) {
    try {
      return localStorage.getItem(k) || '';
    } catch {
      return '';
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {
      toast('This browser could not save your draft.');
    }
  },
  remove(k) {
    try {
      localStorage.removeItem(k);
    } catch {}
  },
};
const draft = (l) => 'lemmas:v1:' + draftOwner() + ':' + l.id + ':' + l.version;
const proofLink = (id, cls = 'link') => go('proof/' + id, h(get(id)?.title || id), cls);
const selectHelp = (guided = false) =>
  `<select name="assistance" aria-label="Assistance">${Object.entries(label)
    .filter(([k]) => guided || k !== 'guided')
    .map(([k, t]) => opt(k, t))
    .join('')}</select>`;
const aid = (
  l,
) => `<div class="box"><h3>Need a hand?</h3>${l.hints.map((hint, i) => `<details><summary>Hint ${i + 1}</summary><p>${h(hint)}</p></details>`).join('')}
  <details><summary>Worked example</summary><div class="stack tight"><pre class="snip">${h(l.example)}</pre><p>${h(l.why)}</p>${btn('use', 'Try this example', 'link', l.example)}</div></details></div>`;
function proof(l) {
  const idx = byLesson().get(l.id),
    saved = storage.read(draft(l));
  main.innerHTML =
    crumb('Lesson ' + num(l) + ' of ' + S.lessons.length) +
    `<div class="split">
  <div class="stack"><div class="box stack">
  <div class="between"><div class="flex">${topicTag(l)} · ${difficulty(l)}</div><span id="lessonStatus" class="tag">${finished(l.id) ? icon('tick') + ' Solved' : l.xp + ' XP'}</span></div>
  <h1>${h(l.title)}</h1><p>${h(l.description)}</p>
  <div class="goalPlate"><div class="micro">Statement to prove</div><div class="math formula">${scrub(l.goal)}</div></div>
  <details class="contract"><summary>Challenge details and assumptions</summary>
  <div class="stack tight">
  <p>Known result · Lemmas curriculum · ${l.minutes} min</p>
  <p>Use the variables and assumptions in the statement below. The checker allows the listed practice tactics and standard rules of natural numbers, equality and logic. No extra imports or axioms.</p>
  <p>${l.xp} private XP on the first ${offline ? 'local' : 'signed-in'} pass. Repeating this exercise or trying an alternative proof adds no XP.</p>
  <p>Export target · Lean 4.36.0 with Std · ${S.lean ? 'Replay enabled' : 'Replay unavailable'}</p>
  <span class="micro">Statement SHA-256</span><code>${l.version}</code>
  <span class="micro">Checker revision</span><code>${l.engine}</code>
  </div></details>
  <form data-form="proof" data-id="${l.id}"><div class="editor"><div class="edtag">${icon('edit', 14)} Proof editor &nbsp; / &nbsp; Practice rules</div><pre>${h(l.statement)}</pre><textarea aria-label="Proof body" rows="5" spellcheck="false" autocapitalize="off" autocomplete="off" name="proof" required maxlength="4096" id="editor" placeholder="-- Enter one tactic per line">${h(saved)}</textarea></div>
  <div class="between"><span class="tiny" id="draft">${saved ? 'Draft restored on this device' : 'Ctrl / ⌘ + Enter to check'}</span>${btn('erase', 'Clear editor', 'text')}</div>
  <div class="between"><label>Assistance ${selectHelp(true)}</label><button class="btn" ${S.paused ? 'disabled' : ''}>${icon('check')} Check proof</button></div>
  ${errorField}<div id="outcome" role="status"></div></form>
  <p class="tiny">${S.lean ? 'Practice rules and Lean 4 replay.' : 'Restricted practice rules. Lean replay is off.'} ${go('guide', 'What gets checked?', 'link')}</p>
  </div><div class="between">${idx ? go('proof/' + S.lessons[idx - 1].id, icon('back') + ' Previous lesson', 'text') : '<span></span>'}${idx + 1 < S.lessons.length ? go('proof/' + S.lessons[idx + 1].id, 'Next lesson ' + icon('arrow'), 'text') : go(offline ? 'library' : 'contribute', (offline ? 'Library ' : 'Contribute ') + icon('arrow'), 'text')}</div></div>
  <aside class="stack"><div class="box stack tight"><h3>Available tactics</h3><p class="mute">Click to insert a line. You can also type your own steps with supported rules.</p><div class="flex">${l.tools.map((t) => btn('insert', h(t), 'tool', t)).join('')}</div></div>
  ${aid(l)}${l.topic === 'Parity' ? '<div class="box stack tight"><div class="micro">Open question</div><p>What if you repeat one rule for even numbers and another for odd numbers?</p>' + featureLink() + '</div>' : ''}<div class="box stack tight"><h3>Connections</h3>${l.requires.length ? '<div class="micro">Builds on</div>' + l.requires.map((id) => proofLink(id)).join('') : ''}${go('map/' + l.id, icon('map') + ' View on proof map', 'text')}${offline ? '' : go('result/' + l.id, icon('book') + ' Read the proof', 'text') + go('contribute/' + l.id, icon('edit') + ' Explain this lesson', 'text')}</div>
  ${!S.user ? `<div class="notify"><p>Try it as a guest. ${btn('signup', 'Join Lemmas', 'link')} to save progress and earn XP.</p></div>` : ''}</aside></div>`;
  if (S.paused)
    $('#outcome').textContent = 'Practice checks are paused. You can still edit and save your draft.';
}
function saveDraft() {
  const editor = $('#editor');
  if (!editor) return;
  const l = get(editor.form.dataset.id);
  storage.set(draft(l), editor.value);
  $('#draft').textContent = 'Draft saved on this device';
  $('#outcome').replaceChildren();
  editor.form.querySelector('.error').textContent = '';
}
async function grade(form, b) {
  const l = get(form.dataset.id),
    nonce = offline ? String(Date.now()) : crypto.randomUUID(),
    editor = form.elements.proof;
  const target = $('#outcome');
  target.textContent = S.lean ? 'Checking rules and replaying in Lean…' : 'Checking proof…';
  let result;
  try {
    result = await api('attempt', { ...b, lesson: l.id, version: l.version, nonce });
  } catch (e) {
    target.replaceChildren();
    throw e;
  }
  if (S.user) {
    await refresh();
  }
  if (editor.value !== b.proof || !form.isConnected) return;
  const { result: r, earned, replay, id } = result;
  const next = S.lessons[byLesson().get(l.id) + 1];
  target.innerHTML = r.ok
    ? `<div class="good stack tight"><strong>${smallStar} ${replay.status === 'passed' ? 'Proof checked in Lean' : 'Practice proof checked'} ${earned ? ' · +' + earned + ' XP' : ''}</strong><p>${h(l.why)}</p>
  <p class="tiny">${replay.status === 'passed' ? 'Replayed with Lean ' + h(replay.version) : 'Checked with the Lemmas practice rules only.'}</p>
  <details class="evidence"><summary>Inspect the check</summary><div class="stack tight">
   <div class="micro">Exact statement</div><pre class="snip">${h(l.statement)}</pre>
   <div class="micro">Your steps</div><pre class="snip">${h(b.proof)}</pre>
   <p>${r.used?.length ? 'Rules used · ' + r.used.map(h).join(', ') : 'No named library rules were needed.'}</p>
   ${replay.status === 'passed' ? '<p>Axioms · ' + (replay.axioms?.map(h).join(', ') || 'None') + '</p><div class="micro">Lean source · SHA-256</div><code>' + h(replay.sha256) + '</code>' : '<p>Lean has not checked this attempt. You can run the exported proof separately.</p>'}
   </div></details>
  <div class="flex">${next ? go('proof/' + next.id, 'Next lesson ' + icon('arrow'), 'btn sm') : go(offline ? 'library' : 'contribute', offline ? 'Explore the library' : 'Write an explanation', 'btn sm')}${exportLink(id)}</div>
  ${!id ? '<details><summary>Lean source</summary><pre class="snip">' + h(result.lean) + '</pre></details>' : ''}</div>`
    : `<div class="error stack tight"><strong>${r.line ? 'Line ' + r.line + ' · ' : ''}Try again</strong><p>${h(r.message)}</p>${r.goals?.length ? '<pre class="snip">' + h(r.goals.join('\n')) + '</pre>' : ''}</div>`;
  if (r.ok && S.user && finished(l.id)) $('#lessonStatus').innerHTML = icon('tick') + ' Solved';
  target.scrollIntoView({ block: 'nearest' });
}
const card = (l, path = offline ? 'proof' : 'result') =>
  go(
    path + '/' + l.id,
    `<div class="between"><span class="micro">${num(l)} · ${l.topic}</span>${finished(l.id) ? icon('tick') : icon('next', 14)}</div><h3>${h(l.title)}</h3><div class="math">${scrub(l.goal)}</div>`,
    'step',
  );
const after = (l) => S.lessons.filter((n) => n.requires.includes(l.id));
// These panels describe different relationships. Sharing a definition is
// never evidence that one lesson's theorem was used to prove another.
const concepts = [
  ['∃', 'Existence', 'Give a value and prove it works.'],
  ['∣', 'Divisibility', 'a divides b when b = a × k for a natural number k.'],
  ['→', 'Implication', 'Assume the premise, then prove the conclusion.'],
  ['↔', 'Equivalence', 'Prove both implications.'],
  ['∧', 'Conjunction', 'Establish both parts.'],
  ['∨', 'Disjunction', 'Establish at least one part.'],
  ['=', 'Equality', 'Both expressions denote the same value.'],
  ['*', 'Multiplication', 'Multiplication of natural numbers.'],
  ['+', 'Addition', 'Addition of natural numbers.'],
];
function connections(l, plans) {
  const related = (test) =>
    S.lessons
      .filter((n) => n.id !== l.id && test(n))
      .map((n) => go('map/' + n.id, h(n.title), 'link'))
      .join(' ');
  const rules = l.rules
    .map(
      (rule) =>
        `<div class="rail"><code>${h(rule)}</code><span class="mute">Also used in</span>${related((n) => n.rules.includes(rule)) || '<span class="mute">no other example yet</span>'}</div>`,
    )
    .join('');
  const definitions = concepts
    .filter(([symbol]) => l.goal.includes(symbol))
    .map(
      ([symbol, name, description]) =>
        `<div class="stack tight"><div class="rail"><code>${scrub(symbol)}</code><strong>${name}</strong><p>${description}</p></div><div class="rail">${related((n) => n.goal.includes(symbol))}</div></div>`,
    )
    .join('');
  const routes = plans
    .map(
      (p) =>
        `<div class="stack tight">${go('work/' + p.id, h(p.title), 'link')}<span class="mute">Proposed by @${h(p.handle)} · Unverified</span><div class="rail">${p.prerequisites.map((id) => proofLink(id)).join('')}</div></div>`,
    )
    .join('');
  return `<section class="box stack tight">
   <h3>Connections</h3>
   <details open><summary>Proof rules · ${l.rules.length}</summary><div class="stack tight">${rules || '<p>This example needs no named library lemmas.</p>'}</div></details>
   <details><summary>Definitions in the statement</summary><div class="stack">${definitions || '<p>This statement introduces no additional operators.</p>'}</div></details>
   ${offline ? '' : `<details><summary>Open proposals · ${plans.length}</summary><p>These proposals suggest this lesson as a prerequisite. Each claim still needs a proof.</p><div class="stack gap">${routes || go('contribute/proposal', 'Propose a lemma', 'link')}</div></details>`}
 </section>`;
}
function mapPage(l, plans = []) {
  const group = (title, items, empty) =>
    `<div class="stack tight"><div class="micro">${title}</div>${items.map((k) => card(k, 'map')).join('') || '<p class="notify">' + empty + '</p>'}</div>`;
  main.innerHTML =
    header(
      'Proof map',
      'Choose a star to trace the lessons behind it. Lines show suggested prerequisites. The rules used in each proof are listed separately.',
    ) +
    `<div class="stack"><div class="between"><label>Explore from<select id="maplesson">${lessonOptions(l.id)}</select></label><span class="mute">${S.completed.length} of ${S.lessons.length} lessons solved</span></div>
  ${graph(l)}<div class="mapRow">${group('Start here', l.requires.map(get), 'No prerequisites. Start here!')}<div class="flow">${icon('arrow', 23)}</div><div class="box current stack"><div class="micro">Selected · ${num(l)}</div><h2>${h(l.title)}</h2><div class="math">${scrub(l.goal)}</div><p>${h(l.description)}</p>${go('proof/' + l.id, 'Open lesson ' + icon('arrow'))}</div><div class="flow">${icon('arrow', 23)}</div>${group('Leads to', after(l), offline ? 'End of this branch. Explore another lesson.' : 'End of this branch. Try contributing an explanation.')}</div>
  ${connections(l, plans)}
  <h2 class="gap">All topics</h2><div class="cols">${[...new Set(S.lessons.map((n) => n.topic))]
    .map(
      (t) =>
        `<div class="box"><h3>${icon(t)} ${t}</h3><div class="flex">${S.lessons
          .filter((n) => n.topic === t)
          .map((n) =>
            go('map/' + n.id, num(n), n.id === l.id ? 'chip on' : finished(n.id) ? 'chip done' : 'chip'),
          )
          .join('')}</div></div>`,
    )
    .join('')}</div></div>`;
}
// @hosted:start
const publicTile = (w) =>
  go(
    'work/' + w.id,
    `<div class="between"><span class="tag">${w.kind === 'proposal' ? 'Unverified proposal' : 'Reviewed explanation'}</span><span class="tiny">${date(w.reviewed)}</span></div><h3 class="gap">${h(w.title)}</h3><p>by @${h(w.handle)} ${w.points ? ' · ' + w.points + ' points' : ''}</p>`,
    'result',
  );
const rank = () =>
  `<div class="box"><h3>Contributor standings</h3><p class="mute">Ranked by reviewed contributions. Practice XP stays private.</p>${C.ranking.map((r) => go('user/' + r.handle, '@' + h(r.handle) + '<strong>' + r.points + ' pts</strong>', 'rank')).join('') || '<p class="gap">The first accepted explanation will open the leaderboard.</p>'}</div>`;
function library() {
  main.innerHTML =
    header(
      'Proof library',
      'Study a worked example, inspect the exact statement or read the community’s explanations.',
    ) +
    `<div class="split"><div class="stack">
  <div class="between"><h2>Worked proofs</h2><label class="search">${icon('search')}<input type="search" id="libraryQ" aria-label="Search proofs" placeholder="Search proofs and authors" maxlength="120"></label></div>
  <div class="cols" id="results"></div></div><aside class="stack">${rank()}<div class="stack" id="publications"></div></aside></div>`;
  filterLibrary('');
}
let searchTimer,
  searchVersion = 0;
function filterLibrary(q) {
  const version = ++searchVersion;
  clearTimeout(searchTimer);
  const needle = q.toLowerCase().trim();
  $('#results').innerHTML =
    S.lessons
      .filter((l) =>
        [l.topic, l.title, l.goal, l.statement, l.example, l.description, ...l.rules]
          .join(' ')
          .toLowerCase()
          .includes(needle),
      )
      .map((l) => card(l))
      .join('') || '<p class="empty">No matching lessons.</p>';
  const target = $('#publications');
  const show = (rows) => {
    target.innerHTML =
      '<h3>' +
      (needle ? 'Matching publications' : 'Recently published') +
      '</h3>' +
      (rows.map(publicTile).join('') ||
        '<p>No matching publications.</p>' + go('projects', 'See open tasks', 'btn outline'));
  };
  if (!needle) return show(C.publications);
  target.textContent = 'Searching publications…';
  searchTimer = setTimeout(async () => {
    if (!target.isConnected || version !== searchVersion) return;
    try {
      const results = await api('library?q=' + encodeURIComponent(needle));
      if (version === searchVersion && target.isConnected) show(results.items);
    } catch {
      if (version === searchVersion) target.textContent = 'Could not load matching publications.';
    }
  }, 220);
}
function resultPage(l) {
  main.innerHTML =
    crumb(h(l.title), 'Library', 'library') +
    `<div class="split"><div class="stack"><div class="box stack">
  <div class="flex"><span class="tag">Known result</span><span class="tag neutral">Curriculum example</span></div>
  <h1>${h(l.title)}</h1><div class="math formula">${scrub(l.goal)}</div><p>${h(l.description)}</p>
  <h3>Worked proof</h3><pre class="snip">${h(l.statement + '\n  ' + l.example.replaceAll('\n', '\n  '))}</pre>
  <p>${h(l.why)}</p><p class="tiny">Lemmas curriculum · Restricted practice checker · No novelty claim</p>
  <div class="flex">${go('proof/' + l.id, 'Try this proof ' + icon('arrow'))}${btn('share', icon('copy') + ' Copy link', 'text')}<a href="/api/example/${l.id}" class="link" download>Export proof</a></div>
  <details><summary>Statement and checker fingerprints</summary><p>SHA-256 of the Lean statement</p><pre class="snip">${l.version}</pre><p>Practice engine</p><pre class="snip">${l.engine}</pre></details>
  </div><h2>Community explanations</h2>${
    C.publications
      .filter((w) => w.lesson === l.id)
      .map(publicTile)
      .join('') || '<p>No explanations published yet.</p>'
  }${go('contribute/' + l.id, 'Write an explanation', 'link')}</div>
  <aside class="stack"><div class="box stack"><h3>Learning path</h3>${l.requires.map((k) => proofLink(k)).join('') || '<p>No prerequisites.</p>'}${go('map/' + l.id, 'View related lessons ' + icon('arrow'), 'text')}</div><div class="box stack"><h3>Suggested next lessons</h3>${
    after(l)
      .map((n) => card(n))
      .join('') || go('library', 'Explore other proofs', 'link')
  }</div></aside></div>`;
}
const reviewFields = (
  action,
  id,
) => `<form data-form="${action}" data-id="${id}" class="gap">${action === 'dispute' ? '' : `<label>Decision<select name="decision">${action === 'review' ? opt('accept', 'Approve for publication') + opt('decline', 'Decline') : opt('uphold', 'Keep published') + opt('withdraw', 'Withdraw and reverse points')}</select></label>`}
  <label>${action === 'dispute' ? 'What should be checked?' : 'Public reason'}<textarea name="reason" rows="3" required minlength="12" maxlength="1000"></textarea></label>
  ${action !== 'dispute' ? '<label class="check"><input name="independent" type="checkbox" required>I have no conflict of interest. I checked accuracy, sources, scope and attribution.</label>' : ''}${errorField}<button class="btn sm">${action === 'dispute' ? 'Submit report' : 'Record decision'}</button></form>`;
const detailsOf = (
  w,
) => `<div class="stack tight">${w.task ? go('projects', 'Project ' + w.task.id + ' · ' + h(w.task.title), 'link') : ''}<div class="flex"><span class="tag neutral">${w.kind === 'proposal' ? 'Proposed lemma · Unverified' : 'Explanation'}</span><span class="mute">${label[w.assistance]} · ${h(w.license)}</span></div>
  ${w.statement ? '<pre class="snip">' + h(w.statement) + '</pre>' : ''}<p class="narrative">${h(w.body)}</p><p><strong>Source or motivation</strong> &nbsp; ${h(w.source)}</p>
  ${w.proof ? `<details open><summary>Attached practice proof</summary><div class="stack tight"><p class="mute">${label[w.proof.assistance]} · ${w.proof.replay.status === 'passed' ? 'Lean ' + h(w.proof.replay.version) + ' replay passed' : 'Practice rules only'}</p><pre class="snip">${h(w.proof.lean)}</pre><p>Rules used &nbsp; ${h(w.proof.used?.join(', ') || 'No named library lemmas')}</p><span class="tiny">Source SHA-256 &nbsp; ${h(w.proof.leanSha256)}</span></div></details>` : ''}
  ${w.prerequisites?.map((id) => proofLink(id)).join('') || ''}
  ${w.reason ? `<p class="notify">Reviewed by @${h(w.reviewer)} · ${date(w.reviewed)}<br>${h(w.reason)}</p>` : ''}
  ${w.corrections?.map((c) => `<p class="notify">${h(c.decision)} · @${h(c.reviewer)} · ${date(c.created)}<br>${h(c.reason)}</p>`).join('') || ''}</div>`;
function workPage(w) {
  const taken = w.status === 'withdrawn';
  main.innerHTML =
    crumb('Publication ' + w.id, 'Library', 'library') +
    `<div class="box article stack">${
      taken
        ? '<h1>Publication withdrawn</h1>' +
          w.corrections.map((c) => '<p>' + h(c.reason) + '</p>').join('')
        : `<h1>${h(w.title)}</h1><div class="flex">${go('user/' + w.handle, '@' + h(w.handle), 'link')} · ${date(w.reviewed)} · ${w.points} contribution points</div>
  ${w.lesson ? go('result/' + w.lesson, 'Read the original exercise', 'link') : ''}${detailsOf(w)}`
    }
  <details class="evidence"><summary>Publication receipt</summary>
  <div class="stack tight"><p>Save a copy of this public record and its place in the daily log. The current UTC day can still change. Download the final receipt after midnight UTC.</p>
  <p class="tiny">No external timestamp is attached. This receipt checks the publication record. Mathematical verification is separate.</p>
  <a class="link" download href="/api/receipt/${w.id}">Download receipt</a></div></details>
  <div class="tiny">Record SHA-256 &nbsp; ${h(w.digest)}</div><div class="flex">${btn('share', icon('copy') + ' Copy citation link', 'text')}${btn('download', 'Export record', 'text', w.id)}</div>
  ${!taken && S.user ? `<details><summary>Report a concern</summary>${reviewFields('dispute', w.id)}</details>` : ''}</div>`;
}
function contribution(l, proposal = false, project = null) {
  const attach = S.history.filter((a) => a.lesson === l.id && a.result.ok);
  const original = S.completed.find((c) => c.lesson === l.id);
  if (original && !attach.some((a) => a.id === original.attempt))
    attach.push({
      id: original.attempt,
      created: original.created,
      source: 'First completion',
      assistance: 'first',
    });
  const available = C.holds.filter((r) => r.lesson === l.id);
  const own = available.find((r) => r.handle === who());
  const draftKey =
    'contribution:' +
    draftOwner() +
    ':' +
    (project ? 'task-' + project.id : proposal ? 'proposal' : l.id);
  main.innerHTML =
    header(
      'Contribute',
      'Help the next person understand a proof, or propose a lemma for the library.',
    ) +
    `<div class="split">
  <div class="stack"><div class="tabs">${go('projects', 'Project tasks', 'chip' + (project ? ' on' : ''))}${go('contribute', 'Explain a proof', 'chip' + (!proposal && !project ? ' on' : ''))}${go('contribute/proposal', 'Propose a lemma', 'chip' + (proposal ? ' on' : ''))}${S.user ? go('queue', 'Submissions', 'chip') : ''}</div>
  <div class="box stack">${
    proposal
      ? `<div class="notify">Proposals are shared as unverified questions after review. They earn no points. Check the ${go('library', 'library', 'link')} for similar results first.</div>`
      : `${project ? `<div class="micro">Project task · ${project.id}</div><h2>${h(project.title)}</h2><p class="narrative">${h(project.rubric)}</p><p>Due ${h(new Date(project.due).toLocaleString())}. Attach your own passing proof. ${go('proof/' + l.id, 'Open editor', 'link')}</p>` : '<label>Choose a lesson<select id="task">' + lessonOptions(l.id) + '</select></label>'}<div class="math">${scrub(l.goal)}</div><div class="between">${go('result/' + l.id, 'Read the worked proof', 'link')}<span class="tag">20 contribution points</span></div>
  <p>Explain why the proof works. Give a concrete example and address a likely misunderstanding.</p>
  <div class="mute">${available.length ? h(available.map((r) => '@' + r.handle).join(', ')) + ' working on this. ' : ''}${own ? 'Your hold ends ' + h(new Date(own.expires).toLocaleString()) : S.user ? btn('hold', 'Signal interest for 48 hours', 'link', l.id) : ''}</div>`
  }
  ${
    S.user
      ? `<form data-form="contribute" data-task="${project?.id || ''}" data-id="${proposal ? '' : l.id}" data-draft="${h(draftKey)}">
  <label>Title<input required name="title" minlength="3" maxlength="120"></label>
  <label>${proposal ? 'Statement, assumptions and motivation' : 'Your explanation'}<textarea required name="body" rows="8" minlength="30" maxlength="4000"></textarea></label>
  ${proposal ? `<label>Suggested prerequisites (up to eight)<select multiple size="6" name="prerequisite">${lessonOptions()}</select></label>` : ''}
  <label>Source or motivation<input required name="source" minlength="2" maxlength="500" placeholder="Cite your sources or describe your own work"></label>
  <label>Authorship${selectHelp()}</label>
  ${!proposal && attach.length ? `<label>Include a saved proof<select name="attempt" ${project ? 'required' : ''}>${opt('', project ? 'Select a proof' : 'Keep my proof private') + attach.map((a) => opt(a.id, date(a.created) + ' · ' + (label[a.assistance] || 'Saved') + ' · ' + a.source.slice(0, 50))).join('')}</select></label><p class="tiny">If you attach a proof, its steps, generated Lean source, assistance and check record become public on acceptance. The award is for your explanation.</p>` : ''}
  <label class="check"><input type="checkbox" name="license" required>I have the right to share this work. If accepted, I agree to publish it under <a class="link" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a></label>
  ${errorField}<button class="btn">Submit for review ${icon('arrow')}</button></form>`
      : `<div class="notify">Sign in to submit work under your handle.</div><div class="flex">${btn('login', 'Sign in')}${btn('signup', 'Join Lemmas', 'btn outline')}</div>`
  }</div></div>
  <aside class="stack"><div class="box stack tight"><h3>What earns credit?</h3>${go('projects', 'Browse project tasks ' + icon('arrow'), 'text')}<p>A steward checks correctness, clarity, sources and attribution. Each accepted explanation earns its author 20 points, once per lesson or project brief.</p><p>Interest signals are public and nonexclusive. You can still write your own explanation.</p><p class="mute">${C.sponsorship ? 'See project tasks for external awards.' : 'Cash bounties are closed.'} Points have no monetary value.</p></div>${rank()}</aside></div>`;
  const form = $('[data-form=contribute]');
  if (form)
    try {
      const obj = JSON.parse(storage.read(draftKey) || '{}');
      for (const k of ['title', 'body', 'source', 'assistance', 'prerequisite'])
        if (obj[k] && form.elements[k]) {
          if (k === 'prerequisite' && Array.isArray(obj[k])) {
            for (const option of form.elements[k].options)
              option.selected = obj[k].includes(option.value);
          } else form.elements[k].value = obj[k];
        }
    } catch {}
}
function queue() {
  const steward = S.user.role === 'steward';
  main.innerHTML =
    crumb('Submissions', 'Contribute', 'contribute') +
    header(
      steward ? 'Review queue' : 'Your submissions',
      'Pending work is visible to its author and the review team. Decisions are recorded alongside each submission.',
    ) +
    `<div class="stack">
  ${
    C.submissions
      .map(
        (
          w,
        ) => `<article class="box stack"><div class="between"><h3>${h(w.title)}</h3><span class="tag neutral">${h(w.status)}</span></div><p class="mute">@${h(w.handle)} · ${date(w.created)} · Record ${w.id}</p>
  ${detailsOf(w)}${w.status === 'accepted' ? go('work/' + w.id, 'View publication', 'link') : steward && w.status === 'pending' && w.handle !== who() ? reviewFields('review', w.id) : ''}</article>`,
      )
      .join('') ||
    '<div class="box">No submissions yet. ' + go('contribute', 'Choose a task', 'link') + '</div>'
  }
  <h2>Reports</h2>${C.disputes.map((d) => `<article class="box stack"><h3>${go('work/' + d.submissionId, 'Publication ' + d.submissionId, 'link')} · ${h(d.status)}</h3><p>${h(d.reason)}</p><p>${h(d.resolution)}</p>${steward && d.status === 'open' && who() !== d.handle ? reviewFields('resolve', d.id) : ''}</article>`).join('') || '<p>No reports.</p>'}</div>`;
}
function me() {
  main.innerHTML = `<div class="between">${header('@' + h(who()), S.completed.length + ' completed lessons · ' + xp() + ' practice XP', h(S.user.role))}${btn('logout', 'Sign out', 'btn outline')}</div>
  <div class="split"><section class="box"><h2>Recent attempts</h2><p class="mute">Your last 40 checks. Each lesson awards XP only once.</p>
  <div class="gap">${
    S.history
      .map(
        (
          a,
        ) => `<details><summary>${h(get(a.lesson)?.title || a.lesson)} · ${a.result.ok ? 'Passed' : 'Try again'} · ${date(a.created)}</summary>
  <div class="stack tight"><span class="mute">${label[a.assistance]} · Lean replay ${h(a.replay.status)}</span><pre class="snip">${h(a.source)}</pre><p>${h(a.result.message)}</p>
  <div class="flex">${btn('restore', 'Open in editor', 'link', a.id)}<a class="link" download href="/api/bundle/${a.id}">Export attempt</a></div></div></details>`,
      )
      .join('') || go('', 'Browse challenges', 'link')
  }</div>
  ${S.completed.length ? '<details><summary>All first completions</summary>' + S.completed.map((c) => `<div class="between minirow">${proofLink(c.lesson)}<a download href="/api/bundle/${c.attempt}" class="link">Export · ${c.xp} XP</a></div>`).join('') + '</details>' : ''}</section>
  <aside class="stack">${go('queue', S.user.role === 'steward' ? 'Review queue' : 'Your submissions', 'btn outline')}<div class="box stack"><h3>Contributor profile</h3><form data-form="profile"><label>Short bio<textarea name="bio" maxlength="280" rows="4">${h(S.user.bio)}</textarea></label><p class="tiny">Public once you have an accepted contribution.</p>${errorField}<button class="btn sm">Save profile</button></form></div>
  <div class="box stack tight"><h3>Agent key</h3><p class="mute">Practice attempts and private exports only. ${go('api', 'API guide', 'link')}</p>${S.tokenCreated ? `<p>Issued ${date(S.tokenCreated)}</p>${btn('revoke', 'Revoke key', 'btn outline')}` : btn('issue', 'Generate key', 'btn outline')}</div></aside></div>`;
}
function guide() {
  main.innerHTML = `<article class="article stack">${header('How Lemmas works', 'A lemma is a smaller result that helps you prove something larger. This ladder starts with basic arithmetic and ends with a proof about divisibility.')}
  <div class="box stack"><h2>Try a first proof</h2><p>Each lesson comes with a fixed goal. For <code>1 + 1 = 2</code>, choose <code>rfl</code> and press Check proof. Reflexivity works because both sides reduce to the same number. Hints and examples are available at every step.</p>
  <div>${go('proof/one-plus-one', 'Open lesson 01 ' + icon('arrow'))}</div>
  <h2>What a pass means</h2><p>The server reads one tactic per line and checks a proof tree against a fixed lesson. It supports a small subset of Lean syntax, including natural-number equalities, logical steps and witnesses. A valid proof in full Lean may fall outside this subset. Arbitrary programs and new imports cannot run.</p>
  <p>${S.lean ? 'A second step reconstructs the source and asks Lean 4.36.0 to replay it with the standard library. The receipt records the version, source hash and reported axioms.' : 'This instance uses the practice checker alone. The Lean replay service is off. You can export your proof and check the generated source separately in Lean 4.36.0.'}</p>
  <p>Practice results do not certify the informal meaning of a theorem, originality, authorship or acceptance by Mathlib. The map shows learning prerequisites. Your export lists the rules used and the exact formal statement.</p>
  ${probabilityGuide()}
  <h2>How credit works</h2><p>Each first success earns private practice XP. Disclose help from examples or AI when submitting. Public points come from accepted explanations. A steward reviews accuracy, usefulness, sources and attribution. Proposed lemmas are questions and earn no points. Practice XP and public points have no cash value.</p>
  <p>Contribute only material you can publish under CC BY 4.0. Keep private details out of your text. A signed-in reader can report a publication for review. Withdrawals keep a record and reverse the original points.</p>
  <div>${go('projects', 'Browse project tasks', 'link')}</div></div></article>`;
}
function privacy() {
  main.innerHTML = `<article class="article stack">${header('Privacy and storage', 'Use a pseudonym. You don’t need an email address to practice.')}
  <div class="box stack"><h2>On this device</h2><p>Your reading mode is saved locally. Drafts are stored locally until cleared. Other people using the same browser profile could read them. Signing out clears drafts for your handle on this device. A necessary session cookie keeps you signed in for up to 14 days. We use no advertising or tracking cookies.</p>
  <div>${btn('purge', 'Clear local drafts', 'btn outline')}</div>
  <h2>On the server</h2><p>Guests have no saved attempt history. On the Cloudflare edition, a successful Lean check can be reused for the same proof. The cache holds a fingerprint and the compiler result for up to 30 days between daily cleanups. It contains no account identifier or proof text. Accounts store a handle, a password hash, a recovery-code hash, optional profile text, attempts and progress. Unsuccessful attempts expire after 90 days. Successful attempts and their proof exports are retained for your account. Keep your recovery code somewhere safe.</p>
  <p>A practice key lets an agent submit attempts and read your attempt exports. Your key is shown once and can be revoked in your profile.</p>
  <h2>What becomes public</h2><p>Signaling interest shows your handle for 48 hours. A submitted contribution is shared with stewards. Approval publishes the work, source, assistance, handle, bio and review decision. Report details stay with the reporter and stewards. Public decision reasons and attribution may persist after withdrawal. Daily receipt hashes for published work and corrections remain in the public log. Contact the operator who invited you for account or deletion requests.</p></div></article>`;
}
function apiGuide() {
  main.innerHTML = `<article class="article stack">${header('Practice API', 'Submit a bounded proof from your own agent. The same practice checker handles browser and agent work.')}
  <div class="box stack"><h2>Start with a practice key</h2><p>Sign in, open your profile and generate a key. Store it privately as LEMMAS_KEY. A new key invalidates the old one. Use a server-side client without cookies. Requests on this key are marked AI-generated.</p>
  <h2>Run the first exercise</h2><pre class="snip">${h("const base = '" + location.origin + "/api/'\nconst {lessons} = await fetch(base+'lessons').then(r=>r.json())\nconst {id:lesson,version} = lessons[0]\nconst r = await fetch(base+'attempt', {\n  method: 'POST',\n  headers: { 'Content-Type':'application/json',\n    Authorization: 'Bearer '+process.env.LEMMAS_KEY },\n  body: JSON.stringify({lesson, version, proof:'rfl',\n    nonce:crypto.randomUUID()})\n})\nconsole.log(await r.json())")}</pre>
  <p>Use Node 24. Reuse the nonce when retrying identical work. Check <code>result.ok</code> and <code>replay.status</code> separately. Retrieve your record with <code>GET /api/bundle/{id}</code> and the same bearer header. Source is limited to 4 KB. Limit requests to 30 per minute. Pause on 429 or 503. Keys cannot publish, review or award points.</p>
  <div>${S.user ? go('me', 'Manage key', 'btn') : btn('login', 'Sign in')}</div></div></article>`;
}
async function router() {
  const turn = ++generation;
  const [, route = '', id = ''] = location.hash.split('/');
  if (modal.open) modal.close();
  try {
    if (!S) await refresh();
    if (turn !== generation) return;
    navigation();
    if (['library', 'result', 'contribute', 'queue', 'task', 'projects'].includes(route)) {
      C = await api(route === 'result' && get(id) ? 'community/' + id : 'community');
      if (turn !== generation) return;
    }
    if (route === '') board();
    else if (route === 'proof' && get(id)) proof(get(id));
    else if (route === 'map') {
      const focus = get(id) || get('even-plus-even') || S.lessons[0];
      const routes = await api('routes/' + focus.id);
      if (turn !== generation) return;
      mapPage(focus, routes.items);
    } else if (route === 'horizon') horizon();
    else if (route === 'probability') {
      const engine = await import('./probability.js');
      if (turn !== generation) return;
      probabilityLab(engine);
    } else if (route === 'library') library();
    else if (route === 'result' && get(id)) resultPage(get(id));
    else if (route === 'projects') {
      const { projects } = await import('./projects.js');
      if (turn !== generation) return;
      projects({ main, S, C, go, h, header, lessonOptions, btn, errorField, api, router });
    } else if (route === 'task') {
      const task = C.tasks.find((t) => t.id === Number(id));
      if (!task?.open)
        throw Error('This task is unavailable. Visit the project board for its current status.');
      contribution(get(task.lesson), false, task);
    } else if (route === 'contribute') contribution(get(id) || S.lessons[0], id === 'proposal');
    else if (route === 'work' && /^\d+$/.test(id)) {
      const w = await api('publication/' + id);
      if (turn !== generation) return;
      workPage(w);
    } else if (route === 'user' && /^[\w-]{3,24}$/.test(id)) {
      const u = await api('profile/' + id);
      if (turn !== generation) return;
      main.innerHTML =
        header(
          '@' + h(u.handle),
          h(u.bio),
          u.points + ' contribution points · Joined ' + date(u.created),
        ) + `<div class="cols">${u.publications.map(publicTile).join('')}</div>`;
    } else if (route === 'queue' || route === 'me') {
      if (!S.user) {
        main.innerHTML =
          header('Sign in to continue', 'Access your private work on this device.') +
          btn('login', 'Sign in');
        return;
      }
      route === 'queue' ? queue() : me();
    } else if (route === 'guide') guide();
    else if (route === 'privacy') privacy();
    else if (route === 'api') apiGuide();
    else throw Error('This page does not exist.');
    document.title = (main.querySelector('h1')?.textContent || 'Challenges') + ' · Lemmas';
    window.scrollTo(0, 0);
    main.focus({ preventScroll: true });
  } catch (e) {
    if (turn !== generation) return;
    main.innerHTML = `<div class="box stack"><h2>Unable to open this page</h2><p>${h(message(e))}</p><div class="flex">${btn('retry', 'Try again')}${go('', 'Challenge board', 'link')}</div></div>`;
  }
}
function purge(all = false) {
  try {
    for (const k of Object.keys(localStorage))
      if (['lemmas:v1:', 'contribution:'].some((p) => k.startsWith(all ? p : p + draftOwner() + ':')))
        storage.remove(k);
  } catch {}
}
// @hosted:end
document.addEventListener('input', (ev) => {
  const t = ev.target;
  if (t.id === 'query') {
    query = t.value;
    rows();
  }
  if (t.id === 'libraryQ') filterLibrary(t.value);
  if (t.id === 'editor') saveDraft();
  if (t.form?.dataset.draft) {
    const obj = data(t.form);
    delete obj.license;
    if (t.form.elements.prerequisite) obj.prerequisite = new FormData(t.form).getAll('prerequisite');
    storage.set(t.form.dataset.draft, JSON.stringify(obj));
  }
});
document.addEventListener('change', (ev) => {
  const { id, value } = ev.target;
  if (id === 'Reward') {
    reward = value;
    rows();
  }
  if (id === 'Difficulty') {
    level = value;
    rows();
  }
  if (id === 'Progress') {
    status = value;
    rows();
  }
  if (id === 'maplesson') location.hash = '/map/' + value;
  if (id === 'task') location.hash = '/contribute/' + value;
});
document.addEventListener('keydown', (ev) => {
  if (ev.target.id === 'editor' && ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) {
    ev.preventDefault();
    ev.target.form.requestSubmit();
  }
});
// @hosted:start
async function copy(value) {
  try {
    await navigator.clipboard.writeText(value);
    if (modal.open) {
      const el = modal.querySelector('[data-act=copy]');
      if (el) el.textContent = 'Copied';
    } else toast('Copied');
  } catch {
    if (modal.open) {
      const r = document.createRange();
      r.selectNodeContents($('#secret'));
      const s = getSelection();
      s.removeAllRanges();
      s.addRange(r);
    } else show('Copy link', `<pre class="snip">${h(value)}</pre>`);
  }
}
document.addEventListener('click', async (ev) => {
  if (ev.target.closest('.skip')) {
    ev.preventDefault();
    main.focus();
    return;
  }
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  const { act, value } = el.dataset;
  try {
    if (['signup', 'login', 'recover'].includes(act)) return authForm(act);
    if (act === 'close') return modal.close();
    if (act === 'copy') return copy($('#secret').textContent);
    if (act === 'share') return copy(location.href);
    if (act === 'retry') return router();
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
    if (act === 'purge') {
      purge(true);
      toast('Local drafts cleared');
    }
    if (act === 'logout') {
      await api('logout', {});
      purge();
      S = null;
      C = null;
      status = 'All progress';
      await refresh();
      location.hash = '/';
      return;
    }
    if (['insert', 'use', 'erase'].includes(act)) {
      const e = $('#editor');
      if (act === 'insert') {
        const prefix = e.value.slice(0, e.selectionStart),
          suffix = e.value.slice(e.selectionEnd);
        e.setRangeText(
          (prefix && !prefix.endsWith('\n') ? '\n' : '') + value + (suffix.startsWith('\n') ? '' : '\n'),
          e.selectionStart,
          e.selectionEnd,
          'end',
        );
      } else e.value = value;
      if (act === 'use') e.form.elements.assistance.value = 'guided';
      saveDraft();
      e.focus();
    }
    if (act === 'restore') {
      const a = S.history.find((a) => a.id === value);
      const l = get(a.lesson),
        key = draft(l);
      if (
        storage.read(key) &&
        storage.read(key) !== a.source &&
        !confirm('Replace the draft on this device with this attempt?')
      )
        return;
      storage.set(key, a.source);
      location.hash = '/proof/' + l.id;
    }
    if (act === 'hold') {
      await api('hold', { lesson: value });
      await router();
      toast('Interest recorded for 48 hours');
    }
    if (act === 'download') {
      const w = await api('publication/' + value);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(
        new Blob([JSON.stringify({ ...w, url: location.href }, null, 2)], { type: 'application/json' }),
      );
      a.download = 'lemmas-' + value + '.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    }
    if (act === 'issue' || act === 'revoke') {
      el.disabled = true;
      const result = await api('key', { action: act });
      if (result.key)
        secret(
          'Save your practice key',
          result.key,
          'This key can submit attempts and read your private proof exports. Keep it out of public code. It will only be shown once.',
        );
      else toast('Practice key revoked');
      await refresh();
      if (location.hash === '#/me') me();
    }
  } catch (e) {
    el.disabled = false;
    toast(message(e));
  }
});
document.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = ev.target;
  if (!f.dataset.form || f.dataset.busy) return;
  const b = data(f),
    action = f.dataset.form,
    err = f.querySelector('.error'),
    submit = f.querySelector('button:not([type=button])');
  if (submit?.disabled) return;
  f.dataset.busy = '1';
  if (submit) submit.disabled = true;
  err.textContent = '';
  try {
    if (action === 'proof') {
      await grade(f, b);
      return;
    }
    if (['signup', 'login', 'recover'].includes(action)) {
      const pending = $('#editor')?.value,
        help = $('#editor')?.form.elements.assistance.value;
      const account = await api(action, b);
      modal.close();
      try {
        await refresh();
        await router();
        if (pending && $('#editor') && !$('#editor').value) {
          $('#editor').value = pending;
          $('#editor').form.elements.assistance.value = help;
          saveDraft();
          toast('Draft restored. Check it again to save your score.');
        } else if (!account.recoveryCode) toast('Signed in as @' + who());
      } catch {
        S = null;
        main.innerHTML =
          '<div class="box">Signed in. Reload to retrieve your progress. ' +
          btn('retry', 'Reload', 'link') +
          '</div>';
      } finally {
        if (account.recoveryCode)
          secret(
            'Save your recovery code',
            account.recoveryCode,
            'Store this code privately with your handle. You’ll need it if you forget your password. It will only appear once.',
          );
      }
      return;
    }
    if (action === 'profile') {
      await api('profile', b);
      await refresh();
      toast('Profile saved');
      return;
    }
    if (action === 'contribute') {
      await api(action, {
        ...b,
        task: f.dataset.task ? Number(f.dataset.task) : undefined,
        kind: f.dataset.id ? 'explanation' : 'proposal',
        license: b.license === 'on',
        lesson: f.dataset.id,
        prerequisites: new FormData(f).getAll('prerequisite'),
      });
      storage.remove(f.dataset.draft);
      location.hash = '/queue';
      toast('Submitted for review');
      return;
    }
    if (['review', 'dispute', 'resolve'].includes(action)) {
      await api(action, { ...b, id: Number(f.dataset.id), independent: b.independent === 'on' });
      if (action === 'dispute') location.hash = '/queue';
      else await router();
      toast(action === 'dispute' ? 'Report received' : 'Decision recorded');
    }
  } catch (e) {
    err.textContent = message(e);
  } finally {
    delete f.dataset.busy;
    if (submit) submit.disabled = false;
  }
});
window.addEventListener('hashchange', router);
window.addEventListener('pageshow', (e) => {
  if (e.persisted) {
    S = null;
    C = null;
    router();
  }
});
router();

// @hosted:end
