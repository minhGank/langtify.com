import type { SpeechOptions, Voice } from 'expo-speech';
import { VoiceQuality } from 'expo-speech';
import {
  createPronunciationPlayback,
  pronunciationLocale,
  selectVoice,
} from '@/features/pronunciation/playback';

const voice = (language: string, identifier = language, quality = VoiceQuality.Default): Voice => ({
  language,
  identifier,
  name: identifier,
  quality,
});
const voices = [voice('en-US'), voice('en-CA'), voice('fr-CA'), voice('fr-FR')];
function setup() {
  const engine = {
    stop: jest.fn(async () => {}),
    speak: jest.fn((_text: string, _options: SpeechOptions) => {}),
    getAvailableVoicesAsync: jest.fn(async () => voices),
  };
  return { engine, player: createPronunciationPlayback(engine), owner: Symbol('word') };
}
const flush = async () => {
  for (let n = 0; n < 12; n++) await Promise.resolve();
};
beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

it('uses catalog conventions and never guesses from the device language', () => {
  expect(pronunciationLocale('en')).toBe('en-CA');
  expect(pronunciationLocale('FR')).toBe('fr-FR');
  expect(pronunciationLocale('fr-CA')).toBe('fr-CA');
  expect(pronunciationLocale(null)).toBeNull();
  expect(pronunciationLocale('French')).toBeNull();
  expect(selectVoice(voices, 'en-CA')?.identifier).toBe('en-CA');
  expect(selectVoice(voices, 'fr-FR')?.identifier).toBe('fr-FR');
  expect(selectVoice([voice('en-GB'), voice('fr-CA')], 'fr-FR')?.language).toBe('fr-CA');
  expect(selectVoice(voices, 'ja-JP')).toBeUndefined();
});
it('prefers exact region before voice quality and enhanced quality within a region', () => {
  const list = [
    voice('fr-CA', 'canadian', VoiceQuality.Enhanced),
    voice('fr_FR', 'standard'),
    voice('fr-FR', 'enhanced', VoiceQuality.Enhanced),
  ];
  expect(selectVoice(list, 'fr-FR')?.identifier).toBe('enhanced');
  expect(selectVoice(list.slice(0, 2), 'fr-FR')?.identifier).toBe('standard');
});
it.each([1, 0.75] as const)(
  'speaks unchanged text at rate %s and exposes lifecycle feedback',
  async (rate) => {
    const { player, engine, owner } = setup();
    await player.play(owner, 'la fenêtre', rate, async () => 'fr');
    expect(engine.stop).toHaveBeenCalledTimes(1);
    expect(engine.speak).toHaveBeenCalledWith(
      'la fenêtre',
      expect.objectContaining({ rate, voice: 'fr-FR', language: 'fr-FR' }),
    );
    expect(player.getSnapshot().phase).toBe('loading');
    engine.speak.mock.calls[0][1].onStart?.();
    expect(player.getSnapshot().phase).toBe('speaking');
    engine.speak.mock.calls[0][1].onDone?.();
    expect(player.getSnapshot().phase).toBe('idle');
  },
);
it('replaces old speech and ignores late callbacks from the old word', async () => {
  const { player, engine, owner } = setup();
  await player.play(owner, 'window', 1, async () => 'en');
  const old = engine.speak.mock.calls[0][1];
  const second = Symbol('other');
  await player.play(second, 'fenêtre', 0.75, async () => 'fr');
  expect(engine.stop).toHaveBeenCalledTimes(2);
  old.onStart?.();
  old.onDone?.();
  old.onError?.(new Error('private engine error'));
  expect(player.getSnapshot()).toMatchObject({ owner: second, phase: 'loading' });
  player.stop(owner);
  expect(player.getSnapshot().owner).toBe(second);
});
it('rapid taps keep only the newest word, including while native stop is pending', async () => {
  const { player, engine, owner } = setup();
  let finish = () => {};
  engine.stop.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  const first = player.play(owner, 'old', 1, async () => 'en');
  await flush();
  const second = player.play(Symbol('new'), 'new', 0.75, async () => 'en');
  await flush();
  expect(engine.speak).not.toHaveBeenCalled();
  finish();
  await Promise.all([first, second]);
  expect(engine.speak).toHaveBeenCalledTimes(1);
  expect(engine.speak.mock.calls[0][0]).toBe('new');
});
it('cancels a pending historical-language lookup on blur or account change', async () => {
  const { player, engine, owner } = setup();
  let finish = (_language: string | null) => {};
  const lookup = jest.fn(
    (_signal: AbortSignal) =>
      new Promise<string | null>((resolve) => {
        finish = resolve;
      }),
  );
  const pending = player.play(owner, 'old', 1, lookup);
  await flush();
  player.stop(owner);
  finish('en');
  await pending;
  expect(lookup.mock.calls[0][0].aborted).toBe(true);
  expect(engine.speak).not.toHaveBeenCalled();
});
it('reports unavailable voices and permits a later retry after a voice is installed', async () => {
  const { player, engine, owner } = setup();
  engine.getAvailableVoicesAsync.mockResolvedValueOnce([]);
  await player.play(owner, 'bonjour', 1, async () => 'fr');
  expect(player.getSnapshot().message).toContain('No voice');
  expect(engine.speak).not.toHaveBeenCalled();
  await player.play(owner, 'bonjour', 1, async () => 'fr');
  expect(engine.speak).toHaveBeenCalledTimes(1);
});
it('never substitutes the default voice for an unknown language', async () => {
  const { player, engine, owner } = setup();
  await player.play(owner, 'word', 1, async () => null);
  expect(player.getSnapshot().message).toContain('language is unavailable');
  expect(engine.speak).not.toHaveBeenCalled();
});
it.each(['stop', 'voices', 'speak', 'callback', 'language'])(
  'handles %s errors without raw provider details',
  async (stage) => {
    const { player, engine, owner } = setup();
    const error = new Error('private engine details');
    if (stage === 'stop') engine.stop.mockRejectedValueOnce(error);
    if (stage === 'voices') engine.getAvailableVoicesAsync.mockRejectedValueOnce(error);
    if (stage === 'speak')
      engine.speak.mockImplementationOnce(() => {
        throw error;
      });
    await player.play(owner, 'word', 1, async () => {
      if (stage === 'language') throw error;
      return 'en';
    });
    if (stage === 'callback') engine.speak.mock.calls[0][1].onError?.(error);
    expect(player.getSnapshot()).toMatchObject({ phase: 'error' });
    expect(player.getSnapshot().message).not.toContain('private');
    if (stage === 'stop') expect(engine.speak).not.toHaveBeenCalled();
  },
);
it('bounds stalled voice discovery and stops playback when completion callbacks are lost', async () => {
  const { player, engine, owner } = setup();
  engine.getAvailableVoicesAsync.mockReturnValueOnce(new Promise(() => {}));
  const work = player.play(owner, 'window', 1, async () => 'en');
  await flush();
  await jest.advanceTimersByTimeAsync(8000);
  await work;
  expect(player.getSnapshot().phase).toBe('error');
  await player.play(owner, 'window', 1, async () => 'en');
  await jest.advanceTimersByTimeAsync(45000);
  expect(player.getSnapshot().message).toContain('timed out');
  expect(engine.stop).toHaveBeenCalledTimes(3);
});
