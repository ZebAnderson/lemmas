import { mkdirSync, writeFileSync } from 'node:fs';
import { checkPublicFiles } from '../lib/assets.mjs';
import { engine } from '../lib/engine.mjs';

// Refuse unreviewed files and symlinks before the provider enumerates assets.
checkPublicFiles('../public');

// Resolve Node's checker fingerprint before bundling for the edge.
mkdirSync('.wrangler', { recursive: true });
writeFileSync('.wrangler/engine.mjs', 'export const engine = ' + JSON.stringify(engine) + ';\n');
