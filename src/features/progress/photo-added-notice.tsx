import { useCallback, useMemo, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { AppState } from 'react-native';
import { AppText } from '@/components/ui/app-text';
import { MotionView } from '@/components/ui/motion-view';
import { postAcknowledgement } from '@/features/discover/owned-post-access';
import { useAppTheme } from '@/hooks/use-app-theme';

export function PhotoAddedNotice({
  userId,
  token,
  submissionId,
}: {
  userId: string;
  token: string;
  submissionId: string;
}) {
  const { colors } = useAppTheme();
  const entry = useMemo(
    () => postAcknowledgement({ userId, token }, submissionId),
    [userId, token, submissionId],
  );
  const [message, setMessage] = useState('');
  useFocusEffect(
    useCallback(() => {
      const pending = entry.getSnapshot();
      if (!pending.data || pending.retired || pending.data < performance.now()) return;
      entry.clear();
      if (AppState.currentState !== 'active') return;
      setMessage('Photo added');
      const finish = () => {
        setMessage('');
      };
      const timer = setTimeout(finish, 4000);
      const listener = AppState.addEventListener('change', (state) => {
        if (state !== 'active') finish();
      });
      const unsubscribe = entry.subscribe(() => {
        if (entry.getSnapshot().retired) finish();
      });
      return () => {
        finish();
        clearTimeout(timer);
        listener.remove();
        unsubscribe();
      };
    }, [entry]),
  );
  if (!message) return null;
  return (
    <MotionView
      trigger={submissionId}
      animateOnMount
      style={{ padding: 14, backgroundColor: colors.surfaceMuted }}
    >
      <AppText variant="label" accessibilityLiveRegion="polite">
        {message}
      </AppText>
    </MotionView>
  );
}
