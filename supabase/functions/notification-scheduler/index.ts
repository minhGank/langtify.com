import { createClient } from '@supabase/supabase-js';
import type { Database } from '../../../src/types/database.ts';
import { schedulerHandler } from './handler.ts';
import { notificationHealth, notificationStore } from './store.ts';
import { expoTransport } from './expo.ts';
import { runNotificationJob } from './worker.ts';
import { deliveryMode } from './config.ts';
const url = Deno.env.get('SUPABASE_URL'),
  key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  expoKey = Deno.env.get('EXPO_ACCESS_TOKEN');
const mode = deliveryMode(url, Deno.env.get('NOTIFICATION_DELIVERY_MODE'));
const ready = Boolean(mode && url && key && expoKey?.trim() && !/[\r\n]/.test(expoKey));
Deno.serve(
  schedulerHandler(
    Deno.env.get('NOTIFICATION_JOB_SECRET'),
    async () => {
      if (!mode || !url || !key || !expoKey) throw new Error('Scheduler unconfigured');
      const client = createClient<Database>(url, key, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      // Fail before claims if DB scope is missing, expired, empty or mismatched.
      await notificationHealth(client, mode);
      const result = await runNotificationJob(
        notificationStore(client, mode === 'dev-test' ? mode : 'standard'),
        expoTransport(expoKey),
      );
      const health = await notificationHealth(client, mode);
      return { ...result, ...health };
    },
    ready,
  ),
);
