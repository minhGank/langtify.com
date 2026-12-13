import { palette } from '@/lib/theme';
import { Animated, AppState, Dimensions, View } from 'react-native';
import type * as ReactTypes from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ProgressPanel } from '@/features/progress/progress-panel';
import { SubmissionXpFeedback } from '@/features/progress/submission-xp-feedback';
import { parseProgress, progressGateway, receiptGateway } from '@/services/progress';
import { invalidateServerData } from '@/lib/server-cache';

const mockRpc = jest.fn();
jest.mock('@/hooks/use-reduced-motion', () => ({ useReducedMotion: () => false }));
jest.mock('@/lib/supabase', () => ({ requireSupabase: () => ({ rpc: mockRpc }) }));
jest.mock('expo-router/react-navigation', () => ({
  useFocusEffect: jest.requireMock('expo-router').useFocusEffect,
}));
jest.mock('expo-router', () => ({
  useFocusEffect: (callback: () => () => void) => {
    const React = jest.requireActual<typeof ReactTypes>('react');
    React.useEffect(callback, [callback]);
  },
}));
const payload = {
  user_id: 'owner',
  challenge_id: 'challenge',
  completed_words: 3,
  active_days: 18,
  day_streak: 7,
  words_practiced: 35,
  total_xp: 620,
  level: 7,
  next_level_xp: 700,
  xp_into_level: 80,
  xp_for_next_level: 160,
  current_streak: 7,
  longest_streak: 18,
  total_words_completed: 40,
  total_challenges_completed: 10,
};
const header = jest.fn();
beforeEach(() => {
  jest.clearAllMocks();
  Object.defineProperty(AppState, 'currentState', {
    configurable: true,
    writable: true,
    value: 'active',
  });
  mockRpc.mockReturnValue({ setHeader: header });
  header.mockResolvedValue({ data: payload, error: null });
});
it('rejects obsolete foreground callbacks after a token change and defers background startup', async () => {
  AppState.currentState = 'background';
  const listeners = jest.mocked(AppState.addEventListener);
  const { rerender } = await render(<ProgressPanel detailed userId="owner" accessToken="old" />);
  const obsolete = listeners.mock.calls.at(-1)?.[1];
  await act(async () => {});
  expect(mockRpc).not.toHaveBeenCalled();
  AppState.currentState = 'active';
  await rerender(<ProgressPanel detailed userId="owner" accessToken="new" />);
  await screen.findByLabelText('Active days: 18');
  const calls = mockRpc.mock.calls.length;
  await act(async () => obsolete?.('active'));
  expect(mockRpc).toHaveBeenCalledTimes(calls);
  expect(header).toHaveBeenLastCalledWith('Authorization', 'Bearer new');
});
it('renders daily completion alongside learning journey without XP rewards', async () => {
  await render(<ProgressPanel userId="owner" accessToken="token" challengeId="challenge" />);
  expect(await screen.findByText('3 / 3 completed')).toBeVisible();
  expect(screen.getByText('Daily challenge complete')).toBeVisible();
  expect(screen.queryByText(/XP/)).toBeNull();
  expect(screen.getByText('Daily challenge complete')).toHaveStyle({
    color: palette.light.success,
  });
  expect(screen.queryByText(/XP|Level/)).toBeNull();
  expect(screen.getByLabelText('Active days: 18')).toBeVisible();
  expect(screen.getByLabelText('Day streak: 7')).toBeVisible();
  expect(mockRpc).toHaveBeenCalledWith('get_my_progress', { challenge_id: 'challenge' });
  expect(header).toHaveBeenCalledWith('Authorization', 'Bearer token');
});
it('renders the three lifetime metrics with accessible labels and no XP or level indicators', async () => {
  await render(<ProgressPanel detailed userId="owner" accessToken="token" />);
  expect(await screen.findByText('Your learning journey')).toBeVisible();
  expect(screen.getByText('Keep showing up.')).toBeVisible();
  expect(screen.getByLabelText('Active days: 18')).toBeVisible();
  expect(screen.getByLabelText('Day streak: 7')).toBeVisible();
  expect(screen.getByLabelText('Words practiced: 35')).toBeVisible();
  expect(screen.queryByText(/XP|Level/)).toBeNull();
});
it('does not manufacture zero metrics when the server fails and supports retry', async () => {
  header.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
  await render(<ProgressPanel detailed userId="owner" accessToken="token" />);
  expect(await screen.findByText('We couldn’t load your progress. Try again.')).toBeVisible();
  expect(screen.queryByLabelText('Active days: 0')).toBeNull();
  await fireEvent.press(screen.getByText('Try again'));
  expect(await screen.findByLabelText('Active days: 18')).toBeVisible();
});
it('drops a late previous-account response after switching accounts', async () => {
  let finish: (value: { data: typeof payload; error: null }) => void = () => {};
  header.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const { rerender } = await render(
    <View>
      <ProgressPanel detailed key="owner" userId="owner" accessToken="old" />
    </View>,
  );
  await waitFor(() => expect(header).toHaveBeenCalledWith('Authorization', 'Bearer old'));
  header.mockResolvedValue({
    data: {
      ...payload,
      user_id: 'other',
      active_days: 0,
      day_streak: 0,
      words_practiced: 0,
      total_xp: 0,
      level: 1,
      xp_into_level: 0,
      xp_for_next_level: 40,
      next_level_xp: 40,
    },
    error: null,
  });
  await rerender(
    <View>
      <ProgressPanel detailed key="other" userId="other" accessToken="new" />
    </View>,
  );
  expect(await screen.findByLabelText('Active days: 0')).toBeVisible();
  await act(async () => finish({ data: payload, error: null }));
  expect(screen.queryByLabelText('Active days: 18')).toBeNull();
});
it('ignores an obsolete token response', async () => {
  let finish: (value: { data: typeof payload; error: null }) => void = () => {};
  header.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const { rerender } = await render(<ProgressPanel detailed userId="owner" accessToken="old" />);
  await waitFor(() => expect(header).toHaveBeenCalledWith('Authorization', 'Bearer old'));
  header.mockResolvedValue({
    data: {
      ...payload,
      active_days: 19,
      total_xp: 700,
      level: 8,
      xp_into_level: 0,
      xp_for_next_level: 180,
      next_level_xp: 880,
    },
    error: null,
  });
  await rerender(<ProgressPanel detailed userId="owner" accessToken="new" />);
  await screen.findByLabelText('Active days: 19');
  await act(async () => finish({ data: payload, error: null }));
  expect(screen.queryByLabelText('Active days: 18')).toBeNull();
});
it('shows a server receipt including word, full challenge and milestone feedback', async () => {
  header.mockResolvedValue({
    data: {
      user_id: 'owner',
      submission_id: 'photo',
      word_xp: 10,
      challenge_bonus_xp: 10,
      milestone_xp: 25,
    },
    error: null,
  });
  await render(<SubmissionXpFeedback userId="owner" accessToken="token" submissionId="photo" />);
  expect(await screen.findByText('+10 XP · word completed')).toBeVisible();
  expect(screen.getByText('+10 XP · full challenge bonus')).toBeVisible();
  expect(screen.getByText('+25 XP · streak milestone')).toBeVisible();
});

it.each([
  [0, 0, null],
  [10, 0, 'Daily challenge complete'],
  [10, 25, 'Streak milestone reached'],
] as const)(
  'distinguishes confirmed bonus %i and milestone %i feedback without replaying a stored receipt',
  async (challengeBonus, milestone, heading) => {
    const spring = jest.spyOn(Animated, 'spring');
    const timing = jest.spyOn(Animated, 'timing');
    try {
      header.mockResolvedValue({
        data: {
          user_id: 'owner',
          submission_id: 'photo',
          word_xp: 10,
          challenge_bonus_xp: challengeBonus,
          milestone_xp: milestone,
        },
        error: null,
      });
      await render(
        <SubmissionXpFeedback userId="owner" accessToken="token" submissionId="photo" />,
      );
      await screen.findByText('+10 XP · word completed');
      if (heading) expect(screen.getByText(heading)).toBeVisible();
      expect(spring).not.toHaveBeenCalled();
      expect(timing).not.toHaveBeenCalled();
    } finally {
      spring.mockRestore();
      timing.mockRestore();
    }
  },
);

it('plays one fresh full-challenge receipt transition and never replays it after XP reconciliation', async () => {
  const spring = jest.spyOn(Animated, 'spring');
  const receipt = {
    user_id: 'owner',
    submission_id: 'photo',
    word_xp: 10,
    challenge_bonus_xp: 10,
    milestone_xp: 0,
  };
  try {
    header.mockResolvedValue({ data: receipt, error: null });
    await render(
      <SubmissionXpFeedback userId="owner" accessToken="token" submissionId="photo" celebrate />,
    );
    await screen.findByText('Daily challenge complete');
    expect(spring).toHaveBeenCalledTimes(1);
    header.mockResolvedValue({
      data: { ...receipt, word_xp: 0, challenge_bonus_xp: 0 },
      error: null,
    });
    await act(() => invalidateServerData(['progress']));
    await waitFor(() => expect(screen.queryByText('Daily challenge complete')).toBeNull());
    header.mockResolvedValue({ data: receipt, error: null });
    await act(() => invalidateServerData(['progress']));
    expect(await screen.findByText('Daily challenge complete')).toBeVisible();
    expect(spring).toHaveBeenCalledTimes(1);
  } finally {
    spring.mockRestore();
  }
});

it('shows only the server historical +10 XP receipt without daily or streak completion wording', async () => {
  header.mockResolvedValue({
    data: {
      user_id: 'owner',
      submission_id: 'photo',
      word_xp: 10,
      challenge_bonus_xp: 0,
      milestone_xp: 0,
    },
    error: null,
  });
  await render(
    <SubmissionXpFeedback userId="owner" accessToken="token" submissionId="photo" historical />,
  );
  expect(await screen.findByText('+10 XP')).toBeVisible();
  expect(screen.queryByText(/word completed|full challenge bonus|streak milestone/)).toBeNull();
  expect(mockRpc).toHaveBeenCalledWith('get_submission_xp', { submission_id: 'photo' });
});

it('reconciles historical feedback with authoritative reversal and restoration instead of accumulating positive awards', async () => {
  const receipt = {
    user_id: 'owner',
    submission_id: 'photo',
    word_xp: 10,
    challenge_bonus_xp: 0,
    milestone_xp: 0,
  };
  header.mockResolvedValue({ data: receipt, error: null });
  await render(
    <SubmissionXpFeedback userId="owner" accessToken="token" submissionId="photo" historical />,
  );
  await screen.findByText('+10 XP');
  header.mockResolvedValue({ data: { ...receipt, word_xp: 0 }, error: null });
  await act(() => invalidateServerData(['progress']));
  await waitFor(() => expect(screen.queryByText('+10 XP')).toBeNull());
  header.mockResolvedValue({ data: receipt, error: null });
  await act(() => invalidateServerData(['progress']));
  expect(await screen.findByText('+10 XP')).toBeVisible();
  expect(screen.queryByText('+20 XP')).toBeNull();
});
it('rejects mismatched account, challenge, malformed or unsafe numbers', () => {
  expect(() => parseProgress(payload, 'other')).toThrow();
  expect(() => parseProgress(payload, 'owner', 'other')).toThrow();
  for (const total_xp of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, '620'])
    expect(() => parseProgress({ ...payload, total_xp }, 'owner')).toThrow();
  expect(() => parseProgress({ ...payload, completed_words: 4 }, 'owner')).toThrow();
});
it('rejects a foreign photo receipt and never accepts a client XP amount', async () => {
  header.mockResolvedValue({ data: { user_id: 'owner', submission_id: 'different' }, error: null });
  await expect(
    receiptGateway({ userId: 'owner', accessToken: 'token' }, 'photo')(),
  ).rejects.toThrow('Submission changed');
  expect(mockRpc).toHaveBeenCalledWith('get_submission_xp', { submission_id: 'photo' });
  header.mockResolvedValue({ data: payload, error: null });
  await progressGateway({ userId: 'owner', accessToken: 'token' })();
  expect(mockRpc).toHaveBeenLastCalledWith('get_my_progress', { challenge_id: undefined });
});

it('ignores background responses and re-reads authoritative metrics on foreground resume', async () => {
  const listeners = jest.mocked(AppState.addEventListener);
  let finish: (value: { data: typeof payload; error: null }) => void = () => {};
  header.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const app = await render(<ProgressPanel detailed userId="owner" accessToken="token" />);
  await waitFor(() => expect(header).toHaveBeenCalledWith('Authorization', 'Bearer token'));
  const change = listeners.mock.calls.find(([event]) => event === 'change')?.[1];
  expect(change).toBeDefined();
  await act(() => change?.('background'));
  await act(async () => finish({ data: payload, error: null }));
  expect(screen.queryByLabelText('Active days: 18')).toBeNull();
  header.mockResolvedValue({
    data: {
      ...payload,
      active_days: 19,
      total_xp: 700,
      level: 8,
      xp_into_level: 0,
      xp_for_next_level: 180,
      next_level_xp: 880,
    },
    error: null,
  });
  await act(async () => change?.('active'));
  expect(await screen.findByLabelText('Active days: 19')).toBeVisible();
  await app.unmount();
});
it('a late expired-token failure cannot clear newer same-account progress', async () => {
  let fail: (cause: Error) => void = () => {};
  header.mockReturnValueOnce(
    new Promise((_resolve, reject) => {
      fail = reject;
    }),
  );
  const { rerender } = await render(
    <ProgressPanel detailed userId="owner" accessToken="expired" />,
  );
  await waitFor(() => expect(header).toHaveBeenCalledWith('Authorization', 'Bearer expired'));
  await rerender(<ProgressPanel detailed userId="owner" accessToken="renewed" />);
  expect(await screen.findByLabelText('Active days: 18')).toBeVisible();
  await act(async () => fail(new Error('session expired')));
  expect(screen.getByLabelText('Active days: 18')).toBeVisible();
  expect(screen.queryByText('We couldn’t load your progress. Try again.')).toBeNull();
});
it('drops old-account photo XP feedback after switching to another account', async () => {
  const oldReceipt = {
    user_id: 'owner',
    submission_id: 'old-photo',
    word_xp: 10,
    challenge_bonus_xp: 10,
    milestone_xp: 25,
  };
  let finish: (value: { data: typeof oldReceipt; error: null }) => void = () => {};
  header.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const { rerender } = await render(
    <View>
      <SubmissionXpFeedback key="owner" userId="owner" accessToken="old" submissionId="old-photo" />
    </View>,
  );
  await waitFor(() => expect(header).toHaveBeenCalledWith('Authorization', 'Bearer old'));
  header.mockResolvedValue({
    data: {
      ...oldReceipt,
      user_id: 'other',
      submission_id: 'new-photo',
      word_xp: 0,
      challenge_bonus_xp: 0,
      milestone_xp: 0,
    },
    error: null,
  });
  await act(
    async () =>
      await rerender(
        <View>
          <SubmissionXpFeedback
            key="other"
            userId="other"
            accessToken="new"
            submissionId="new-photo"
          />
        </View>,
      ),
  );
  await act(async () => finish({ data: oldReceipt, error: null }));
  expect(screen.queryByText('+10 XP · word completed')).toBeNull();
  expect(screen.queryByText('+25 XP · streak milestone')).toBeNull();
  expect(header).toHaveBeenLastCalledWith('Authorization', 'Bearer new');
});

it.each([
  [0, 1, 0, 40],
  [40, 2, 0, 60],
  [120, 3, 20, 80],
  [620, 7, 80, 160],
  [1080, 10, 0, 220],
])('preserves parsing of legacy %i XP without displaying it', async (total, level, into, span) => {
  header.mockResolvedValue({
    data: {
      ...payload,
      total_xp: total,
      level,
      next_level_xp: total - into + span,
      xp_into_level: into,
      xp_for_next_level: span,
    },
    error: null,
  });
  await render(<ProgressPanel detailed userId="owner" accessToken="token" />);
  await screen.findByLabelText('Active days: 18');
  expect(screen.queryByText(/XP|Level/)).toBeNull();
});
it('never animates a passive formula refresh, reversal or later progression read', async () => {
  const spring = jest.spyOn(Animated, 'spring');
  const timing = jest.spyOn(Animated, 'timing');
  try {
    header.mockResolvedValue({
      data: { ...payload, active_days: 17, day_streak: 6 },
      error: null,
    });
    await render(<ProgressPanel detailed userId="owner" accessToken="token" />);
    await screen.findByLabelText('Active days: 17');
    header.mockResolvedValue({ data: payload, error: null });
    await act(() => invalidateServerData(['progress']));
    await screen.findByLabelText('Active days: 18');
    header.mockResolvedValue({
      data: {
        ...payload,
        active_days: 0,
        day_streak: 0,
        words_practiced: 0,
        total_xp: 0,
        level: 1,
        xp_into_level: 0,
        xp_for_next_level: 40,
        next_level_xp: 40,
      },
      error: null,
    });
    await act(() => invalidateServerData(['progress']));
    await screen.findByLabelText('Active days: 0');
    expect(spring).not.toHaveBeenCalled();
    expect(timing).not.toHaveBeenCalled();
  } finally {
    spring.mockRestore();
    timing.mockRestore();
  }
});
it('rejects Level 0, contradictory thresholds and unsafe progress without rounding', () => {
  for (const patch of [
    { level: 0 },
    { next_level_xp: 699 },
    { xp_into_level: 621, xp_for_next_level: 700 },
    { next_level_xp: Number.MAX_SAFE_INTEGER + 1 },
    { level: Number.MAX_SAFE_INTEGER + 1 },
  ])
    expect(() => parseProgress({ ...payload, ...patch }, 'owner')).toThrow();
  expect(
    parseProgress(
      {
        ...payload,
        total_xp: 8999999999999980,
        level: 29999999,
        next_level_xp: 9000000299999980,
        xp_into_level: 300000000,
        xp_for_next_level: 600000000,
      },
      'owner',
    ).level,
  ).toBe(29999999);
});

it.each([
  { active_days: -1 },
  { active_days: 1.5 },
  { active_days: Number.MAX_SAFE_INTEGER + 1 },
  { day_streak: 19 },
  { words_practiced: -1 },
  { active_days: null },
])('rejects invalid learning journey metrics %j', (patch) => {
  expect(() => parseProgress({ ...payload, ...patch }, 'owner')).toThrow();
});
it('rejects an old backend response instead of fabricating zero lifetime progress', () => {
  const { active_days, day_streak, words_practiced, ...oldPayload } = payload;
  expect([active_days, day_streak, words_practiced]).toEqual([18, 7, 35]);
  expect(() => parseProgress(oldPayload, 'owner')).toThrow();
});

it.each([
  [390, 1, 'row'],
  [320, 1, 'column'],
  [390, 1.8, 'column'],
] as const)(
  'keeps all metrics readable at width %i and text scale %s',
  async (width, fontScale, direction) => {
    const dimensions = jest
      .spyOn(Dimensions, 'get')
      .mockReturnValue({ width, height: 844, scale: 3, fontScale });
    try {
      await render(<ProgressPanel detailed userId="owner" accessToken="token" />);
      const card = await screen.findByLabelText('Active days: 18');
      expect(card.parent).toHaveStyle({ flexDirection: direction });
      expect(screen.getByLabelText('Day streak: 7')).toBeVisible();
      expect(screen.getByLabelText('Words practiced: 35')).toBeVisible();
    } finally {
      dimensions.mockRestore();
    }
  },
);
