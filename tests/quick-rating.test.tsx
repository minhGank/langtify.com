import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { QuickRating } from '@/features/ratings/quick-rating';
import { ratingOptions, type RatingSummary } from '@/features/ratings/rating';

let mockReducedMotion = true;
jest.mock('@/hooks/use-reduced-motion', () => ({ useReducedMotion: () => mockReducedMotion }));
beforeEach(() => {
  mockReducedMotion = true;
});

afterEach(async () => {
  await act(async () => {});
});

const unrated: RatingSummary = {
  canRate: true,
  viewerRating: null,
  ratingCount: 2,
  averageRating: 4,
};

it('keeps the feed compact and reveals accessible semantic choices only on demand', async () => {
  const onRate = jest.fn();
  await render(
    <QuickRating
      word="Le chien"
      summary={unrated}
      action={null}
      disabled={false}
      onRate={onRate}
    />,
  );
  await act(async () => {});
  expect(screen.getByText('4.0 / 5 · 2 ratings')).toBeVisible();
  expect(screen.queryByRole('radio')).toBeNull();
  await fireEvent.press(screen.getByLabelText('Rate photo: Le chien'));
  for (const option of ratingOptions) {
    expect(
      screen.getByRole('radio', { name: `${option.score} — ${option.label} for Le chien` }),
    ).toBeVisible();
  }
  await fireEvent.press(screen.getByRole('radio', { name: '4 — Clear match for Le chien' }));
  expect(onRate).toHaveBeenCalledTimes(1);
  expect(onRate).toHaveBeenCalledWith(4);
  expect(screen.queryByRole('radio')).toBeNull();
  // No optimistic vote or aggregate change before the server acknowledges.
  expect(screen.getByLabelText('Rate photo: Le chien')).toBeVisible();
  expect(screen.getByText('4.0 / 5 · 2 ratings')).toBeVisible();
});

it('shows the confirmed score, edits immediately and does not resend the same selection', async () => {
  const onRate = jest.fn();
  await render(
    <QuickRating
      word="Le chien"
      summary={{ ...unrated, viewerRating: 4 }}
      action={null}
      disabled={false}
      onRate={onRate}
    />,
  );
  const button = () =>
    screen.getByRole('button', { name: 'Your rating: 4 — Clear match. Edit rating for Le chien' });
  await fireEvent.press(button());
  expect(screen.getByRole('radio', { name: '4 — Clear match for Le chien' })).toBeChecked();
  await fireEvent.press(screen.getByRole('radio', { name: '4 — Clear match for Le chien' }));
  expect(onRate).not.toHaveBeenCalled();
  await fireEvent.press(button());
  await fireEvent.press(screen.getByRole('radio', { name: '5 — Perfect match for Le chien' }));
  expect(onRate).toHaveBeenCalledWith(5);
});

it('dismisses without a mutation and forbids self-rating', async () => {
  const onRate = jest.fn();
  const view = await render(
    <QuickRating
      word="Le chien"
      summary={unrated}
      action={null}
      disabled={false}
      onRate={onRate}
    />,
  );
  await fireEvent.press(screen.getByLabelText('Rate photo: Le chien'));
  await fireEvent.press(screen.getByLabelText('Close rating'));
  expect(onRate).not.toHaveBeenCalled();
  await view.rerender(
    <QuickRating
      word="Le chien"
      summary={{ ...unrated, canRate: false }}
      action={null}
      disabled={false}
      onRate={onRate}
    />,
  );
  expect(screen.getByText('Your photo')).toBeVisible();
  expect(screen.queryByRole('button')).toBeNull();
});

it('prevents duplicate pending writes and preserves the confirmed score after uncertainty', async () => {
  const onRate = jest.fn();
  const view = await render(
    <QuickRating
      word="Le chien"
      summary={{ ...unrated, viewerRating: 3 }}
      action={{ id: 'post', score: 5, status: 'saving' }}
      disabled
      onRate={onRate}
    />,
  );
  expect(screen.getByRole('button')).toBeDisabled();
  await fireEvent.press(screen.getByRole('button'));
  expect(onRate).not.toHaveBeenCalled();
  expect(screen.queryByRole('radio')).toBeNull();
  await view.rerender(
    <QuickRating
      word="Le chien"
      summary={{ ...unrated, viewerRating: 3 }}
      action={{ id: 'post', score: 5, status: 'error' }}
      disabled={false}
      onRate={onRate}
    />,
  );
  expect(
    screen.getByRole('button', {
      name: 'Your rating: 3 — Understandable. Edit rating for Le chien',
    }),
  ).toBeEnabled();
  expect(screen.getByRole('alert')).toBeVisible();
});

it.each([true, false])(
  'respects reduced motion (%s) while keeping all rating choices available',
  async (reduced) => {
    mockReducedMotion = reduced;
    const onRate = jest.fn();
    await render(
      <QuickRating
        word="Le chien"
        summary={unrated}
        action={null}
        disabled={false}
        onRate={onRate}
      />,
    );
    await fireEvent.press(screen.getByLabelText('Rate photo: Le chien'));
    expect(screen.getByTestId('rating-modal').props.animationType).toBe(reduced ? 'none' : 'fade');
    expect(screen.getAllByRole('radio')).toHaveLength(5);
    await fireEvent.press(screen.getByLabelText('Close rating'));
    expect(onRate).not.toHaveBeenCalled();
  },
);
