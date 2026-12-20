import { VocabularyPronunciation } from '@/features/pronunciation/vocabulary-pronunciation';
import { useCallback, useMemo } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { NativeBackOptions } from '@/components/ui/native-back';
import { useAuth } from '@/features/auth/auth-provider';
import { FeedPhoto } from '@/features/discover/feed-photo';
import { openPost } from '@/features/discover/open-post';
import { useDiscover } from '@/features/discover/use-discover';
import { SafetyUnavailable } from '@/features/safety/model';
import { discardPublicData } from '@/features/social/cache';
import { useAppTheme } from '@/hooks/use-app-theme';
import { useServerQuery } from '@/hooks/use-server-query';
import { serverScope } from '@/lib/server-cache';
import { FeedSettingsChanged } from '@/services/discover';
import { exploreGateway, type ExploreIdentity, type ExploreWord } from '@/services/explore';
import { displayTerm } from '@/utils/display-term';
import { conceptCache } from './cache';
import { ConceptHistory } from './concept-history';
import { photoGateway } from '@/services/submissions';

export function ConceptScreen() {
  const { session, account, status } = useAuth();
  const { conceptId, assignmentId } = useLocalSearchParams<{
    conceptId?: string | string[];
    assignmentId?: string | string[];
  }>();
  const identity = useMemo(
    () =>
      session && account?.learning
        ? {
            userId: session.user.id,
            token: session.access_token,
            targetLanguageId: account.learning.target_language_id,
            referenceLanguageId: account.learning.reference_language_id,
          }
        : null,
    [session, account],
  );
  if (status !== 'ready' || !identity) return null;
  const language =
    account?.languages.find((item) => item.id === identity.targetLanguageId)?.name ??
    'Your learning language';
  return (
    <ConceptFrame>
      {typeof conceptId === 'string' &&
      /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(conceptId) ? (
        <ConceptContent
          key={`${serverScope(identity.userId, identity.token)}:${identity.targetLanguageId}:${identity.referenceLanguageId}:${conceptId}`}
          identity={identity}
          conceptId={conceptId.toLowerCase()}
          assignmentId={
            typeof assignmentId === 'string' &&
            /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(assignmentId)
              ? assignmentId.toLowerCase()
              : undefined
          }
          language={language}
        />
      ) : (
        <AppText style={styles.message}>This word is unavailable.</AppText>
      )}
    </ConceptFrame>
  );
}
function ConceptFrame({ children }: React.PropsWithChildren) {
  const { colors } = useAppTheme();
  return (
    <SafeAreaView
      edges={['bottom', 'left', 'right']}
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <NativeBackOptions />
      {children}
    </SafeAreaView>
  );
}
function ConceptContent({
  identity,
  conceptId,
  language,
  assignmentId,
}: {
  identity: ExploreIdentity;
  conceptId: string;
  language: string;
  assignmentId?: string;
}) {
  const { colors } = useAppTheme();
  const gateway = useMemo(() => exploreGateway(identity), [identity]);
  const entry = useMemo(
    () =>
      conceptCache.entry(
        `${serverScope(identity.userId, identity.token)}:concept:${identity.targetLanguageId}:${identity.referenceLanguageId}:${conceptId}:${assignmentId ?? 'catalog'}`,
        ['explore', 'user-search', 'vocabulary'],
      ),
    [identity, conceptId, assignmentId],
  );
  const load = useCallback(
    async (signal: AbortSignal) => {
      if (!assignmentId) return { item: await gateway.concept(conceptId, signal) };
      const assignment = await photoGateway(identity.userId, assignmentId, identity.token).load(
        signal,
      );
      if (assignment.conceptId !== conceptId) throw new Error('Word context changed.');
      return {
        item: {
          conceptId,
          targetTerm: assignment.targetTerm,
          referenceTerm: assignment.referenceTerm,
          cefrLevel: assignment.cefrLevel,
        },
        targetLanguageId: assignment.targetLanguageId,
      };
    },
    [gateway, conceptId, assignmentId, identity],
  );
  const discardOnError = useCallback(
    (cause: unknown) => {
      if (!(cause instanceof SafetyUnavailable) && !(cause instanceof FeedSettingsChanged))
        return false;
      discardPublicData(identity, entry);
      return true;
    },
    [identity, entry],
  );
  const query = useServerQuery(entry, load, { staleTime: Infinity, discardOnError });
  if (!query.data?.item)
    return (
      <View style={styles.message}>
        {query.loading ? (
          <ActivityIndicator accessibilityLabel="Loading word" color={colors.brandPrimary} />
        ) : (
          <AppText>
            {query.error ? 'We couldn’t load this word. Try again.' : 'This word is unavailable.'}
          </AppText>
        )}
        {query.error && (
          <Button label="Try again" variant="secondary" onPress={() => void query.refresh()} />
        )}
      </View>
    );
  return (
    <ConceptExamples
      identity={identity}
      item={query.data.item}
      language={language}
      snapshotLanguageId={query.data.targetLanguageId}
    />
  );
}
function ConceptExamples({
  identity,
  item,
  language,
  snapshotLanguageId,
}: {
  identity: ExploreIdentity;
  item: ExploreWord;
  language: string;
  snapshotLanguageId?: string;
}) {
  const { colors } = useAppTheme();
  const { account } = useAuth();
  const wordLanguage = snapshotLanguageId
    ? (account?.languages.find((row) => row.id === snapshotLanguageId)?.name ?? language)
    : language;
  const gateway = useMemo(
    () => exploreGateway(identity).examples(item.conceptId),
    [identity, item.conceptId],
  );
  const scope = serverScope(identity.userId, identity.token);
  const state = useDiscover(
    gateway,
    `${scope}:concept-posts:${identity.targetLanguageId}:${item.conceptId}`,
    scope,
  );
  return (
    <FlatList
      data={state.items}
      keyExtractor={(post) => post.id}
      numColumns={2}
      columnWrapperStyle={styles.row}
      contentContainerStyle={styles.content}
      refreshing={state.loading && state.items.length > 0}
      onRefresh={() => void state.refresh()}
      ListHeaderComponent={
        <View style={styles.heading}>
          <AppText variant="caption">
            {wordLanguage} · {item.cefrLevel}
          </AppText>
          <AppText variant="title">{displayTerm(item.targetTerm)}</AppText>
          <AppText variant="subtitle">{item.referenceTerm}</AppText>
          <VocabularyPronunciation
            word={item.targetTerm}
            languageId={snapshotLanguageId ?? identity.targetLanguageId}
          />
          <AppText variant="heading" style={styles.examplesTitle}>
            In photos{wordLanguage !== language ? ` · ${language}` : ''}
          </AppText>
        </View>
      }
      renderItem={({ item: post }) => (
        <View style={[styles.tile, { backgroundColor: colors.surfaceMuted }]}>
          <FeedPhoto
            key={`${post.id}:${state.photoRevision}`}
            word={displayTerm(post.targetTerm)}
            uri={state.photos[post.id]}
            reload={() => void state.renew()}
            open={() => openPost(identity, post)}
          />
        </View>
      )}
      ListEmptyComponent={
        <View style={styles.empty}>
          {state.loading ? (
            <ActivityIndicator accessibilityLabel="Loading photos" color={colors.brandPrimary} />
          ) : (
            <>
              <Ionicons
                name="images-outline"
                size={36}
                color={colors.textSecondary}
                accessible={false}
              />
              <AppText variant="heading">
                {state.error ? 'Photos unavailable' : 'No photos yet'}
              </AppText>
              <AppText variant="caption">
                {state.error
                  ? 'We couldn’t load these photos. Try again.'
                  : 'No public photos of this word yet.'}
              </AppText>
            </>
          )}
        </View>
      }
      ListFooterComponent={
        <View style={styles.footer}>
          <ConceptHistory
            identity={identity}
            conceptId={item.conceptId}
            hasCaptures={item.hasCaptures}
          />
          {state.error && (
            <Button label="Try again" variant="secondary" onPress={() => void state.refresh()} />
          )}
          {state.hasMore && !state.loading && (
            <Button label="More photos" variant="secondary" onPress={() => void state.loadMore()} />
          )}
        </View>
      }
    />
  );
}
const styles = StyleSheet.create({
  container: { flex: 1 },
  message: { padding: 24, gap: 16 },
  content: { paddingHorizontal: 20, paddingBottom: 24, flexGrow: 1 },
  heading: { gap: 6, paddingTop: 20, paddingBottom: 20 },
  examplesTitle: { marginTop: 24 },
  row: { gap: 12, marginBottom: 12 },
  tile: { flex: 1, maxWidth: '49%', borderRadius: 16, overflow: 'hidden' },
  empty: { alignItems: 'center', paddingVertical: 32, gap: 12 },
  footer: { paddingVertical: 16, gap: 12 },
});
