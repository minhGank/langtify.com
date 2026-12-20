import { vocabularyGateway, parseVocabularyPage } from '@/services/vocabulary';

jest.mock('@/lib/supabase', () => ({ requireSupabase: jest.fn() }));

const mockRpc = jest.fn(),
  mockInvoke = jest.fn(),
  mockAbort = jest.fn(),
  mockCreate = jest.fn();
jest.mock('@/lib/env', () => ({
  publicConfig: { config: { url: 'https://api.example.test', key: 'test-public-key' } },
}));
jest.mock('@supabase/supabase-js', () => ({
  createClient: (...args: unknown[]) => {
    mockCreate(...args);
    return { rpc: mockRpc, functions: { invoke: mockInvoke } };
  },
}));
const item = {
  id: 'capture',
  concept_id: 'concept',
  assignment_id: 'assignment',
  target_term: 'chien',
  reference_term: 'dog',
  cefr_level: 'A1',
  submitted_at: '2026-07-06T12:00:00.123456+00:00',
  visibility: 'private',
  capture_count: 2,
};
beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(globalThis, 'fetch').mockImplementation(
    async () =>
      new Response(new Uint8Array([255, 216, 255, 217]).buffer, {
        headers: { 'content-type': 'image/jpeg' },
      }),
  );
  const request = Promise.resolve({
    data: { user_id: 'owner', items: [item], concept: item, has_more: false, total_concepts: 1 },
    error: null,
  });
  mockRpc.mockImplementation((name: string) =>
    Object.assign(
      name === 'get_submission_copy'
        ? Promise.resolve({
            data: [{ id: 'capture', title: 'Mon chien', description: 'Mon chien dort.' }],
            error: null,
          })
        : request,
      { abortSignal: mockAbort },
    ),
  );
  mockInvoke.mockResolvedValue({
    data: {
      previews: [
        {
          id: 'capture',
          signedPath: '/storage/v1/object/sign/challenge-submissions/owner/capture.jpg?token=a.b.c',
        },
      ],
    },
    error: null,
  });
});
afterEach(() => jest.restoreAllMocks());
it('pins the JWT for bounded history/text reads and one signing batch, preserving microsecond cursors and cancellation', async () => {
  const gateway = vocabularyGateway('owner', 'old-token', { search: 'dog', level: 'A1' });
  const signal = new AbortController().signal;
  const page = await gateway.load({ time: item.submitted_at, id: 'previous' }, signal);
  expect(page.items[0].photoDescription).toBe('Mon chien dort.');
  expect(page.concept?.photoTitle).toBe('Mon chien');
  const clientOptions = mockCreate.mock.calls[0][2];
  expect(await clientOptions.accessToken()).toBe('old-token');
  expect(clientOptions.auth).toEqual({
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  });
  expect(mockRpc).toHaveBeenCalledTimes(2);
  expect(mockRpc).toHaveBeenCalledWith('get_submission_copy', { submission_ids: ['capture'] });
  expect(mockRpc).toHaveBeenCalledWith('get_my_vocabulary', {
    requested_concept: undefined,
    search_text: 'dog',
    requested_level: 'A1',
    requested_visibility: undefined,
    before_time: item.submitted_at,
    before_id: 'previous',
    page_size: 12,
  });
  expect(mockAbort).toHaveBeenCalledWith(signal);
  expect(await gateway.previews(['capture'], signal)).toEqual({
    capture: 'data:image/jpeg;base64,/9j/2Q==',
  });
  expect(gateway.cachedPreviews?.(['capture'])).toEqual({
    capture: 'data:image/jpeg;base64,/9j/2Q==',
  });
  expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  expect(mockInvoke).toHaveBeenCalledTimes(1);
  expect(mockInvoke).toHaveBeenCalledWith('photo-authority', {
    body: { action: 'previews', submissionIds: ['capture'] },
    signal,
  });
  await gateway.previews([], signal);
  expect(mockInvoke).toHaveBeenCalledTimes(1);
});

it('sends an owner visibility filter and rejects a mismatched server page instead of displaying it', async () => {
  const privateGateway = vocabularyGateway('owner', 'token', {
    search: '',
    level: '',
    visibility: 'private',
  });
  await privateGateway.load(null);
  expect(mockRpc).toHaveBeenCalledWith(
    'get_my_vocabulary',
    expect.objectContaining({ requested_visibility: 'private' }),
  );
  const publicGateway = vocabularyGateway('owner', 'token', {
    search: '',
    level: '',
    visibility: 'public',
  });
  await expect(publicGateway.load(null)).rejects.toThrow('Vocabulary visibility changed.');
  expect(mockRpc).toHaveBeenCalledWith(
    'get_my_vocabulary',
    expect.objectContaining({ requested_visibility: 'public' }),
  );
});

it('keeps each capture’s historical language instead of inferring it from current preferences', () => {
  const first = { ...item, target_language_id: 'old-language' };
  const second = { ...item, id: 'second', target_language_id: 'other-language' };
  const page = parseVocabularyPage(
    {
      user_id: 'owner',
      items: [first, second],
      concept: first,
      has_more: false,
      total_concepts: 1,
    },
    'owner',
  );
  expect(page.items.map((capture) => capture.targetLanguageId)).toEqual([
    'old-language',
    'other-language',
  ]);
  expect(page.concept?.targetLanguageId).toBe('old-language');
});
