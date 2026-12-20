import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, Pressable, StyleSheet, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import * as Speech from 'expo-speech';
import { AppText } from '@/components/ui/app-text';
import { IconButton } from '@/components/ui/icon-button';
import { useAppTheme } from '@/hooks/use-app-theme';
import { createPronunciationPlayback, type PronunciationRate } from './playback';

const playback = createPronunciationPlayback(Speech);
export function PronunciationButton({
  word,
  resolveLanguage,
}: {
  word: string;
  resolveLanguage: (signal: AbortSignal) => Promise<string | null>;
}) {
  const { colors } = useAppTheme();
  const request = useMemo(
    () => ({ owner: Symbol('pronunciation'), word, resolveLanguage }),
    [word, resolveLanguage],
  );
  const owner = request.owner;
  const [rate, setRate] = useState<PronunciationRate>(1);
  const state = useSyncExternalStore(
    playback.subscribe,
    playback.getSnapshot,
    playback.getSnapshot,
  );
  const own = state.owner === owner;
  const playing = own && (state.phase === 'loading' || state.phase === 'speaking');
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      return () => {
        focused.current = false;
        playback.stop(owner);
      };
    }, [owner]),
  );
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next !== 'active') playback.stop(owner);
    });
    return () => subscription.remove();
  }, [owner]);
  return (
    <View style={styles.container}>
      <View style={styles.controls}>
        <IconButton
          name={playing ? 'stop-circle-outline' : 'volume-medium-outline'}
          label={playing ? `Stop pronunciation of ${word}` : `Listen to ${word}`}
          hint={`Pronounce this word at ${rate === 1 ? 'normal' : 'slow'} speed.`}
          onPress={() => {
            if (!focused.current || AppState.currentState !== 'active') return;
            if (playing) playback.stop(owner);
            else void playback.play(owner, request.word, rate, request.resolveLanguage);
          }}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Pronunciation speed for ${word}`}
          accessibilityValue={{ text: rate === 1 ? 'Normal, 1 times' : 'Slow, 0.75 times' }}
          accessibilityHint={`Switch to ${rate === 1 ? 'slow' : 'normal'} speed.`}
          onPress={() => {
            playback.stop(owner);
            setRate(rate === 1 ? 0.75 : 1);
          }}
          style={({ pressed }) => [
            styles.speed,
            { backgroundColor: pressed ? colors.brandSoft : colors.surfaceMuted },
          ]}
        >
          <AppText variant="caption">{rate === 1 ? '1×' : '0.75×'}</AppText>
        </Pressable>
        {playing && (
          <AppText variant="caption" accessibilityLiveRegion="polite">
            {state.phase === 'loading' ? 'Preparing…' : 'Playing'}
          </AppText>
        )}
      </View>
      {own && state.message && (
        <AppText
          variant="caption"
          accessibilityRole="alert"
          style={{ color: colors.textSecondary }}
        >
          {state.message}
        </AppText>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  container: { gap: 4 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap' },
  speed: {
    minWidth: 48,
    minHeight: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
});
