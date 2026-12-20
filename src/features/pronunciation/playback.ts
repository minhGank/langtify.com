import type { SpeechOptions, Voice } from 'expo-speech';

export type PronunciationRate = 1 | 0.75;
export type PlaybackState = {
  owner: symbol | null;
  phase: 'idle' | 'loading' | 'speaking' | 'error';
  message?: string;
};
type Engine = {
  stop: () => Promise<void>;
  speak: (text: string, options: SpeechOptions) => void;
  getAvailableVoicesAsync: () => Promise<Voice[]>;
};
export function pronunciationLocale(code: string | null): string | null {
  if (!code || !/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(code)) return null;
  const normalized = code.toLowerCase();
  return normalized === 'en' ? 'en-CA' : normalized === 'fr' ? 'fr-FR' : code;
}
export function selectVoice(voices: Voice[], locale: string): Voice | undefined {
  const tag = locale.toLowerCase();
  const language = tag.split('-')[0];
  const score = (voice: Voice) =>
    (voice.language.replaceAll('_', '-').toLowerCase() === tag ? 4 : 0) +
    (voice.quality === 'Enhanced' ? 1 : 0);
  return voices
    .filter(
      (voice) => voice.identifier && voice.language.toLowerCase().split(/[-_]/)[0] === language,
    )
    .sort((a, b) => score(b) - score(a) || a.identifier.localeCompare(b.identifier))[0];
}
function bounded<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    let done = false;
    const settle = (complete: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      complete();
    };
    const abort = () => settle(() => reject(new Error('Pronunciation cancelled.')));
    const timer = setTimeout(abort, 8000);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    work.then(
      (value) => settle(() => resolve(value)),
      (error: unknown) => settle(() => reject(error)),
    );
  });
}

// One shared speaker across screens. Only the newest user intent may speak or
// update feedback; cancellation never queues older words behind newer ones.
export function createPronunciationPlayback(engine: Engine) {
  let state: PlaybackState = { owner: null, phase: 'idle' };
  const listeners = new Set<() => void>();
  let revision = 0;
  let active: AbortController | null = null;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let stopping: Promise<void> | null = null;
  const publish = (next: PlaybackState) => {
    state = next;
    listeners.forEach((fn) => fn());
  };
  const stopEngine = () => {
    if (!stopping) {
      const pending = Promise.resolve().then(() => engine.stop());
      stopping = pending;
      void pending.then(
        () => {
          if (stopping === pending) stopping = null;
        },
        () => {
          if (stopping === pending) stopping = null;
        },
      );
    }
    return stopping;
  };
  const cancel = () => {
    ++revision;
    active?.abort();
    active = null;
    clearTimeout(watchdog);
  };
  const stop = (owner: symbol) => {
    if (state.owner !== owner) return;
    cancel();
    const version = revision;
    publish({ owner: null, phase: 'idle' });
    void stopEngine().catch(() => {
      if (version === revision)
        publish({ owner, phase: 'error', message: 'Couldn’t stop pronunciation. Try again.' });
    });
  };
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => state,
    stop,
    async play(
      owner: symbol,
      text: string,
      rate: PronunciationRate,
      resolveLanguage: (signal: AbortSignal) => Promise<string | null>,
    ) {
      cancel();
      const version = revision,
        controller = new AbortController();
      active = controller;
      const current = () => revision === version && !controller.signal.aborted;
      const finish = (message?: string) => {
        if (!current()) return;
        clearTimeout(watchdog);
        controller.abort();
        if (active === controller) active = null;
        publish(message ? { owner, phase: 'error', message } : { owner: null, phase: 'idle' });
      };
      publish({ owner, phase: 'loading' });
      try {
        await bounded(stopEngine(), controller.signal);
        if (!current()) return;
        if (!text.trim() || text.length > 500 || (rate !== 1 && rate !== 0.75))
          throw new Error('Invalid pronunciation.');
        const locale = pronunciationLocale(
          await bounded(resolveLanguage(controller.signal), controller.signal),
        );
        if (!current()) return;
        if (!locale) {
          finish('Pronunciation language is unavailable for this word.');
          return;
        }
        const voices = await bounded(engine.getAvailableVoicesAsync(), controller.signal);
        if (!current()) return;
        const voice = selectVoice(voices, locale);
        if (!voice) {
          finish(
            'No voice is available for this language. Add a voice in your device’s speech settings and try again.',
          );
          return;
        }
        watchdog = setTimeout(() => {
          finish('Pronunciation timed out. Try again.');
          controller.abort();
          void stopEngine().catch(() => {});
        }, 45000);
        engine.speak(text, {
          language: voice.language.replaceAll('_', '-'),
          voice: voice.identifier,
          rate,
          onStart: () => {
            if (current()) publish({ owner, phase: 'speaking' });
          },
          onDone: () => finish(),
          onStopped: () => finish(),
          onError: () => finish('Couldn’t play pronunciation. Try again.'),
        });
      } catch {
        finish('Couldn’t play pronunciation. Check your device’s speech settings and try again.');
      }
    },
  };
}
