import { fireEvent, render, screen, act } from '@testing-library/react-native';
import { PhotoGuidance } from '@/features/challenges/photo-guidance';
const guidance = {
  locale: 'en',
  primaryIdea: 'A favourite object beside a staged smile.',
  mode: 'interpretive',
  alternativeIdea: 'Use a paper face.',
  alternativeMode: 'interpretive',
  accessibility: 'No face is required.',
  safety: 'Do not photograph strangers.',
} as const;
it.each([
  guidance,
  {
    ...guidance,
    locale: 'fr',
    primaryIdea: 'Un sourire pendant un moment agréable.',
    alternativeIdea: 'Un chien heureux de retrouver son maître.',
    accessibility: 'Un visage n’est pas nécessaire.',
    safety: 'Demandez leur accord aux personnes photographiées.',
  } as const,
])('shows only the primary and alternative ideas for $locale guidance', async (copy) => {
  await render(<PhotoGuidance guidance={copy} word="Happiness" />);
  await act(async () => {});
  const toggle = screen.getByRole('button', { name: 'Photo idea for Happiness' });
  expect(toggle.props.accessibilityState.expanded).toBe(false);
  expect(toggle.props.accessibilityHint).toBe('Show or hide photo ideas.');
  expect(screen.queryByText(copy.primaryIdea)).toBeNull();
  await fireEvent.press(toggle);
  expect(screen.getByText(copy.primaryIdea)).toBeVisible();
  expect(screen.getByText(copy.alternativeIdea)).toBeVisible();
  for (const value of ['Make it work for you', 'Keep it safe', copy.accessibility, copy.safety])
    expect(screen.queryByText(value)).toBeNull();
  expect(screen.getByText('Represent the meaning with a scene')).toBeVisible();
  await fireEvent.press(toggle);
  expect(screen.queryByText(copy.primaryIdea)).toBeNull();
  expect(screen.queryByText(copy.alternativeIdea)).toBeNull();
});
it('shows literal wording and omits an unavailable alternative', async () => {
  await render(
    <PhotoGuidance
      word="Bed"
      guidance={{ ...guidance, mode: 'literal', alternativeIdea: null, alternativeMode: null }}
    />,
  );
  await act(async () => {});
  await fireEvent.press(screen.getByRole('button', { name: 'Photo idea for Bed' }));
  expect(screen.getByText('Show it in a photo')).toBeVisible();
  expect(screen.queryByText('Another idea')).toBeNull();
});
