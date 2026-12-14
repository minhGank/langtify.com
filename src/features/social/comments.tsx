import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { IconButton } from '@/components/ui/icon-button';
import { ChoiceField } from '@/components/ui/choice-field';
import { Sheet } from '@/components/ui/sheet';
import { MotionView } from '@/components/ui/motion-view';
import { Avatar } from '@/components/ui/avatar';
import { useAvatarRows } from './connections-avatars';
import { CommentComposer } from './comment-composer';
import { useAppTheme } from '@/hooks/use-app-theme';
import { useServerQuery } from '@/hooks/use-server-query';
import { invalidateServerData, serverScope } from '@/lib/server-cache';
import { feedback } from '@/lib/haptics';
import { socialGateway, type Comment, type CommentCursor } from '@/services/social';
import {
  isReportReason,
  reportReasons,
  SafetyUnavailable,
  type ReportReason,
  type SafetyIdentity,
} from '@/features/safety/model';
import { useSafetyTask } from '@/features/safety/use-safety-task';
import { commentCache, discardPublicData, socialChanged } from './cache';

export function Comments({
  identity,
  submissionId,
  openProfile,
  unavailable,
  render,
  focusId,
}: {
  identity: SafetyIdentity;
  submissionId: string;
  openProfile: (profileId: string) => void;
  unavailable: () => void;
  focusId?: string;
  render?: (thread: ReactNode, composer: ReactNode) => ReactNode;
}) {
  const { colors } = useAppTheme();
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [body, setBody] = useState('');
  const [attemptedBody, setAttemptedBody] = useState('');
  const [cursor, setCursor] = useState<CommentCursor | null>(null);
  const [selected, setSelected] = useState<Comment | null>(null);
  const [notice, setNotice] = useState<{ text: string; revision: number } | null>(null);
  const intent = useRef<{ body: string; id: string; parentId?: string } | null>(null);
  const gateway = useMemo(() => socialGateway(identity), [identity]);
  const entry = useMemo(
    () =>
      commentCache.entry(
        `${serverScope(identity.userId, identity.token)}:comments:${submissionId}:${focusId ?? ''}:${cursor?.time ?? ''}:${cursor?.id ?? ''}`,
        ['comments', `comments:${submissionId}`],
      ),
    [identity, submissionId, cursor, focusId],
  );
  const load = useCallback(
    (signal: AbortSignal) =>
      focusId
        ? gateway
            .commentContext(focusId, signal)
            .then((result) => ({ items: result.items, hasMore: false }))
        : gateway.comments(submissionId, cursor, signal),
    [gateway, submissionId, cursor, focusId],
  );
  const discardOnError = useCallback(
    (cause: unknown) => {
      if (!(cause instanceof SafetyUnavailable)) return false;
      discardPublicData(identity, entry);
      return true;
    },
    [identity, entry],
  );
  const query = useServerQuery(entry, load, { staleTime: 30000, discardOnError });
  const avatars = useAvatarRows(
    identity,
    (query.data?.items ?? []).map((item) => ({ avatarId: item.avatarId, isSelf: item.isOwn })),
  );
  const task = useSafetyTask(
    () => {
      setSelected(null);
      setReplyTo(null);
      setNotice(null);
    },
    undefined,
    () => {
      discardPublicData(identity);
      unavailable();
    },
  );
  const refresh = () => {
    if (cursor) setCursor(null);
    else void query.refresh();
  };
  const reconcile = (deletedId?: string) => {
    const scope = serverScope(identity.userId, identity.token);
    if (deletedId)
      commentCache.update((key, page) =>
        key.startsWith(`${scope}:comments:${submissionId}:`)
          ? {
              ...page,
              items: page.items.filter(
                (comment) => comment.id !== deletedId && comment.parentId !== deletedId,
              ),
            }
          : page,
      );
    // Keep the loaded conversation visible while the affected page reconciles.
    // Creation receipts intentionally expose no client-fabricated comment row.
    invalidateServerData([`comments:${submissionId}`], { scope });
  };
  const send = () => {
    const normalized = body.trim();
    if (!normalized || [...normalized].length > 500) return;
    if (
      !intent.current ||
      intent.current.body !== normalized ||
      intent.current.parentId !== replyTo?.id
    )
      intent.current = { body: normalized, id: Crypto.randomUUID(), parentId: replyTo?.id };
    const pending = intent.current;
    setAttemptedBody(normalized);
    void task.run(
      async (signal) => {
        try {
          await gateway.createComment(
            submissionId,
            pending.body,
            pending.id,
            signal,
            pending.parentId,
          );
        } catch (error) {
          if (!signal.aborted) reconcile();
          throw error;
        }
      },
      () => {
        setBody('');
        setReplyTo(null);
        intent.current = null;
        setCursor(null);
        reconcile();
        setNotice((previous) => ({
          text: 'Comment posted.',
          revision: (previous?.revision ?? 0) + 1,
        }));
        feedback.confirm();
      },
    );
  };
  const thread = (
    <View style={[styles.content, { borderTopColor: colors.border }]}>
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <AppText variant="heading">Comments</AppText>
        </View>
      </View>
      {notice && (
        <MotionView trigger={notice.revision} kind="change" animateOnMount>
          <AppText variant="caption" accessibilityLiveRegion="polite">
            {notice.text}
          </AppText>
        </MotionView>
      )}
      {query.loading && !query.data && (
        <ActivityIndicator accessibilityLabel="Loading comments" color={colors.brandPrimary} />
      )}
      {query.error && (
        <>
          <AppText accessibilityRole="alert" style={{ color: colors.error }}>
            We couldn’t load comments. Try again.
          </AppText>
          <Button label="Try again" variant="secondary" onPress={refresh} />
        </>
      )}
      {query.data?.items.length === 0 && <AppText variant="caption">No comments yet.</AppText>}
      {query.data?.items.map((comment) => (
        <View key={comment.id} style={[styles.comment, { borderBottomColor: colors.border }]}>
          <View style={styles.row}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`View @${comment.username}`}
              onPress={() => openProfile(comment.profileId)}
              style={styles.author}
            >
              <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <Avatar
                  username={comment.username}
                  uri={avatars.uri({ avatarId: comment.avatarId, isSelf: comment.isOwn })}
                  size={28}
                />
              </View>
              <View style={styles.commentIdentity}>
                <AppText variant="label">@{comment.username}</AppText>
                <AppText variant="caption">
                  {new Date(comment.createdAt).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                  })}
                </AppText>
              </View>
            </Pressable>
            <IconButton
              name="ellipsis-horizontal"
              label={`Options for comment by @${comment.username}`}
              onPress={() => setSelected(comment)}
            />
          </View>
          {comment.parentId && (
            <Button
              label="View parent comment"
              variant="ghost"
              onPress={() =>
                router.push({ pathname: '/comment', params: { commentId: comment.parentId } })
              }
            />
          )}
          <AppText style={styles.commentBody}>{comment.body}</AppText>
          {!comment.parentId && (
            <Button
              label={`Reply to @${comment.username}`}
              variant="ghost"
              disabled={task.busy}
              onPress={() => setReplyTo(comment)}
            />
          )}
        </View>
      ))}
      {query.data?.hasMore && (
        <Button
          label="Older comments"
          variant="secondary"
          disabled={query.loading}
          onPress={() => {
            const last = query.data?.items.at(-1);
            if (last) setCursor({ time: last.createdAt, id: last.id });
          }}
        />
      )}
      {cursor && (
        <Button label="Back to newest comments" variant="ghost" onPress={() => setCursor(null)} />
      )}
      {selected && (
        <CommentActions
          key={`${identity.userId}:${identity.token}:${selected.id}`}
          identity={identity}
          comment={selected}
          close={() => setSelected(null)}
          changed={() => {
            reconcile(selected.id);
            setSelected(null);
            setNotice((previous) => ({
              text: 'Comment deleted.',
              revision: (previous?.revision ?? 0) + 1,
            }));
            feedback.confirm();
          }}
          blocked={() => {
            setSelected(null);
            socialChanged('block');
            unavailable();
          }}
        />
      )}
    </View>
  );
  const composer = (
    <View style={{ gap: 8 }}>
      {replyTo && (
        <>
          <AppText variant="caption">Replying to @{replyTo.username}</AppText>
          <Button
            label="Cancel reply"
            variant="ghost"
            disabled={task.busy}
            onPress={() => setReplyTo(null)}
          />
        </>
      )}
      <CommentComposer
        value={body}
        change={(value) => {
          setBody(value);
          setNotice(null);
        }}
        send={send}
        busy={task.busy}
        retry={Boolean(task.error && attemptedBody === body.trim())}
        error={task.error}
      />
    </View>
  );
  return render ? (
    render(thread, composer)
  ) : (
    <View style={styles.standalone}>
      {thread}
      {composer}
    </View>
  );
}
function CommentActions({
  identity,
  comment,
  close,
  changed,
  blocked,
}: {
  identity: SafetyIdentity;
  comment: Comment;
  close: () => void;
  changed: () => void;
  blocked: () => void;
}) {
  const { colors } = useAppTheme();
  const gateway = useMemo(() => socialGateway(identity), [identity]);
  const task = useSafetyTask(close, undefined, blocked);
  const [mode, setMode] = useState<'menu' | 'delete' | 'report' | 'block' | 'done'>('menu');
  const [reason, setReason] = useState<ReportReason>('harassment_hate');
  const [details, setDetails] = useState('');
  return (
    <Sheet
      visible
      title={
        mode === 'report'
          ? 'Report comment'
          : mode === 'done'
            ? 'Report received'
            : 'Comment options'
      }
      onClose={close}
    >
      <AppText variant="caption">@{comment.username}</AppText>
      {mode === 'menu' &&
        (comment.isOwn ? (
          <Button label="Delete comment" variant="danger" onPress={() => setMode('delete')} />
        ) : (
          <>
            <Button label="Report comment" variant="secondary" onPress={() => setMode('report')} />
            <Button label="Block commenter" variant="ghost" onPress={() => setMode('block')} />
          </>
        ))}
      {mode === 'delete' && (
        <>
          <AppText>Delete this comment?</AppText>
          <Button
            label="Confirm delete comment"
            variant="danger"
            loading={task.busy}
            onPress={() =>
              void task.run((signal) => gateway.deleteComment(comment.id, signal), changed)
            }
          />
        </>
      )}
      {mode === 'block' && (
        <>
          <AppText>
            Block @{comment.username}? You won’t see each other’s public activity or be able to
            interact.
          </AppText>
          <Button
            label="Confirm block"
            variant="danger"
            loading={task.busy}
            onPress={() =>
              void task.run((signal) => gateway.block(comment.profileId, signal), blocked)
            }
          />
        </>
      )}
      {mode === 'report' && (
        <>
          <ChoiceField
            label="Report reason"
            value={reason}
            options={reportReasons.filter((r) => r.value !== 'inappropriate')}
            disabled={task.busy}
            onChange={(value) => {
              if (isReportReason(value)) setReason(value);
            }}
          />
          <FormField
            label="Additional details (optional)"
            value={details}
            onChangeText={setDetails}
            maxLength={500}
            multiline
            editable={!task.busy}
          />
          <AppText variant="caption">
            Only moderators can see your report. Your name won’t be shared with this person.
          </AppText>
          <Button
            label="Submit report"
            loading={task.busy}
            onPress={() =>
              void task.run(
                (signal) => gateway.reportComment(comment.id, reason, details, signal),
                () => setMode('done'),
              )
            }
          />
        </>
      )}
      {mode === 'done' && <AppText>Thanks for letting us know.</AppText>}
      {task.error && (
        <AppText accessibilityRole="alert" style={{ color: colors.error }}>
          {task.error}
        </AppText>
      )}
      <Button label={mode === 'done' ? 'Done' : 'Cancel'} variant="ghost" onPress={close} />
    </Sheet>
  );
}
const styles = StyleSheet.create({
  standalone: { gap: 20 },
  content: { gap: 20, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 24 },
  commentIdentity: { flex: 1, gap: 2 },
  commentBody: { paddingLeft: 38 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  comment: { gap: 4 },
  author: { minHeight: 44, flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
});
