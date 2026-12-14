import { notificationGateway, syncInstallation } from '@/services/notifications';
const userId = '81000000-0000-4000-8000-000000000001';
const mockRpc = jest.fn();
jest.mock('@supabase/supabase-js', () => ({ createClient: () => ({ rpc: mockRpc }) }));
jest.mock('@/lib/env', () => ({
  publicConfig: { config: { url: 'http://127.0.0.1:54321', key: 'public-fixture' } },
}));
const row = {
  user_id: userId,
  delivery_contract: 'at_most_one_attempt',
  enabled: true,
  daily_words: true,
  streak_reminder: true,
  daily_time: '08:00:00',
  streak_time: '19:00:00',
  timezone: 'America/Toronto',
  friend_requests: true,
  post_activity: false,
  comments_replies: true,
  push_friend_requests: true,
  push_post_activity: false,
  push_comments_replies: false,
};
const identity = { userId, token: 'session-fixture' };
beforeEach(() => {
  mockRpc
    .mockReset()
    .mockReturnValue({ abortSignal: () => Promise.resolve({ data: row, error: null }) });
});
it('saves existing reminders and activity categories in one authenticated atomic RPC', async () => {
  const api = notificationGateway(identity);
  const value = await api.load(new AbortController().signal);
  expect(value.postActivity).toBe(false);
  expect(value.pushFriendRequests).toBe(true);
  await api.save(value, new AbortController().signal);
  expect(mockRpc).toHaveBeenLastCalledWith('save_notification_preferences_v2', {
    notifications_enabled: true,
    daily_enabled: true,
    streak_enabled: true,
    daily_at: '08:00',
    streak_at: '19:00',
    friends: true,
    activity: false,
    comments: true,
    push_friends: true,
    push_activity: false,
    push_comments: false,
  });
});
it('fails closed on missing category values or another account response', async () => {
  for (const data of [
    { ...row, push_comments_replies: undefined },
    { ...row, user_id: 'other' },
  ]) {
    mockRpc.mockReturnValueOnce({ abortSignal: () => Promise.resolve({ data, error: null }) });
    await expect(
      notificationGateway(identity).load(new AbortController().signal),
    ).rejects.toThrow();
  }
});
it('uses capability-aware registration for live sessions and anonymous revocation', async () => {
  const installation = { id: userId, secret: 'b'.repeat(64), revision: 3 };
  const signal = new AbortController().signal;
  await syncInstallation(installation, identity, 'ExpoPushToken[local_fixture]', 'ios', signal);
  expect(mockRpc).toHaveBeenLastCalledWith('sync_push_installation_v2', {
    installation_id: userId,
    installation_secret: installation.secret,
    installation_revision: 3,
    push_token: 'ExpoPushToken[local_fixture]',
    device_platform: 'ios',
  });
  await syncInstallation({ ...installation, revision: 4 }, null, null, 'ios', signal);
  expect(mockRpc).toHaveBeenLastCalledWith(
    'sync_push_installation_v2',
    expect.objectContaining({
      push_token: undefined,
      device_platform: undefined,
      installation_revision: 4,
    }),
  );
});
it('never registers after cancellation', async () => {
  const controller = new AbortController();
  controller.abort();
  await syncInstallation(
    { id: userId, secret: 'b'.repeat(64), revision: 1 },
    identity,
    'ExpoPushToken[local_fixture]',
    'ios',
    controller.signal,
  );
  expect(mockRpc).not.toHaveBeenCalled();
});
