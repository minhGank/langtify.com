// Render provides single-run serialization for ONE Cron Job service.
// A separate supervisor can terminate a stuck worker even if its JS loop stalls.
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CONFIG_ENV, configFromEnvironment } from './render-cleanup-worker.mjs';

export function supervise({
  env = process.env,
  worker = new URL('./render-cleanup-worker.mjs', import.meta.url),
  timeoutMs = 300_000,
  killMs = 10_000,
} = {}) {
  try {
    configFromEnvironment(env);
  } catch {
    console.log(JSON.stringify({ status: 'configuration_or_worker_failed' }));
    return Promise.resolve(1);
  }
  // Do not pass NODE_OPTIONS, public Expo config or unrelated platform secrets.
  const childEnv = Object.fromEntries(CONFIG_ENV.map((name) => [name, env[name]]));
  childEnv.NODE_ENV = 'production';
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [fileURLToPath(worker)], {
      env: childEnv,
      stdio: ['ignore', 'inherit', 'ignore'],
    });
    let forcedCode;
    let killTimer;
    const stop = (code) => {
      if (forcedCode !== undefined) return;
      forcedCode = code;
      console.log(
        JSON.stringify({ status: code === 124 ? 'worker_timed_out' : 'worker_cancelled' }),
      );
      child.kill('SIGTERM');
      killTimer = setTimeout(() => child.kill('SIGKILL'), killMs);
    };
    const deadline = setTimeout(() => stop(124), timeoutMs);
    const terminate = () => stop(143);
    const interrupt = () => stop(130);
    process.once('SIGTERM', terminate);
    process.once('SIGINT', interrupt);
    const finish = (code) => {
      clearTimeout(deadline);
      clearTimeout(killTimer);
      process.removeListener('SIGTERM', terminate);
      process.removeListener('SIGINT', interrupt);
      resolve(forcedCode ?? code);
    };
    child.once('error', () => finish(1));
    child.once('close', (code) => finish(code === 0 ? 0 : 1));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await supervise();
}
