import {
  projectCounts,
  reportFields,
  reportFailed,
} from '../../supabase/functions/notification-scheduler/counts.ts';

const endpoint = 'https://ssuyyrfncvyqsgkirvpq.supabase.co/functions/v1/notification-scheduler';
export function invokerConfig(env) {
  if (
    env.NOTIFICATION_PROJECT_REF !== 'ssuyyrfncvyqsgkirvpq' ||
    env.NOTIFICATION_DELIVERY_MODE !== 'dev-test' ||
    !/^[0-9a-f]{64}$/.test(env.NOTIFICATION_JOB_SECRET ?? '')
  )
    throw new Error('Invalid Dev notification configuration');
  const monitor = new URL(env.NOTIFICATION_HEALTHCHECK_URL);
  if (
    monitor.protocol !== 'https:' ||
    monitor.hostname !== 'hc-ping.com' ||
    monitor.port ||
    monitor.username ||
    monitor.password ||
    monitor.search ||
    monitor.hash ||
    !/^\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(monitor.pathname)
  )
    throw new Error('Invalid notification monitor');
  return { key: env.NOTIFICATION_JOB_SECRET, monitor: monitor.href };
}
async function boundedRequest(fetcher, url, init, timeout) {
  const abort = new AbortController();
  let timer;
  try {
    return await Promise.race([
      (async () => {
        const response = await fetcher(url, { ...init, redirect: 'error', signal: abort.signal });
        if (response.status !== 200) {
          await response.body?.cancel();
          throw new Error('Request failed');
        }
        const reader = response.body?.getReader();
        if (!reader) return '';
        let bytes = 0,
          text = '';
        const decoder = new TextDecoder();
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            bytes += value.byteLength;
            if (bytes > 8192) {
              await reader.cancel();
              throw new Error('Response too large');
            }
            text += decoder.decode(value, { stream: true });
          }
          return text + decoder.decode();
        } finally {
          reader.releaseLock();
        }
      })(),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          abort.abort();
          reject(new Error('Request timeout'));
        }, timeout);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
// Exactly one sender POST; receipts alone can be read again by a later job.
// Missing runs are detected by Healthchecks externally, even when this process
// cannot start. All diagnostic output is caller-controlled status/counts only.
export async function invokeDevNotifications(
  env,
  fetcher = fetch,
  timeouts = { job: 165000, monitor: 8000 },
) {
  let config;
  try {
    config = invokerConfig(env);
  } catch {
    return { ok: false, status: 'configuration_failed' };
  }
  let report,
    healthy = false;
  try {
    const raw = JSON.parse(
      await boundedRequest(
        fetcher,
        endpoint,
        {
          method: 'POST',
          headers: { 'x-notification-job-key': config.key },
        },
        timeouts.job,
      ),
    );
    if (!raw || typeof raw !== 'object' || Object.keys(raw).length !== reportFields.length)
      throw new Error('Invalid report');
    report = projectCounts(raw, reportFields);
    healthy = !reportFailed(report);
  } catch {
    /* Never print response text, request headers or thrown errors. */
  }
  let monitored = false;
  try {
    const acknowledgement = await boundedRequest(
      fetcher,
      config.monitor + (healthy ? '' : '/fail'),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(report ?? { status: 'notification_job_failed' }),
      },
      timeouts.monitor,
    );
    monitored = acknowledgement.trim() === 'OK';
  } catch {
    /* Render failure/missed-ping alerts cover monitor outages. */
  }
  return {
    ok: healthy && monitored,
    status: !monitored ? 'monitoring_failed' : healthy ? 'success' : 'notification_job_failed',
    ...(report ? { counts: report } : {}),
  };
}
