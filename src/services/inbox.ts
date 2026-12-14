import { createClient } from '@supabase/supabase-js';
import { publicConfig } from '@/lib/env';
import { boundedFetch } from '@/lib/http';
import type { Database } from '@/types/database';
import {
  envelope,
  flag,
  identifier,
  parsePage,
  record,
  SafetyUnavailable,
  text,
  timestamp,
  type SafetyIdentity,
} from '@/features/safety/model';

export type InboxCursor = { time: string; id: string };
type NotificationBase = { id: string; createdAt: string; read: boolean };
export type InboxNotification = NotificationBase &
  (
    | {
        kind: 'NEW_FOLLOWER' | 'FRIEND_REQUEST';
        profileId: string;
        username: string;
        avatarId?: string | null;
      }
    | {
        kind: 'NEW_RATING' | 'NEW_COMMENT' | 'COMMENT_REPLY';
        assignmentId: string;
        targetTerm: string;
      }
    | { kind: 'DAILY_WORDS_READY'; challengeId: string }
  );
export type InboxSummary = { unreadCount: number; readCursor: InboxCursor | null };
export type InboxPage = InboxSummary & { items: InboxNotification[]; hasMore: boolean };
export type InboxReceipt = { unreadCount: number };
export type InboxOpenReceipt = InboxSummary & {
  openedAt: string;
  readStates: { id: string; read: boolean }[];
};
export type InboxTarget =
  | { kind: 'NEW_FOLLOWER' | 'FRIEND_REQUEST'; profileId: string }
  | { kind: 'NEW_RATING'; submissionId: string }
  | { kind: 'NEW_COMMENT' | 'COMMENT_REPLY'; submissionId: string; commentId: string }
  | { kind: 'DAILY_WORDS_READY'; challengeId: string };

function count(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new Error('Invalid unread count.');
  return value;
}
export function parseInboxSummary(value: unknown): InboxSummary {
  const row = record(value);
  const cursor = row.read_cursor == null ? null : record(row.read_cursor);
  return {
    unreadCount: count(row.unread_count),
    readCursor: cursor ? { time: timestamp(cursor.time), id: identifier(cursor.id) } : null,
  };
}
export function parseInboxNotification(value: unknown): InboxNotification {
  const row = record(value);
  const base = {
    id: identifier(row.id),
    createdAt: timestamp(row.created_at),
    read: row.read_at != null,
  };
  if (row.read_at != null) timestamp(row.read_at);
  if (row.kind === 'NEW_FOLLOWER' || row.kind === 'FRIEND_REQUEST') {
    const username = text(row.username);
    if (!/^[a-z0-9][a-z0-9_]{2,29}$/.test(username)) throw new Error('Invalid username.');
    return {
      ...base,
      kind: row.kind,
      profileId: identifier(row.profile_id),
      username,
      avatarId: row.avatar_id == null ? null : identifier(row.avatar_id),
    };
  }
  if (row.kind === 'NEW_RATING' || row.kind === 'NEW_COMMENT' || row.kind === 'COMMENT_REPLY') {
    const targetTerm = text(row.target_term);
    if (!targetTerm.trim() || targetTerm.length > 500) throw new Error('Invalid vocabulary term.');
    return { ...base, kind: row.kind, assignmentId: identifier(row.assignment_id), targetTerm };
  }
  if (row.kind === 'DAILY_WORDS_READY')
    return { ...base, kind: row.kind, challengeId: identifier(row.challenge_id) };
  throw new Error('Invalid notification kind.');
}
export function parseInboxPage(value: unknown): InboxPage {
  const row = record(value);
  return { ...parseInboxSummary(row), ...parsePage(row, parseInboxNotification) };
}
export function parseInboxTarget(value: unknown): InboxTarget {
  const row = record(value);
  if (row.kind === 'NEW_FOLLOWER' || row.kind === 'FRIEND_REQUEST')
    return { kind: row.kind, profileId: identifier(row.profile_id) };
  if (row.kind === 'NEW_RATING')
    return { kind: row.kind, submissionId: identifier(row.submission_id) };
  if (row.kind === 'NEW_COMMENT' || row.kind === 'COMMENT_REPLY')
    return {
      kind: row.kind,
      submissionId: identifier(row.submission_id),
      commentId: identifier(row.comment_id),
    };
  if (row.kind === 'DAILY_WORDS_READY')
    return { kind: row.kind, challengeId: identifier(row.challenge_id) };
  throw new Error('Invalid notification target.');
}
export function inboxGateway(identity: SafetyIdentity) {
  const config = publicConfig.config;
  if (!config) throw new Error('Supabase configuration is missing.');
  const client = createClient<Database>(config.url, config.key, {
    global: { fetch: boundedFetch },
    accessToken: async () => identity.token,
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  async function receive(request: PromiseLike<{ data: unknown; error: unknown }>) {
    const result = await request;
    if (result.error) {
      if (record(result.error).code === '42501')
        throw new SafetyUnavailable('This notification is no longer available.');
      throw new Error('Notifications could not be loaded. Please refresh and try again.');
    }
    return envelope(result.data, identity);
  }
  async function receipt(
    request: PromiseLike<{ data: unknown; error: unknown }>,
  ): Promise<InboxReceipt> {
    const row = await receive(request);
    if (!flag(row.ok)) throw new Error('The change could not be confirmed.');
    return { unreadCount: count(row.unread_count) };
  }
  return {
    async openInbox(
      requestId: string,
      ids: string[],
      signal: AbortSignal,
    ): Promise<InboxOpenReceipt> {
      const row = await receive(
        client
          .rpc('open_notification_inbox_v2', { request_id: requestId, displayed_ids: ids })
          .abortSignal(signal),
      );
      if (!flag(row.ok) || !Array.isArray(row.read_states) || row.read_states.length > ids.length)
        throw new Error('Invalid inbox opening.');
      const readStates = row.read_states.map((value) => {
        const state = record(value);
        const id = identifier(state.id);
        if (!ids.includes(id)) throw new Error('Invalid inbox state.');
        return { id, read: flag(state.read) };
      });
      if (new Set(readStates.map((state) => state.id)).size !== readStates.length)
        throw new Error('Duplicate inbox state.');
      return { ...parseInboxSummary(row), openedAt: timestamp(row.opened_at), readStates };
    },
    async summary(signal: AbortSignal) {
      return parseInboxSummary(
        await receive(client.rpc('get_notification_summary_v2').abortSignal(signal)),
      );
    },
    async page(cursor: InboxCursor | null, signal: AbortSignal) {
      return parseInboxPage(
        await receive(
          client
            .rpc('get_notification_inbox_v2', {
              before_time: cursor?.time,
              before_id: cursor?.id,
              page_size: 20,
            })
            .abortSignal(signal),
        ),
      );
    },
    read(id: string, read: boolean, signal: AbortSignal) {
      return receipt(
        client.rpc('set_notification_read_v2', { notification_id: id, read }).abortSignal(signal),
      );
    },
    readAll(cursor: InboxCursor, signal: AbortSignal) {
      return receipt(
        client
          .rpc('mark_notifications_read_v2', {
            through_time: cursor.time,
            through_id: cursor.id,
          })
          .abortSignal(signal),
      );
    },
    async resolve(id: string, signal: AbortSignal) {
      return parseInboxTarget(
        await receive(
          client
            .rpc('resolve_notification_target_v2', {
              notification_id: id,
            })
            .abortSignal(signal),
        ),
      );
    },
  };
}
export type InboxGateway = ReturnType<typeof inboxGateway>;
