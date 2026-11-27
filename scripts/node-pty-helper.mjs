// node-pty ships `spawn-helper` without the execute bit, and npm no longer runs its install
// script, so every terminal failed with "posix_spawnp failed" on macOS. Runs on install;
// the packaged app copies the file with this mode. Windows needs no helper.
import { chmodSync, existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'win32') {
  const root = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    'node_modules',
    'node-pty',
  );
  for (const folder of ['build/Release', `prebuilds/${process.platform}-${process.arch}`]) {
    const helper = path.join(root, folder, 'spawn-helper');
    if (existsSync(helper)) chmodSync(helper, 0o755);
  }
}
