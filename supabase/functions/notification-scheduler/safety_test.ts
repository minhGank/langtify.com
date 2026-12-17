import { deliveryMode } from './config.ts';
import { projectCounts, reportFields, reportFailed } from './counts.ts';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '../../../src/types/database.ts';
import { notificationHealth, notificationStore } from './store.ts';
import { schedulerHandler } from './handler.ts';
function assert(value: unknown): asserts value {
  if (!value) throw new Error('Assertion failed');
}
Deno.test(
  'Dev test mode fails closed for Production, missing mode and caller lookalike hosts',
  async () => {
    const dev = 'https://ssuyyrfncvyqsgkirvpq.supabase.co';
    const prod = 'https://lfdgjewypbhukjrtwsef.supabase.co';
    assert(deliveryMode(dev, 'dev-test') === 'dev-test');
    assert(deliveryMode(prod, 'production') === 'production');
    for (const [url, mode] of [
      [prod, 'dev-test'],
      [dev, 'production'],
      [dev, undefined],
      [dev + '.attacker.test', 'dev-test'],
      [dev + '/', 'dev-test'],
      ['http://localhost:54321', 'dev-test'],
    ]) {
      assert(deliveryMode(url, mode) === null);
      let called = false;
      const handler = schedulerHandler(
        'a'.repeat(64),
        () => {
          called = true;
          return Promise.resolve({});
        },
        deliveryMode(url, mode) !== null,
      );
      const response = await handler(
        new Request('https://local.test', {
          method: 'POST',
          headers: { 'x-notification-job-key': 'a'.repeat(64) },
        }),
      );
      assert(response.status === 503 && !called);
    }
  },
);
Deno.test(
  'Dev store routes every operation through the server scope and never falls back globally',
  async () => {
    const operations: string[] = [];
    const id = '81000000-0000-4000-8000-000000000001';
    let fail = false;
    const client = createClient<Database>('http://127.0.0.1:54321', 'fixture', {
      auth: { persistSession: false },
      global: {
        fetch: (url, init) => {
          assert(String(url).endsWith('/dispatch_test_notification'));
          const body = JSON.parse(String(init?.body));
          assert(!('user_id' in body) && !('project_ref' in body));
          operations.push(body.operation);
          if (fail)
            return Promise.resolve(
              Response.json({ message: 'scope unavailable' }, { status: 403 }),
            );
          const value =
            body.operation === 'health'
              ? Object.fromEntries(reportFields.map((f) => [f, 0]))
              : body.operation.startsWith('claim_')
                ? { attempts: [], failed: 0 }
                : body.operation === 'receipts'
                  ? []
                  : body.operation === 'authorize'
                    ? true
                    : null;
          return Promise.resolve(Response.json(value));
        },
      },
    });
    const store = notificationStore(client, 'dev-test');
    await notificationHealth(client, 'dev-test');
    await store.claim();
    await store.authorize(id);
    await store.result(id, { state: 'uncertain', error: 'NetworkError' });
    await store.receipts();
    await store.receipt({ id, ticketId: id }, { status: 'ok' });
    assert(
      operations.join(',') ===
        'health,claim_learning,claim_social,authorize,result,receipts,receipt',
    );
    fail = true;
    let rejected = false;
    try {
      await store.claim();
    } catch {
      rejected = true;
    }
    assert(rejected && operations.at(-1) === 'claim_learning');
  },
);
Deno.test(
  'monitoring counts reject malformed values and flag provider, durable and backlog failures',
  () => {
    const good = projectCounts(Object.fromEntries(reportFields.map((f) => [f, 0])), reportFields);
    assert(!reportFailed(good));
    for (const field of [
      'rejected',
      'uncertain',
      'receiptRejected',
      'receiptFailures',
      'providerCredentialFailures',
      'credentialFailures',
      'recordFailures',
      'preparationFailures',
      'staleAttempts',
      'overdueReceipts',
      'recentSendFailures',
      'recentReceiptFailures',
      'backlogGrowing',
    ] as const)
      assert(reportFailed({ ...good, [field]: 1 }));
    assert(reportFailed({ ...good, oldestDueSeconds: 301 }));
    // A missing receipt during its normal polling window is visible, not proof of failure.
    assert(!reportFailed({ ...good, receiptMissing: 1 }));
    for (const value of [-1, 1.5, NaN, '1', undefined]) {
      let rejected = false;
      try {
        projectCounts({ ...good, attempted: value }, reportFields);
      } catch {
        rejected = true;
      }
      assert(rejected);
    }
  },
);
