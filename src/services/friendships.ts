import { createClient } from '@supabase/supabase-js';
import { publicConfig } from '@/lib/env';
import { boundedFetch } from '@/lib/http';
import type { Database } from '@/types/database';
import {
  envelope,
  flag,
  identifier,
  record,
  SafetyUnavailable,
  type SafetyIdentity,
} from '@/features/safety/model';

export type Friendship = {
  state: 'none' | 'incoming' | 'outgoing' | 'accepted';
  requestId: string | null;
};
export function parseFriendship(value: unknown): Friendship {
  const row = record(value);
  if (!['none', 'incoming', 'outgoing', 'accepted'].includes(String(row.state)))
    throw new Error('Invalid friendship.');
  const state = row.state;
  if (state !== 'none' && state !== 'incoming' && state !== 'outgoing' && state !== 'accepted')
    throw new Error('Invalid friendship.');
  const requestId = row.request_id == null ? null : identifier(row.request_id);
  if ((state === 'none') !== (requestId === null)) throw new Error('Invalid friendship.');
  return { state, requestId };
}
export function friendshipGateway(identity: SafetyIdentity) {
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
        throw new SafetyUnavailable('This friendship is no longer available.');
      if (record(result.error).message === 'friend_request_rate_limit')
        throw new Error('Please wait before sending another friend request.');
      throw new Error('The change could not be confirmed. Reload before trying again.');
    }
    return envelope(result.data, identity);
  }
  return {
    async load(profileId: string, signal: AbortSignal) {
      return parseFriendship(
        await receive(client.rpc('get_friendship', { profile_id: profileId }).abortSignal(signal)),
      );
    },
    async send(profileId: string, requestKey: string, signal: AbortSignal) {
      return parseFriendship(
        await receive(
          client
            .rpc('send_friend_request', { profile_id: profileId, request_key: requestKey })
            .abortSignal(signal),
        ),
      );
    },
    async respond(
      requestId: string,
      action: 'accept' | 'decline' | 'cancel' | 'remove',
      signal: AbortSignal,
    ) {
      const row = await receive(
        client.rpc('respond_friend_request', { request_id: requestId, action }).abortSignal(signal),
      );
      if (!flag(row.ok)) throw new Error('Unconfirmed friendship change.');
    },
  };
}
