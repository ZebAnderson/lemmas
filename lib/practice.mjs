import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { lessons, check, leanSource } from './proofs.mjs';
import { replay, version, validAxioms } from './lean.mjs';

export const hash = (s) => createHash('sha256').update(s).digest('hex');
const folder = new URL('./', import.meta.url);
const engine = hash(
  readdirSync(folder)
    .filter((f) => /^p.*\.mjs$/.test(f))
    .sort()
    .map((f) => readFileSync(new URL(f, folder), 'utf8').replaceAll('\r\n', '\n'))
    .join('\n'),
);
const environment = { toolchain: 'leanprover/lean4:v' + version, library: 'Std', policy: 'practice-v1' };
const instructions =
  'Save the decoded lean field as Proof.lean. Run lean +leanprover/lean4:v4.36.0 Proof.lean. A local success does not authenticate an author or prove originality.';
const byId = new Map(lessons.map((l) => [l.id, l]));
export const catalog = lessons.map((l) => ({
  ...l,
  environment,
  version: hash(l.statement),
  engine,
  rules: check(l.id, l.example).used,
}));
export function workedProof(id) {
  const lesson = catalog.find((l) => l.id === id);
  if (!lesson) return null;
  const lean = leanSource(id, lesson.example);
  return {
    format: 'lemmas-practice/1',
    lesson: id,
    target: lesson.statement,
    version: lesson.version,
    engine,
    environment,
    instructions,
    license: 'MIT',
    author: 'Lemmas curriculum',
    source: lesson.example,
    digest: hash(lesson.example),
    lean,
    leanSha256: hash(lean),
    result: check(id, lesson.example),
    replay: { status: 'unavailable' },
    literature: 'Known result. Teaching example only.',
  };
}
const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
export function createPractice(
  db,
  { paused = false, lean = Boolean(process.env.LEAN_SOCKET), verify = replay } = {},
) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS attempts (
      id TEXT PRIMARY KEY, owner INTEGER NOT NULL REFERENCES users(id),
      nonce TEXT NOT NULL, lesson TEXT NOT NULL, target TEXT NOT NULL, version TEXT NOT NULL,
      source TEXT NOT NULL, digest TEXT NOT NULL, engine TEXT NOT NULL,
      assistance TEXT NOT NULL, created INTEGER NOT NULL, result TEXT NOT NULL,
      generated TEXT NOT NULL, replay TEXT NOT NULL, UNIQUE(owner,nonce)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS attempt_history ON attempts(owner,created DESC);
    CREATE TABLE IF NOT EXISTS completions (
      owner INTEGER NOT NULL REFERENCES users(id), lesson TEXT NOT NULL,
      attempt TEXT NOT NULL UNIQUE REFERENCES attempts(id), xp INTEGER NOT NULL, created INTEGER NOT NULL,
      PRIMARY KEY(owner,lesson)
    ) STRICT;
  `);
  const find = db.prepare('SELECT * FROM attempts WHERE owner=? AND nonce=?');
  function progress(user) {
    if (!user) return { completed: [], history: [] };
    const completed = db
      .prepare('SELECT lesson,xp,attempt,created FROM completions WHERE owner=? ORDER BY created')
      .all(user.id);
    const history = db
      .prepare(
        'SELECT id,lesson,created,assistance,result,replay,source FROM attempts WHERE owner=? ORDER BY created DESC LIMIT 40',
      )
      .all(user.id)
      .map((a) => ({ ...a, result: JSON.parse(a.result), replay: JSON.parse(a.replay) }));
    return { completed, history };
  }
  function bundle(user, id) {
    if (!user) fail(401, 'Sign in to download your proof.');
    const row = db.prepare('SELECT * FROM attempts WHERE owner=? AND id=?').get(user.id, id);
    if (!row) fail(404, 'Attempt not found.');
    const { owner, nonce, generated, result, replay, ...artifact } = row;
    return {
      format: 'lemmas-practice/1',
      ...artifact,
      environment,
      author: user.handle,
      checker: 'Lemmas restricted practice rules',
      result: JSON.parse(result),
      replay: JSON.parse(replay),
      lean: generated || null,
      leanSha256: generated ? hash(generated) : null,
      license: 'Private practice. No public license granted.',
      instructions:
        'Check the SHA-256 of the UTF-8 source. If lean is present, save its decoded value as Proof.lean, then run lean +leanprover/lean4:v4.36.0 Proof.lean with elan installed. A local success is not editorial review or an independent comparison against the informal statement.',
    };
  }
  function existing(row, lesson, body) {
    if (
      row.lesson !== lesson.id ||
      row.source !== body.proof ||
      row.version !== body.version ||
      row.assistance !== body.assistance
    )
      fail(409, 'This request ID was already used for different work.');
    return {
      id: row.id,
      result: JSON.parse(row.result),
      replay: JSON.parse(row.replay),
      earned: 0,
      repeated: true,
    };
  }
  async function submit(user, body) {
    if (paused) fail(503, 'Practice checks are paused. Your drafts are still available.');
    const lesson = byId.get(body.lesson);
    if (!lesson) fail(404, 'Challenge not found.');
    if (body.version !== hash(lesson.statement))
      fail(409, 'This challenge changed. Refresh to see the current statement.');
    if (
      typeof body.proof !== 'string' ||
      !body.proof.isWellFormed() ||
      body.proof.trim() === '' ||
      Buffer.byteLength(body.proof) > 4096
    )
      fail(400, 'Enter a proof of up to 4 KB.');
    if (!['human', 'guided', 'assisted', 'agent'].includes(body.assistance))
      fail(400, 'Select how you wrote this proof.');
    if (typeof body.nonce !== 'string' || !/^[-a-zA-Z0-9_]{12,80}$/.test(body.nonce))
      fail(400, 'Expected a unique submission ID.');
    const prior = user && find.get(user.id, body.nonce);
    if (prior) return existing(prior, lesson, body);
    const result = check(body.lesson, body.proof);
    let output = '',
      report = { status: 'unavailable' };
    if (result.ok) {
      output = leanSource(body.lesson, body.proof);
      if (lean) {
        report = await verify(body.lesson, body.proof);
        if (report.status === 'unavailable')
          fail(503, 'Lean is temporarily unavailable. Your proof was not graded. Try again shortly.');
        if (
          report.status !== 'passed' ||
          report.sha256 !== hash(output) ||
          report.version !== version ||
          !validAxioms(report.axioms)
        ) {
          fail(
            422,
            'Lean could not confirm this proof. No credit was issued. Try a different approach or report this lesson.',
          );
        }
      }
    }
    const id = randomUUID(),
      now = Date.now();
    if (!user) return { result, replay: report, earned: 0, lean: output };
    db.exec('BEGIN IMMEDIATE');
    try {
      const dupe = find.get(user.id, body.nonce);
      if (dupe) {
        db.exec('ROLLBACK');
        return existing(dupe, lesson, body);
      }
      db.prepare('INSERT INTO attempts VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(
        id,
        user.id,
        body.nonce,
        body.lesson,
        lesson.statement,
        body.version,
        body.proof,
        hash(body.proof),
        engine,
        body.assistance,
        now,
        JSON.stringify(result),
        output,
        JSON.stringify(report),
      );
      let earned = 0;
      if (
        result.ok &&
        db
          .prepare('INSERT OR IGNORE INTO completions VALUES(?,?,?,?,?)')
          .run(user.id, lesson.id, id, lesson.xp, now).changes
      )
        earned = lesson.xp;
      db.exec('COMMIT');
      return { id, result, replay: report, earned };
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
  }
  return { bundle, submit, progress };
}
