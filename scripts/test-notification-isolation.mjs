// Local Docker/Auth only. Provider traffic is an instrumented loopback server.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { localApi } from './lib/local-api.mjs';
import { execute } from './lib/local-db.mjs';
import {
  notificationStore,
  notificationHealth,
} from '../supabase/functions/notification-scheduler/store.ts';
import { runNotificationJob } from '../supabase/functions/notification-scheduler/worker.ts';
import { expoTransport } from '../supabase/functions/notification-scheduler/expo.ts';
const api = localApi(),
  users = [],
  sent = [],
  tickets = new Map();
assert.equal(
  await execute('select mode from private.notification_delivery_control where singleton'),
  'standard',
  'Local test requires unused standard delivery configuration',
);
assert.equal(
  await execute('select count(*) from private.notification_test_recipients'),
  '0',
  'Local test must not replace an existing cohort',
);
let failSend = false,
  failReceipt = false;
const server = createServer(async (request, response) => {
  let body = '';
  for await (const chunk of request) body += chunk;
  const value = JSON.parse(body);
  response.setHeader('Content-Type', 'application/json');
  if (request.url.endsWith('/send')) {
    assert.equal(value.length, 1);
    sent.push(value[0].data);
    if (failSend) {
      request.socket.destroy();
      return;
    }
    const id = randomUUID();
    tickets.set(id, value[0].data.userId);
    response.end(JSON.stringify({ data: [{ status: 'ok', id }] }));
  } else {
    assert(request.url.endsWith('/getReceipts'));
    response.end(
      JSON.stringify({
        data: Object.fromEntries(
          value.ids.map((id) => {
            assert(tickets.has(id), 'An outside receipt reached the provider');
            return [
              id,
              failReceipt
                ? { status: 'error', details: { error: 'UNAUTHORIZED' } }
                : { status: 'ok' },
            ];
          }),
        ),
      }),
    );
  }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
assert(address && typeof address === 'object');
const provider = expoTransport(
  'fixture-only',
  (url, init) => fetch(`http://127.0.0.1:${address.port}${new URL(url).pathname}`, init),
  2000,
);
const store = notificationStore(api.admin, 'dev-test');
async function rpc(client, name, args) {
  const result = await client.rpc(name, args);
  assert.ifError(result.error);
  return result.data;
}
async function account(disposable = true, token = true) {
  const tag = randomUUID(),
    email = disposable
      ? `notification-test-${tag}@example.invalid`
      : `ordinary-${tag}@example.test`;
  const password = `Local-${randomUUID()}!`;
  const result = await api.admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(result.error);
  const id = result.data.user.id;
  users.push(id);
  const client = api.client();
  assert.ifError((await client.auth.signInWithPassword({ email, password })).error);
  await rpc(client, 'complete_onboarding', {
    p_username: `n_${tag.replaceAll('-', '').slice(0, 20)}`,
    p_reference_language_id: '00000000-0000-4000-8000-000000000001',
    p_target_language_id: '00000000-0000-4000-8000-000000000002',
    p_cefr_level: 'B1',
    p_timezone: 'UTC',
  });
  await rpc(client, 'save_notification_preferences', {
    notifications_enabled: true,
    daily_enabled: true,
    streak_enabled: false,
    daily_at: '00:00',
    streak_at: '19:00',
  });
  await rpc(client, 'save_notification_categories', {
    friends: true,
    activity: true,
    comments: true,
    push_friends: true,
    push_activity: true,
    push_comments: true,
  });
  const binding = {
    installation_id: randomUUID(),
    installation_secret: randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', ''),
    installation_revision: 1,
    push_token: `ExpoPushToken[${randomUUID().replaceAll('-', '')}]`,
    device_platform: 'ios',
  };
  if (token) await rpc(client, 'sync_push_installation_v2', binding);
  const publicId = await execute(`select public_id from public.profiles where id='${id}'`);
  return { id, client, binding, publicId };
}
async function enroll(a) {
  await execute(
    `insert into private.notification_test_recipients(user_id,expires_at) values('${a.id}',clock_timestamp()+interval '1 hour')`,
  );
}
const run = () => runNotificationJob(store, provider);
async function outsiderSnapshot(a) {
  return execute(`select md5(jsonb_build_object(
   'preferences',(select to_jsonb(p) from public.notification_preferences p where user_id='${a.id}'),
   'challenges',(select jsonb_agg(to_jsonb(c) order by id) from public.daily_challenges c where user_id='${a.id}'),
   'deliveries',(select jsonb_agg(to_jsonb(d) order by id) from private.notification_deliveries d where user_id='${a.id}'),
   'installations',(select jsonb_agg(to_jsonb(i) order by id) from private.push_installations i where user_id='${a.id}'),
   'inbox',(select jsonb_agg(to_jsonb(n) order by id) from public.in_app_notifications n where user_id='${a.id}')
  )::text)`);
}
try {
  const a = await account(),
    actor = await account(),
    outside = await account(false),
    noToken = await account(false, false);
  await rpc(actor.client, 'send_friend_request', {
    profile_id: a.publicId,
    request_key: randomUUID(),
  });
  await rpc(actor.client, 'send_friend_request', {
    profile_id: outside.publicId,
    request_key: randomUUID(),
  });
  // Outside interrupted/receipt work must not even have its scheduling metadata advanced.
  await execute(`insert into private.notification_deliveries(user_id,kind,local_date,timezone,title,body,state,blocked_reason,attempt_started_at,installation_id,installation_revision,token_hash)
   select '${outside.id}','STREAK_AT_RISK',current_date,'UTC','fixture','fixture','attempting',null,now()-interval '11 minutes',id,revision,encode(extensions.digest(token,'sha256'),'hex') from private.push_installations where id='${outside.binding.installation_id}';
   insert into private.notification_deliveries(user_id,kind,local_date,timezone,inbox_id,title,body,state,blocked_reason,attempt_started_at,installation_id,installation_revision,token_hash,ticket_id,send_authorized_at,next_receipt_at)
   select '${outside.id}','COMMENTS_REPLIES',current_date,'UTC',gen_random_uuid(),'fixture','fixture','ticket_accepted',null,now()-interval '20 minutes',id,revision,encode(extensions.digest(token,'sha256'),'hex'),gen_random_uuid(),now()-interval '20 minutes',now()-interval '1 minute' from private.push_installations where id='${outside.binding.installation_id}';
   update private.notification_delivery_control set mode='dev-test',project_ref='ssuyyrfncvyqsgkirvpq',expires_at=now()+interval '1 hour';`);
  const untouched = await outsiderSnapshot(outside),
    noTokenBefore = await outsiderSnapshot(noToken);
  await assert.rejects(run, /Notification claim failed/);
  await assert.rejects(notificationHealth(api.admin, 'dev-test'), /health unavailable/);
  assert.deepEqual(await rpc(api.admin, 'claim_notification_receipts', { batch_size: 100 }), []);
  assert.equal(
    (await rpc(api.admin, 'claim_notification_attempts', { batch_size: 50 })).attempts.length,
    0,
  );
  for (const client of [api.client(), a.client]) {
    for (const [name, args] of [
      ['dispatch_test_notification', { operation: 'claim_learning' }],
      ['notification_delivery_health', { expected_mode: 'dev-test' }],
    ]) {
      assert((await client.rpc(name, args)).error, 'Unprivileged RPC unexpectedly allowed');
    }
  }
  // Even explicitly inserting an ordinary account UUID cannot make it eligible.
  await enroll(outside);
  await assert.rejects(run, /Notification claim failed/);
  await enroll(a);
  const rejected = await api.admin.rpc('dispatch_test_notification', {
    operation: 'claim_learning',
    arguments: { user_id: outside.id },
  });
  assert(rejected.error);
  const health = await notificationHealth(api.admin, 'dev-test');
  assert.equal(health.dueLearning, 1);
  assert.equal(health.dueSocial, 1);
  const claimed = await store.claim();
  assert.equal(claimed.attempts.length, 2);
  assert(claimed.attempts.every((v) => v.userId === a.id));
  await rpc(a.client, 'save_notification_preferences', {
    notifications_enabled: false,
    daily_enabled: true,
    streak_enabled: false,
    daily_at: '00:00',
    streak_at: '19:00',
  });
  for (const attempt of claimed.attempts) assert.equal(await store.authorize(attempt.id), false);
  await rpc(a.client, 'save_notification_preferences', {
    notifications_enabled: true,
    daily_enabled: true,
    streak_enabled: false,
    daily_at: '00:00',
    streak_at: '19:00',
  });
  const first = await runNotificationJob({ ...store, claim: async () => claimed }, provider);
  assert.equal(first.ticketAccepted, 2);
  await runNotificationJob({ ...store, claim: async () => claimed }, provider);
  assert.equal(sent.length, 2);
  assert.equal((await run()).attempted, 0);
  failReceipt = true;
  await execute(
    `update private.notification_deliveries set next_receipt_at=now()-interval '1 minute' where user_id='${a.id}' and state='ticket_accepted'`,
  );
  const receiptRun = await run();
  assert.equal(receiptRun.receiptRejected, 2);
  assert.equal(receiptRun.providerCredentialFailures, 2);
  const failureHealth = await notificationHealth(api.admin, 'dev-test');
  assert.equal(failureHealth.recentReceiptFailures, 2);
  assert.equal(failureHealth.credentialFailures, 2);
  const c = await account();
  await enroll(c);
  failSend = true;
  assert.equal((await run()).uncertain, 1);
  assert.equal((await run()).attempted, 0);
  failSend = false;
  assert.equal((await notificationHealth(api.admin, 'dev-test')).recentSendFailures, 1);
  assert.equal(
    await outsiderSnapshot(outside),
    untouched,
    'Outside scheduling, challenges, inbox, token binding and delivery history must stay byte-for-byte unchanged',
  );
  const d = await account();
  await enroll(d);
  await Promise.all([
    run(),
    run(),
    rpc(outside.client, 'sync_push_installation_v2', {
      ...outside.binding,
      installation_revision: 2,
    }),
  ]);
  assert.equal(sent.filter((v) => v.userId === d.id).length, 1);
  assert(sent.every((v) => [a.id, c.id, d.id].includes(v.userId)));
  // Registration legitimately changed its binding/preferences, so compare before
  // that separately and then assert all sender-owned outside work stayed untouched.
  assert.equal(
    await execute(`select count(*) from public.daily_challenges where user_id='${outside.id}'`),
    '0',
  );
  assert.equal(
    await execute(
      `select count(*) from private.notification_deliveries where user_id='${outside.id}' and state='attempting'`,
    ),
    '1',
  );
  assert.equal(
    await execute(
      `select count(*) from private.notification_deliveries where user_id='${outside.id}' and state='ticket_accepted' and next_receipt_at<now()`,
    ),
    '1',
  );
  assert.equal(await outsiderSnapshot(noToken), noTokenBefore);
  const cAttempt = await execute(
    `select id from private.notification_deliveries where user_id='${c.id}' limit 1`,
  );
  await execute(`delete from private.notification_test_recipients where user_id='${c.id}'`);
  assert.equal(await store.authorize(cAttempt), false);
  await store.result(cAttempt, { state: 'send_rejected', error: 'UNAUTHORIZED' });
  assert.equal(
    await execute(`select state from private.notification_deliveries where id='${cAttempt}'`),
    'uncertain',
  );
  assert.ifError((await api.admin.auth.admin.deleteUser(a.id)).error);
  assert.equal(
    await execute(
      `select count(*) from private.notification_test_recipients where user_id='${a.id}'`,
    ),
    '0',
  );
  assert.equal(
    await execute(`select count(*) from private.notification_deliveries where user_id='${a.id}'`),
    '0',
  );
  await execute("update private.notification_delivery_control set mode='paused'");
  await execute(
    await readFile(
      new URL(
        '../supabase/migrations/20261216000000_notification_delivery_safety.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  assert.equal(await execute('select mode from private.notification_delivery_control'), 'paused');
  await assert.rejects(run, /Notification claim failed/);
  await execute(
    "update private.notification_delivery_control set mode='dev-test',expires_at=now()-interval '1 second'",
  );
  await assert.rejects(run, /Notification claim failed/);
  await execute(
    "update private.notification_delivery_control set mode='standard',project_ref=null,expires_at=null",
  );
  await assert.rejects(run, /Notification claim failed/);
  console.log(
    'PASS: Dev cohort isolation covers claims, scheduling, receipts, opt-outs, unauthorized calls, concurrency, account deletion, replay and fail-closed states; provider traffic remained loopback-only',
  );
} finally {
  await execute(
    "update private.notification_delivery_control set mode='standard',project_ref=null,expires_at=null; delete from private.notification_test_recipients; delete from private.notification_monitor_state;",
  );
  for (const id of users.reverse()) {
    const r = await api.admin.auth.admin.deleteUser(id);
    if (r.error && r.error.status !== 404) throw r.error;
  }
  server.close();
  await once(server, 'close');
}
