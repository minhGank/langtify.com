import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { Appearance, BackHandler, Keyboard } from 'react-native';

import { OnboardingScreen } from '@/features/onboarding/onboarding-screen';
import { completeOnboarding } from '@/services/account';
import { feedback } from '@/lib/haptics';
import { palette } from '@/lib/theme';
import { makeAccount, makeSession } from './fixtures';

const mockReload = jest.fn();
let mockAccount = makeAccount();
let mockSession = makeSession();
jest.mock('@/features/auth/auth-provider', () => ({
  useAuth: () => ({ account: mockAccount, session: mockSession, reload: mockReload }),
}));
jest.mock('@/services/account', () => ({ completeOnboarding: jest.fn() }));
jest.mock('@/lib/haptics', () => ({
  feedback: { selection: jest.fn(), confirm: jest.fn(), success: jest.fn(), warning: jest.fn() },
}));
const save = jest.mocked(completeOnboarding);
async function continueSetup(count = 1) {
  for (let step = 0; step < count; step++) {
    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
  }
}

beforeEach(() => {
  jest.clearAllMocks();
  mockAccount = makeAccount();
  mockSession = makeSession();
});
it('preserves the setup form and keeps routes locked after a failed transaction', async () => {
  save.mockRejectedValueOnce({ code: '23505' });
  await render(<OnboardingScreen />);
  await continueSetup(4);
  await fireEvent.press(screen.getByRole('button', { name: 'Finish setup' }));
  expect(await screen.findByText('That username is taken. Try another.')).toBeVisible();
  expect(mockReload).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Username')).toHaveDisplayValue('learner');
  save.mockResolvedValueOnce(undefined);
  await fireEvent.changeText(screen.getByLabelText('Username'), 'another_learner');
  await continueSetup();
  await fireEvent.press(screen.getByRole('button', { name: 'Finish setup' }));
  await waitFor(() => expect(mockReload).toHaveBeenCalledTimes(1));
});
it('rejects invalid fields before attempting to save', async () => {
  await render(<OnboardingScreen />);
  await continueSetup(3);
  await fireEvent.changeText(screen.getByLabelText('Username'), 'bad name');
  await continueSetup();
  expect(
    screen.getByText('Use 3–30 letters, numbers or underscores, starting with a letter or number.'),
  ).toBeVisible();
  expect(save).not.toHaveBeenCalled();
});

it('pins an onboarding submission to the form session and ignores completion after unmount', async () => {
  let finish: () => void = () => {};
  save.mockReturnValueOnce(
    new Promise<void>((resolve) => {
      finish = resolve;
    }),
  );
  const { unmount } = await render(<OnboardingScreen />);
  await continueSetup(4);
  await fireEvent.press(screen.getByRole('button', { name: 'Finish setup' }));
  expect(save).toHaveBeenCalledWith(expect.any(Object), mockSession.access_token);
  await unmount();
  await act(async () => finish());
  expect(mockReload).not.toHaveBeenCalled();
});

it('discards the old account draft and late save when switching accounts without a loading render', async () => {
  let finish: () => void = () => {};
  save.mockReturnValueOnce(
    new Promise<void>((resolve) => {
      finish = resolve;
    }),
  );
  const { rerender } = await render(<OnboardingScreen />);
  await continueSetup(3);
  await fireEvent.changeText(screen.getByLabelText('Username'), 'first_account_draft');
  await continueSetup();
  await fireEvent.press(screen.getByRole('button', { name: 'Finish setup' }));
  mockSession = makeSession('second-user');
  mockAccount = makeAccount('second-user');
  await rerender(<OnboardingScreen />);
  expect(screen.getByRole('header', { name: 'Make it yours' })).toBeVisible();
  expect(screen.queryByLabelText('Username')).toBeNull();
  await continueSetup(3);
  expect(screen.getByLabelText('Username')).toHaveDisplayValue('learner');
  await act(async () => finish());
  expect(mockReload).not.toHaveBeenCalled();
});

it('retains the draft when the same account receives a refreshed session', async () => {
  const { rerender } = await render(<OnboardingScreen />);
  await continueSetup(3);
  await fireEvent.changeText(screen.getByLabelText('Username'), 'unsaved_draft');
  mockSession = { ...mockSession, access_token: 'refreshed-token' };
  await rerender(<OnboardingScreen />);
  expect(screen.getByLabelText('Username')).toHaveDisplayValue('unsaved_draft');
});

it('guides one decision at a time, validates levels and preserves choices on back', async () => {
  mockAccount = { ...mockAccount, learning: null };
  await render(<OnboardingScreen />);
  expect(screen.getByRole('progressbar', { name: 'Setup progress' })).toHaveAccessibilityValue({
    min: 1,
    max: 5,
    now: 1,
    text: 'Step 1 of 5',
  });
  expect(screen.queryByRole('button', { name: 'Previous setup step' })).toBeNull();
  expect(screen.getByLabelText('Translation language')).toBeVisible();
  expect(screen.queryByLabelText('Username')).toBeNull();
  await continueSetup();
  expect(screen.getByLabelText('Learning language')).toBeVisible();
  await fireEvent.press(screen.getByRole('radio', { name: 'English' }));
  await continueSetup();
  expect(screen.getByText('Choose two different languages.')).toBeVisible();
  await fireEvent.press(screen.getByRole('radio', { name: 'French' }));
  await continueSetup(2);
  expect(screen.getByText('Choose your current level.')).toBeVisible();
  await fireEvent.press(screen.getByRole('radio', { name: 'A1 — Beginner' }));
  await continueSetup();
  await fireEvent.changeText(screen.getByLabelText('Username'), 'new_learner');
  await fireEvent.press(screen.getByRole('button', { name: 'Previous setup step' }));
  expect(screen.getByRole('radio', { name: 'A1 — Beginner' })).toBeChecked();
  await continueSetup();
  expect(screen.getByLabelText('Username')).toHaveDisplayValue('new_learner');
  expect(save).not.toHaveBeenCalled();
});

it('advances from username using keyboard Next and dismisses the keyboard', async () => {
  const dismiss = jest.spyOn(Keyboard, 'dismiss');
  await render(<OnboardingScreen />);
  await continueSetup(3);
  dismiss.mockClear();
  await fireEvent(screen.getByLabelText('Username'), 'submitEditing');
  expect(screen.getByRole('header', { name: 'Your day, your rhythm' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Timezone' })).toHaveAccessibilityValue({
    text: 'America/Toronto',
  });
  expect(dismiss).toHaveBeenCalledTimes(1);
  dismiss.mockRestore();
});

it('uses hardware back for previous steps, and never skips a pending save', async () => {
  let onBack: Parameters<typeof BackHandler.addEventListener>[1] | undefined;
  const backEvent = { type: 'hardwareBackPress', timeStamp: 1 };
  const remove = jest.fn();
  const listener = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_, handler) => {
    onBack = handler;
    return { remove };
  });
  let finish: () => void = () => {};
  save.mockReturnValueOnce(
    new Promise<void>((resolve) => {
      finish = resolve;
    }),
  );
  const app = await render(<OnboardingScreen />);
  expect(onBack?.(backEvent)).toBe(false);
  await continueSetup();
  await act(() => {
    expect(onBack?.(backEvent)).toBe(true);
  });
  expect(screen.getByRole('header', { name: 'Make it yours' })).toBeVisible();
  await continueSetup(4);
  await fireEvent.press(screen.getByRole('button', { name: 'Finish setup' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Finish setup' }));
  await act(() => {
    expect(onBack?.(backEvent)).toBe(true);
  });
  expect(screen.getByRole('button', { name: 'Previous setup step' })).toBeDisabled();
  expect(save).toHaveBeenCalledTimes(1);
  expect(mockReload).not.toHaveBeenCalled();
  await act(async () => finish());
  await waitFor(() => expect(mockReload).toHaveBeenCalledTimes(1));
  await app.unmount();
  expect(remove).toHaveBeenCalled();
  listener.mockRestore();
});

it('revalidates all choices against the current language catalog before the single final save', async () => {
  const app = await render(<OnboardingScreen />);
  await continueSetup(4);
  mockAccount = {
    ...mockAccount,
    languages: mockAccount.languages.map((language) =>
      language.id === 'en' ? { ...language, id: 'de', name: 'German' } : language,
    ),
  };
  await app.rerender(<OnboardingScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Finish setup' }));
  expect(screen.getByRole('header', { name: 'Make it yours' })).toBeVisible();
  expect(screen.getByText('Choose your translation language.')).toBeVisible();
  expect(save).not.toHaveBeenCalled();
});

it('keeps the final step and draft after a network failure, allowing an explicit retry', async () => {
  save.mockRejectedValueOnce(new Error('offline'));
  await render(<OnboardingScreen />);
  await continueSetup(4);
  await fireEvent.press(screen.getByRole('button', { name: 'Finish setup' }));
  expect(await screen.findByText(/couldn’t save your setup/)).toBeVisible();
  expect(screen.getByRole('header', { name: 'Your day, your rhythm' })).toBeVisible();
  expect(mockReload).not.toHaveBeenCalled();
  save.mockResolvedValueOnce(undefined);
  await fireEvent.press(screen.getByRole('button', { name: 'Finish setup' }));
  await waitFor(() => expect(mockReload).toHaveBeenCalledTimes(1));
  expect(save).toHaveBeenLastCalledWith(
    {
      username: 'learner',
      referenceLanguageId: 'en',
      targetLanguageId: 'fr',
      cefrLevel: 'B1',
      timezone: 'America/Toronto',
    },
    mockSession.access_token,
  );
});

it('shows language recovery without advancing when the active catalog is unavailable', async () => {
  mockAccount = { ...mockAccount, languages: mockAccount.languages.slice(0, 1) };
  await render(<OnboardingScreen />);
  expect(screen.getByText('We couldn’t load the languages. Try again.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: 'Reload languages' }));
  expect(mockReload).toHaveBeenCalledTimes(1);
  expect(save).not.toHaveBeenCalled();
});

it('keeps navigation and typing quiet, using selection feedback only when a choice changes', async () => {
  await render(<OnboardingScreen />);
  await fireEvent.press(screen.getByRole('radio', { name: 'English' }));
  await continueSetup(3);
  await fireEvent.changeText(screen.getByLabelText('Username'), 'draft_name');
  await fireEvent.press(screen.getByRole('button', { name: 'Previous setup step' }));
  expect(feedback.selection).not.toHaveBeenCalled();
  expect(feedback.confirm).not.toHaveBeenCalled();
  expect(feedback.success).not.toHaveBeenCalled();
  expect(feedback.warning).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('radio', { name: 'A1 — Beginner' }));
  expect(feedback.selection).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByRole('radio', { name: 'A1 — Beginner' }));
  expect(feedback.selection).toHaveBeenCalledTimes(1);
});

it('keeps progress and Continue outside the scrolling choices and inside keyboard avoidance', async () => {
  const app = await render(<OnboardingScreen />);
  const content = within(app.getByTestId('screen-content'));
  expect(content.getByLabelText('Translation language')).toBeVisible();
  expect(content.getByRole('radio', { name: 'English' })).toBeVisible();
  expect(content.queryByRole('progressbar')).toBeNull();
  expect(content.queryByRole('button', { name: 'Continue' })).toBeNull();
  const keyboard = within(app.getByTestId('screen-keyboard'));
  expect(keyboard.getByRole('button', { name: 'Continue' })).toBeVisible();
  expect(keyboard.getByRole('progressbar', { name: 'Setup progress' })).toBeVisible();
  expect(screen.getByRole('image', { name: 'Langtify' })).toBeVisible();
  await continueSetup();
  expect(screen.queryByRole('image', { name: 'Langtify' })).toBeNull();
  expect(screen.getByText('Your setup')).toBeVisible();
});

it('shows native language names and descriptive level choices without auto-advancing', async () => {
  await render(<OnboardingScreen />);
  const french = screen.getByRole('radio', { name: 'French' });
  expect(within(french).getByText('Français')).toBeVisible();
  await fireEvent.press(french);
  expect(french).toBeChecked();
  expect(screen.getByRole('progressbar')).toHaveAccessibilityValue({ now: 1 });
  await fireEvent.press(screen.getByRole('radio', { name: 'English' }));
  await continueSetup(2);
  const beginner = screen.getByRole('radio', { name: 'A1 — Beginner' });
  expect(beginner.props.accessibilityHint).toBe('Familiar words and simple phrases');
  await fireEvent.press(beginner);
  expect(beginner).toBeChecked();
  expect(screen.getByRole('progressbar')).toHaveAccessibilityValue({ now: 3 });
  const detail = within(beginner).getByText('Familiar words and simple phrases');
  expect(detail.props.numberOfLines).toBeUndefined();
  expect(detail.props.allowFontScaling).not.toBe(false);
});

it('keeps Sign out available behind setup options without losing the current draft', async () => {
  const dismiss = jest.spyOn(Keyboard, 'dismiss');
  await render(<OnboardingScreen />);
  await continueSetup(3);
  await fireEvent.changeText(screen.getByLabelText('Username'), 'my_draft');
  expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
  dismiss.mockClear();
  await fireEvent.press(screen.getByRole('button', { name: 'Setup options' }));
  expect(dismiss).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Close Setup options' }));
  expect(screen.getByLabelText('Username')).toHaveDisplayValue('my_draft');
  dismiss.mockRestore();
});

it('retains timezone selection on back/forward and reports each of the five steps', async () => {
  await render(<OnboardingScreen />);
  for (let step = 1; step <= 5; step++) {
    expect(screen.getByRole('progressbar')).toHaveAccessibilityValue({
      min: 1,
      max: 5,
      now: step,
      text: `Step ${step} of 5`,
    });
    if (step < 5) await continueSetup();
  }
  await fireEvent.press(screen.getByRole('button', { name: 'Timezone' }));
  await fireEvent.changeText(screen.getByLabelText('Search timezones'), 'Paris');
  await fireEvent.press(screen.getByRole('radio', { name: 'Europe / Paris' }));
  expect(screen.getByText('Paris')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Previous setup step' }));
  expect(screen.getByLabelText('Username')).toHaveDisplayValue('learner');
  await continueSetup();
  expect(screen.getByRole('button', { name: 'Timezone' })).toHaveAccessibilityValue({
    text: 'Europe/Paris',
  });
  expect(save).not.toHaveBeenCalled();
});

it.each(['light', 'dark'] as const)(
  'keeps choices and selected state readable in %s mode',
  async (mode) => {
    const appearance = jest.spyOn(Appearance, 'getColorScheme').mockReturnValue(mode);
    const app = await render(<OnboardingScreen />);
    const english = screen.getByRole('radio', { name: 'English' });
    expect(english).toHaveStyle({
      backgroundColor: palette[mode].surface,
      borderColor: palette[mode].brandPrimary,
    });
    expect(english).toBeChecked();
    expect(within(english).getByText('English')).toHaveStyle({ color: palette[mode].textPrimary });
    expect(screen.getByRole('radio', { name: 'French' })).not.toBeChecked();
    await app.unmount();
    appearance.mockRestore();
  },
);
