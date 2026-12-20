// Build time only. Match the exact official release asset and check GitHub’s
// published SHA-256 while streaming. Nothing is fetched by the running service.
import { createHash } from 'node:crypto';
import { createWriteStream, readFileSync, writeFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const pin = readFileSync('lean-toolchain', 'utf8').trim();
const match = /^leanprover\/lean4:v(\d+\.\d+\.\d+)$/.exec(pin);
if (!match || !['x64', 'arm64'].includes(process.arch)) throw new Error('Unsupported toolchain or CPU');
const version = match[1];
const repo = 'leanprover/lean4';
const file = 'lean-' + version + '-linux' + (process.arch === 'arm64' ? '_aarch64' : '') + '.tar.zst';
const tag = 'v' + version;
const api = 'https://api.github.com/repos/' + repo + '/releases/tags/' + tag;
const url = 'https://github.com/' + repo + '/releases/download/' + tag + '/' + file;
const release = await fetch(api, { signal: AbortSignal.timeout(45_000) });
if (!release.ok)
  throw new Error('Could not retrieve official release metadata (' + release.status + ')');
const data = await release.json();
const asset = data.assets.find((entry) => entry.name === file);
if (
  data.tag_name !== tag ||
  data.prerelease ||
  data.draft ||
  asset?.browser_download_url !== url ||
  !/^sha256:[a-f0-9]{64}$/.test(asset?.digest)
)
  throw new Error('Missing pinned release data');

const archive = await fetch(url, { signal: AbortSignal.timeout(900_000) });
if (!archive.ok || !archive.url.startsWith('https://')) throw new Error('Toolchain download failed');
const stream = Readable.fromWeb(archive.body);
const hash = createHash('sha256');
stream.on('data', (chunk) => hash.update(chunk));
await pipeline(stream, createWriteStream('/tmp/lean.tar.zst', { flags: 'wx' }));
if ('sha256:' + hash.digest('hex') !== asset.digest) throw new Error('Toolchain checksum mismatch');
writeFileSync('/opt/lean/release.json', JSON.stringify({ url, digest: asset.digest }) + '\n');
console.log(file, asset.digest);
