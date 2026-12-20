import { requireSupabase } from '@/lib/supabase';

// Past Words omits the language ID. Read the existing immutable owner-protected
// assignment only when Listen is tapped, never infer it from current preferences.
export async function assignmentPronunciationLanguage(
  assignmentId: string,
  token: string,
  signal: AbortSignal,
): Promise<string | null> {
  if (signal.aborted) return null;
  const { data, error } = await requireSupabase()
    .from('daily_challenge_words')
    .select('target_language_id')
    .eq('id', assignmentId)
    .setHeader('Authorization', `Bearer ${token}`)
    .abortSignal(signal)
    .maybeSingle();
  if (error) throw new Error('Pronunciation language could not be loaded.');
  return signal.aborted ? null : (data?.target_language_id ?? null);
}
