import type * as ReactTypes from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { router } from 'expo-router';
import { LearningSettingsScreen } from '@/features/profile/learning-settings-screen';
import { makeAccount, makeSession } from './fixtures';

let mockDeviceTimezone: string | null = 'Asia/Tokyo';
jest.mock('@/features/onboarding/validation', () => ({
  ...jest.requireActual('@/features/onboarding/validation'),
  detectedTimezone: () => mockDeviceTimezone,
}));
const mockUpdateLearning = jest.fn();
const mockReload = jest.fn();
let mockSession = makeSession();
let mockAccount = makeAccount();
jest.mock('@/services/social', () => ({
  socialGateway: () => ({ updateLearning: mockUpdateLearning }),
}));
jest.mock('@/features/auth/auth-provider', () => ({
  useAuth: () => ({
    status: 'ready',
    session: mockSession,
    account: mockAccount,
    reload: mockReload,
    refreshAccount: mockReload,
  }),
}));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useFocusEffect: (callback: () => () => void) => {
    const React = jest.requireActual<typeof ReactTypes>('react');
    React.useEffect(callback, [callback]);
  },
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockUpdateLearning.mockReset().mockResolvedValue(undefined);
  mockSession = makeSession();
  mockAccount = makeAccount();
  Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' });
});

it('validates the language pair and saves the selected CEFR with the persisted timezone', async () => {
  await render(<LearningSettingsScreen />);
  await fireEvent.press(
    within(screen.getByLabelText('Learning language')).getByLabelText('English'),
  );
  await fireEvent.press(screen.getByText('Save learning preferences'));
  expect(mockUpdateLearning).not.toHaveBeenCalled();
  expect(screen.getByText('Choose two different languages.')).toBeVisible();
  await fireEvent.press(
    within(screen.getByLabelText('Learning language')).getByLabelText('French'),
  );
  await fireEvent.press(screen.getByLabelText('Advanced'));
  await fireEvent.press(screen.getByText('Save learning preferences'));
  await waitFor(() => expect(mockReload).toHaveBeenCalledTimes(1));
  expect(mockUpdateLearning).toHaveBeenCalledWith(
    expect.objectContaining({
      referenceLanguageId: 'en',
      targetLanguageId: 'fr',
      cefrLevel: 'C1',
      timezone: 'America/Toronto',
    }),
    expect.any(AbortSignal),
  );
  expect(router.back).toHaveBeenCalledTimes(1);
});

it('ignores an uncertain settings response after switching accounts', async () => {
  let finish = () => {};
  mockUpdateLearning.mockReturnValue(
    new Promise<void>((resolve) => {
      finish = resolve;
    }),
  );
  const view = await render(<LearningSettingsScreen />);
  await fireEvent.press(screen.getByLabelText('Advanced'));
  await fireEvent.press(screen.getByText('Save learning preferences'));
  await waitFor(() => expect(mockUpdateLearning).toHaveBeenCalledTimes(1));
  const signal: AbortSignal = mockUpdateLearning.mock.calls[0][1];
  mockSession = makeSession('another-account');
  mockAccount = makeAccount('another-account');
  await view.rerender(<LearningSettingsScreen />);
  await act(async () => finish());
  expect(signal.aborted).toBe(true);
  expect(mockReload).not.toHaveBeenCalled();
  expect(router.back).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Intermediate')).toHaveProp(
    'accessibilityState',
    expect.objectContaining({ checked: true }),
  );
});

it('keeps a saved manual timezone when the device changes and supports explicit automatic opt-in', async () => {
  await render(<LearningSettingsScreen />);
  expect(screen.getByRole('button', { name: 'Timezone' })).toHaveAccessibilityValue({
    text: 'America/Toronto',
  });
  expect(screen.getByLabelText('Use device timezone automatically')).toHaveProp('value', false);
  mockDeviceTimezone = 'Europe/Paris';
  await act(async () => {
    for (const [event, listener] of jest.mocked(AppState.addEventListener).mock.calls)
      if (event === 'change') listener('active');
  });
  expect(screen.getByRole('button', { name: 'Timezone' })).toHaveAccessibilityValue({
    text: 'America/Toronto',
  });
  expect(mockUpdateLearning).not.toHaveBeenCalled();
  await fireEvent(screen.getByLabelText('Use device timezone automatically'), 'valueChange', true);
  await fireEvent.press(screen.getByText('Save learning preferences'));
  expect(mockUpdateLearning).toHaveBeenCalledWith(
    expect.objectContaining({ timezone: 'Europe/Paris', automaticTimezone: true }),
    expect.any(AbortSignal),
  );
});
it('lets an automatic account choose a manual timezone explicitly', async () => {
  mockAccount.learning!.timezone_automatic = true;
  await render(<LearningSettingsScreen />);
  await fireEvent(screen.getByLabelText('Use device timezone automatically'), 'valueChange', false);
  await fireEvent.press(screen.getByText('Save learning preferences'));
  expect(mockUpdateLearning).toHaveBeenCalledWith(
    expect.objectContaining({ timezone: 'America/Toronto', automaticTimezone: false }),
    expect.any(AbortSignal),
  );
});
