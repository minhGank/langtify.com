import { useMemo, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, Switch, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useAuth } from '@/features/auth/auth-provider';
import { useSafetyTask } from '@/features/safety/use-safety-task';
import { AppText } from '@/components/ui/app-text';
import { Screen } from '@/components/ui/screen';
import { IconButton } from '@/components/ui/icon-button';
import { Button } from '@/components/ui/button';
import { notificationGateway } from '@/services/notifications';
import { useAppTheme } from '@/hooks/use-app-theme';
import { timezoneLabel } from '@/features/onboarding/timezones';
import { validTime, type NotificationIdentity, type NotificationPreferences } from './model';
import { useNotifications } from './notification-provider';
import { NotificationTimeField } from './notification-time-field';

export function NotificationSettingsScreen() {
  const { status, session } = useAuth();
  return status === 'ready' && session ? (
    <Settings
      key={`${session.user.id}:${session.access_token}`}
      userId={session.user.id}
      token={session.access_token}
    />
  ) : null;
}
function Settings({ userId, token }: NotificationIdentity) {
  const { colors } = useAppTheme();
  const api = useMemo(() => notificationGateway({ userId, token }), [userId, token]);
  const native = useNotifications();
  const [value, setValue] = useState<NotificationPreferences | null>(null),
    [saved, setSaved] = useState(false),
    [settingsError, setSettingsError] = useState(false);
  const task = useSafetyTask(
    () => {
      setValue(null);
      setSaved(false);
    },
    (run) => {
      void run(api.load, setValue);
    },
  );
  const permissionCopy = {
    granted: 'Notifications are allowed on this device',
    denied: 'Notifications are off on this device',
    undetermined: 'Allow notifications on this device',
    unavailable: 'Notifications aren’t available on this device',
  }[native.permission];
  return (
    <Screen>
      <View style={styles.header}>
        <IconButton
          name="chevron-back"
          label="Back to Profile"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/profile'))}
        />
        <AppText variant="heading" style={styles.heading}>
          Notifications
        </AppText>
      </View>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.permission}>
          <View style={[styles.permissionIcon, { backgroundColor: colors.surfaceMuted }]}>
            <Ionicons
              name={
                native.permission === 'granted'
                  ? 'notifications-outline'
                  : 'notifications-off-outline'
              }
              size={24}
              color={colors.textSecondary}
            />
          </View>
          <AppText variant="label" style={styles.heading}>
            {permissionCopy}
          </AppText>
        </View>
        {native.permission === 'undetermined' && (
          <Button
            label="Allow notifications"
            loading={native.busy}
            onPress={() => void native.refresh(true)}
          />
        )}
        {native.permission === 'denied' && (
          <Button
            variant="secondary"
            label="Open Settings"
            onPress={() => {
              setSettingsError(false);
              void Linking.openSettings().catch(() => setSettingsError(true));
            }}
          />
        )}
        {native.permission === 'unavailable' && (
          <AppText variant="caption" style={{ color: colors.textSecondary }}>
            You can still read your updates in the app.
          </AppText>
        )}
        {settingsError && (
          <AppText style={{ color: colors.error }} accessibilityRole="alert">
            Open your device’s Settings app to change notification access.
          </AppText>
        )}
        {native.error && (
          <>
            <AppText style={{ color: colors.error }} accessibilityRole="alert">
              {native.error}
            </AppText>
            <Button
              variant="secondary"
              label="Try again"
              loading={native.busy}
              onPress={() => void native.refresh(false, true)}
            />
          </>
        )}
      </View>
      {value ? (
        <>
          <View
            style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <PreferenceSwitch
              label="Allow push notifications"
              hint="Save to enable your choices. Your device must also allow notifications."
              value={value.enabled}
              disabled={task.busy}
              onChange={(enabled) => {
                setSaved(false);
                setValue({ ...value, enabled });
              }}
            />
          </View>
          <View
            style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <PreferenceSwitch
              label="Daily words"
              hint="A reminder with your three words for the day."
              value={value.dailyWords}
              disabled={task.busy || !value.enabled}
              onChange={(dailyWords) => {
                setSaved(false);
                setValue({ ...value, dailyWords });
              }}
            />
            <View style={[styles.divider, { backgroundColor: colors.border }]} />
            <NotificationTimeField
              label="Daily time"
              value={value.dailyTime}
              disabled={task.busy || !value.enabled || !value.dailyWords}
              onChange={(dailyTime) => {
                setSaved(false);
                setValue({ ...value, dailyTime });
              }}
            />
          </View>
          <View
            style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <PreferenceSwitch
              label="Streak reminder"
              hint="A reminder if you haven’t completed a word today."
              value={value.streakReminder}
              disabled={task.busy || !value.enabled}
              onChange={(streakReminder) => {
                setSaved(false);
                setValue({ ...value, streakReminder });
              }}
            />
            <View style={[styles.divider, { backgroundColor: colors.border }]} />
            <NotificationTimeField
              label="Streak reminder time"
              value={value.streakTime}
              disabled={task.busy || !value.enabled || !value.streakReminder}
              onChange={(streakTime) => {
                setSaved(false);
                setValue({ ...value, streakTime });
              }}
            />
          </View>
          <View
            style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <AppText variant="label">Activity notifications</AppText>
            <AppText variant="caption">
              Your inbox works even when device notifications are off. Push alerts are limited to
              one per category each day.
            </AppText>
            {(
              [
                ['Friend requests', 'friendRequests', 'pushFriendRequests'],
                ['Photo ratings', 'postActivity', 'pushPostActivity'],
                ['Comments and replies', 'commentsReplies', 'pushCommentsReplies'],
              ] as const
            ).map(([label, inbox, push]) => (
              <View key={inbox} style={{ gap: 8 }}>
                <PreferenceSwitch
                  label={label}
                  hint="Show in your inbox"
                  value={value[inbox]}
                  disabled={task.busy}
                  onChange={(enabled) => {
                    setSaved(false);
                    setValue({ ...value, [inbox]: enabled });
                  }}
                />
                <PreferenceSwitch
                  label={`${label}: push alerts`}
                  value={value[push]}
                  disabled={task.busy || !value.enabled || !value[inbox]}
                  onChange={(enabled) => {
                    setSaved(false);
                    setValue({ ...value, [push]: enabled });
                  }}
                />
              </View>
            ))}
          </View>
          <AppText variant="caption" style={{ color: colors.textSecondary }}>
            Times use your saved timezone: {timezoneLabel(value.timezone)}
          </AppText>
          <Button
            label="Save preferences"
            loading={task.busy}
            disabled={native.busy || !validTime(value.dailyTime) || !validTime(value.streakTime)}
            onPress={() => {
              setSaved(false);
              void task.run(
                (signal) => api.save(value, signal),
                (result) => {
                  setValue(result);
                  setSaved(true);
                  // A deliberate save with push enabled also completes device opt-in.
                  // Loading preferences never prompts; denial still requires iOS Settings.
                  if (value.enabled && result.enabled) void native.refresh(true, true);
                },
              );
            }}
          />
          {saved && (
            <AppText style={{ color: colors.success }} accessibilityLiveRegion="polite">
              Preferences saved
            </AppText>
          )}
          <AppText variant="caption" style={{ color: colors.textSecondary }}>
            Reminders may not always arrive. Check Today for your daily words.
          </AppText>
        </>
      ) : task.busy ? (
        <ActivityIndicator color={colors.brandPrimary} accessibilityLabel="Loading preferences" />
      ) : null}
      {task.error && (
        <>
          <AppText style={{ color: colors.error }} accessibilityRole="alert">
            {task.error}
          </AppText>
          <Button
            variant="secondary"
            label="Reload preferences"
            loading={task.busy}
            onPress={() => void task.run(api.load, setValue)}
          />
        </>
      )}
    </Screen>
  );
}
function PreferenceSwitch({
  label,
  hint,
  value,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  value: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
}) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.switchRow}>
      <View style={styles.switchCopy}>
        <AppText variant="label">{label}</AppText>
        {hint && (
          <AppText variant="caption" style={{ color: colors.textSecondary }}>
            {hint}
          </AppText>
        )}
      </View>
      <Switch
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        value={value}
        disabled={disabled}
        trackColor={{
          true: disabled ? colors.controlBorder : colors.brandPrimary,
          false: colors.controlBorder,
        }}
        thumbColor={value && !disabled ? colors.textOnPrimary : colors.surface}
        onValueChange={onChange}
      />
    </View>
  );
}
const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  heading: { flex: 1 },
  card: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, padding: 16, gap: 14 },
  permission: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  permissionIcon: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchRow: { flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 44 },
  switchCopy: { flex: 1, gap: 4 },
  divider: { height: StyleSheet.hairlineWidth },
});
