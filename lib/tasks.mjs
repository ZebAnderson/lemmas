/**
 * Optional project briefs. They reuse a pinned curriculum target, never an
 * executable statement supplied through a form. The community transaction
 * commits the submission, proof attachment and task link together.
 *
 * Sponsor records describe external events. This module has no money APIs.
 */
import { createHash } from 'node:crypto';

const requireThat = (valid, status, message) => {
  if (!valid) throw Object.assign(new Error(message), { status });
};
const string = (value, name, min, max) => {
  requireThat(typeof value === 'string' && value.isWellFormed(), 400, 'Provide ' + name + '.');
  const text = value.trim().normalize('NFC');
  requireThat(
    text.length >= min && text.length <= max && !/[\p{Cc}\p{Cf}]/u.test(text.replaceAll('\n', '')),
    400,
    'Check ' + name + ' (' + min + ' to ' + max + ' characters).',
  );
  return text;
};
const id = (value) => {
  requireThat(Number.isSafeInteger(value) && value > 0, 400, 'Select a valid record.');
  return value;
};

export function createTasks(db, lessons, { sponsorship = false, lean = false } = {}) {
  const enabled = Boolean(sponsorship && lean);
  const byId = new Map(lessons.map((l) => [l.id, l]));
  db.exec(`
    CREATE TABLE IF NOT EXISTS task_brief (
      id INTEGER PRIMARY KEY, owner INTEGER NOT NULL REFERENCES users(id),
      lesson TEXT NOT NULL, version TEXT NOT NULL, title TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('explanation','alternative')),
      rubric TEXT NOT NULL, source TEXT NOT NULL, due INTEGER NOT NULL,
      cents INTEGER NOT NULL CHECK(cents BETWEEN 0 AND 100000000),
      sponsor TEXT NOT NULL, created INTEGER NOT NULL, digest TEXT NOT NULL UNIQUE
    ) STRICT;
    CREATE INDEX IF NOT EXISTS task_deadline ON task_brief(due);
    CREATE TABLE IF NOT EXISTS task_entry (
      work INTEGER PRIMARY KEY REFERENCES community_work(id),
      task INTEGER NOT NULL REFERENCES task_brief(id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS task_submissions ON task_entry(task);
    CREATE TABLE IF NOT EXISTS task_event (
      task INTEGER NOT NULL REFERENCES task_brief(id),
      kind TEXT NOT NULL CHECK(kind IN ('fund','award','confirm')),
      actor INTEGER NOT NULL REFERENCES users(id),
      work INTEGER REFERENCES task_entry(work),
      evidence TEXT NOT NULL, created INTEGER NOT NULL,
      PRIMARY KEY(task, kind), UNIQUE(kind, evidence)
    ) STRICT;
  `);
  const get = db.prepare('SELECT * FROM task_brief WHERE id=?');
  const event = db.prepare('SELECT * FROM task_event WHERE task=? AND kind=?');
  const board = db.prepare(`SELECT b.id,b.lesson,b.version,b.title,b.rubric,b.kind,b.due,b.cents,
      b.sponsor,b.source,b.created,b.digest,o.handle maintainer, f.created funded,
      a.created awarded,a.work winner,p.created confirmed, w.status winnerStatus,
      EXISTS(SELECT 1 FROM community_dispute d LEFT JOIN community_resolution r ON r.dispute=d.id
             WHERE d.work=a.work AND r.dispute IS NULL) AS disputed
    FROM task_brief b JOIN users o ON o.id=b.owner
    LEFT JOIN task_event f ON f.task=b.id AND f.kind='fund'
    LEFT JOIN task_event a ON a.task=b.id AND a.kind='award'
    LEFT JOIN task_event p ON p.task=b.id AND p.kind='confirm'
    LEFT JOIN community_status w ON w.id=a.work ORDER BY b.id DESC`);
  const forWork = db.prepare(`SELECT t.id,t.due,t.kind,t.digest,t.cents,t.title FROM task_entry e
      JOIN task_brief t ON e.task=t.id WHERE e.work=?`);
  const eligible = db.prepare(`SELECT w.author,w.status,w.targetHash,w.reviewed,r.reviewer,
      json_extract(p.evidence,'$.replay.status') replay
    FROM task_entry e JOIN community_status w ON w.id=e.work
    JOIN community_review r ON r.work=e.work JOIN community_proof p ON p.work=e.work
    WHERE e.task=? AND e.work=? AND NOT EXISTS (
      SELECT 1 FROM community_dispute d LEFT JOIN community_resolution f ON f.dispute=d.id
      WHERE d.work=e.work AND f.dispute IS NULL)`);

  function list() {
    const now = Date.now();
    // Only public task metadata leaves this module. Event references stay private.
    return board.all().map((row) => ({
      ...row,
      open:
        row.due > now &&
        row.version === byId.get(row.lesson)?.version &&
        (!row.cents || Boolean(enabled && row.funded)),
    }));
  }

  function create(actor, input, now) {
    const l = byId.get(input.lesson);
    requireThat(l && l.version === input.version, 409, 'Refresh and choose a current target.');
    requireThat(['explanation', 'alternative'].includes(input.kind), 400, 'Choose a contribution role.');
    requireThat(
      Number.isSafeInteger(input.due) && input.due > now && input.due <= now + 366 * 86400000,
      400,
      'Set a future deadline within one year.',
    );
    const cents = input.cents ?? 0;
    requireThat(
      Number.isSafeInteger(cents) && cents >= 0 && cents <= 100000000,
      400,
      'Invalid USD amount.',
    );
    requireThat(!cents || enabled, 403, 'Sponsored tasks are disabled.');
    const values = [
      actor.id,
      l.id,
      l.version,
      string(input.title, 'a title', 3, 120),
      input.kind,
      string(input.rubric, 'an acceptance rubric', 30, 2000),
      string(input.source, 'a source', 3, 500),
      input.due,
      cents,
      cents ? string(input.sponsor, 'a sponsor', 2, 80) : '',
    ];
    const digest = createHash('sha256')
      .update(JSON.stringify(['brief-v1', 'CC BY 4.0', 'single-recipient', ...values]))
      .digest('hex');
    const added = db
      .prepare(
        `INSERT INTO task_brief(owner,lesson,version,title,kind,rubric,source,due,cents,sponsor,created,digest)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(digest) DO NOTHING`,
      )
      .run(...values, now, digest);
    requireThat(added.changes, 409, 'This brief already exists.');
    return { ok: true, id: added.lastInsertRowid };
  }

  function record(actor, input, now) {
    requireThat(enabled, 403, 'Sponsored tasks are disabled.');
    const t = get.get(id(input.task));
    requireThat(
      t?.cents > 0 && byId.get(t.lesson)?.version === t.version,
      409,
      'No current sponsored task.',
    );
    const kind = input.kind;
    requireThat(['fund', 'award', 'confirm'].includes(kind), 400, 'Unknown event.');
    const evidence = string(input.evidence, 'a private external reference', 6, 200);
    requireThat(!event.get(t.id, kind), 409, 'This event is already recorded.');
    let work = null;
    if (kind === 'fund') {
      requireThat(
        t.due > now && t.owner === actor.id,
        403,
        'Only the maintainer can confirm funding before close.',
      );
    } else {
      requireThat(
        event.get(t.id, 'fund') && t.due <= now,
        409,
        'Funding and a closed submission window are required.',
      );
      work = id(input.work);
      const candidate = eligible.get(t.id, work);
      requireThat(
        candidate?.status === 'accepted' &&
          candidate.replay === 'passed' &&
          candidate.targetHash === t.version &&
          candidate.reviewed >= t.due,
        409,
        'A reviewed, undisputed entry with Lean evidence is required.',
      );
      requireThat(actor.id !== candidate.author, 403, 'An entrant cannot adjudicate their own award.');
      if (kind === 'award') {
        requireThat(
          actor.id !== t.owner && actor.id !== candidate.reviewer,
          403,
          'Choose an independent adjudicator.',
        );
      } else {
        requireThat(
          actor.id === t.owner && event.get(t.id, 'award')?.work === work,
          403,
          'Only the maintainer may confirm the recorded award.',
        );
      }
    }
    const result = db
      .prepare(
        `INSERT INTO task_event(task,kind,actor,work,evidence,created)
         VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING`,
      )
      .run(t.id, kind, actor.id, work, evidence, now);
    requireThat(result.changes, 409, 'This evidence reference is already recorded.');
    return { ok: true };
  }

  function attach(actor, task, work, lesson, proof, now) {
    const t = get.get(id(task));
    requireThat(
      t && t.lesson === lesson && t.version === byId.get(lesson)?.version,
      409,
      'This task has a different target.',
    );
    requireThat(actor.id !== t.owner, 403, 'The maintainer cannot enter this task.');
    requireThat(
      t.due > now && (!t.cents || (enabled && event.get(t.id, 'fund'))),
      409,
      'The task is closed or awaiting funding.',
    );
    requireThat(
      proof && (!t.cents || proof.replay.status === 'passed'),
      409,
      'Include a passing proof with the required check.',
    );
    if (t.kind === 'alternative') {
      requireThat(
        proof.proofBody.trim() !== byId.get(lesson).example.trim(),
        409,
        'Supply an alternative to the worked proof.',
      );
    }
    db.prepare('INSERT INTO task_entry(work,task) VALUES (?,?)').run(work, t.id);
  }

  return { list, create, record, attach, enabled, forWork: (work) => forWork.get(work) };
}
