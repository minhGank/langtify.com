import { useCallback } from 'react';
import { useAuth } from '@/features/auth/auth-provider';
import { assignmentPronunciationLanguage } from '@/services/pronunciation';
import { PronunciationButton } from './pronunciation-button';

export function VocabularyPronunciation({
  word,
  languageId,
  assignmentId,
}: {
  word: string;
  languageId?: string;
  assignmentId?: string;
}) {
  const { account, session, status } = useAuth();
  const languages = account?.languages;
  const userId = session?.user.id;
  const token = status === 'ready' ? session?.access_token : undefined;
  const resolveLanguage = useCallback(
    async (signal: AbortSignal) => {
      if (!token || !userId) return null;
      const id =
        languageId ??
        (assignmentId ? await assignmentPronunciationLanguage(assignmentId, token, signal) : null);
      return signal.aborted
        ? null
        : (languages?.find((language) => language.id === id)?.code ?? null);
    },
    [languageId, assignmentId, languages, token, userId],
  );
  return <PronunciationButton word={word} resolveLanguage={resolveLanguage} />;
}
