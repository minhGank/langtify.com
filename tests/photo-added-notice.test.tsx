import type * as ReactTypes from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { AppState, Animated } from 'react-native';
import { PhotoAddedNotice } from '@/features/progress/photo-added-notice';
import { postAcknowledgement } from '@/features/discover/owned-post-access';
import { clearServerData } from '@/lib/server-cache';
const mockReceipt = jest.fn();
jest.mock('@/services/progress', () => ({ receiptGateway: () => mockReceipt }));
jest.mock('@/hooks/use-reduced-motion', () => ({ useReducedMotion: () => true }));
jest.mock('expo-router', () => ({
  router: { replace: jest.fn() },
  useFocusEffect: (callback: () => (() => void) | undefined) => {
    const React = jest.requireActual<typeof ReactTypes>('react');
    React.useEffect(callback, [callback]);
  },
}));
const identity = { userId: 'owner', token: 'token' };
beforeEach(() => {
  jest.clearAllMocks();
  AppState.currentState = 'active';
  mockReceipt.mockResolvedValue({ wordXp: 10, challengeBonusXp: 10, milestoneXp: 0 });
});
it('shows one short server-backed acknowledgement with Reduce Motion, then removes it and never replays on revisit', async () => {
  postAcknowledgement(identity, 'photo').set(performance.now() + 10000);
  const animation = jest.spyOn(Animated, 'timing');
  const view = await render(<PhotoAddedNotice {...identity} submissionId="photo" />);
  expect(await screen.findByText('Photo added')).toBeVisible();
  expect(animation).not.toHaveBeenCalled();
  await view.unmount();
  await render(<PhotoAddedNotice {...identity} submissionId="photo" />);
  expect(screen.queryByText(/Photo added/)).toBeNull();
  expect(mockReceipt).not.toHaveBeenCalled();
  animation.mockRestore();
});
it('clears acknowledgement after account switching without fetching XP', async () => {
  postAcknowledgement(identity, 'photo').set(performance.now() + 10000);
  const view = await render(<PhotoAddedNotice {...identity} submissionId="photo" />);
  expect(screen.getByText('Photo added')).toBeVisible();
  await view.rerender(<PhotoAddedNotice userId="other" token="other" submissionId="photo" />);
  expect(screen.queryByText(/Photo added/)).toBeNull();
  expect(mockReceipt).not.toHaveBeenCalled();
});
it('does not replay an expired or background acknowledgement', async () => {
  postAcknowledgement(identity, 'photo').set(performance.now() - 1);
  const view = await render(<PhotoAddedNotice {...identity} submissionId="photo" />);
  expect(mockReceipt).not.toHaveBeenCalled();
  await view.unmount();
  postAcknowledgement(identity, 'photo').set(performance.now() + 10000);
  AppState.currentState = 'background';
  await render(<PhotoAddedNotice {...identity} submissionId="photo" />);
  expect(screen.queryByText(/Photo added/)).toBeNull();
  expect(mockReceipt).not.toHaveBeenCalled();
});
it('clears visible feedback when session caches retire', async () => {
  postAcknowledgement(identity, 'photo').set(performance.now() + 10000);
  await render(<PhotoAddedNotice {...identity} submissionId="photo" />);
  await screen.findByText('Photo added');
  await act(() => clearServerData());
  expect(screen.queryByText(/Photo added/)).toBeNull();
});
it('removes the acknowledgement after four seconds without waiting for XP', async () => {
  jest.useFakeTimers();
  try {
    mockReceipt.mockImplementationOnce(() => new Promise(() => {}));
    postAcknowledgement(identity, 'photo').set(performance.now() + 10000);
    await render(<PhotoAddedNotice {...identity} submissionId="photo" />);
    expect(screen.getByText('Photo added')).toBeVisible();
    await act(async () => jest.advanceTimersByTime(4000));
    expect(screen.queryByText(/Photo added/)).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});
