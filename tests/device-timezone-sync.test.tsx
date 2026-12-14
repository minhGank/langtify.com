import { act, render, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { DeviceTimezoneSync } from '@/features/auth/device-timezone-sync';
import { makeAccount, makeSession } from './fixtures';
let mockAccount = makeAccount();
let mockSession = makeSession();
let mockZone: string | null = 'Europe/Paris';
const mockRefresh = jest.fn(),
  mockRpc = jest.fn(),
  mockHeader = jest.fn(),
  mockAbort = jest.fn();
jest.mock('@/features/auth/auth-provider', () => ({
  useAuth: () => ({
    status: 'ready',
    session: mockSession,
    account: mockAccount,
    refreshAccount: mockRefresh,
  }),
}));
jest.mock('@/features/onboarding/validation', () => ({ detectedTimezone: () => mockZone }));
jest.mock('@/lib/supabase', () => ({ requireSupabase: () => ({ rpc: mockRpc }) }));
beforeEach(() => {
  jest.clearAllMocks();
  mockSession = makeSession();
  mockAccount = makeAccount();
  mockZone = 'Europe/Paris';
  mockAccount.learning!.timezone_automatic = true;
  mockRpc.mockReturnValue({ setHeader: mockHeader });
  mockHeader.mockReturnValue({ abortSignal: mockAbort });
  mockAbort.mockResolvedValue({ data: true, error: null });
  AppState.currentState = 'active';
});
it('syncs detected timezone with a pinned account token and refreshes server state', async () => {
  await render(<DeviceTimezoneSync />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
  expect(mockRpc).toHaveBeenCalledWith('sync_device_timezone', {
    expected_timezone: 'America/Toronto',
    device_timezone: 'Europe/Paris',
  });
  expect(mockHeader).toHaveBeenCalledWith('Authorization', `Bearer ${mockSession.access_token}`);
});
it.each([null, 'America/Toronto'])(
  'never writes a fallback or unchanged zone: %s',
  async (zone) => {
    mockZone = zone;
    await render(<DeviceTimezoneSync />);
    expect(mockRpc).not.toHaveBeenCalled();
  },
);
it('never syncs a manual preference', async () => {
  mockAccount.learning!.timezone_automatic = false;
  await render(<DeviceTimezoneSync />);
  expect(mockRpc).not.toHaveBeenCalled();
});
it('rechecks on foreground and aborts obsolete account requests', async () => {
  mockZone = 'America/Toronto';
  const view = await render(<DeviceTimezoneSync />);
  const listener = jest.mocked(AppState.addEventListener).mock.calls.at(-1)?.[1];
  mockZone = 'Asia/Tokyo';
  await act(async () => listener?.('active'));
  expect(mockRpc).toHaveBeenCalledWith(
    'sync_device_timezone',
    expect.objectContaining({ device_timezone: 'Asia/Tokyo' }),
  );
  const signal: AbortSignal = mockAbort.mock.calls[0][0];
  mockSession = makeSession('other');
  mockAccount = makeAccount('other');
  await view.rerender(<DeviceTimezoneSync />);
  expect(signal.aborted).toBe(true);
});
it('does not claim a failed sync succeeded, and retries only on a later foreground', async () => {
  mockAbort.mockResolvedValueOnce({ data: null, error: new Error('offline') });
  await render(<DeviceTimezoneSync />);
  expect(mockRefresh).not.toHaveBeenCalled();
  const listener = jest.mocked(AppState.addEventListener).mock.calls.at(-1)?.[1];
  await act(async () => listener?.('active'));
  expect(mockRpc).toHaveBeenCalledTimes(2);
  expect(mockRefresh).toHaveBeenCalledTimes(1);
});
