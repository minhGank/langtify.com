import type * as ReactTypes from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AppState, Linking } from 'react-native';
import { NotificationSettingsScreen } from '@/features/notifications/notification-settings-screen';
import type { NotificationPreferences, PushPermission } from '@/features/notifications/model';
import { makeSession } from './fixtures';
let mockSession = makeSession();
const mockApi = { load: jest.fn(), save: jest.fn() };
const mockNative: {
  permission: PushPermission;
  busy: boolean;
  error: string | null;
  refresh: jest.Mock;
} = { permission: 'denied', busy: false, error: null, refresh: jest.fn() };
jest.mock('@/services/notifications', () => ({ notificationGateway: () => mockApi }));
jest.mock('@/features/auth/auth-provider', () => ({
  useAuth: () => ({ status: 'ready', session: mockSession }),
}));
jest.mock('@/features/notifications/notification-provider', () => ({
  useNotifications: () => mockNative,
}));
jest.mock('expo-router', () => ({
  router: { replace: jest.fn() },
  useFocusEffect: (callback: () => () => void) => {
    const React = jest.requireActual<typeof ReactTypes>('react');
    React.useEffect(callback, [callback]);
  },
}));
const defaults: NotificationPreferences = {
  enabled: true,
  dailyWords: true,
  streakReminder: true,
  dailyTime: '08:00',
  streakTime: '19:00',
  timezone: 'America/Toronto',
  friendRequests: true,
  postActivity: true,
  commentsReplies: true,
  pushFriendRequests: false,
  pushPostActivity: false,
  pushCommentsReplies: false,
};
beforeEach(() => {
  jest.clearAllMocks();
  mockSession = makeSession();
  mockNative.permission = 'denied';
  mockNative.error = null;
  mockApi.load.mockReset().mockResolvedValue(defaults);
  mockApi.save.mockReset().mockResolvedValue(defaults);
  Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' });
});
it('keeps permission denial separate from preferences and never claims success after a failed save', async () => {
  const settings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
  await render(<NotificationSettingsScreen />);
  await screen.findByText(/Times use your saved timezone: America \/ Toronto/);
  expect(screen.getByText('Daily words')).toBeVisible();
  expect(screen.queryByText('Allow notifications')).toBeNull();
  await fireEvent.press(screen.getByText('Open Settings'));
  expect(settings).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Reload preferences')).toBeNull();
  expect(screen.queryByText('Try again')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Daily time' }));
  expect(screen.queryByLabelText('Hour 25')).toBeNull();
  await fireEvent.press(screen.getByLabelText('Hour 09'));
  await fireEvent.press(screen.getByLabelText('Minute 05'));
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  expect(screen.getByRole('button', { name: 'Daily time' })).toHaveAccessibilityValue({
    text: '09:05',
  });
  mockApi.save.mockRejectedValueOnce(new Error('internal secret database message'));
  await fireEvent.press(screen.getByText('Save preferences'));
  await screen.findByText(/couldn’t confirm the change/);
  expect(screen.queryByText(/Preferences saved/)).toBeNull();
  expect(screen.queryByText(/internal secret/)).toBeNull();
  await fireEvent.press(screen.getByText('Reload preferences'));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Daily time' })).toHaveAccessibilityValue({
      text: '08:00',
    }),
  );
});
it('aborts old account preference loads and ignores their late result', async () => {
  let finish: (value: NotificationPreferences) => void = () => {};
  mockApi.load.mockReturnValueOnce(
    new Promise<NotificationPreferences>((resolve) => {
      finish = resolve;
    }),
  );
  const view = await render(<NotificationSettingsScreen />);
  await waitFor(() => expect(mockApi.load).toHaveBeenCalledTimes(1));
  const signal: AbortSignal = mockApi.load.mock.calls[0][0];
  mockSession = makeSession('10000000-0000-4000-8000-000000000002');
  mockApi.load.mockResolvedValue({ ...defaults, timezone: 'Europe/Paris' });
  await view.rerender(<NotificationSettingsScreen />);
  await screen.findByText(/Times use your saved timezone: Europe \/ Paris/);
  await act(async () => finish(defaults));
  expect(signal.aborted).toBe(true);
  expect(screen.queryByText(/Times use your saved timezone: America \/ Toronto/)).toBeNull();
});

it('keeps unavailable push builds usable without offering a permission prompt or registration retry', async () => {
  mockNative.permission = 'unavailable';
  await render(<NotificationSettingsScreen />);
  await screen.findByText('Daily words');
  expect(screen.getByText('Notifications aren’t available on this device')).toBeVisible();
  expect(screen.queryByText('Allow notifications')).toBeNull();
  expect(screen.queryByText('Try again')).toBeNull();
  expect(screen.getByRole('button', { name: 'Save preferences' })).toBeEnabled();
  expect(mockNative.refresh).not.toHaveBeenCalled();
});

it('exposes explicit registration recovery only after a native error and does not ask permission again', async () => {
  mockNative.error = 'We couldn’t turn on reminders for this device. Try again.';
  await render(<NotificationSettingsScreen />);
  await screen.findByText('Daily words');
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(mockNative.refresh).toHaveBeenCalledWith(false, true);
});

it('preserves reminder preferences while the master switch disables their controls', async () => {
  await render(<NotificationSettingsScreen />);
  await screen.findByText('Daily words');
  await fireEvent(screen.getByLabelText('Allow push notifications'), 'valueChange', false);
  expect(screen.getByRole('button', { name: 'Daily time' })).toBeDisabled();
  expect(screen.getByLabelText('Daily words')).toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: 'Save preferences' }));
  await waitFor(() =>
    expect(mockApi.save).toHaveBeenCalledWith(
      { ...defaults, enabled: false },
      expect.any(AbortSignal),
    ),
  );
});

it('confirms saved preferences without claiming a notification was delivered', async () => {
  await render(<NotificationSettingsScreen />);
  await screen.findByText('Daily words');
  await fireEvent.press(screen.getByText('Save preferences'));
  expect(await screen.findByText('Preferences saved')).toBeVisible();
  expect(screen.queryByText(/reminders will not be sent/)).toBeNull();
  expect(screen.queryByText(/notification delivered/i)).toBeNull();
});

it('keeps activity inbox controls available with system permission denied and push switched off', async () => {
  mockApi.load.mockResolvedValue({ ...defaults, enabled: false });
  await render(<NotificationSettingsScreen />);
  await screen.findByText('Activity notifications');
  expect(screen.getByLabelText('Friend requests')).toBeEnabled();
  expect(screen.getByLabelText('Friend requests: push alerts')).toBeDisabled();
  await fireEvent(screen.getByLabelText('Comments and replies'), 'valueChange', false);
  await fireEvent.press(screen.getByText('Save preferences'));
  await waitFor(() =>
    expect(mockApi.save).toHaveBeenCalledWith(
      { ...defaults, enabled: false, commentsReplies: false },
      expect.any(AbortSignal),
    ),
  );
  expect(mockNative.refresh).not.toHaveBeenCalled();
});

it('requests device permission after an existing account explicitly enables and saves push', async () => {
  mockNative.permission = 'undetermined';
  mockApi.load.mockResolvedValue({ ...defaults, enabled: false });
  await render(<NotificationSettingsScreen />);
  await screen.findByText('Daily words');
  expect(mockNative.refresh).not.toHaveBeenCalled();
  await fireEvent(screen.getByLabelText('Allow push notifications'), 'valueChange', true);
  expect(mockNative.refresh).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Save preferences'));
  await waitFor(() => expect(mockNative.refresh).toHaveBeenCalledWith(true, true));
  expect(mockApi.save).toHaveBeenCalledWith(defaults, expect.any(AbortSignal));
});

it('does not request permission after a failed preference save', async () => {
  mockNative.permission = 'undetermined';
  mockApi.save.mockRejectedValueOnce(new Error('private provider error'));
  await render(<NotificationSettingsScreen />);
  await screen.findByText('Daily words');
  await fireEvent.press(screen.getByText('Save preferences'));
  await screen.findByText(/couldn’t confirm the change/);
  expect(mockNative.refresh).not.toHaveBeenCalled();
});

it('allows an existing account to request permission without changing saved categories', async () => {
  mockNative.permission = 'undetermined';
  await render(<NotificationSettingsScreen />);
  await screen.findByText('Daily words');
  await fireEvent.press(screen.getByRole('button', { name: 'Allow notifications' }));
  expect(mockNative.refresh).toHaveBeenCalledWith(true);
  expect(mockApi.save).not.toHaveBeenCalled();
});
