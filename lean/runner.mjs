import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isAbsolute } from 'node:path';
import { lessons, leanSource } from '../lib/proofs.mjs';
import { sha, validRequest, validAxioms, version } from '../lib/lean.mjs';

// Only a local, operator-invoked offline audit may select a different install.
const binary =
  process.argv[2] === '--audit' && process.argv[3]
    ? process.argv[3]
    : process.env.LEMMAS_NATIVE === '1'
      ? '/opt/lemmas/compiler/bin/lean'
      : '/opt/lean/bin/lean';
if (!isAbsolute(binary)) throw Error('Supply an absolute compiler path');
const options = {
  env: { LANG: 'C.UTF-8', HOME: '/nonexistent', PATH: '/opt/lean/bin:/usr/bin:/bin' },
  cwd: fileURLToPath(new URL('../', import.meta.url)),
  timeout: 10_000,
  killSignal: 'SIGKILL',
  maxBuffer: 16_384,
};

function invoke(args, input = '') {
  return new Promise((resolve, reject) => {
    const child = execFile(binary, args, options, (err, stdout, stderr) => {
      if (err && (err.killed || err.signal || typeof err.code !== 'number')) {
        reject(new Error('Lean runtime unavailable'));
      } else resolve({ ok: !err && !stderr.trim(), stdout, stderr });
    });
    child.stdin.on('error', (error) => {
      if (error.code !== 'EPIPE') reject(error);
    });
    child.stdin.end(input);
  });
}

export async function verifyVersion() {
  const toolchain = readFileSync(new URL('lean-toolchain', import.meta.url), 'utf8').trim();
  const run = await invoke(['--version']);
  if (
    !run.ok ||
    !run.stdout.startsWith('Lean (version ' + version + ',') ||
    toolchain !== 'leanprover/lean4:v' + version
  )
    throw new Error('Lean version differs from pin');
}

export function parseAxioms(theorem, output) {
  const clean = output.trim().replace(/\s+/gu, ' ');
  const prefix = "'" + theorem + "'";
  if (clean === prefix + ' does not depend on any axioms') return [];
  const list = prefix + ' depends on axioms: [';
  if (!clean.startsWith(list) || !clean.endsWith(']')) return null;
  const names = clean
    .slice(list.length, -1)
    .split(',')
    .map((x) => x.trim());
  return validAxioms(names) ? names : null;
}

export function prepare(id, body) {
  if (!validRequest(id, body)) throw new Error('Invalid practice input');
  const lesson = lessons.find((l) => l.id === id);
  if (!lesson) throw new Error('Unknown exercise');
  const source = leanSource(id, body);
  const theorem = 'Lemmas.' + id.replaceAll('-', '_');
  const header = 'import Std\n\nnamespace Lemmas\n\n' + lesson.statement + '\n  exact ';
  const footer = '\n\nend Lemmas\n';
  // The proof compiler is the only source of Lean syntax. Also bind the
  // declaration literally to the frozen curriculum and reject format drift.
  if (
    !source.startsWith(header) ||
    !source.endsWith(footer) ||
    Buffer.byteLength(source) > 65_536 ||
    source.includes('#') ||
    /[\r\n]/.test(source.slice(header.length, -footer.length))
  ) {
    throw new Error('Unexpected proof export');
  }
  return { theorem, source };
}

export async function runOne(id, body, audit = false) {
  const { theorem, source } = prepare(id, body);
  const { ok, stdout, stderr } = await invoke(
    ['--stdin', '-j1', '-M768', '-T400000', '-DwarningAsError=true', '-Dlinter.unusedVariables=false'],
    source + '\n#print axioms ' + theorem + '\n',
  );
  const axioms = ok ? parseAxioms(theorem, stdout) : null;
  const meta = { version, sha256: sha(source) };
  if (axioms === null) {
    // Only the offline build gate sees diagnostics for the packaged examples.
    if (audit) console.error(id, stdout.slice(0, 1500), stderr.slice(0, 300));
    return { ...meta, status: 'failed' };
  }
  return { ...meta, status: 'passed', axioms };
}
