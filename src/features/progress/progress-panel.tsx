import { useMemo } from 'react';
import { createServerCache, serverScope } from '@/lib/server-cache';
import { ActivityIndicator, StyleSheet, View, useWindowDimensions } from 'react-native';
import { MotionView } from '@/components/ui/motion-view';
import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { useAppTheme } from '@/hooks/use-app-theme';
import { progressGateway, type Progress, type ProgressIdentity } from '@/services/progress';
import { useProgressRead } from './use-progress-read';

const cache = createServerCache<Progress>({ maxEntries: 12 });

export function useProgress({ userId, accessToken }: ProgressIdentity, challengeId?: string) {
  const load = useMemo(
    () => progressGateway({ userId, accessToken }, challengeId),
    [userId, accessToken, challengeId],
  );
  const resource = useMemo(
    () =>
      cache.entry(`${serverScope(userId, accessToken)}:progress:${challengeId ?? 'today'}`, [
        'progress',
      ]),
    [userId, accessToken, challengeId],
  );
  return useProgressRead(load, resource);
}

export function ProgressPanel({
  userId,
  accessToken,
  challengeId,
  detailed = false,
}: ProgressIdentity & { challengeId?: string; detailed?: boolean }) {
  const { data, error, refresh } = useProgress({ userId, accessToken }, challengeId);
  const { colors } = useAppTheme();
  if (!data)
    return error ? (
      <View style={styles.loading}>
        <AppText variant="caption">We couldn’t load your progress. Try again.</AppText>
        <Button label="Try again" variant="ghost" onPress={() => void refresh()} />
      </View>
    ) : (
      <ActivityIndicator accessibilityLabel="Loading progress" color={colors.brandPrimary} />
    );
  if (!detailed)
    return (
      <View style={styles.loading}>
        <ProgressDetails data={data} />
        <View
          style={[styles.daily, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <View style={styles.row}>
            <MotionView trigger={data.completedWords}>
              <AppText variant="heading">{data.completedWords} / 3 completed</AppText>
            </MotionView>
          </View>
          <View
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel="Daily challenge progress"
            accessibilityValue={{ min: 0, max: 3, now: data.completedWords }}
            style={styles.segments}
          >
            {[1, 2, 3].map((word) => (
              <View
                key={word}
                style={[
                  styles.segment,
                  { backgroundColor: data.completedWords >= word ? colors.success : colors.border },
                ]}
              />
            ))}
          </View>
          {data.completedWords === 3 && (
            <View style={styles.completion}>
              <AppText variant="label" style={{ color: colors.success }}>
                Daily challenge complete
              </AppText>
            </View>
          )}
        </View>
      </View>
    );
  return <ProgressDetails data={data} />;
}

export function ProgressDetails({ data }: { data: Progress }) {
  const { colors } = useAppTheme();
  const { width, fontScale } = useWindowDimensions();
  const stacked = width < 340 || fontScale > 1.4;
  return (
    <View style={styles.journey}>
      <View style={styles.loading}>
        <AppText variant="heading">Your learning journey</AppText>
        <AppText variant="subtitle">Keep showing up.</AppText>
      </View>
      <View style={[styles.metrics, stacked && styles.stacked]}>
        {(
          [
            ['Active days', data.activeDays],
            ['Day streak', data.dayStreak],
            ['Words practiced', data.wordsPracticed],
          ] as const
        ).map(([label, value]) => (
          <View
            key={label}
            accessible
            accessibilityLabel={`${label}: ${value}`}
            style={[styles.metric, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <AppText style={[styles.number, { color: colors.brandText }]}>{value}</AppText>
            <AppText variant="caption" style={styles.metricLabel}>
              {label}
            </AppText>
          </View>
        ))}
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  daily: { borderWidth: 1, padding: 20, borderRadius: 24, gap: 16 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    flexWrap: 'wrap',
  },
  segments: { flexDirection: 'row', gap: 6 },
  segment: { height: 6, borderRadius: 3, flex: 1 },
  completion: { gap: 4 },
  loading: { gap: 8 },
  journey: { gap: 16 },
  metrics: { flexDirection: 'row', gap: 8 },
  stacked: { flexDirection: 'column' },
  metric: {
    flex: 1,
    minWidth: 0,
    borderWidth: 1,
    borderRadius: 18,
    paddingVertical: 20,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 6,
  },
  number: {
    fontSize: 30,
    lineHeight: 38,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  metricLabel: { textAlign: 'center' },
});
