// Copy an explicit server-only allowlist beside the isolated worker lockfile.
// No npm invocation, environment loading, secret copying or worker execution here.
import { copyFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export function prepareRender(root = fileURLToPath(new URL('../', import.meta.url))) {
  const destination = resolve(root, 'ops/production-cleanup/dist');
  mkdirSync(destination, { recursive: true });
  for (const name of [
    'render-cleanup.mjs',
    'render-cleanup-worker.mjs',
    'production-cleanup.mjs',
    'cleanup-submissions.mjs',
    'cleanup-avatars.mjs',
  ]) {
    copyFileSync(resolve(root, 'scripts', name), resolve(destination, name));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) prepareRender();
