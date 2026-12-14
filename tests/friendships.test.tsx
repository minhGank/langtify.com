import type * as ReactTypes from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { FriendControls } from '@/features/social/friend-controls';
import { parseFriendship } from '@/services/friendships';
import { makeSession } from './fixtures';
const mockApi = { load: jest.fn(), send: jest.fn(), respond: jest.fn() };
jest.mock('@/services/friendships', () => ({
  ...jest.requireActual('@/services/friendships'),
  friendshipGateway: () => mockApi,
}));
jest.mock('expo-router', () => ({
  useFocusEffect: (callback: () => () => void) => {
    const React = jest.requireActual<typeof ReactTypes>('react');
    React.useEffect(callback, [callback]);
  },
}));
const session = makeSession();
const identity = { userId: session.user.id, token: session.access_token };
const profileId = 'a0000000-0000-4000-8000-000000000001';
beforeEach(() => {
  jest.clearAllMocks();
  Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' });
  mockApi.load.mockReset().mockResolvedValue({ state: 'none', requestId: null });
  mockApi.send.mockReset().mockResolvedValue({ state: 'outgoing', requestId: profileId });
  mockApi.respond.mockReset().mockResolvedValue(undefined);
});
it('validates relationship state and source IDs', () => {
  expect(parseFriendship({ state: 'incoming', request_id: profileId })).toEqual({
    state: 'incoming',
    requestId: profileId,
  });
  expect(() => parseFriendship({ state: 'accepted', request_id: null })).toThrow();
  expect(() => parseFriendship({ state: 'none', request_id: profileId })).toThrow();
  expect(() => parseFriendship({ state: 'following', request_id: profileId })).toThrow();
});
it('preserves request identity across uncertain sends and explicit reload', async () => {
  mockApi.send.mockRejectedValueOnce(new Error('lost response'));
  await render(<FriendControls identity={identity} profileId={profileId} />);
  await fireEvent.press(await screen.findByText('Add friend'));
  await fireEvent.press(await screen.findByText('Reload friendship'));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add friend' })).toBeEnabled());
  await fireEvent.press(screen.getByText('Add friend'));
  await screen.findByText('Friend request sent');
  expect(mockApi.send.mock.calls[0][1]).toBe(mockApi.send.mock.calls[1][1]);
});
it('requires explicit recipient acceptance and reconciles authoritative friendship state', async () => {
  mockApi.load
    .mockResolvedValueOnce({ state: 'incoming', requestId: profileId })
    .mockResolvedValue({ state: 'accepted', requestId: profileId });
  await render(<FriendControls identity={identity} profileId={profileId} />);
  expect(mockApi.respond).not.toHaveBeenCalled();
  await fireEvent.press(await screen.findByText('Accept friend request'));
  await screen.findByText('Friends');
  expect(mockApi.respond).toHaveBeenCalledWith(profileId, 'accept', expect.any(AbortSignal));
});
it('aborts an old account lookup and ignores its late result', async () => {
  let finish = (_value: unknown) => {};
  mockApi.load.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const view = await render(<FriendControls identity={identity} profileId={profileId} />);
  await waitFor(() => expect(mockApi.load).toHaveBeenCalled());
  const signal: AbortSignal = mockApi.load.mock.calls[0][1];
  await view.unmount();
  await act(async () => finish({ state: 'accepted', requestId: profileId }));
  expect(signal.aborted).toBe(true);
});
