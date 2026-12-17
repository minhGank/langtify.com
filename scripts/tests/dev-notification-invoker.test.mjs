import assert from 'node:assert/strict';
import { test } from 'node:test';
import { invokeDevNotifications } from '../lib/dev-notification-invoker.mjs';
import { reportFields } from '../../supabase/functions/notification-scheduler/counts.ts';
const env = {
  NOTIFICATION_PROJECT_REF: 'ssuyyrfncvyqsgkirvpq',
  NOTIFICATION_DELIVERY_MODE: 'dev-test',
  NOTIFICATION_JOB_SECRET: 'a'.repeat(64),
  NOTIFICATION_HEALTHCHECK_URL: 'https://hc-ping.com/81000000-0000-4000-8000-000000000001',
};
const good = Object.fromEntries(reportFields.map((f) => [f, 0]));
test('invoker uses fixed Dev endpoint, authenticates once and reports only counts to heartbeat', async () => {
  const calls = [];
  const result = await invokeDevNotifications(env, async (url, init) => {
    calls.push({ url, init });
    return calls.length === 1 ? Response.json(good) : new Response('OK');
  });
  assert.equal(result.ok, true);
  assert.equal(calls.length, 2);
  assert.equal(
    calls[0].url,
    'https://ssuyyrfncvyqsgkirvpq.supabase.co/functions/v1/notification-scheduler',
  );
  assert.equal(calls[0].init.headers['x-notification-job-key'], env.NOTIFICATION_JOB_SECRET);
  assert.equal(calls[0].init.redirect, 'error');
  assert.equal(calls[1].url, env.NOTIFICATION_HEALTHCHECK_URL);
  assert.deepEqual(JSON.parse(calls[1].init.body), good);
  assert(!JSON.stringify(result).includes(env.NOTIFICATION_JOB_SECRET));
});
test('Production, missing credentials and invalid monitor config fail before any network call', async () => {
  for (const bad of [
    { NOTIFICATION_PROJECT_REF: 'lfdgjewypbhukjrtwsef' },
    { NOTIFICATION_DELIVERY_MODE: 'production' },
    { NOTIFICATION_JOB_SECRET: '' },
    { NOTIFICATION_HEALTHCHECK_URL: 'https://attacker.test/secret' },
    { NOTIFICATION_HEALTHCHECK_URL: env.NOTIFICATION_HEALTHCHECK_URL + '?secret=value' },
  ]) {
    let calls = 0;
    assert.equal(
      (
        await invokeDevNotifications({ ...env, ...bad }, () => {
          calls++;
          throw Error('must not run');
        })
      ).ok,
      false,
    );
    assert.equal(calls, 0);
  }
});
test('HTTP, malformed reports, sensitive payloads and count failures send fail heartbeat without replay', async () => {
  for (const response of [
    () => new Response('secret-token', { status: 503 }),
    () => Response.json({ ...good, userId: 'sensitive' }),
    () => Response.json({ ...good, rejected: 1 }),
    () => Response.json({ ...good, recentReceiptFailures: 1 }),
    () => Response.json({ ...good, backlogGrowing: 1 }),
    () => Response.json({ ...good, oldestDueSeconds: 301 }),
    () => new Response('x'.repeat(9000)),
  ]) {
    const calls = [];
    const result = await invokeDevNotifications(env, async (url, init) => {
      calls.push({ url, init });
      return calls.length === 1 ? response() : new Response('OK');
    });
    assert.equal(result.ok, false);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].url, env.NOTIFICATION_HEALTHCHECK_URL + '/fail');
    assert(!JSON.stringify(result).includes('sensitive'));
    assert(!calls[1].init.body.includes('secret-token'));
  }
});
test('timeouts settle even if transport ignores abort; monitor failure fails the job', async () => {
  let calls = 0;
  const timeout = await invokeDevNotifications(
    env,
    () => {
      calls++;
      return calls === 1 ? new Promise(() => {}) : Promise.resolve(new Response('OK'));
    },
    { job: 5, monitor: 5 },
  );
  assert.equal(timeout.ok, false);
  assert.equal(calls, 2);
  calls = 0;
  const monitoring = await invokeDevNotifications(env, async () => {
    calls++;
    if (calls === 1) return Response.json(good);
    throw Error('private provider body');
  });
  assert.equal(monitoring.status, 'monitoring_failed');
  assert.equal(monitoring.ok, false);
});

test('HTTP 200 for an unknown or rate-limited monitor is not reported as successful monitoring', async () => {
  let calls = 0;
  const result = await invokeDevNotifications(env, async () =>
    ++calls === 1 ? Response.json(good) : new Response('OK (not found)'),
  );
  assert.equal(result.ok, false);
  assert.equal(result.status, 'monitoring_failed');
});
