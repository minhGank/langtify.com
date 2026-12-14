import { View } from 'react-native';
import { AppText } from '@/components/ui/app-text';
import type { DisplayPhotoCopy } from '@/services/photo-copy';

export function PhotoCopy({
  photoTitle,
  photoDescription,
  compact = false,
}: DisplayPhotoCopy & { compact?: boolean }) {
  if (!photoTitle && !photoDescription) return null;
  return (
    <View style={{ gap: 6 }}>
      {photoTitle ? (
        <AppText variant="label" numberOfLines={compact ? 2 : undefined}>
          {photoTitle}
        </AppText>
      ) : null}
      {photoDescription ? (
        <AppText numberOfLines={compact ? 3 : undefined}>{photoDescription}</AppText>
      ) : null}
    </View>
  );
}

// Prompts quote the supplied term without inventing a sentence that might misuse
// its gender, part of speech or meaning. Unknown languages get an English prompt.
export function practicePlaceholder(language: string | undefined, term: string) {
  return language === 'fr'
    ? `Que se passe-t-il sur votre photo ? Essayez une phrase avec « ${term} ».`
    : `What’s happening in your photo? Try a sentence with “${term}”.`;
}
