import { DurableObject } from 'cloudflare:workers';
import { replayInContainer, idleMs } from './compiler.mjs';
import { createApi } from '../lib/api.mjs';
import { version, validAxioms, sha } from '../lib/lean.mjs';
import { leanSource } from '../lib/proofs.mjs';
import { database } from './sqlite.mjs';
import { dispatch } from './http.mjs';

// No routes to the compiler. It never receives cookies, API keys, database
// contents or arbitrary Lean code. Only the exercise and restricted proof.
export class Compiler extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    if (ctx.container.running)
      ctx.blockConcurrencyWhile(() => ctx.container.setInactivityTimeout(idleMs));
  }

  async fetch(request) {
    // A single named object is the only allowed instance, even during a rollout.
    if (!this.ctx.id.equals(this.env.COMPILER.idFromName('lean')))
      return new Response(null, { status: 403 });
    return replayInContainer(this.ctx.container, request);
  }
}

export class Atlas extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const db = database(ctx.storage);
    this.api = createApi({
      db,
      origin: env.ORIGIN,
      production: true,
      invite: env.INVITE || '',
      adminInvite: env.ADMIN_INVITE || '',
      paused: env.PAUSED === '1',
      lean: true,
      verify: (id, body) => this.verify(id, body),
    });
    db.exec(`CREATE TABLE IF NOT EXISTS verified (
      digest TEXT PRIMARY KEY, report TEXT NOT NULL, checked INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS verified_by_time ON verified(checked);`);
    this.db = db;
  }

  async verify(id, body) {
    const expected = sha(leanSource(id, body));
    const digest = sha(version + ':' + expected);
    const row = this.db.prepare('SELECT report FROM verified WHERE digest=?').get(digest);
    if (row) return JSON.parse(row.report);
    const unavailable = { status: 'unavailable' };
    try {
      const compiler = this.env.COMPILER.getByName('lean');
      const response = await compiler.fetch('http://compiler/replay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, body }),
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) return unavailable;
      const receipt = await response.json();
      if (receipt.version !== version || receipt.sha256 !== expected) return unavailable;
      if (receipt.status === 'failed') return { status: 'failed' };
      if (receipt.status !== 'passed' || !validAxioms(receipt.axioms)) return unavailable;
      const report = { status: 'passed', version, sha256: expected, axioms: receipt.axioms };
      this.db
        .prepare('INSERT OR IGNORE INTO verified VALUES(?,?,?)')
        .run(digest, JSON.stringify(report), Date.now());
      return report;
    } catch {
      return unavailable;
    }
  }

  fetch(request) {
    return dispatch(request, this.api.handle);
  }

  maintain() {
    this.api.clean();
    this.db.prepare('DELETE FROM verified WHERE checked<?').run(Date.now() - 30 * 86400000);
  }
}

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (url.origin !== env.ORIGIN) return new Response(null, { status: 421 });
    if (!url.pathname.startsWith('/api/') && url.pathname !== '/healthz')
      return new Response(null, { status: 404 });
    return env.ATLAS.getByName('atlas-v1').fetch(request);
  },
  async scheduled(_event, env) {
    await env.ATLAS.getByName('atlas-v1').maintain();
  },
};
