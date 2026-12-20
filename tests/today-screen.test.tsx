import type * as ReactTypes from 'react';
import { Animated, AppState } from 'react-native';
import { fireEvent, render, screen, waitFor, act } from '@testing-library/react-native';
import { TodayScreen } from '@/features/challenges/today-screen';
import { makeAccount, makeSession } from './fixtures';
import { makeChallenge } from './challenge-fixtures';
import type { TodayChallenge } from '@/services/challenges';
jest.mock('@/features/inbox/notification-bell', () => ({ NotificationBell: () => null }));
jest.mock('@/hooks/use-reduced-motion', () => ({ useReducedMotion: () => false }));
let mockAccount = makeAccount();
let mockSession = makeSession();
const mockLoad = jest.fn<Promise<TodayChallenge>, []>();
const mockReplace = jest.fn<Promise<TodayChallenge>, [string]>();
jest.mock('@/features/auth/auth-provider', () => ({
  useAuth: () => ({ account: mockAccount, session: mockSession }),
}));
jest.mock('@/services/submissions', () => ({ listUnfinishedPhotos: async () => [] }));
jest.mock('@/services/challenges', () => ({
  ...jest.requireActual('@/services/challenges'),
  challengeGateway: () => ({ load: mockLoad, replace: mockReplace }),
}));
const mockPush = jest.fn();
jest.mock('expo-router/react-navigation', () => ({
  useFocusEffect: jest.requireMock('expo-router').useFocusEffect,
}));
jest.mock('expo-router', () => ({
  router: { push: (...args: unknown[]) => mockPush(...args) },
  useFocusEffect: (callback: () => () => void) => {
    const React = jest.requireActual<typeof ReactTypes>('react');
    React.useEffect(callback, [callback]);
  },
}));
beforeEach(() => {
  jest.clearAllMocks();
  Object.defineProperty(AppState, 'currentState', {
    configurable: true,
    writable: true,
    value: 'active',
  });
  mockAccount = makeAccount();
  mockSession = makeSession();
  mockLoad.mockResolvedValue(makeChallenge());
  mockReplace.mockResolvedValue(makeChallenge());
});
it('defers background startup until foreground instead of generating a challenge while inactive', async () => {
  AppState.currentState = 'background';
  const listeners = jest.spyOn(AppState, 'addEventListener');
  await render(<TodayScreen />);
  await act(async () => {});
  expect(mockLoad).not.toHaveBeenCalled();
  AppState.currentState = 'active';
  await act(async () => {
    for (const [, callback] of listeners.mock.calls) callback('active');
  });
  expect(await screen.findByText('La fenêtre')).toBeVisible();
});
it('renders linked vocabulary cards and accessible replacement actions', async () => {
  await render(<TodayScreen />);
  expect(await screen.findByText('La fenêtre')).toBeVisible();
  expect(screen.getByText('Window')).toBeVisible();
  for (const word of ['la fenêtre', 'un embouteillage', 'bondé']) {
    expect(screen.getByRole('button', { name: `Listen to ${word}` })).toBeVisible();
  }
  expect(screen.getByText('Review · A2')).toBeVisible();
  expect(screen.getByText('Target · B1')).toBeVisible();
  expect(screen.getByText('Stretch · B2')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Refresh challenge' })).toBeNull();
  await fireEvent.press(screen.getAllByRole('button', { name: 'Replace' })[0]);
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('assignment-review'));
});
it('labels fallback cards by position and explicitly identifies C2 consolidation', async () => {
  const challenge = makeChallenge();
  challenge.words = challenge.words.map((word, i) => ({
    ...word,
    cefrLevel: 'B2',
    selectionLabel: `Word ${i + 1}`,
    consolidation: true,
  }));
  mockLoad.mockResolvedValue(challenge);
  await render(<TodayScreen />);
  expect(await screen.findByText('Word 1 · B2')).toBeVisible();
  expect(
    screen.getAllByText('B2 consolidation · New vocabulary from a nearby level.'),
  ).toHaveLength(3);
  expect(screen.getByRole('button', { name: 'Take photo · Word 1' })).toBeVisible();
  expect(screen.queryByText('Stretch · B2')).toBeNull();
});
it('keeps the previous word visible during replacement and transitions only the confirmed changed slot', async () => {
  const timing = jest.spyOn(Animated, 'timing');
  let finish: (challenge: TodayChallenge) => void = () => {};
  mockReplace.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  try {
    await render(<TodayScreen />);
    await screen.findByText('La fenêtre');
    expect(timing).not.toHaveBeenCalled();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Replace' })[0]);
    expect(screen.getByText('La fenêtre')).toBeVisible();
    expect(screen.queryByLabelText('Loading challenge')).toBeNull();
    expect(screen.queryByText('While you wait', { includeHiddenElements: true })).toBeNull();
    expect(screen.getByRole('button', { name: 'Take photo · review' })).toBeDisabled();
    const replacement = makeChallenge();
    replacement.words[0] = {
      ...replacement.words[0],
      id: 'replacement-review',
      targetTerm: 'la porte',
      referenceTerm: 'door',
    };
    await act(async () => finish(replacement));
    expect(screen.getByText('La porte')).toBeVisible();
    expect(screen.queryByText('La fenêtre')).toBeNull();
    expect(screen.getByRole('button', { name: 'Take photo · review' })).toBeEnabled();
    expect(timing).toHaveBeenCalledTimes(1);
    expect(mockLoad).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledTimes(1);
  } finally {
    timing.mockRestore();
  }
});
it('shows controlled failure and a working retry', async () => {
  mockLoad.mockRejectedValueOnce({ message: 'insufficient_vocabulary' });
  await render(<TodayScreen />);
  expect(await screen.findByText(/enough new words are available/)).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Reload words' }));
  expect(await screen.findByText('La fenêtre')).toBeVisible();
});
it('clears cards across account and language-profile configuration changes', async () => {
  const { rerender } = await render(<TodayScreen />);
  await screen.findByText('La fenêtre');
  let finish: (value: TodayChallenge) => void = () => {};
  mockLoad.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  mockSession = makeSession('other');
  mockAccount = makeAccount('other');
  await rerender(<TodayScreen />);
  expect(screen.queryByText('La fenêtre')).toBeNull();
  await act(async () => {
    finish(makeChallenge('other'));
  });
  expect(screen.getByText('La fenêtre')).toBeVisible();
  mockLoad.mockReturnValueOnce(new Promise(() => {}));
  mockAccount = {
    ...mockAccount,
    learning: mockAccount.learning ? { ...mockAccount.learning, cefr_level: 'C2' } : null,
  };
  await act(async () => await rerender(<TodayScreen />));
  expect(screen.queryByText('La fenêtre')).toBeNull();
});

it('shows completed cards with View Photo and no replacement action', async () => {
  const challenge = makeChallenge();
  challenge.words[0].submission = { id: 'submission', status: 'completed', captureKind: 'daily' };
  mockLoad.mockResolvedValue(challenge);
  await render(<TodayScreen />);
  expect(await screen.findByText('Completed')).toBeVisible();
  expect(
    screen
      .getAllByRole('button', { name: 'Replace' })
      .map((button) => button.props.accessibilityHint),
  ).not.toContain('Replace the review word: la fenêtre');
  await fireEvent.press(screen.getByRole('button', { name: 'View photo · review' }));
  expect(mockPush).toHaveBeenCalledWith({
    pathname: '/post',
    params: { submissionId: 'submission' },
  });
});
it('offers recovery instead of replacement while an upload is pending', async () => {
  const challenge = makeChallenge();
  challenge.words[0].submission = { id: 'submission', status: 'pending', captureKind: 'daily' };
  mockLoad.mockResolvedValue(challenge);
  await render(<TodayScreen />);
  expect(await screen.findByRole('button', { name: 'Resume photo · review' })).toBeVisible();
  expect(
    screen
      .getAllByRole('button', { name: 'Replace' })
      .map((button) => button.props.accessibilityHint),
  ).not.toContain('Replace the review word: la fenêtre');
  expect(screen.queryByText('Completed')).toBeNull();
});
it('shows Captured without daily completion when timezone travel brings a historical photo into Today', async () => {
  const challenge = makeChallenge();
  challenge.words[0].submission = {
    id: 'historical-photo',
    status: 'completed',
    captureKind: 'historical',
  };
  mockLoad.mockResolvedValue(challenge);
  await render(<TodayScreen />);
  expect(await screen.findByText('Captured')).toBeVisible();
  expect(screen.queryByText('Completed')).toBeNull();
  expect(screen.getAllByRole('button', { name: 'Replace' })).toHaveLength(2);
  await fireEvent.press(screen.getByRole('button', { name: 'View photo · review' }));
  expect(mockPush).toHaveBeenCalledWith({
    pathname: '/post',
    params: { submissionId: 'historical-photo' },
  });
});

it('opens capture directly from the explicit Take photo action', async () => {
  await render(<TodayScreen />);
  await fireEvent.press(await screen.findByRole('button', { name: 'Take photo · review' }));
  expect(mockPush).toHaveBeenCalledWith({
    pathname: '/photo',
    params: { assignmentId: 'assignment-review', capture: '1' },
  });
});
it('offers authoritative state recovery after an uncertain replacement without replaying it', async () => {
  mockReplace.mockRejectedValueOnce(new Error('network interrupted'));
  await render(<TodayScreen />);
  await fireEvent.press((await screen.findAllByRole('button', { name: 'Replace' }))[0]);
  const check = await screen.findByRole('button', { name: 'Refresh Today' });
  const reads = mockLoad.mock.calls.length;
  await fireEvent.press(check);
  await waitFor(() => expect(mockLoad.mock.calls.length).toBeGreaterThan(reads));
  expect(mockReplace).toHaveBeenCalledTimes(1);
  expect(await screen.findByText('La fenêtre')).toBeVisible();
});

it('keeps server-authoritative challenges usable when device timezone data is older', async () => {
  if (!mockAccount.learning) throw new Error('Expected learning fixture.');
  mockAccount = {
    ...mockAccount,
    learning: { ...mockAccount.learning, timezone: 'Server/New_Zone' },
  };
  await render(<TodayScreen />);
  expect(await screen.findByText('La fenêtre')).toBeVisible();
  expect(mockLoad).toHaveBeenCalledTimes(1);
});

it('opens every assigned word in the canonical concept route with owned snapshot context', async () => {
  await render(<TodayScreen />);
  for (const word of makeChallenge().words) {
    const label = word.targetTerm[0].toUpperCase() + word.targetTerm.slice(1);
    await fireEvent.press(await screen.findByRole('button', { name: `Explore ${label}` }));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/explore-concept',
      params: { conceptId: word.conceptId, assignmentId: word.id },
    });
  }
  expect(screen.queryByText(/^Level /)).toBeNull();
});

it('shows optional guidance and closes it when the assignment is replaced', async () => {
  const c = makeChallenge();
  c.words[0].photoGuidance = {
    locale: 'en',
    primaryIdea: 'Show the window frame.',
    mode: 'literal',
    alternativeIdea: null,
    alternativeMode: null,
    accessibility: 'Stay seated if you prefer.',
    safety: 'Never lean out.',
  };
  mockLoad.mockResolvedValue(c);
  const next = makeChallenge();
  next.words[0].id = 'new-assignment';
  next.words[0].conceptId = 'new-concept';
  next.words[0].targetTerm = 'la porte';
  next.words[0].photoGuidance = { ...c.words[0].photoGuidance, primaryIdea: 'Show the door.' };
  mockReplace.mockResolvedValue(next);
  await render(<TodayScreen />);
  await fireEvent.press(await screen.findByRole('button', { name: 'Photo idea for La fenêtre' }));
  expect(screen.getByText('Show the window frame.')).toBeVisible();
  expect(screen.queryByText('Never lean out.')).toBeNull();
  expect(screen.queryByText('Stay seated if you prefer.')).toBeNull();
  await fireEvent.press(screen.getAllByRole('button', { name: 'Replace' })[0]);
  await screen.findByRole('button', { name: 'Photo idea for La porte' });
  expect(screen.queryByText('Show the door.')).toBeNull();
  expect(screen.queryByText('Show the window frame.')).toBeNull();
  expect(screen.getByRole('button', { name: 'Take photo · review' })).toBeEnabled();
});
