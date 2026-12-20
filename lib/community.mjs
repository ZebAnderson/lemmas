import { createReceipts } from './receipts.mjs';
import { createHash } from 'node:crypto';

// Explanations and proposed statements use a separate review ledger from practice.
// Nothing in this module can attest a theorem or post a financial transaction.
import { createTasks } from './tasks.mjs';
const policy = 'editorial-v1';
const license = 'CC BY 4.0';
const reward = 20;
const duration = 48 * 60 * 60 * 1000;
const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
const hash = (str) => createHash('sha256').update(str, 'utf8').digest('hex');
const routes = new Set([
  '/api/task',
  '/api/task-event',
  '/api/hold',
  '/api/contribute',
  '/api/review',
  '/api/dispute',
  '/api/resolve',
]);

function field(value, name, low, high) {
  if (
    typeof value === 'string' &&
    value.isWellFormed() &&
    value.length <= high * 2 &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(value)
  ) {
    const normalized = value.replace(/\r\n?/g, '\n').trim().normalize('NFC');
    const length = [...normalized].length;
    if (length >= low && length <= high) return normalized;
  }
  fail(400, name + ' must be ' + low + '–' + high + ' characters without control codes.');
}

function key(id) {
  if (typeof id === 'string' && /^[1-9][0-9]{0,15}$/.test(id)) id = Number(id);
  if (!Number.isSafeInteger(id) || id <= 0) fail(400, 'Choose a valid record.');
  return id;
}

function atomic(db, run) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = run();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

const schema = `
  CREATE TABLE IF NOT EXISTS community_holds (
    author INTEGER NOT NULL REFERENCES users(id), lesson TEXT NOT NULL, expires INTEGER NOT NULL,
    PRIMARY KEY(author,lesson)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS community_expiry ON community_holds(expires);

  CREATE TABLE IF NOT EXISTS community_work (
    id INTEGER PRIMARY KEY, author INTEGER NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL CHECK(kind IN ('explanation','proposal')),
    lesson TEXT NOT NULL, statement TEXT NOT NULL, targetHash TEXT NOT NULL,
    prerequisites TEXT NOT NULL CHECK(json_valid(prerequisites)),
    title TEXT NOT NULL, body TEXT NOT NULL, source TEXT NOT NULL,
    assistance TEXT NOT NULL CHECK(assistance IN ('human','assisted','agent')),
    license TEXT NOT NULL, policy TEXT NOT NULL, digest TEXT NOT NULL,
    reward INTEGER NOT NULL CHECK(reward >= 0), created INTEGER NOT NULL,
    CHECK ((kind='explanation' AND lesson!='' AND statement!='') OR
           (kind='proposal' AND lesson='' AND statement='' AND reward=0)),
    UNIQUE(author,digest)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS community_owner ON community_work(author,kind,lesson);
  CREATE TABLE IF NOT EXISTS community_proof (
    work INTEGER PRIMARY KEY REFERENCES community_work(id),
    evidence TEXT NOT NULL CHECK(json_valid(evidence))
  ) STRICT;

  CREATE TABLE IF NOT EXISTS community_review (
    work INTEGER PRIMARY KEY REFERENCES community_work(id),
    reviewer INTEGER NOT NULL REFERENCES users(id), independent INTEGER NOT NULL CHECK(independent=1),
    decision TEXT NOT NULL CHECK(decision IN ('accept','decline')),
    reason TEXT NOT NULL, created INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS community_published ON community_review(decision,created DESC);

  CREATE TABLE IF NOT EXISTS community_dispute (
    id INTEGER PRIMARY KEY, work INTEGER NOT NULL REFERENCES community_review(work),
    reporter INTEGER NOT NULL REFERENCES users(id), reason TEXT NOT NULL, created INTEGER NOT NULL,
    UNIQUE(reporter,work)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS community_disputed ON community_dispute(work);
  CREATE TABLE IF NOT EXISTS community_resolution (
    dispute INTEGER PRIMARY KEY REFERENCES community_dispute(id),
    reviewer INTEGER NOT NULL REFERENCES users(id), independent INTEGER NOT NULL CHECK(independent=1),
    decision TEXT NOT NULL CHECK(decision IN ('uphold','withdraw')),
    reason TEXT NOT NULL, created INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS community_credit (
    id INTEGER PRIMARY KEY, work INTEGER NOT NULL REFERENCES community_review(work),
    delta INTEGER NOT NULL, correction INTEGER UNIQUE REFERENCES community_credit(id),
    dispute INTEGER UNIQUE REFERENCES community_resolution(dispute), created INTEGER NOT NULL,
    CHECK((delta > 0 AND correction IS NULL AND dispute IS NULL) OR
          (delta < 0 AND correction IS NOT NULL AND dispute IS NOT NULL))
  ) STRICT;
  CREATE UNIQUE INDEX IF NOT EXISTS community_once ON community_credit(work) WHERE correction IS NULL;
  CREATE INDEX IF NOT EXISTS community_events ON community_credit(work);

  CREATE VIEW IF NOT EXISTS community_status AS
  SELECT w.*, a.handle, reviewer.handle reviewer, r.reason, r.created reviewed,
    CASE WHEN r.decision IS NULL THEN 'pending'
         WHEN r.decision='decline' THEN 'declined'
         WHEN EXISTS (SELECT 1 FROM community_dispute d JOIN community_resolution f
                      ON f.dispute=d.id WHERE d.work=w.id AND f.decision='withdraw') THEN 'withdrawn'
         ELSE 'accepted' END status,
    COALESCE((SELECT SUM(c.delta) FROM community_credit c WHERE c.work=w.id),0) points
    FROM community_work w JOIN users a ON a.id=w.author
    LEFT JOIN community_review r ON r.work=w.id
    LEFT JOIN users reviewer ON reviewer.id=r.reviewer;
`;

export function createCommunity(db, lessons, getBundle, options = {}) {
  const catalog = new Map(lessons.map((l) => [l.id, l.statement]));
  const requests = lessons.map(({ id }) => ({ lesson: id, points: reward }));
  db.exec('PRAGMA foreign_keys=ON');
  atomic(db, () => db.exec(schema));
  const tasks = createTasks(db, lessons, options);
  const statements = new Map();
  const sql = (text) => {
    if (!statements.has(text)) statements.set(text, db.prepare(text));
    return statements.get(text);
  };
  const lookup = (user) =>
    Number.isSafeInteger(user?.id)
      ? sql('SELECT id,role FROM users WHERE id=?').get(user.id)
      : undefined;
  const work = (id) => sql('SELECT * FROM community_status WHERE id=?').get(key(id));

  // Enrich an already-authorized set of rows in two queries, regardless of
  // page size. Public review reasons are separate from confidential reports.
  function disclosePage(rows) {
    if (!rows.length) return [];
    const items = new Map(
      rows.map(({ author, reward: unused, ...row }) => {
        row.prerequisites = JSON.parse(row.prerequisites);
        row.corrections = [];
        return [row.id, row];
      }),
    );
    const ids = JSON.stringify([...items.keys()]);
    for (const { work, evidence, ...task } of sql(`
      SELECT n.value work,p.evidence,t.id,t.title,t.due,t.kind,t.digest,t.cents
      FROM json_each(?) n LEFT JOIN community_proof p ON p.work=n.value
      LEFT JOIN task_entry e ON e.work=n.value LEFT JOIN task_brief t ON t.id=e.task
    `).all(ids)) {
      const row = items.get(work);
      if (evidence) row.proof = JSON.parse(evidence);
      if (task.id) row.task = task;
    }
    for (const { work, ...decision } of sql(`
      SELECT d.work,f.decision,f.reason,u.handle reviewer,f.created FROM community_dispute d
      JOIN community_resolution f ON f.dispute=d.id JOIN users u ON u.id=f.reviewer
      WHERE d.work IN (SELECT value FROM json_each(?)) ORDER BY d.id DESC
    `).all(ids)) {
      const list = items.get(work).corrections;
      if (list.length < 20) list.push(decision);
    }
    return [...items.values()];
  }

  function publication(id) {
    const row = work(id);
    if (row?.status === 'withdrawn') {
      const { corrections } = disclosePage([row])[0];
      return { id: row.id, status: 'withdrawn', digest: row.digest, points: 0, corrections };
    }
    if (row?.status !== 'accepted') fail(404, 'Publication not found.');
    return disclosePage([row])[0];
  }

  const log = atomic(db, () => createReceipts(db, publication));

  // Return citation metadata only. Keep reports, histories and unpublished work private.
  function search(q) {
    const needle = typeof q === 'string' ? q.trim().toLowerCase().slice(0, 120) : '';
    return sql(`SELECT id,kind,lesson,title,handle,reviewed,points,prerequisites FROM community_status
       WHERE status='accepted' AND instr(lower(title||' '||body||' '||source||' '||handle||' '||lesson),?)>0
       ORDER BY reviewed DESC,id DESC LIMIT 80`)
      .all(needle)
      .map((row) => ({ ...row, prerequisites: JSON.parse(row.prerequisites) }));
  }
  function routesFor(lesson) {
    validateLesson(lesson);
    return sql(`SELECT id,title,handle,prerequisites FROM community_status
      WHERE kind='proposal' AND status='accepted' AND EXISTS (
        SELECT 1 FROM json_each(prerequisites) WHERE value=?
      ) ORDER BY reviewed DESC,id DESC LIMIT 50`)
      .all(lesson)
      .map((row) => ({ ...row, prerequisites: JSON.parse(row.prerequisites) }));
  }

  function profile(handle) {
    const author =
      typeof handle === 'string' &&
      handle.length <= 24 &&
      sql('SELECT id,handle,bio,created FROM users WHERE handle=? COLLATE NOCASE').get(handle);
    const publications =
      author &&
      disclosePage(
        sql(`SELECT * FROM community_status
      WHERE author=? AND status='accepted' ORDER BY reviewed DESC,id DESC LIMIT 40`).all(author.id),
      );
    if (!publications?.length) fail(404, 'No published profile found.');
    const { points } = sql(`SELECT COALESCE(SUM(c.delta),0) points FROM community_credit c
      JOIN community_work w ON w.id=c.work WHERE w.author=?`).get(author.id);
    return { handle: author.handle, bio: author.bio, created: author.created, points, publications };
  }

  function feed(user, lessonId = '') {
    const current = lookup(user);
    const steward = current?.role === 'steward' ? 1 : 0;
    const publications = disclosePage(
      lessonId
        ? sql(`SELECT * FROM community_status
      WHERE status='accepted' AND lesson=? ORDER BY reviewed DESC,id DESC LIMIT 40`).all(
            validateLesson(lessonId),
          )
        : sql(`SELECT * FROM community_status
      WHERE status='accepted' ORDER BY reviewed DESC,id DESC LIMIT 40`).all(),
    );
    const holds =
      sql(`SELECT h.lesson,u.handle,h.expires FROM community_holds h JOIN users u ON u.id=h.author
      WHERE h.expires>? ORDER BY h.expires DESC LIMIT 160`).all(Date.now());
    const ranking = sql(`SELECT u.handle,SUM(c.delta) points FROM community_credit c
      JOIN community_work w ON w.id=c.work JOIN users u ON u.id=w.author
      GROUP BY w.author HAVING points>0 ORDER BY points DESC,u.handle LIMIT 50`).all();
    const submissions = current
      ? disclosePage(
          sql(`SELECT * FROM community_status WHERE ? OR author=?
      ORDER BY (status='pending') DESC, CASE WHEN status='pending' THEN id ELSE -id END
      LIMIT 50`).all(steward, current.id),
        )
      : [];
    const disputes = current
      ? sql(`SELECT d.id,d.work submissionId,u.handle,d.reason,d.created,
      COALESCE(f.decision,'open') status,r.handle reviewer,f.reason resolution,f.created resolved
      FROM community_dispute d JOIN users u ON u.id=d.reporter
      LEFT JOIN community_resolution f ON f.dispute=d.id LEFT JOIN users r ON r.id=f.reviewer
      WHERE ? OR d.reporter=? ORDER BY (f.decision IS NULL) DESC,
      CASE WHEN f.decision IS NULL THEN d.id ELSE -d.id END LIMIT 50`).all(steward, current.id)
      : [];
    return {
      publications,
      requests,
      holds,
      ranking,
      submissions,
      disputes,
      tasks: tasks.list(),
      sponsorship: tasks.enabled,
    };
  }

  function validateLesson(id) {
    if (!catalog.has(id)) fail(400, 'Choose an existing lesson.');
    return id;
  }

  function hold(actor, body, now) {
    const lesson = validateLesson(body.lesson);
    sql('DELETE FROM community_holds WHERE expires<=?').run(now);
    sql(`INSERT INTO community_holds(author,lesson,expires) VALUES (?,?,?)
      ON CONFLICT(author,lesson) DO NOTHING`).run(actor.id, lesson, now + duration);
    const { expires } = sql('SELECT expires FROM community_holds WHERE author=? AND lesson=?').get(
      actor.id,
      lesson,
    );
    return { ok: true, expires };
  }

  function contribute(actor, input, now) {
    const { kind, assistance } = input;
    if (!['explanation', 'proposal'].includes(kind)) fail(400, 'Choose explanation or proposal.');
    if (!['human', 'assisted', 'agent'].includes(assistance)) fail(400, 'Disclose any AI assistance.');
    if (input.license !== true) fail(400, 'Confirm your right to publish this work under CC BY 4.0.');
    const title = field(input.title, 'Title', 3, 120);
    const body = field(input.body, 'Contribution', 30, 4000);
    const source = field(input.source, 'Source or motivation', 2, 500);
    const refs = input.prerequisites === undefined ? [] : input.prerequisites;
    if (!Array.isArray(refs) || refs.length > 8 || new Set(refs).size !== refs.length) {
      fail(400, 'List up to eight distinct lesson prerequisites.');
    }
    refs.forEach(validateLesson);
    const prerequisites = JSON.stringify(refs);
    const lesson = kind === 'explanation' ? validateLesson(input.lesson) : '';
    if ((lesson && refs.length) || (!lesson && input.lesson !== '' && input.lesson !== undefined)) {
      fail(400, 'Use one lesson for explanations, or a prerequisite list for proposals.');
    }
    const statement = lesson ? catalog.get(lesson) : '';
    const targetHash = lesson ? hash(statement) : '';
    const points = lesson ? reward : 0;
    let evidence;
    if (input.attempt) {
      if (
        !lesson ||
        typeof getBundle !== 'function' ||
        typeof input.attempt !== 'string' ||
        !/^[a-f0-9-]{36}$/.test(input.attempt)
      )
        fail(400, 'Select a saved proof for this lesson.');
      const item = getBundle(actor, input.attempt);
      if (
        item.lesson !== lesson ||
        !item.result.ok ||
        item.version !== targetHash ||
        item.target !== statement ||
        !item.lean
      )
        fail(409, 'Only a passing proof of this exact statement can be attached.');
      // Publish only opted-in, server-reconstructed evidence. Omit session, job and account IDs.
      evidence = JSON.stringify({
        proofBody: item.source,
        proofSha256: item.digest,
        lean: item.lean,
        leanSha256: item.leanSha256,
        environment: item.environment,
        instructions: item.instructions,
        ruleSet: item.engine,
        used: item.result.used,
        assistance: item.assistance,
        replay: item.replay,
      });
    }
    const digest = hash(
      JSON.stringify([
        kind,
        lesson,
        targetHash,
        refs,
        title,
        body,
        source,
        assistance,
        license,
        policy,
        ...(evidence ? [hash(evidence)] : []),
        ...(input.task ? [input.task] : []),
      ]),
    );
    if (
      lesson &&
      sql(`SELECT 1 FROM community_status w LEFT JOIN task_entry e ON e.work=w.id
        WHERE w.author=? AND w.lesson=? AND w.status IN ('pending','accepted') AND COALESCE(e.task,0)=? LIMIT 1`).get(
        actor.id,
        lesson,
        input.task === undefined ? 0 : key(input.task),
      )
    ) {
      fail(409, 'You already have an active explanation for this lesson.');
    }
    if (
      sql(`SELECT 1 FROM community_status WHERE author=? AND status='pending' LIMIT 1 OFFSET 9`).get(
        actor.id,
      )
    ) {
      fail(429, 'Wait for your current submissions to be reviewed.');
    }
    const added = sql(`INSERT INTO community_work
      (author,kind,lesson,statement,targetHash,prerequisites,title,body,source,assistance,license,
       policy,digest,reward,created) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(author,digest) DO NOTHING`).run(
      actor.id,
      kind,
      lesson,
      statement,
      targetHash,
      prerequisites,
      title,
      body,
      source,
      assistance,
      license,
      policy,
      digest,
      points,
      now,
    );
    if (!added.changes) fail(409, 'You already submitted this version.');
    if (evidence) sql('INSERT INTO community_proof VALUES (?,?)').run(added.lastInsertRowid, evidence);
    if (input.task !== undefined)
      tasks.attach(
        actor,
        input.task,
        added.lastInsertRowid,
        lesson,
        evidence && JSON.parse(evidence),
        now,
      );
    if (lesson) sql('DELETE FROM community_holds WHERE author=? AND lesson=?').run(actor.id, lesson);
    return { ok: true, id: added.lastInsertRowid };
  }

  function review(actor, input, now) {
    const item = work(input.id);
    if (!item) fail(404, 'Submission not found.');
    if (item.author === actor.id) fail(403, 'You cannot review your own work.');
    const task = tasks.forWork(item.id);
    if (task && task.due > now) fail(409, 'Review opens after the submission deadline.');
    if (item.status !== 'pending') fail(409, 'The submission has already been reviewed.');
    if (!['accept', 'decline'].includes(input.decision)) fail(400, 'Choose accept or decline.');
    const reason = field(input.reason, 'Review reason', 12, 1000);
    if (item.lesson && input.decision === 'accept' && item.statement !== catalog.get(item.lesson)) {
      fail(409, 'This lesson has changed. Request a revised submission.');
    }
    sql(
      'INSERT INTO community_review(work,reviewer,independent,decision,reason,created) VALUES (?,?,1,?,?,?)',
    ).run(item.id, actor.id, input.decision, reason, now);
    if (input.decision === 'accept' && item.reward > 0) {
      sql('INSERT INTO community_credit(work,delta,created) VALUES (?,?,?)').run(
        item.id,
        item.reward,
        now,
      );
    }
    if (input.decision === 'accept') log.append(item.id, 'publish', now);
    return { ok: true, id: item.id };
  }

  function dispute(actor, input, now) {
    const item = work(input.id);
    if (item?.status !== 'accepted') fail(404, 'Publication not found.');
    const reason = field(input.reason, 'Reason for dispute', 12, 1000);
    const open = sql(`SELECT 1 FROM community_dispute d LEFT JOIN community_resolution f
      ON d.id=f.dispute WHERE d.work=? AND (f.dispute IS NULL OR d.reporter=?) LIMIT 1`).get(
      item.id,
      actor.id,
    );
    if (open) fail(409, 'This publication has an open dispute or you already reported it.');
    const added = sql(
      'INSERT INTO community_dispute(work,reporter,reason,created) VALUES (?,?,?,?)',
    ).run(item.id, actor.id, reason, now);
    return { ok: true, id: added.lastInsertRowid };
  }

  function resolve(actor, input, now) {
    const id = key(input.id);
    const report = sql('SELECT * FROM community_dispute WHERE id=?').get(id);
    if (!report) fail(404, 'Dispute not found.');
    const item = work(report.work);
    if (item.author === actor.id || report.reporter === actor.id) {
      fail(403, 'A different steward must decide this dispute.');
    }
    if (
      item.status !== 'accepted' ||
      sql('SELECT 1 FROM community_resolution WHERE dispute=?').get(id)
    ) {
      fail(409, 'This dispute is closed.');
    }
    if (!['uphold', 'withdraw'].includes(input.decision)) fail(400, 'Choose uphold or withdraw.');
    const reason = field(input.reason, 'Decision reason', 12, 1000);
    sql(
      'INSERT INTO community_resolution(dispute,reviewer,independent,decision,reason,created) VALUES (?,?,1,?,?,?)',
    ).run(id, actor.id, input.decision, reason, now);
    if (input.decision === 'withdraw' && item.reward > 0) {
      const original = sql(
        'SELECT id,delta FROM community_credit WHERE work=? AND correction IS NULL',
      ).get(item.id);
      if (!original || item.points !== original.delta)
        throw new Error('Inconsistent contribution ledger.');
      sql('INSERT INTO community_credit(work,delta,correction,dispute,created) VALUES (?,?,?,?,?)').run(
        item.id,
        -original.delta,
        original.id,
        id,
        now,
      );
    }
    log.append(item.id, input.decision, now);
    return { ok: true, id };
  }

  function route(user, path, body) {
    if (!routes.has(path)) return null;
    if (!user) fail(401, 'Sign in to contribute.');
    if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'Expected a JSON object.');
    return atomic(db, () => {
      const actor = lookup(user);
      if (!actor) fail(401, 'Sign in to contribute.');
      const now = Date.now();
      if (path === '/api/hold') return hold(actor, body, now);
      if (path === '/api/contribute') return contribute(actor, body, now);
      if (path === '/api/dispute') return dispute(actor, body, now);
      if (actor.role !== 'steward') fail(403, 'Steward access required.');
      if (body.independent !== true) fail(400, 'Confirm that you have no conflict of interest.');
      if (path === '/api/task') return tasks.create(actor, body, now);
      if (path === '/api/task-event') return tasks.record(actor, body, now);
      return path === '/api/review' ? review(actor, body, now) : resolve(actor, body, now);
    });
  }

  return {
    route,
    feed,
    profile,
    publication,
    search,
    routesFor,
    receipt: log.receipt,
    checkpoint: log.checkpoint,
  };
}
