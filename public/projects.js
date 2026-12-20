// Loaded only on the hosted project board. Server checks are authoritative.
const money = (cents) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
const when = (ms) => new Date(ms).toLocaleString();
const role = (t) => (t.kind === 'alternative' ? 'Alternative proof' : 'Explanation');

export function taskStatus(t) {
  if (t.winnerStatus === 'withdrawn') return 'Winning entry withdrawn';
  if (t.disputed) return 'Under dispute';
  if (t.confirmed) return 'External payment recorded';
  if (t.awarded) return 'Awarded · payment pending';
  if (t.open) return t.funded ? 'Funded · open' : 'Open';
  if (t.cents && !t.funded && t.due > Date.now()) return 'Awaiting funding';
  return t.due <= Date.now() ? 'Closed for review' : 'Paused';
}

export function projects({ main, S, C, go, h, header, lessonOptions, btn, errorField, api, router }) {
  const steward = S.user?.role === 'steward';
  const lessons = new Map(S.lessons.map((l) => [l.id, l]));
  const requests = C.requests.map((r) => ({
    ...r,
    kind: 'explanation',
    title: lessons.get(r.lesson).title,
    open: true,
  }));
  const items = [...C.tasks, ...requests];
  const options = (values) => values.map((v) => `<option>${h(v)}</option>`).join('');
  const filter = (id, title, items) =>
    `<label>${title}<select name="${id}">${options(['All', ...items])}</select></label>`;
  main.innerHTML =
    header(
      'Project tasks',
      'Write an explanation or find a different proof. Each task lists who will review your work and what it can earn.',
    ) +
    `
  <div class="stack">
    <div class="flex">${go('contribute/proposal', 'Propose a lemma', 'btn outline')}${S.user ? go('queue', 'Your submissions', 'link') : btn('login', 'Sign in to contribute', 'link')}</div>
    ${steward ? authoring() : ''}
    <form id="task-filters" class="taskFilters">
      <label>Find a task<input type="search" name="q" maxlength="120" placeholder="Search tasks"></label>
      ${filter('topic', 'Topic', [...new Set(S.lessons.map((l) => l.topic))])}
      ${filter('level', 'Level', ['Beginner', 'Intermediate', 'Advanced'])}
      ${filter('role', 'Role', ['Explanation', 'Alternative proof'])}
      ${filter('phase', 'Status', ['Open', 'Closed', 'Awaiting funding'])}
      ${filter('reward', 'Reward', ['Points', 'Sponsored'])}
    </form>
    <div class="between"><div id="matches" class="micro" role="status"></div><button type="reset" form="task-filters" class="text">Clear filters</button></div>
    <div class="cols" id="project-list"></div>
  </div>`;
  const form = main.querySelector('#task-filters');
  function render() {
    const { q, topic, level, role: kind, phase, reward } = Object.fromEntries(new FormData(form));
    const match = (choice, value) => choice === 'All' || choice === value;
    const rows = items.filter((t) => {
      const l = lessons.get(t.lesson);
      if (!l) return false;
      const state = t.open
        ? 'Open'
        : taskStatus(t) === 'Awaiting funding'
          ? 'Awaiting funding'
          : 'Closed';
      return (
        match(topic, l.topic) &&
        match(level, l.level) &&
        match(kind, role(t)) &&
        match(phase, state) &&
        match(reward, t.cents ? 'Sponsored' : 'Points') &&
        [t.title, t.rubric, t.maintainer, t.sponsor, l.title, l.goal, l.statement]
          .join(' ')
          .toLowerCase()
          .includes(q.trim().toLowerCase())
      );
    });
    main.querySelector('#matches').textContent =
      rows.length + ' matching ' + (rows.length === 1 ? 'task' : 'tasks');
    main.querySelector('#project-list').innerHTML =
      rows.map(tile).join('') || '<p class="box">No matches. Clear a filter to see more tasks.</p>';
  }
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('input', render);
  form.addEventListener('reset', () => queueMicrotask(render));
  render();

  function tile(t) {
    const l = lessons.get(t.lesson);
    return `<article class="box stack tight">
      <div class="between"><span class="micro">${h(l.topic)} · ${h(l.level)}</span><span class="tag ${t.open ? '' : 'neutral'}">${taskStatus(t)}</span></div>
      <h2>${h(t.title)}</h2><div class="math">${h(l.goal)}</div>
      <p>${role(t)} · 20 contribution points${t.cents ? ' · ' + money(t.cents) + ' from ' + h(t.sponsor) : ''}</p>
      ${
        t.id
          ? `<p class="narrative">${h(t.rubric)}</p><p class="tiny">Maintained by @${h(t.maintainer)} · Due ${h(when(t.due))}</p>
      <details><summary>Frozen terms</summary><p>Source · ${h(t.source)}</p>
      <p>Submit an explanation and your own passing proof. A steward reviews the work after the deadline. Publication is under CC BY 4.0. Report concerns on the published entry.</p>
      ${t.cents ? '<p>One recipient. An independent steward applies the rubric to eligible Lean-checked entries. The sponsor handles payment externally. The platform holds no funds.</p>' : ''}
      <p>Target SHA-256</p><code>${h(t.version)}</code><p>Brief SHA-256</p><code>${h(t.digest)}</code></details>`
          : '<p class="tiny">Curriculum · Rolling review by a Lemmas steward</p>'
      }
      <div class="flex actionbar">${t.open ? go(t.id ? 'task/' + t.id : 'contribute/' + l.id, 'Open task', 'btn sm') : ''}
      ${go('proof/' + l.id, 'Practice', 'link')}${t.winner ? go('work/' + t.winner, 'View decision', 'link') : ''}</div>
      ${steward && t.cents && C.sponsorship ? eventForm(t) : ''}
    </article>`;
  }
  function authoring() {
    return `<details class="box"><summary>Publish a project brief</summary>
      <form data-project="task">
        <label>Title<input name="title" required minlength="3" maxlength="120"></label>
        <label>Fixed target<select name="lesson">${lessonOptions()}</select></label>
        <label>Contribution<select name="kind"><option value="explanation">Explanation and proof</option><option value="alternative">Alternative proof and explanation</option></select></label>
        <label>Acceptance criteria<textarea name="rubric" required minlength="30" maxlength="2000"></textarea></label>
        <label>Source or project reference<input name="source" required minlength="3" maxlength="500"></label>
        <label>Closing time (local)<input type="datetime-local" name="deadline" required></label>
        ${C.sponsorship ? '<label>External sponsor<input name="sponsor" maxlength="80"></label><label>Award in USD cents (zero for points only)<input name="cents" type="number" min="0" max="100000000" step="1" value="0"></label>' : ''}
        <label class="check"><input type="checkbox" required name="independent">I have no conflict and understand that the target, terms and deadline will be public and frozen.</label>
        ${errorField}<button class="btn">Publish brief</button>
      </form></details>`;
  }
  function eventForm(t) {
    if (t.confirmed || t.disputed || t.winnerStatus === 'withdrawn') return '';
    const owner = t.maintainer === S.user.handle;
    const kind = !t.funded ? 'fund' : t.awarded ? 'confirm' : 'award';
    if (
      kind === 'award' ? owner || t.due > Date.now() : !owner || (kind === 'fund' && t.due <= Date.now())
    )
      return '';
    const name = {
      fund: 'Record external funding',
      award: 'Record award',
      confirm: 'Confirm external payment',
    }[kind];
    return `<details><summary>${name}</summary><form data-project="task-event" data-task="${t.id}">
      <input type="hidden" name="kind" value="${kind}">
      ${kind === 'award' ? '<label>Accepted record number<input type="number" min="1" name="work" required></label>' : ''}
      <label>Private reference (no bank or personal details)<input name="evidence" minlength="6" maxlength="200" required></label>
      <label class="check"><input type="checkbox" name="independent" required>I checked the external evidence and have no conflict of interest.</label>
      ${errorField}<button class="btn">${name}</button></form></details>`;
  }

  // Bind to this view, never to the persistent root across navigations.
  form.parentElement.addEventListener('submit', async (e) => {
    const f = e.target;
    if (!f.dataset.project) return;
    e.preventDefault();
    e.stopPropagation();
    const button = f.querySelector('button');
    if (button.disabled) return;
    button.disabled = true;
    try {
      const input = Object.fromEntries(new FormData(f));
      input.independent = input.independent === 'on';
      if (f.dataset.project === 'task') {
        input.version = lessons.get(input.lesson).version;
        input.due = new Date(input.deadline).getTime();
        input.cents = Number(input.cents || 0);
      } else {
        input.task = Number(f.dataset.task);
        input.work = Number(input.work || C.tasks.find((t) => t.id === input.task)?.winner);
      }
      await api(f.dataset.project, input);
      if (f.isConnected) await router();
    } catch (err) {
      f.querySelector('.error').textContent = err.message;
    } finally {
      button.disabled = false;
    }
  });
}
