import { mkdirSync, writeFileSync } from 'node:fs';
import { engine } from '../lib/engine.mjs';

// Resolve Node's checker fingerprint before bundling for the edge.
mkdirSync('.wrangler', { recursive: true });
writeFileSync('.wrangler/engine.mjs', 'export const engine = ' + JSON.stringify(engine) + ';\n');
