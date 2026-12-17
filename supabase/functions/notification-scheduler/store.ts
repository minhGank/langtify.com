import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '../../../src/types/database.ts';
import { healthFields, projectCounts } from './counts.ts';
import type { Attempt, NotificationStore, ReceiptTarget } from './worker.ts';
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid notification data');
  return value as Record<string, unknown>;
}
function text(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Invalid notification data');
  return value;
}
function attempt(value: unknown): Attempt {
  const a = record(value);
  if (
    (a.type !== 'DAILY_WORDS' &&
      a.type !== 'STREAK_AT_RISK' &&
      a.type !== 'FRIEND_REQUEST' &&
      a.type !== 'POST_ACTIVITY' &&
      a.type !== 'COMMENTS_REPLIES') ||
    typeof a.expiresAt !== 'number' ||
    !Number.isSafeInteger(a.expiresAt)
  )
    throw new Error('Invalid notification data');
  return {
    id: text(a.id),
    token: text(a.token),
    title: text(a.title),
    body: text(a.body),
    type: a.type,
    userId: text(a.userId),
    expiresAt: a.expiresAt,
    ...(a.type === 'DAILY_WORDS' || a.type === 'STREAK_AT_RISK'
      ? {}
      : { notificationId: text(a.notificationId) }),
  };
}
type SenderRpc =
  | 'claim_notification_attempts'
  | 'claim_social_notification_attempts'
  | 'authorize_notification_attempt'
  | 'record_notification_result'
  | 'claim_notification_receipts'
  | 'record_notification_receipt';
const operations = {
  claim_notification_attempts: 'claim_learning',
  claim_social_notification_attempts: 'claim_social',
  authorize_notification_attempt: 'authorize',
  record_notification_result: 'result',
  claim_notification_receipts: 'receipts',
  record_notification_receipt: 'receipt',
} as const;
export function notificationStore(
  client: SupabaseClient<Database>,
  mode: 'standard' | 'dev-test' = 'standard',
): NotificationStore {
  async function call<N extends SenderRpc>(
    name: N,
    args: Database['public']['Functions'][N]['Args'],
  ) {
    if (mode === 'dev-test') {
      // Batch sizes are fixed by the server's Dev dispatcher. No recipient override.
      const payload: Json = 'batch_size' in args ? {} : args;
      return await client
        .rpc('dispatch_test_notification', { operation: operations[name], arguments: payload })
        .abortSignal(AbortSignal.timeout(8000));
    }
    return await client.rpc(name, args).abortSignal(AbortSignal.timeout(8000));
  }
  return {
    async claim() {
      const r = await call('claim_notification_attempts', { batch_size: 4 });
      if (r.error) throw new Error('Notification claim failed');
      const row = record(r.data);
      if (!Array.isArray(row.attempts) || row.attempts.length > 8 || typeof row.failed !== 'number')
        throw new Error('Invalid notification batch');
      // Consume each bounded claim once; result/receipt authority is shared.
      try {
        const social = await call('claim_social_notification_attempts', { batch_size: 4 });
        // Keep already admitted daily work dispatchable when the social claim fails.
        if (social.error) return { attempts: row.attempts.map(attempt), failed: row.failed + 1 };
        const activity = record(social.data);
        if (
          !Array.isArray(activity.attempts) ||
          activity.attempts.length > 4 ||
          typeof activity.failed !== 'number'
        )
          throw new Error('Invalid social notification batch');
        return {
          attempts: [...row.attempts.map(attempt), ...activity.attempts.map(attempt)],
          failed: row.failed + activity.failed,
        };
      } catch {
        return { attempts: row.attempts.map(attempt), failed: row.failed + 1 };
      }
    },
    async authorize(id) {
      const r = await call('authorize_notification_attempt', { notification_id: id });
      if (r.error || typeof r.data !== 'boolean')
        throw new Error('Notification authorization failed');
      return r.data;
    },
    async result(id, ticket) {
      const r = await call('record_notification_result', {
        notification_id: id,
        result_status: ticket.state,
        provider_ticket: ticket.ticketId,
        provider_error: ticket.error,
      });
      if (r.error) throw new Error('Notification result recording failed');
    },
    async receipts(): Promise<ReceiptTarget[]> {
      const r = await call('claim_notification_receipts', { batch_size: 100 });
      if (r.error || !Array.isArray(r.data) || r.data.length > 100)
        throw new Error('Notification receipt claim failed');
      return r.data.map((value) => {
        const row = record(value);
        return { id: text(row.id), ticketId: text(row.ticketId) };
      });
    },
    async receipt(target, value) {
      const r = await call('record_notification_receipt', {
        notification_id: target.id,
        provider_ticket: target.ticketId,
        receipt_status: value.status,
        provider_error: value.error,
      });
      if (r.error) throw new Error('Notification receipt recording failed');
    },
  };
}

export async function notificationHealth(
  client: SupabaseClient<Database>,
  mode: 'dev-test' | 'production',
) {
  const response =
    mode === 'dev-test'
      ? await client
          .rpc('dispatch_test_notification', { operation: 'health' })
          .abortSignal(AbortSignal.timeout(8000))
      : await client
          .rpc('notification_delivery_health', { expected_mode: mode })
          .abortSignal(AbortSignal.timeout(8000));
  if (response.error) throw new Error('Notification health unavailable');
  return projectCounts(response.data, healthFields);
}
