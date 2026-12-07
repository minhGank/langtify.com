// Server-only Render entry point. No dotenv, public-env fallback or caller paths.
import { pathToFileURL } from 'node:url';
import { runCleanup, validateConfig } from './production-cleanup.mjs';

export const CONFIG_ENV = [
  'LANGTIFY_CLEANUP_ENV',
  'LANGTIFY_CLEANUP_SUPABASE_URL',
  'LANGTIFY_CLEANUP_SERVICE_KEY',
  'LANGTIFY_CLEANUP_PHOTOS_HEARTBEAT_URL',
  'LANGTIFY_CLEANUP_AVATARS_HEARTBEAT_URL',
];

export function configFromEnvironment(env) {
  return validateConfig({
    environment: env.LANGTIFY_CLEANUP_ENV,
    supabaseUrl: env.LANGTIFY_CLEANUP_SUPABASE_URL,
    serviceKey: env.LANGTIFY_CLEANUP_SERVICE_KEY,
    photosHeartbeat: env.LANGTIFY_CLEANUP_PHOTOS_HEARTBEAT_URL,
    avatarsHeartbeat: env.LANGTIFY_CLEANUP_AVATARS_HEARTBEAT_URL,
  });
}

export async function runFromEnvironment(env, options) {
  try {
    return await runCleanup(configFromEnvironment(env), options);
  } catch {
    console.log(JSON.stringify({ status: 'configuration_or_worker_failed' }));
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await runFromEnvironment(process.env);
}
