// Downloads the speech model of the dictation into resources/speech (D-174). It is too big
// for git; the build puts it into the app, so users download nothing. Files that are
// already there and right are left alone.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

// All files must come from one commit: the recognizer reads only its own model version.
const COMMIT = 'c2e03f26442ab2e4b9e14c3919a85eede2f86d84';
const SOURCE = `https://raw.githubusercontent.com/dkaraush/tinyasr/${COMMIT}`;
const FILES = [
  {
    from: 'web/tinyasr-relaxed.wasm',
    sha256: '02f5b68c069a71596817992adfdfeb1657e979b39fdb9463c48ecbef7acf1e1d',
  },
  {
    from: 'models/en-ru-uk.tzf.gz',
    sha256: '5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53',
  },
  {
    from: 'models/silero_vad.onnx.gz',
    sha256: '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13',
  },
  {
    from: 'models/tinylid.bin.gz',
    sha256: '3c5a84e8ef21c8245f07a9fe1f3ea2c0bf1366b2a2db7ecc26668d491ecf8e79',
  },
];
const TIMEOUT_MS = 5 * 60_000;

const folder = path.resolve(import.meta.dirname, '../resources/speech');
const hash = (data) => createHash('sha256').update(data).digest('hex');

async function fetchFile({ from, sha256 }) {
  const target = path.join(folder, path.basename(from));
  const existing = await readFile(target).catch(() => null);
  if (existing && hash(existing) === sha256) return;

  console.log(`Downloading ${path.basename(from)}…`);
  const response = await fetch(`${SOURCE}/${from}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`${from}: HTTP ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (hash(data) !== sha256) throw new Error(`${from}: the checksum does not match`);
  // An interrupted download never leaves half a file under the real name.
  await writeFile(`${target}.part`, data);
  await rename(`${target}.part`, target);
}

try {
  await mkdir(folder, { recursive: true });
  await Promise.all(FILES.map(fetchFile));
} catch (error) {
  console.error(`The speech model was not downloaded: ${error.message}`);
  console.error('Run `npm run speech-model` again when the network is back.');
  process.exitCode = 1;
}
