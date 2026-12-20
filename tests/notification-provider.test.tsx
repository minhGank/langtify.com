import { AppState, Text, Pressable } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import {
  NotificationProvider,
  useNotifications,
} from '@/features/notifications/notification-provider';
import { makeSession } from './fixtures';
let mockStatus = 'ready',
  mockSession = makeSession();
let mockTap: (id: string, data: unknown) => void = () => {};
const mockPush = jest.fn(),
  mockResolve = jest.fn();
jest.mock('@/services/inbox', () => ({ inboxGateway: () => ({ resolve: mockResolve }) }));
const mockReplace = jest.fn(),
  mockSend = jest.fn(),
  mockPermission = jest.fn(),
  mockToken = jest.fn();
let mockStored = {
  id: '10000000-0000-4000-8000-000000000099',
  secret: 'a'.repeat(64),
  revision: 0,
};
jest.mock('expo-router', () => ({
  router: {
    replace: (value: unknown) => mockReplace(value),
    push: (value: unknown) => mockPush(value),
  },
  useRootNavigationState: () => ({ key: 'root' }),
}));
jest.mock('@/features/auth/auth-provider', () => ({
  useAuth: () => ({
    status: mockStatus,
    session: mockStatus === 'signed-out' ? null : mockSession,
  }),
}));
jest.mock('@/services/notifications', () => ({
  syncInstallation: (...args: unknown[]) => mockSend(...args),
}));
jest.mock('@/features/notifications/device', () => ({
  devicePlatform: 'ios',
  permission: (...args: unknown[]) => mockPermission(...args),
  pushToken: () => mockToken(),
  loadInstallation: async () => mockStored,
  saveInstallation: async (value: typeof mockStored) => {
    mockStored = value;
  },
  clearResponses: async () => {},
  observe: (tap: typeof mockTap) => {
    mockTap = tap;
    return () => {};
  },
}));
beforeEach(() => {
  jest.clearAllMocks();
  mockStatus = 'ready';
  mockSession = makeSession();
  mockStored = { ...mockStored, revision: 0 };
  mockSend.mockReset().mockResolvedValue(undefined);
  mockPermission.mockReset().mockResolvedValue('granted');
  mockToken.mockReset().mockResolvedValue('ExpoPushToken[fixture]');
});
it('routes a warm known notification to Today once and ignores routes/other recipients', async () => {
  await render(<NotificationProvider>{null}</NotificationProvider>);
  await waitFor(() =>
    expect(mockSend).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ userId: mockSession.user.id }),
      'ExpoPushToken[fixture]',
      'ios',
      expect.anything(),
    ),
  );
  await act(() =>
    mockTap('one', { type: 'DAILY_WORDS', userId: mockSession.user.id, route: '/moderation' }),
  );
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(tabs)'));
  await act(() => {
    mockTap('one', { type: 'DAILY_WORDS', userId: mockSession.user.id });
    mockTap('two', { type: 'UNKNOWN', userId: mockSession.user.id });
    mockTap('three', { type: 'STREAK_AT_RISK', userId: '10000000-0000-4000-8000-000000000002' });
  });
  expect(mockReplace).toHaveBeenCalledTimes(1);
});
it('holds a cold notification until the matching account finishes authentication', async () => {
  mockStatus = 'signed-out';
  const view = await render(<NotificationProvider>{null}</NotificationProvider>);
  await act(() => mockTap('cold', { type: 'STREAK_AT_RISK', userId: mockSession.user.id }));
  expect(mockReplace).not.toHaveBeenCalled();
  mockStatus = 'ready';
  await view.rerender(<NotificationProvider>{null}</NotificationProvider>);
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(tabs)'));
});
it('rejects a cold notification after login to a different account', async () => {
  mockStatus = 'signed-out';
  const view = await render(<NotificationProvider>{null}</NotificationProvider>);
  await act(() => mockTap('cold', { type: 'DAILY_WORDS', userId: mockSession.user.id }));
  mockStatus = 'ready';
  mockSession = makeSession('10000000-0000-4000-8000-000000000002');
  await view.rerender(<NotificationProvider>{null}</NotificationProvider>);
  await waitFor(() =>
    expect(mockSend).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ userId: mockSession.user.id }),
      'ExpoPushToken[fixture]',
      'ios',
      expect.anything(),
    ),
  );
  expect(mockReplace).not.toHaveBeenCalled();
});
it('revokes on sign-out even when an older registration response never arrives', async () => {
  mockSend.mockImplementation((_value, identity) =>
    identity ? new Promise(() => {}) : Promise.resolve(),
  );
  const view = await render(<NotificationProvider>{null}</NotificationProvider>);
  await waitFor(() => expect(mockSend).toHaveBeenCalledTimes(2));
  mockStatus = 'signed-out';
  await view.rerender(<NotificationProvider>{null}</NotificationProvider>);
  await waitFor(() => expect(mockSend).toHaveBeenCalledTimes(3));
  expect(mockSend.mock.calls[2][0].revision).toBeGreaterThan(mockSend.mock.calls[1][0].revision);
  expect(mockSend.mock.calls[2][1]).toBeNull();
  expect(mockSend.mock.calls[2][2]).toBeNull();
});

it('re-registers on foreground so a provider-invalidated binding can recover', async () => {
  const listeners = jest.spyOn(AppState, 'addEventListener');
  await render(<NotificationProvider>{null}</NotificationProvider>);
  await waitFor(() => expect(mockSend).toHaveBeenCalledTimes(2));
  await act(async () => listeners.mock.calls.at(-1)?.[1]('active'));
  await waitFor(() => expect(mockSend).toHaveBeenCalledTimes(3));
  expect(mockSend.mock.calls[2][0].revision).toBeGreaterThan(mockSend.mock.calls[1][0].revision);
});

it('revokes the old account before a new account token lookup can fail', async () => {
  const view = await render(<NotificationProvider>{null}</NotificationProvider>);
  await waitFor(() =>
    expect(mockSend).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ userId: mockSession.user.id }),
      'ExpoPushToken[fixture]',
      'ios',
      expect.anything(),
    ),
  );
  mockSend.mockClear();
  mockToken.mockRejectedValue(new Error('Token service offline'));
  mockSession = makeSession('10000000-0000-4000-8000-000000000002');
  await view.rerender(<NotificationProvider>{null}</NotificationProvider>);
  await waitFor(() => expect(mockToken).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(mockSend).toHaveBeenCalled());
  expect(mockSend.mock.calls[0][1]).toBeNull();
  expect(mockSend.mock.calls[0][2]).toBeNull();
});

it('revokes on sign-out even when native permission inspection fails', async () => {
  const view = await render(<NotificationProvider>{null}</NotificationProvider>);
  await waitFor(() =>
    expect(mockSend).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ userId: mockSession.user.id }),
      'ExpoPushToken[fixture]',
      'ios',
      expect.anything(),
    ),
  );
  mockSend.mockClear();
  mockPermission.mockRejectedValue(new Error('Native service unavailable'));
  mockStatus = 'signed-out';
  await view.rerender(<NotificationProvider>{null}</NotificationProvider>);
  await waitFor(() => expect(mockSend).toHaveBeenCalled());
  expect(mockSend.mock.calls[0][1]).toBeNull();
});

it('resolves social taps on the server and never trusts payload navigation', async () => {
  mockResolve.mockResolvedValue({ kind: 'FRIEND_REQUEST', profileId: mockSession.user.id });
  await render(<NotificationProvider>{null}</NotificationProvider>);
  await act(async () =>
    mockTap('social-one', {
      type: 'FRIEND_REQUEST',
      userId: mockSession.user.id,
      notificationId: mockSession.user.id,
      url: '/moderation',
    }),
  );
  await waitFor(() =>
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/public-profile',
      params: { profileId: mockSession.user.id },
    }),
  );
  expect(mockResolve).toHaveBeenCalledWith(mockSession.user.id, expect.any(AbortSignal));
});
it('ignores a social target response after an account switch', async () => {
  let finish = (_value: unknown) => {};
  mockResolve.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const view = await render(<NotificationProvider>{null}</NotificationProvider>);
  const oldUser = mockSession.user.id;
  await act(async () =>
    mockTap('social-late', { type: 'COMMENTS_REPLIES', userId: oldUser, notificationId: oldUser }),
  );
  await waitFor(() => expect(mockResolve).toHaveBeenCalled());
  const signal: AbortSignal = mockResolve.mock.calls[0][1];
  mockSession = makeSession('10000000-0000-4000-8000-000000000002');
  await view.rerender(<NotificationProvider>{null}</NotificationProvider>);
  await act(async () => finish({ kind: 'NEW_COMMENT', submissionId: oldUser, commentId: oldUser }));
  expect(signal.aborted).toBe(true);
  expect(mockPush).not.toHaveBeenCalled();
});
it('falls back to the inbox when a removed or blocked target cannot be opened', async () => {
  mockResolve.mockRejectedValueOnce(new Error('Unavailable'));
  await render(<NotificationProvider>{null}</NotificationProvider>);
  await act(async () =>
    mockTap('social-gone', {
      type: 'POST_ACTIVITY',
      userId: mockSession.user.id,
      notificationId: mockSession.user.id,
    }),
  );
  await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/notifications'));
});

function RegistrationControls() {
  const state = useNotifications();
  return (
    <>
      <Text>{state.permission}</Text>
      {state.error && <Text accessibilityRole="alert">{state.error}</Text>}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Allow device"
        onPress={() => void state.refresh(true)}
      >
        <Text>Allow device</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Retry registration"
        onPress={() => void state.refresh(false, true)}
      >
        <Text>Retry registration</Text>
      </Pressable>
    </>
  );
}

it('never prompts on existing-account launch and registers after explicit permission without signup', async () => {
  mockPermission.mockImplementation(async (request) => (request ? 'granted' : 'undetermined'));
  await render(
    <NotificationProvider>
      <RegistrationControls />
    </NotificationProvider>,
  );
  await screen.findByText('undetermined');
  expect(mockPermission).toHaveBeenCalledWith(false);
  expect(mockToken).not.toHaveBeenCalled();
  expect(mockSend).toHaveBeenCalledTimes(1);
  expect(mockSend.mock.calls[0][1]).toBeNull();
  await fireEvent.press(screen.getByText('Allow device'));
  await waitFor(() => expect(mockSend).toHaveBeenCalledTimes(2));
  expect(mockSend.mock.calls[1][1]).toEqual({
    userId: mockSession.user.id,
    token: mockSession.access_token,
  });
  expect(mockSend.mock.calls[1][2]).toBe('ExpoPushToken[fixture]');
});

it.each(['token', 'registration'])(
  'shows a recoverable sanitized %s failure after permission is granted',
  async (stage) => {
    if (stage === 'token')
      mockToken.mockRejectedValueOnce(new Error('private token provider details'));
    else
      mockSend
        .mockImplementationOnce(async () => {})
        .mockRejectedValueOnce(new Error('private database details'));
    await render(
      <NotificationProvider>
        <RegistrationControls />
      </NotificationProvider>,
    );
    await screen.findByRole('alert');
    expect(screen.getByText('granted')).toBeVisible();
    expect(screen.queryByText(/private .* details/)).toBeNull();
    await fireEvent.press(screen.getByText('Retry registration'));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    await waitFor(() =>
      expect(mockSend).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.objectContaining({ userId: mockSession.user.id }),
        'ExpoPushToken[fixture]',
        'ios',
        expect.any(AbortSignal),
      ),
    );
    expect(mockPermission.mock.calls.every(([request]) => request === false)).toBe(true);
  },
);

it('reports revocation failure before inspecting permission or acquiring a new token', async () => {
  mockSend.mockRejectedValueOnce(new Error('private capability details'));
  await render(
    <NotificationProvider>
      <RegistrationControls />
    </NotificationProvider>,
  );
  await screen.findByRole('alert');
  expect(mockPermission).not.toHaveBeenCalled();
  expect(mockToken).not.toHaveBeenCalled();
});
