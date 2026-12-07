import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { configFromEnvironment, runFromEnvironment } from '../render-cleanup-worker.mjs';
import { supervise } from '../render-cleanup.mjs';
import { prepareRender } from '../build-render-cleanup.mjs';

const env = {
  LANGTIFY_CLEANUP_ENV: 'production',
  LANGTIFY_CLEANUP_SUPABASE_URL: 'https://lfdgjewypbhukjrtwsef.supabase.co',
  LANGTIFY_CLEANUP_SERVICE_KEY: 'sb_secret_testOnly',
  LANGTIFY_CLEANUP_PHOTOS_HEARTBEAT_URL: 'https://hc-ping.com/00000000-0000-4000-8000-000000000001',
  LANGTIFY_CLEANUP_AVATARS_HEARTBEAT_URL:
    'https://hc-ping.com/00000000-0000-4000-8000-000000000002',
};

test('Render requires all five explicit variables and retains the Production guards', () => {
  assert.equal(configFromEnvironment(env).serviceKey, env.LANGTIFY_CLEANUP_SERVICE_KEY);
  for (const name of Object.keys(env)) {
    const missing = { ...env };
    delete missing[name];
    assert.throws(() => configFromEnvironment(missing));
  }
  for (const change of [
    { LANGTIFY_CLEANUP_ENV: 'development' },
    { LANGTIFY_CLEANUP_SUPABASE_URL: 'https://ssuyyrfncvyqsgkirvpq.supabase.co' },
    { LANGTIFY_CLEANUP_SUPABASE_URL: 'http://localhost:54321' },
    { LANGTIFY_CLEANUP_SERVICE_KEY: 'sb_publishable_fixture' },
    { LANGTIFY_CLEANUP_AVATARS_HEARTBEAT_URL: env.LANGTIFY_CLEANUP_PHOTOS_HEARTBEAT_URL },
  ])
    assert.throws(() => configFromEnvironment({ ...env, ...change }));
  assert.throws(() =>
    configFromEnvironment({ EXPO_PUBLIC_SUPABASE_URL: env.LANGTIFY_CLEANUP_SUPABASE_URL }),
  );
});

test('environment entry reuses real adapters, preserves retry work and alerts both buckets', async () => {
  let queued = true;
  let fail = true;
  const pings = [];
  const client = {
    rpc: async (name) => {
      if (name === 'claim_photo_cleanup')
        return { data: queued ? [{ storage_path: 'private-path' }] : [], error: null };
      if (name === 'claim_avatar_cleanup') return { data: [], error: null };
      assert.equal(name, 'finish_photo_cleanup');
      queued = false;
      return { error: null };
    },
    storage: {
      from: () => ({ remove: async () => ({ error: fail ? { message: 'private-error' } : null }) }),
    },
  };
  const options = {
    clientFactory: () => client,
    heartbeat: async (url, result) => {
      pings.push(result.status);
      return true;
    },
    log: () => {},
  };
  assert.equal(await runFromEnvironment(env, options), 1);
  assert.equal(queued, true);
  assert.deepEqual(pings.sort(), ['retry', 'success']);
  fail = false;
  assert.equal(await runFromEnvironment(env, options), 0);
  assert.equal(queued, false);
  assert.equal(await runFromEnvironment(env, { ...options, heartbeat: async () => false }), 1);
});

test('real worker CLI uses mocked fetch only and emits counts without secrets or provider bodies', () => {
  const dir = mkdtempSync(join(tmpdir(), 'langtify-render-cli-'));
  try {
    const preload = join(dir, 'fetch.mjs');
    writeFileSync(
      preload,
      `
      import assert from 'node:assert/strict';
      let calls = 0;
      globalThis.fetch = async (input) => {
        calls++;
        const url = new URL(typeof input === 'string' ? input : input.url);
        if (url.origin === 'https://lfdgjewypbhukjrtwsef.supabase.co') {
          assert.match(url.pathname, /^\\/rest\\/v1\\/rpc\\/claim_(photo|avatar)_cleanup$/);
          return new Response('[]', { headers: { 'content-type': 'application/json' } });
        }
        assert.equal(url.origin, 'https://hc-ping.com');
        return new Response('OK');
      };
      process.on('exit', () => assert.equal(calls, 4));
    `,
    );
    const result = spawnSync(
      process.execPath,
      ['--import', pathToFileURL(preload).href, 'scripts/render-cleanup-worker.mjs'],
      { env, encoding: 'utf8', timeout: 5000 },
    );
    assert.equal(result.status, 0, result.stderr);
    const rows = result.stdout
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    assert.deepEqual(rows.map((r) => r.bucket).sort(), ['avatars', 'photos']);
    assert.ok(
      rows.every((r) => r.status === 'success' && r.claimed === 0 && r.monitoring === 'sent'),
    );
    assert.ok(!result.stdout.includes(env.LANGTIFY_CLEANUP_SERVICE_KEY));
    const invalid = spawnSync(process.execPath, ['scripts/render-cleanup.mjs'], {
      env: { LANGTIFY_CLEANUP_SERVICE_KEY: 'private-invalid-fixture' },
      encoding: 'utf8',
      timeout: 5000,
    });
    assert.equal(invalid.status, 1);
    assert.equal(invalid.stdout.trim(), '{"status":"configuration_or_worker_failed"}');
    assert.ok(!invalid.stdout.includes('private-invalid-fixture'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('supervisor isolates worker environment, propagates failure, and kills a blocked event loop', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'langtify-render-supervisor-'));
  try {
    const file = join(dir, 'worker.mjs');
    writeFileSync(
      file,
      `
      import assert from 'node:assert/strict';
      assert.equal(process.env.NODE_OPTIONS, undefined);
      assert.equal(process.env.UNRELATED_SECRET, undefined);
      assert.equal(process.env.LANGTIFY_CLEANUP_ENV, 'production');
    `,
    );
    const options = {
      env: { ...env, NODE_OPTIONS: '--invalid-option', UNRELATED_SECRET: 'private' },
      worker: pathToFileURL(file),
    };
    assert.equal(await supervise(options), 0);
    writeFileSync(file, 'process.exitCode = 1;');
    assert.equal(await supervise(options), 1);
    writeFileSync(file, "process.on('SIGTERM', () => {}); while (true) {}");
    assert.equal(await supervise({ ...options, timeoutMs: 500, killMs: 20 }), 124);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Render build stages only worker code beside its isolated dependency package', () => {
  const dir = mkdtempSync(join(tmpdir(), 'langtify-render-build-'));
  try {
    mkdirSync(join(dir, 'scripts'));
    const names = [
      'render-cleanup.mjs',
      'render-cleanup-worker.mjs',
      'production-cleanup.mjs',
      'cleanup-submissions.mjs',
      'cleanup-avatars.mjs',
    ];
    for (const name of names)
      copyFileSync(new URL(`../${name}`, import.meta.url), join(dir, 'scripts', name));
    writeFileSync(join(dir, '.env.local'), 'DO_NOT_COPY=private');
    prepareRender(dir);
    prepareRender(dir);
    assert.deepEqual(readdirSync(join(dir, 'ops/production-cleanup/dist')).sort(), names.sort());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
