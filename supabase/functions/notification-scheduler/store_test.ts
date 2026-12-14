import { createClient } from '@supabase/supabase-js';
import type { Database } from '../../../src/types/database.ts';
import { notificationStore } from './store.ts';
const id = '81000000-0000-4000-8000-000000000001';
const daily = {
  id,
  token: 'ExpoPushToken[fixture]',
  title: 'Words',
  body: 'Open Langtify',
  type: 'DAILY_WORDS',
  userId: id,
  expiresAt: 2000000000,
};
function assert(value: unknown): asserts value {
  if (!value) throw new Error('Assertion failed');
}
Deno.test(
  'bounded learning and social claims share the ledger but preserve distinct payloads',
  async () => {
    const calls: string[] = [];
    const client = createClient<Database>('http://127.0.0.1:54321', 'public-test-fixture', {
      auth: { persistSession: false },
      global: {
        fetch: (url, init) => {
          const name = String(url).split('/').at(-1) ?? '';
          calls.push(name);
          assert(JSON.parse(String(init?.body)).batch_size === 4);
          return Promise.resolve(
            Response.json({
              failed: 0,
              attempts:
                name === 'claim_notification_attempts'
                  ? [daily]
                  : [{ ...daily, type: 'COMMENTS_REPLIES', notificationId: id }],
            }),
          );
        },
      },
    });
    const result = await notificationStore(client).claim();
    assert(result.attempts.length === 2 && result.failed === 0);
    assert(
      result.attempts[1].notificationId === id && result.attempts[1].type === 'COMMENTS_REPLIES',
    );
    assert(calls.join(',') === 'claim_notification_attempts,claim_social_notification_attempts');
  },
);
Deno.test(
  'social errors are counted without losing already admitted daily work or retrying claims',
  async () => {
    for (const mode of ['http', 'network', 'malformed']) {
      let count = 0;
      const client = createClient<Database>('http://127.0.0.1:54321', 'public-test-fixture', {
        auth: { persistSession: false },
        global: {
          fetch: () => {
            count++;
            if (count === 1)
              return Promise.resolve(Response.json({ failed: 0, attempts: [daily] }));
            if (mode === 'network') return Promise.reject(new Error('network'));
            return Promise.resolve(
              mode === 'http'
                ? Response.json({ message: 'unavailable' }, { status: 500 })
                : Response.json({ failed: 0, attempts: [{ type: 'UNKNOWN' }] }),
            );
          },
        },
      });
      const result = await notificationStore(client).claim();
      assert(
        result.attempts.length === 1 &&
          result.attempts[0].type === 'DAILY_WORDS' &&
          result.failed === 1,
      );
      assert(count === 2);
    }
  },
);
