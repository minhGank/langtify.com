import type * as ReactTypes from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';
import type { SpeechOptions } from 'expo-speech';
import { PronunciationButton } from '@/features/pronunciation/pronunciation-button';
import { VocabularyPronunciation } from '@/features/pronunciation/vocabulary-pronunciation';
import { makeAccount, makeSession } from './fixtures';
const mockStop = jest.fn(),
  mockSpeak = jest.fn(),
  mockVoices = jest.fn(),
  mockLookup = jest.fn();
let mockAccount = makeAccount(),
  mockSession = makeSession();
jest.mock('expo-speech', () => ({
  stop: () => mockStop(),
  speak: (word: string, options: SpeechOptions) => mockSpeak(word, options),
  getAvailableVoicesAsync: () => mockVoices(),
}));
jest.mock('@/features/auth/auth-provider', () => ({
  useAuth: () => ({ account: mockAccount, session: mockSession, status: 'ready' }),
}));
jest.mock('@/services/pronunciation', () => ({
  assignmentPronunciationLanguage: (...args: unknown[]) => mockLookup(...args),
}));
jest.mock('expo-router', () => ({
  useFocusEffect: (callback: () => () => void) => {
    const React = jest.requireActual<typeof ReactTypes>('react');
    React.useEffect(callback, [callback]);
  },
}));
const french = async () => 'fr';
beforeEach(() => {
  jest.clearAllMocks();
  mockAccount = makeAccount();
  mockSession = makeSession();
  Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' });
  mockStop.mockResolvedValue(undefined);
  mockVoices.mockResolvedValue([
    { identifier: 'french', language: 'fr-FR', name: 'French', quality: 'Default' },
    { identifier: 'english', language: 'en-CA', name: 'English', quality: 'Default' },
  ]);
});
it('offers accessible speaker/speed controls, feedback, and a stop action without autoplay', async () => {
  await render(<PronunciationButton word="fenêtre" resolveLanguage={french} />);
  expect(mockSpeak).not.toHaveBeenCalled();
  const speed = screen.getByRole('button', { name: 'Pronunciation speed for fenêtre' });
  expect(speed).toHaveAccessibilityValue({ text: 'Normal, 1 times' });
  await fireEvent.press(speed);
  expect(speed).toHaveAccessibilityValue({ text: 'Slow, 0.75 times' });
  await fireEvent.press(screen.getByRole('button', { name: 'Listen to fenêtre' }));
  await waitFor(() =>
    expect(mockSpeak).toHaveBeenCalledWith(
      'fenêtre',
      expect.objectContaining({ rate: 0.75, language: 'fr-FR' }),
    ),
  );
  await act(() => mockSpeak.mock.calls[0][1].onStart());
  expect(screen.getByText('Playing')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Stop pronunciation of fenêtre' }));
  expect(screen.queryByText('Playing')).toBeNull();
});
it('stops on backgrounding and ignores late callbacks after unmount', async () => {
  const listeners = jest.spyOn(AppState, 'addEventListener');
  const view = await render(<PronunciationButton word="fenêtre" resolveLanguage={french} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Listen to fenêtre' }));
  await waitFor(() => expect(mockSpeak).toHaveBeenCalled());
  await act(async () => listeners.mock.calls.at(-1)?.[1]('background'));
  expect(screen.queryByRole('button', { name: 'Stop pronunciation of fenêtre' })).toBeNull();
  expect(mockStop).toHaveBeenCalledTimes(2);
  await view.unmount();
  await act(() => mockSpeak.mock.calls[0][1].onStart());
});
it('shows unavailable voice feedback without navigating or changing vocabulary', async () => {
  mockVoices.mockResolvedValueOnce([]);
  await render(<PronunciationButton word="fenêtre" resolveLanguage={french} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Listen to fenêtre' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/No voice is available/);
  expect(mockSpeak).not.toHaveBeenCalled();
});
it('uses the historical language instead of the current learning-language preference', async () => {
  const english = mockAccount.languages.find((item) => item.code === 'en');
  if (!english) throw new Error('Missing English fixture.');
  await render(<VocabularyPronunciation word="window" languageId={english.id} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Listen to window' }));
  await waitFor(() =>
    expect(mockSpeak).toHaveBeenCalledWith(
      'window',
      expect.objectContaining({ language: 'en-CA' }),
    ),
  );
  expect(mockLookup).not.toHaveBeenCalled();
});
it('resolves a Past Words assignment only on a tap and cancels it when the account changes', async () => {
  let finish = (_id: string) => {};
  mockLookup.mockReturnValueOnce(
    new Promise<string>((resolve) => {
      finish = resolve;
    }),
  );
  const view = await render(<VocabularyPronunciation word="window" assignmentId="assignment" />);
  expect(mockLookup).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: 'Listen to window' }));
  await waitFor(() =>
    expect(mockLookup).toHaveBeenCalledWith(
      'assignment',
      mockSession.access_token,
      expect.any(AbortSignal),
    ),
  );
  const signal: AbortSignal = mockLookup.mock.calls[0][2];
  mockSession = makeSession('other-user');
  await view.rerender(<VocabularyPronunciation word="window" assignmentId="assignment" />);
  await act(async () => finish(mockAccount.languages[0].id));
  expect(signal.aborted).toBe(true);
  expect(mockSpeak).not.toHaveBeenCalled();
});
