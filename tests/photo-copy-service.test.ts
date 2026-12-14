import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';
import { readPhotoCopy } from '@/services/photo-copy';
const mockRpc = jest.fn(),
  mockAbort = jest.fn();
jest.mock('@supabase/supabase-js', () => ({ createClient: () => ({ rpc: mockRpc }) }));
const client = createClient<Database>('https://example.test', 'fixture');
function response(data: unknown, error: unknown = null) {
  mockRpc.mockReturnValue(
    Object.assign(Promise.resolve({ data, error }), { abortSignal: mockAbort }),
  );
}
beforeEach(() => jest.clearAllMocks());
it('uses a bounded deduplicated projection and preserves cancellation and nullable text', async () => {
  response([{ id: 'one', title: null, description: 'Je marche.' }]);
  const signal = new AbortController().signal;
  expect((await readPhotoCopy(client, ['one', 'one'], signal)).get('one')).toEqual({
    photoTitle: null,
    photoDescription: 'Je marche.',
  });
  expect(mockRpc).toHaveBeenCalledWith('get_submission_copy', { submission_ids: ['one'] });
  expect(mockAbort).toHaveBeenCalledWith(signal);
});
it('does not query empty pages and rejects oversized batches', async () => {
  expect((await readPhotoCopy(client, [])).size).toBe(0);
  await expect(
    readPhotoCopy(
      client,
      Array.from({ length: 25 }, (_, i) => String(i)),
    ),
  ).rejects.toThrow('batch');
  expect(mockRpc).not.toHaveBeenCalled();
});
it.each([
  [{ id: 'other', title: null, description: null }],
  [{ id: 'one', title: 3, description: null }],
  [
    { id: 'one', title: null, description: null },
    { id: 'one', title: null, description: null },
  ],
  null,
])('rejects unexpected response data %#', async (data) => {
  response(data);
  await expect(readPhotoCopy(client, ['one'])).rejects.toThrow('response');
});
it('propagates failures rather than silently dropping text and accepts eligibility omissions', async () => {
  response(null, new Error('offline'));
  await expect(readPhotoCopy(client, ['one'])).rejects.toThrow('offline');
  response([]);
  expect((await readPhotoCopy(client, ['one'])).size).toBe(0);
});
