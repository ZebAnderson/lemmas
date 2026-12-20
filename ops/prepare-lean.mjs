// Runs in a setup container with its own dedicated storage, no app volume or secrets.
import { createHash } from 'node:crypto';
import {
  createReadStream,
  createWriteStream,
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  existsSync,
  rmSync,
  mkdtempSync,
} from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { createZstdDecompress } from 'node:zlib';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';

const url = 'https://github.com/leanprover/lean4/releases/download/v4.36.0/lean-4.36.0-linux.tar.zst';
const digest = '2b7ab1ed8b92d2e6abfaf41344823b510064dbc9c0260cac73eb496ab2dea6eb';
if (process.arch !== 'x64' || process.platform !== 'linux') throw Error('Use the Linux amd64 image.');
const root = resolve(process.argv[2] || '/home/node');
const version = () =>
  execFileSync(root + '/bin/lean', ['--version'], { encoding: 'utf8', timeout: 10000 }).startsWith(
    'Lean (version 4.36.0,',
  );
if (existsSync(root + '/release.json')) {
  const prior = JSON.parse(readFileSync(root + '/release.json', 'utf8'));
  if (prior.digest !== 'sha256:' + digest || !version()) throw Error('Unexpected Lean volume');
  console.log('Lean installation already verified.');
} else {
  process.umask(0o077);
  const temp = mkdtempSync(root + '/.setup-');
  try {
    const archive = temp + '/lean.tar.zst';
    if (!process.argv[3]) {
      const response = await fetch(url, { signal: AbortSignal.timeout(900000) });
      if (!response.ok || !response.url.startsWith('https://')) throw Error('Lean download failed');
      await pipeline(response.body, createWriteStream(archive, { flags: 'wx' }));
    }
    const input = process.argv[3] || archive;
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(input)) hash.update(chunk);
    if (hash.digest('hex') !== digest) throw Error('Lean release checksum mismatch');
    const stage = temp + '/unpacked';
    mkdirSync(stage);
    const tar = spawn(
      'tar',
      [
        '-xf',
        '-',
        '--strip-components=1',
        '-C',
        stage,
        '--wildcards',
        '--exclude=*.a',
        '--exclude=*.ilean',
        '*/LICENSE*',
        '*/bin/lean',
        '*/lib/lean/libInit_shared.so',
        '*/lib/lean/libleanshared*.so',
        '*/lib/lean/Init*',
        '*/lib/lean/Std*',
      ],
      { stdio: ['pipe', 'ignore', 'inherit'] },
    );
    const [[exit]] = await Promise.all([
      once(tar, 'close'),
      pipeline(createReadStream(input), createZstdDecompress(), tar.stdin),
    ]);
    if (exit !== 0) throw Error('Lean extraction failed');
    for (const name of ['lib', 'bin', 'LICENSE', 'LICENSES']) {
      if (!existsSync(stage + '/' + name)) continue;
      if (existsSync(root + '/' + name)) throw Error('Use a fresh toolchain volume.');
      renameSync(stage + '/' + name, root + '/' + name);
    }
    if (!version()) throw Error('Unexpected compiler');
    writeFileSync(root + '/release.json', JSON.stringify({ url, digest: 'sha256:' + digest }) + '\n', {
      flag: 'wx',
    });
    console.log('Lean 4.36.0 release SHA-256 and executable verified.');
  } finally {
    rmSync(temp, { force: true, recursive: true });
  }
}
