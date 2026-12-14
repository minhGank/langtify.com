import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';

export type DisplayPhotoCopy = { photoTitle?: string | null; photoDescription?: string | null };
// One bounded, account-pinned projection per page; no raw cross-user row access.
export async function readPhotoCopy(
  client: SupabaseClient<Database>,
  ids: string[],
  signal?: AbortSignal,
): Promise<Map<string, DisplayPhotoCopy>> {
  const unique = [...new Set(ids)];
  const result = new Map<string, DisplayPhotoCopy>();
  if (!unique.length) return result;
  if (unique.length > 24) throw new Error('Invalid photo text batch.');
  const request = client.rpc('get_submission_copy', { submission_ids: unique });
  if (signal) request.abortSignal(signal);
  const { data, error } = await request;
  if (error) throw error;
  if (!Array.isArray(data)) throw new Error('Invalid photo text response.');
  for (const row of data) {
    if (
      !row ||
      typeof row !== 'object' ||
      Array.isArray(row) ||
      typeof row.id !== 'string' ||
      !unique.includes(row.id) ||
      result.has(row.id) ||
      !(row.title === null || typeof row.title === 'string') ||
      !(row.description === null || typeof row.description === 'string')
    )
      throw new Error('Invalid photo text response.');
    result.set(row.id, { photoTitle: row.title, photoDescription: row.description });
  }
  return result;
}
