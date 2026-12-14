import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useAuth } from './auth-provider';
import { detectedTimezone } from '@/features/onboarding/validation';
import { requireSupabase } from '@/lib/supabase';
import { invalidateServerData, serverScope } from '@/lib/server-cache';

export function DeviceTimezoneSync() {
  const { status, session, account, refreshAccount } = useAuth();
  const enabled = account?.learning?.timezone_automatic === true;
  const savedTimezone = account?.learning?.timezone;
  const token = session?.access_token;
  const userId = session?.user.id;
  useEffect(() => {
    if (status !== 'ready' || !enabled || !token || !userId || !savedTimezone) return;
    const controller = new AbortController();
    let running = false;
    const sync = async () => {
      const timezone = detectedTimezone();
      if (!timezone || timezone === savedTimezone || running || controller.signal.aborted) return;
      running = true;
      try {
        const { data, error } = await requireSupabase()
          .rpc('sync_device_timezone', {
            expected_timezone: savedTimezone,
            device_timezone: timezone,
          })
          .setHeader('Authorization', `Bearer ${token}`)
          .abortSignal(controller.signal);
        if (error || controller.signal.aborted) return;
        if (data)
          invalidateServerData(['challenge', 'progress'], {
            discard: true,
            scope: serverScope(userId, token),
          });
        // A false result may mean another device chose manual settings meanwhile.
        await refreshAccount();
      } catch {
        /* Offline detection is retried on the next foreground, never GPS. */
      } finally {
        running = false;
      }
    };
    if (AppState.currentState === 'active') void sync();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void sync();
    });
    return () => {
      controller.abort();
      subscription.remove();
    };
  }, [status, enabled, savedTimezone, token, userId, refreshAccount]);
  return null;
}
