import type * as ReactTypes from 'react';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { VocabularyScreen } from '@/features/vocabulary/vocabulary-screen';
import { useVocabulary } from '@/features/vocabulary/use-vocabulary';
import {
  parseVocabularyPage,
  parseVocabularyPreviews,
  type Capture,
  type VocabularyGateway,
  type VocabularyPage,
} from '@/services/vocabulary';
import { makeSession } from './fixtures';
jest.mock('@/features/inbox/notification-bell', () => ({ NotificationBell: () => null }));

let mockSession = makeSession();
let mockStatus = 'ready';
let mockParams: { conceptId?: string; visibility?: string } = {};
const mockGatewayArgs = jest.fn();
const mockBack = jest.fn(),
  mockReplace = jest.fn();
const mockLoad = jest.fn(),
  mockPreviews = jest.fn(),
  mockPush = jest.fn();
jest.mock('@/features/auth/auth-provider', () => ({
  useAuth: () => ({ session: mockSession, status: mockStatus }),
}));
jest.mock('@/services/vocabulary', () => ({
  ...jest.requireActual('@/services/vocabulary'),
  vocabularyGateway: (...args: unknown[]) => {
    mockGatewayArgs(...args);
    return { load: mockLoad, previews: mockPreviews };
  },
}));
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  router: {
    push: (...args: unknown[]) => mockPush(...args),
    canGoBack: () => false,
    back: () => mockBack(),
    replace: (path: string) => mockReplace(path),
  },
  useFocusEffect: (callback: () => () => void) => {
    const React = jest.requireActual<typeof ReactTypes>('react');
    React.useEffect(callback, [callback]);
  },
}));
const capture: Capture = {
  id: 'photo',
  conceptId: 'concept',
  assignmentId: 'assignment',
  targetTerm: 'le chien',
  referenceTerm: 'dog',
  cefrLevel: 'A1',
  submittedAt: '2026-09-12T12:00:00Z',
  visibility: 'private',
  captureCount: 3,
};
const page: VocabularyPage = {
  items: [capture],
  totalConcepts: 1,
  concept: capture,
  hasMore: false,
};
const gateway: VocabularyGateway = { load: mockLoad, previews: mockPreviews };
beforeEach(() => {
  jest.clearAllMocks();
  Object.defineProperty(AppState, 'currentState', {
    configurable: true,
    writable: true,
    value: 'active',
  });
  mockSession = makeSession();
  mockStatus = 'ready';
  mockParams = {};
  mockLoad.mockResolvedValue(page);
  mockPreviews.mockResolvedValue({ photo: 'https://example.test/photo' });
});
afterEach(() => jest.useRealTimers());
it.each(['email', 'google'])(
  'uses the same owned dictionary for a %s session',
  async (provider) => {
    mockSession.user.app_metadata = { provider };
    await render(<VocabularyScreen />);
    expect(await screen.findByText('1 word collected')).toBeVisible();
    expect(await screen.findByLabelText('Your photo of Le chien')).toBeVisible();
    expect(screen.getByText('Dog · A1')).toBeVisible();
    expect(screen.getByText('3 photos')).toBeVisible();
    await fireEvent.press(screen.getByRole('button', { name: /^View photos: Le chien\./ }));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/vocabulary-concept',
      params: { conceptId: 'concept', visibility: 'all' },
    });
    expect(mockPreviews).toHaveBeenCalledWith(['photo'], expect.any(AbortSignal));
  },
);
it('shows an empty state, network failure/retry and refresh after last deletion', async () => {
  mockLoad.mockRejectedValueOnce(new Error('offline'));
  await render(<VocabularyScreen />);
  expect(await screen.findByText('We couldn’t load your vocabulary. Try again.')).toBeVisible();
  await fireEvent.press(screen.getByText('Try again'));
  await screen.findByText('Le chien');
  mockLoad.mockResolvedValue({ ...page, items: [], concept: null, totalConcepts: 0 });
  await fireEvent(screen.getByLabelText('My vocabulary'), 'refresh');
  expect(
    await screen.findByText('Add a photo to today’s words to start your collection.'),
  ).toBeVisible();
  expect(screen.queryByText('Le chien')).toBeNull();
});
it('replaces bounded pages with a timestamp/id cursor and returns to latest', async () => {
  mockLoad.mockResolvedValueOnce({ ...page, hasMore: true });
  const { result } = await renderHook(() => useVocabulary(gateway));
  await waitFor(() => expect(result.current.loading).toBe(false));
  mockLoad.mockResolvedValue({ ...page, items: [{ ...capture, id: 'older' }] });
  await act(async () => {
    await result.current.next();
  });
  expect(mockLoad).toHaveBeenLastCalledWith(
    { time: capture.submittedAt, id: capture.id },
    expect.any(AbortSignal),
  );
  expect(result.current.data?.items.map((item) => item.id)).toEqual(['older']);
  expect(result.current.hasPrevious).toBe(true);
  await act(async () => {
    await result.current.first();
  });
  expect(mockLoad).toHaveBeenLastCalledWith(null, expect.any(AbortSignal));
});
it('drops pending history and photo responses on account switch or sign-out', async () => {
  let finish: (page: VocabularyPage) => void = () => {};
  mockLoad.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const { rerender } = await render(<VocabularyScreen />);
  await waitFor(() => expect(mockLoad).toHaveBeenCalled());
  mockSession = makeSession('different');
  mockLoad.mockResolvedValue({ ...page, items: [], totalConcepts: 0 });
  await rerender(<VocabularyScreen />);
  await screen.findByText('0 words collected');
  await act(async () => finish(page));
  expect(screen.queryByText('Le chien')).toBeNull();
  let sign: (value: Record<string, string>) => void = () => {};
  mockPreviews.mockReturnValueOnce(
    new Promise((resolve) => {
      sign = resolve;
    }),
  );
  mockLoad.mockResolvedValue(page);
  await fireEvent(screen.getByLabelText('My vocabulary'), 'refresh');
  await screen.findByText('Le chien');
  mockStatus = 'signed-out';
  await rerender(<VocabularyScreen />);
  await act(async () => sign({ photo: 'https://example.test/old-private-photo' }));
  expect(screen.queryByLabelText('Your photo of Le chien')).toBeNull();
});
it('retains history and downloaded photos across short resume and elapsed freshness periods', async () => {
  jest.useFakeTimers();
  const listeners = jest.spyOn(AppState, 'addEventListener');
  const { result } = await renderHook(() => useVocabulary(gateway));
  await act(async () => {});
  const photo = result.current.photos.photo;
  const callback = listeners.mock.calls.at(-1)?.[1];
  await act(() => callback?.('background'));
  expect(result.current.photos).toEqual({});
  expect(result.current.data).toEqual(page);
  await act(async () => callback?.('active'));
  await act(async () => jest.advanceTimersByTime(20 * 60000));
  expect(result.current.photos.photo).toBe(photo);
  expect(mockLoad).toHaveBeenCalledTimes(1);
  expect(mockPreviews).toHaveBeenCalledTimes(1);
  await act(async () => {
    await result.current.refresh();
  });
  expect(mockLoad).toHaveBeenCalledTimes(2);
  expect(mockPreviews).toHaveBeenCalledTimes(2);
});
it('does not install expired signing responses or stale responses after token/query changes', async () => {
  jest.useFakeTimers();
  let finish: (value: Record<string, string>) => void = () => {};
  mockPreviews.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const { result, rerender } = await renderHook(
    ({ gateway }: { gateway: VocabularyGateway }) => useVocabulary(gateway),
    {
      initialProps: { gateway },
    },
  );
  await act(async () => {});
  await act(() => {
    jest.advanceTimersByTime(60000);
  });
  await act(async () => finish({ photo: 'expired' }));
  expect(Object.values(result.current.photos)).not.toContain('expired');
  let old: (value: VocabularyPage) => void = () => {};
  mockLoad.mockReturnValueOnce(
    new Promise((resolve) => {
      old = resolve;
    }),
  );
  await act(() => {
    void result.current.refresh();
  });
  const newGateway = { ...gateway, load: async () => ({ ...page, items: [] }) };
  await rerender({ gateway: newGateway });
  await act(async () => {});
  await act(async () => old(page));
  expect(result.current.data?.items).toEqual([]);
});
it('rejects foreign owners/concepts and arbitrary signed paths, duplicate IDs or extra URL arguments', () => {
  const row = {
    id: 'photo',
    concept_id: 'concept',
    assignment_id: 'assignment',
    target_term: 'chien',
    reference_term: 'dog',
    cefr_level: 'A1',
    submitted_at: capture.submittedAt,
    visibility: 'private',
    capture_count: 1,
  };
  const payload = {
    user_id: 'owner',
    items: [row],
    concept: row,
    total_concepts: 1,
    has_more: false,
  };
  expect(parseVocabularyPage(payload, 'owner').items).toHaveLength(1);
  expect(() => parseVocabularyPage(payload, 'other')).toThrow();
  expect(() => parseVocabularyPage(payload, 'owner', 'different')).toThrow();
  const path = '/storage/v1/object/sign/challenge-submissions/owner/photo.jpg?token=abc.def.xyz';
  expect(
    parseVocabularyPreviews(
      { previews: [{ id: 'photo', signedPath: path }] },
      'owner',
      ['photo'],
      'https://api.test',
    ).photo,
  ).toBe('https://api.test' + path);
  for (const signedPath of [
    'https://evil.test/x',
    path.replace('owner', 'other'),
    path + '&download=1',
  ])
    expect(() =>
      parseVocabularyPreviews(
        { previews: [{ id: 'photo', signedPath }] },
        'owner',
        ['photo'],
        'https://api.test',
      ),
    ).toThrow();
});

it('submits target/reference search and CEFR filters to the same server query', async () => {
  await render(<VocabularyScreen />);
  await screen.findByText('Le chien');
  await fireEvent.changeText(screen.getByLabelText('Search vocabulary'), ' DOG ');
  await fireEvent(screen.getByLabelText('Search vocabulary'), 'submitEditing');
  await waitFor(() =>
    expect(mockGatewayArgs).toHaveBeenLastCalledWith(
      mockSession.user.id,
      mockSession.access_token,
      { conceptId: undefined, search: 'DOG', level: '', visibility: 'all' },
    ),
  );
  await fireEvent.press(screen.getByLabelText('Filter vocabulary'));
  await fireEvent.press(screen.getByLabelText('A1'));
  await waitFor(() =>
    expect(mockGatewayArgs).toHaveBeenLastCalledWith(
      mockSession.user.id,
      mockSession.access_token,
      { conceptId: undefined, search: 'DOG', level: 'A1', visibility: 'all' },
    ),
  );
});
it('opens existing photo management from a concept capture without copying deletion logic', async () => {
  const conceptId = '66000000-0000-4000-8000-000000000010';
  mockParams = { conceptId };
  await render(<VocabularyScreen detail />);
  expect(await screen.findByText('3 photos')).toBeVisible();
  expect(screen.getAllByRole('button', { name: 'Listen to le chien' })).toHaveLength(2);
  await fireEvent.press(screen.getByRole('button', { name: /^Open photo: Le chien\./ }));
  expect(mockPush).toHaveBeenCalledWith({
    pathname: '/photo',
    params: { assignmentId: 'assignment' },
  });
});

it('does not let a periodic refresh supersede an in-flight Next page or retry the old cursor', async () => {
  jest.useFakeTimers();
  mockLoad.mockResolvedValueOnce({ ...page, hasMore: true });
  const { result } = await renderHook(() => useVocabulary(gateway));
  await act(async () => {});
  let finish: (value: VocabularyPage) => void = () => {};
  mockLoad.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  await act(() => {
    void result.current.next();
  });
  const calls = mockLoad.mock.calls.length;
  await act(async () => {
    jest.advanceTimersByTime(45000);
  });
  expect(mockLoad).toHaveBeenCalledTimes(calls);
  await act(async () => finish({ ...page, items: [{ ...capture, id: 'older' }] }));
  expect(result.current.data?.items[0].id).toBe('older');
  await act(async () => {
    await result.current.refresh();
  });
  expect(mockLoad).toHaveBeenLastCalledWith(
    { time: capture.submittedAt, id: capture.id },
    expect.any(AbortSignal),
  );
});

it('does not load private history on a background mount or background token change', async () => {
  const state = jest.replaceProperty(AppState, 'currentState', 'background');
  try {
    const listeners = jest.spyOn(AppState, 'addEventListener');
    const { result, rerender } = await renderHook(
      ({ gateway }: { gateway: VocabularyGateway }) => useVocabulary(gateway),
      { initialProps: { gateway } },
    );
    await act(async () => {});
    expect(mockLoad).not.toHaveBeenCalled();
    expect(result.current.data).toBeNull();
    await rerender({ gateway: { ...gateway } });
    await act(async () => {});
    expect(mockLoad).not.toHaveBeenCalled();
    state.replaceValue('active');
    await act(async () => listeners.mock.calls.at(-1)?.[1]('active'));
    expect(result.current.data?.items).toHaveLength(1);
  } finally {
    state.restore();
  }
});
it('ignores retained refresh callbacks after unmount', async () => {
  const { result, unmount } = await renderHook(() => useVocabulary(gateway));
  await waitFor(() => expect(result.current.loading).toBe(false));
  const refresh = result.current.refresh;
  await unmount();
  const calls = mockLoad.mock.calls.length;
  await act(async () => {
    await refresh();
  });
  expect(mockLoad).toHaveBeenCalledTimes(calls);
});
it('does not extend photo validity when the device wall clock moves backward', async () => {
  jest.useFakeTimers();
  let finish: (value: Record<string, string>) => void = () => {};
  mockPreviews.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const { result } = await renderHook(() => useVocabulary(gateway));
  await act(async () => {});
  await act(() => {
    jest.advanceTimersByTime(61000);
    jest.setSystemTime(Date.now() - 3600000);
  });
  await act(async () => finish({ photo: 'expired-on-server' }));
  expect(result.current.photos).toEqual({});
  expect(result.current.photoError).toBe(true);
});
it('retries a failed image even if batch signing returns the same still-valid URL', async () => {
  await render(<VocabularyScreen />);
  const photo = await screen.findByLabelText('Your photo of Le chien');
  await fireEvent(photo, 'error');
  expect(screen.queryByLabelText('Your photo of Le chien')).toBeNull();
  await fireEvent.press(screen.getByText('Reload photo'));
  expect(await screen.findByLabelText('Your photo of Le chien')).toBeVisible();
});

it('normalizes an uppercase concept deep link and provides a safe direct-entry return', async () => {
  mockParams = { conceptId: '66000000-AAAA-4000-8000-000000000010' };
  await render(<VocabularyScreen detail />);
  await screen.findByText('3 photos');
  expect(mockGatewayArgs).toHaveBeenLastCalledWith(mockSession.user.id, mockSession.access_token, {
    conceptId: mockParams.conceptId?.toLowerCase(),
    search: '',
    level: '',
    visibility: 'all',
  });
  await fireEvent.press(screen.getByRole('button', { name: 'Back to My Vocabulary' }));
  expect(mockReplace).toHaveBeenCalledWith('/vocabulary');
  expect(mockBack).not.toHaveBeenCalled();
});
it('aborts network work and ignores its late results after backgrounding', async () => {
  const listeners = jest.spyOn(AppState, 'addEventListener');
  let finish: (value: VocabularyPage) => void = () => {};
  mockLoad.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const { result } = await renderHook(() => useVocabulary(gateway));
  const signal: AbortSignal = mockLoad.mock.calls[0][1];
  await act(() => listeners.mock.calls.at(-1)?.[1]('background'));
  expect(signal.aborted).toBe(true);
  await act(async () => finish(page));
  expect(mockPreviews).not.toHaveBeenCalled();
  expect(result.current.data).toBeNull();
});

it('rejects an old query refresh callback after a token or filter gateway changes', async () => {
  const { result, rerender } = await renderHook(
    ({ gateway }: { gateway: VocabularyGateway }) => useVocabulary(gateway),
    { initialProps: { gateway } },
  );
  await waitFor(() => expect(result.current.loading).toBe(false));
  const oldRefresh = result.current.refresh;
  await rerender({ gateway: { ...gateway, load: async () => ({ ...page, items: [] }) } });
  await waitFor(() => expect(result.current.data?.items).toEqual([]));
  const calls = mockLoad.mock.calls.length;
  await act(async () => {
    await oldRefresh();
  });
  expect(mockLoad).toHaveBeenCalledTimes(calls);
  expect(result.current.data?.items).toEqual([]);
});

it('filters on the server, retains each filter cache and carries visibility into concept navigation', async () => {
  await render(<VocabularyScreen />);
  await screen.findByText('Le chien');
  const publicCapture: Capture = {
    ...capture,
    id: 'public-photo',
    targetTerm: 'le chat',
    visibility: 'public',
  };
  mockLoad.mockResolvedValue({ ...page, items: [publicCapture], concept: publicCapture });
  await fireEvent.press(screen.getByRole('radio', { name: 'Public' }));
  await screen.findByText('Le chat');
  expect(screen.queryByText('Le chien')).toBeNull();
  expect(mockGatewayArgs).toHaveBeenLastCalledWith(
    mockSession.user.id,
    mockSession.access_token,
    expect.objectContaining({ visibility: 'public' }),
  );
  expect(screen.getByRole('radio', { name: 'Public' })).toHaveProp('accessibilityState', {
    checked: true,
  });
  await fireEvent.press(screen.getByRole('button', { name: /^View photos: Le chat/ }));
  expect(mockPush).toHaveBeenLastCalledWith({
    pathname: '/vocabulary-concept',
    params: { conceptId: capture.conceptId, visibility: 'public' },
  });
  await fireEvent.press(screen.getByRole('radio', { name: 'All' }));
  await screen.findByText('Le chien');
  expect(mockLoad).toHaveBeenCalledTimes(2);
});
it('shows a filtered empty state and never suggests the owner has no collection', async () => {
  await render(<VocabularyScreen />);
  await screen.findByText('Le chien');
  mockLoad.mockResolvedValue({ items: [], concept: null, totalConcepts: 0, hasMore: false });
  await fireEvent.press(screen.getByRole('radio', { name: 'Private' }));
  await screen.findByText('No private photos yet');
  expect(screen.queryByText('Go to Today')).toBeNull();
  expect(screen.getByRole('radio', { name: 'All' })).toBeVisible();
});
it('partitions cursors by visibility, cancels old-filter responses and restores a cached page', async () => {
  mockLoad.mockResolvedValueOnce({ ...page, hasMore: true });
  await render(<VocabularyScreen />);
  await screen.findByText('Le chien');
  mockLoad.mockResolvedValueOnce({
    ...page,
    items: [{ ...capture, id: 'older', targetTerm: 'older word' }],
  });
  await fireEvent.press(screen.getByText('More words'));
  await screen.findByText('Older word');
  let finish = (_: VocabularyPage) => {};
  mockLoad.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  await fireEvent.press(screen.getByRole('radio', { name: 'Public' }));
  await waitFor(() => expect(mockLoad).toHaveBeenCalledTimes(3));
  expect(mockLoad).toHaveBeenLastCalledWith(null, expect.any(AbortSignal));
  expect(screen.queryByText('Older word')).toBeNull();
  const signal: AbortSignal = mockLoad.mock.calls[2][1];
  await fireEvent.press(screen.getByRole('radio', { name: 'All' }));
  await screen.findByText('Older word');
  expect(screen.getByText('Back to latest')).toBeVisible();
  await act(async () => finish({ ...page, items: [{ ...capture, targetTerm: 'stale public' }] }));
  expect(signal.aborted).toBe(true);
  expect(screen.queryByText('Stale public')).toBeNull();
  expect(mockLoad).toHaveBeenCalledTimes(3);
});
it('uses an explicit private concept filter and safely defaults unknown route visibility to All', async () => {
  mockParams = { conceptId: '66000000-0000-4000-8000-000000000010', visibility: 'private' };
  const view = await render(<VocabularyScreen detail />);
  await screen.findByText('3 photos');
  expect(screen.getByRole('radio', { name: 'Private' })).toHaveProp('accessibilityState', {
    checked: true,
  });
  expect(mockGatewayArgs).toHaveBeenLastCalledWith(
    mockSession.user.id,
    mockSession.access_token,
    expect.objectContaining({ visibility: 'private' }),
  );
  mockParams = { ...mockParams, visibility: 'public' };
  const publicCapture: Capture = { ...capture, visibility: 'public' };
  mockLoad.mockResolvedValue({ ...page, items: [publicCapture], concept: publicCapture });
  await view.rerender(<VocabularyScreen detail />);
  expect(screen.getByRole('radio', { name: 'Public' })).toHaveProp('accessibilityState', {
    checked: true,
  });
  await screen.findByText('3 photos');
  mockParams = { ...mockParams, visibility: 'https://evil.test' };
  await view.rerender(<VocabularyScreen detail />);
  expect(screen.getByRole('radio', { name: 'All' })).toHaveProp('accessibilityState', {
    checked: true,
  });
  await screen.findByText('3 photos');
});
it('drops private filter data and pending results on account switch', async () => {
  mockParams = { visibility: 'private' };
  let finish = (_: VocabularyPage) => {};
  mockLoad.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const view = await render(<VocabularyScreen />);
  await waitFor(() => expect(mockLoad).toHaveBeenCalledTimes(1));
  const signal: AbortSignal = mockLoad.mock.calls[0][1];
  mockSession = makeSession('other-owner');
  mockLoad.mockResolvedValue({ ...page, items: [], concept: null, totalConcepts: 0 });
  await view.rerender(<VocabularyScreen />);
  await screen.findByText('No private photos yet');
  await act(async () => finish(page));
  expect(signal.aborted).toBe(true);
  expect(screen.queryByText('Le chien')).toBeNull();
});

it('reserves photo geometry and shows a quiet placeholder until signing and image decoding finish, never premature retry', async () => {
  let finish = (_: Record<string, string>) => {};
  mockPreviews.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  await render(<VocabularyScreen />);
  await screen.findByText('Le chien');
  expect(screen.getByLabelText('Loading photo of Le chien')).toHaveProp('accessibilityState', {
    busy: true,
  });
  expect(screen.queryByText('Photo unavailable')).toBeNull();
  expect(screen.queryByText('Reload photo')).toBeNull();
  await act(async () => finish({ [capture.id]: 'data:image/jpeg;base64,/9j/2Q==' }));
  const image = screen.getByLabelText('Your photo of Le chien');
  let frame = image.parent;
  while (frame && typeof frame.type !== 'string') frame = frame.parent;
  expect(frame).toHaveStyle({ aspectRatio: 1, width: '100%' });
  await fireEvent(image, 'load');
  expect(screen.queryByLabelText('Loading photo of Le chien')).toBeNull();
  expect(frame).toHaveStyle({ aspectRatio: 1, width: '100%' });
  await fireEvent(image, 'error');
  expect(screen.getByText('Reload photo')).toBeVisible();
  expect(mockLoad).toHaveBeenCalledTimes(1);
  expect(mockPreviews).toHaveBeenCalledTimes(1);
});
