import { TabHeading } from '@/components/ui/tab-heading';
import { useMemo, useState } from 'react';
import { router } from 'expo-router';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { LoadingPlaceholder } from '@/components/ui/loading-placeholder';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { serverScope } from '@/lib/server-cache';
import { PublicProfileSheet } from '@/features/social/public-profile';
import { useAuth } from '@/features/auth/auth-provider';
import { useAppTheme } from '@/hooks/use-app-theme';
import { feedGateway, type FeedCursor, type FeedIdentity } from '@/services/discover';
import type { RatingScore } from '@/features/ratings/rating';
import { useDiscover } from './use-discover';
import { FeedCard } from './feed-card';
import { useAvatarRows } from '@/features/social/connections-avatars';
import { openPost } from './open-post';

export function DiscoverScreen() {
  const { status, session, account, reload } = useAuth();
  if (status !== 'ready' || !session || !account?.learning) return null;
  const targetLanguageId = account.learning.target_language_id;
  const language =
    account.languages.find((item) => item.id === targetLanguageId)?.name ??
    'Your learning language';
  return (
    <DiscoverContent
      key={`${session.user.id}:${targetLanguageId}`}
      userId={session.user.id}
      token={session.access_token}
      targetLanguageId={targetLanguageId}
      language={language}
      reloadAccount={reload}
    />
  );
}
function DiscoverContent({
  userId,
  token,
  targetLanguageId,
  language,
  reloadAccount,
}: FeedIdentity & { language: string; reloadAccount: () => void }) {
  const { colors } = useAppTheme();
  const gateway = useMemo(
    () => ({
      cachedPreviews: (ids: string[]) =>
        feedGateway({ userId, token, targetLanguageId }).cachedPreviews?.(ids) ?? {},
      rate: (id: string, score: RatingScore, signal?: AbortSignal) =>
        Promise.resolve().then(() =>
          feedGateway({ userId, token, targetLanguageId }).rate(id, score, signal),
        ),
      load: (cursor: FeedCursor | null, signal?: AbortSignal) =>
        Promise.resolve().then(() =>
          feedGateway({ userId, token, targetLanguageId }).load(cursor, signal),
        ),
      previews: (ids: string[], signal?: AbortSignal) =>
        Promise.resolve().then(() =>
          feedGateway({ userId, token, targetLanguageId }).previews(ids, signal),
        ),
    }),
    [userId, token, targetLanguageId],
  );
  const state = useDiscover(
    gateway,
    `${serverScope(userId, token)}:discover:${targetLanguageId}`,
    serverScope(userId, token),
  );
  const identity = useMemo(() => ({ userId, token }), [userId, token]);
  const avatars = useAvatarRows(
    identity,
    state.items.map((item) => ({ avatarId: item.avatarId, isSelf: !item.canRate })),
  );
  const refresh = () => {
    void state.refresh();
    void avatars.refresh();
  };
  const [authorId, setAuthorId] = useState<string | null>(null);
  const authorTarget = useMemo(
    () => (authorId ? { submissionId: authorId } : undefined),
    [authorId],
  );
  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <FlatList
        testID="discover-list"
        data={state.items}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.content}
        maintainVisibleContentPosition={{ minIndexForVisible: 1 }}
        refreshing={state.loading && state.items.length === 0}
        onRefresh={refresh}
        onEndReached={() => {
          if (!state.loading && !state.error && state.hasMore) void state.loadMore();
        }}
        onEndReachedThreshold={0.3}
        initialNumToRender={4}
        windowSize={5}
        ListHeaderComponent={
          <View style={styles.header}>
            <TabHeading title="Discover" />
            <AppText variant="caption">{language}</AppText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Search words and people"
              onPress={() => router.push('/explore')}
              style={({ pressed }) => [
                styles.search,
                { backgroundColor: pressed ? colors.brandSoft : colors.surfaceMuted },
              ]}
            >
              <View style={[styles.discoveryIcon, { backgroundColor: colors.surfaceMuted }]}>
                <Ionicons
                  name="search-outline"
                  size={20}
                  color={colors.textSecondary}
                  accessible={false}
                />
              </View>
              <AppText style={{ color: colors.textSecondary }}>Words and people</AppText>
            </Pressable>
            {state.error && (
              <View style={[styles.error, { backgroundColor: colors.errorSoft }]}>
                <AppText accessibilityRole="alert" style={{ color: colors.error }}>
                  {state.error}
                </AppText>
                <Button
                  label="Try again"
                  variant="secondary"
                  onPress={() => void state.refresh()}
                />
                {state.settingsChanged && (
                  <Button
                    label="Refresh account"
                    variant="secondary"
                    onPress={() => void reloadAccount()}
                  />
                )}
              </View>
            )}
          </View>
        }
        renderItem={({ item }) => (
          <FeedCard
            item={item}
            language={language}
            uri={state.photos[item.id]}
            avatarUri={avatars.uri({ avatarId: item.avatarId, isSelf: !item.canRate })}
            photoRevision={state.photoRevision}
            reload={() => void state.renew()}
            open={() => openPost({ userId, token, targetLanguageId }, item)}
            author={() => setAuthorId(item.id)}
            ratingAction={state.ratingAction?.id === item.id ? state.ratingAction : null}
            ratingDisabled={state.ratingAction?.status === 'saving'}
            rate={(score) => void state.rate(item.id, score)}
          />
        )}
        ListEmptyComponent={
          state.loading ? (
            <LoadingPlaceholder label="Loading Discover" photo />
          ) : !state.error ? (
            <View style={styles.empty}>
              <Ionicons name="images-outline" size={44} color={colors.textSecondary} />
              <AppText variant="heading">
                {state.hasMore ? 'No more photos here' : 'No photos yet'}
              </AppText>
              <AppText style={styles.center}>
                {state.hasMore
                  ? 'These photos are no longer available. Try loading more.'
                  : 'Shared photos will appear here.'}
              </AppText>
            </View>
          ) : undefined
        }
        ListFooterComponent={
          <View style={styles.footer}>
            {state.loading && state.items.length > 0 && (
              <ActivityIndicator
                accessibilityLabel="Loading Discover"
                color={colors.brandPrimary}
              />
            )}
            {state.hasMore && !state.loading && (
              <Button label="Load more" variant="ghost" onPress={() => void state.loadMore()} />
            )}
            {!state.hasMore && state.items.length > 0 && !state.loading && (
              <AppText variant="caption">You’re all caught up</AppText>
            )}
          </View>
        }
      />
      {authorTarget && (
        <PublicProfileSheet
          key={`${userId}:${token}:${authorId}`}
          identity={identity}
          target={authorTarget}
          close={() => setAuthorId(null)}
        />
      )}
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  discoveryIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  container: { flex: 1 },
  content: {
    paddingHorizontal: 16,
    paddingBottom: 24,
    gap: 24,
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
  },
  header: { paddingHorizontal: 6, paddingTop: 20, gap: 6 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 50,
    paddingHorizontal: 16,
    borderRadius: 18,
    marginTop: 12,
  },
  error: { padding: 16, borderRadius: 16, gap: 12, marginTop: 16 },
  empty: { alignItems: 'center', paddingVertical: 64, paddingHorizontal: 24, gap: 12 },
  center: { textAlign: 'center' },
  footer: { alignItems: 'center', paddingVertical: 12, gap: 12 },
});
