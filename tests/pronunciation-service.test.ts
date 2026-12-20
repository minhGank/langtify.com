import { assignmentPronunciationLanguage } from '@/services/pronunciation';
const mockFrom = jest.fn(),
  mockSelect = jest.fn(),
  mockEq = jest.fn(),
  mockHeader = jest.fn(),
  mockAbort = jest.fn(),
  mockOne = jest.fn();
jest.mock('@/lib/supabase', () => ({ requireSupabase: () => ({ from: mockFrom }) }));
beforeEach(() => {
  jest.clearAllMocks();
  mockFrom.mockReturnValue({ select: mockSelect });
  mockSelect.mockReturnValue({ eq: mockEq });
  mockEq.mockReturnValue({ setHeader: mockHeader });
  mockHeader.mockReturnValue({ abortSignal: mockAbort });
  mockAbort.mockReturnValue({ maybeSingle: mockOne });
  mockOne.mockResolvedValue({ data: { target_language_id: 'historical-language' }, error: null });
});
it('reads only the existing owner-protected snapshot language with a pinned token and abort signal', async () => {
  const signal = new AbortController().signal;
  expect(await assignmentPronunciationLanguage('assignment', 'session-token', signal)).toBe(
    'historical-language',
  );
  expect(mockFrom).toHaveBeenCalledWith('daily_challenge_words');
  expect(mockSelect).toHaveBeenCalledWith('target_language_id');
  expect(mockEq).toHaveBeenCalledWith('id', 'assignment');
  expect(mockHeader).toHaveBeenCalledWith('Authorization', 'Bearer session-token');
  expect(mockAbort).toHaveBeenCalledWith(signal);
});
it('does not read after cancellation or invent a language for an unavailable assignment', async () => {
  const controller = new AbortController();
  controller.abort();
  expect(
    await assignmentPronunciationLanguage('assignment', 'token', controller.signal),
  ).toBeNull();
  expect(mockFrom).not.toHaveBeenCalled();
  mockOne.mockResolvedValueOnce({ data: null, error: null });
  expect(
    await assignmentPronunciationLanguage('assignment', 'token', new AbortController().signal),
  ).toBeNull();
});
it('sanitizes backend failures', async () => {
  mockOne.mockResolvedValueOnce({ data: null, error: { message: 'private detail' } });
  await expect(
    assignmentPronunciationLanguage('assignment', 'token', new AbortController().signal),
  ).rejects.toThrow('Pronunciation language could not be loaded.');
});
