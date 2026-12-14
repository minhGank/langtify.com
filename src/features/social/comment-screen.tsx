import { useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/features/auth/auth-provider';
import { useSafetyTask } from '@/features/safety/use-safety-task';
import { socialGateway } from '@/services/social';
import type { SafetyIdentity } from '@/features/safety/model';
import { Screen } from '@/components/ui/screen';
import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { NativeBackOptions } from '@/components/ui/native-back';
import { Comments } from './comments';

export function CommentScreen() {
  const { status, session } = useAuth();
  const { commentId } = useLocalSearchParams<{ commentId?: string }>();
  if (status !== 'ready' || !session) return null;
  if (
    typeof commentId !== 'string' ||
    !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(commentId)
  )
    return (
      <Screen>
        <AppText>Comment unavailable</AppText>
      </Screen>
    );
  return (
    <CommentContent
      key={`${session.user.id}:${session.access_token}:${commentId}`}
      identity={{ userId: session.user.id, token: session.access_token }}
      id={commentId}
    />
  );
}
function CommentContent({ identity, id }: { identity: SafetyIdentity; id: string }) {
  const api = useMemo(() => socialGateway(identity), [identity]);
  const [post, setPost] = useState<string | null>(null);
  const task = useSafetyTask(
    () => setPost(null),
    (run) => {
      void run(
        (signal) => api.commentContext(id, signal),
        (result) => setPost(result.submissionId),
      );
    },
    () => setPost(null),
  );
  return (
    <Screen>
      <NativeBackOptions />
      <AppText variant="heading">Conversation</AppText>
      {post && (
        <>
          <Button
            label="View photo"
            variant="secondary"
            onPress={() => router.push({ pathname: '/post', params: { submissionId: post } })}
          />
          <Comments
            identity={identity}
            submissionId={post}
            focusId={id}
            openProfile={(profileId) =>
              router.push({ pathname: '/public-profile', params: { profileId } })
            }
            unavailable={() => setPost(null)}
          />
        </>
      )}
      {task.error && <AppText accessibilityRole="alert">{task.error}</AppText>}
      {!post && (
        <Button
          label="Reload comment"
          loading={task.busy}
          onPress={() =>
            void task.run(
              (signal) => api.commentContext(id, signal),
              (result) => setPost(result.submissionId),
            )
          }
        />
      )}
    </Screen>
  );
}
