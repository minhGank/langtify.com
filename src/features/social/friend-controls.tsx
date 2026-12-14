import { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { useSafetyTask } from '@/features/safety/use-safety-task';
import type { SafetyIdentity } from '@/features/safety/model';
import { friendshipGateway, type Friendship } from '@/services/friendships';
import { invalidateServerData, serverScope } from '@/lib/server-cache';

export function FriendControls({
  identity,
  profileId,
}: {
  identity: SafetyIdentity;
  profileId: string;
}) {
  const api = useMemo(() => friendshipGateway(identity), [identity]);
  const [value, setValue] = useState<Friendship | null>(null);
  const request = useRef<string | null>(null);
  const task = useSafetyTask(
    () => setValue(null),
    (run) => {
      void run((signal) => api.load(profileId, signal), setValue);
    },
  );
  const respond = (action: 'accept' | 'decline' | 'cancel' | 'remove') => {
    const id = value?.requestId;
    if (!id) return;
    void task.run(async (signal) => {
      try {
        await api.respond(id, action, signal);
      } finally {
        invalidateServerData(['inbox'], { scope: serverScope(identity.userId, identity.token) });
      }
      return api.load(profileId, signal);
    }, setValue);
  };
  return (
    <View style={{ gap: 8 }}>
      {value?.state === 'none' && (
        <Button
          label="Add friend"
          variant="secondary"
          disabled={!!task.error}
          loading={task.busy}
          onPress={() => {
            request.current ??= randomUUID();
            const id = request.current;
            void task.run(
              (signal) => api.send(profileId, id, signal),
              (next) => {
                setValue(next);
                request.current = null;
              },
            );
          }}
        />
      )}
      {value?.state === 'outgoing' && (
        <>
          <AppText variant="caption">Friend request sent</AppText>
          <Button
            label="Cancel friend request"
            variant="ghost"
            disabled={task.busy || !!task.error}
            onPress={() => respond('cancel')}
          />
        </>
      )}
      {value?.state === 'incoming' && (
        <>
          <AppText variant="label">Wants to be your friend</AppText>
          <Button
            label="Accept friend request"
            disabled={task.busy || !!task.error}
            onPress={() => respond('accept')}
          />
          <Button
            label="Decline friend request"
            variant="ghost"
            disabled={task.busy || !!task.error}
            onPress={() => respond('decline')}
          />
        </>
      )}
      {value?.state === 'accepted' && (
        <>
          <AppText variant="label">Friends</AppText>
          <Button
            label="Remove friend"
            variant="ghost"
            disabled={task.busy || !!task.error}
            onPress={() => respond('remove')}
          />
        </>
      )}
      {task.error && (
        <>
          <AppText accessibilityRole="alert">{task.error}</AppText>
          <Button
            label="Reload friendship"
            variant="secondary"
            loading={task.busy}
            onPress={() => void task.run((signal) => api.load(profileId, signal), setValue)}
          />
        </>
      )}
    </View>
  );
}
