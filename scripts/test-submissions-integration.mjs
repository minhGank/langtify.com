import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { localApi } from './lib/local-api.mjs';
import { execute, query } from './lib/local-db.mjs';
import { reservePriorDailyFixture } from './lib/prior-daily-fixture.mjs';
import { cleanupSubmissions } from './cleanup-submissions.mjs';
import { stripJpegMetadata } from '../src/features/photos/jpeg.ts';

const api = localApi();
const users = [],
  paths = new Set();
const bucket = 'challenge-submissions';
const jpeg = stripJpegMetadata(
  await readFile(new URL('../tests/fixtures/photo.jpg', import.meta.url)),
);
async function preview(client, id) {
  const result = await client.functions.invoke('photo-authority', {
    body: { action: 'preview', submissionId: id },
  });
  assert.ifError(result.error);
  return result.data.signedPath ? api.url + result.data.signedPath : null;
}
async function rpc(client, name, args) {
  if (name === 'finalize_submission') {
    const finished = await client.functions.invoke('photo-authority', {
      body: {
        action: 'finalize',
        submissionId: args.submission_id,
        visibility: args.requested_visibility ?? 'private',
      },
    });
    if (finished.error)
      throw new Error(
        `Verification failed: ${JSON.stringify(await finished.error.context.json())}`,
      );
    return finished.data.submission;
  }
  const result = await client.rpc(name, args);
  assert.ifError(result.error);
  return result.data;
}
async function account() {
  const email = `photo-${randomUUID()}@example.test`,
    password = `Local-${randomUUID()}!`;
  const made = await api.admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(made.error);
  users.push(made.data.user.id);
  const client = api.client();
  assert.ifError((await client.auth.signInWithPassword({ email, password })).error);
  await rpc(client, 'complete_onboarding_automatic', {
    p_username: `p_${randomUUID().replaceAll('-', '').slice(0, 20)}`,
    p_reference_language_id: '00000000-0000-4000-8000-000000000001',
    p_target_language_id: '00000000-0000-4000-8000-000000000002',
    p_cefr_level: 'B1',
    p_timezone: 'UTC',
  });
  return { client, email, password, id: made.data.user.id };
}
async function reserve(client, id) {
  const s = await rpc(client, 'reserve_submission', { assignment_id: id });
  paths.add(s.storage_path);
  return s;
}
async function upload(client, s, bytes = jpeg) {
  assert.ifError(
    (
      await client.storage
        .from(bucket)
        .upload(s.storage_path, bytes, { contentType: 'image/jpeg', upsert: false })
    ).error,
  );
}
try {
  const a = await account(),
    b = await account();
  const timezoneResults = await Promise.all(
    ['Europe/Paris', 'Asia/Tokyo'].map((zone) =>
      rpc(a.client, 'sync_device_timezone', { expected_timezone: 'UTC', device_timezone: zone }),
    ),
  );
  assert.equal(timezoneResults.filter(Boolean).length, 1);
  const learning = {
    reference_language_id: '00000000-0000-4000-8000-000000000001',
    target_language_id: '00000000-0000-4000-8000-000000000002',
    cefr_level: 'B1',
    timezone: 'UTC',
  };
  await rpc(a.client, 'update_learning_preferences_timezone', {
    ...learning,
    automatic_timezone: false,
  });
  assert.equal(
    await rpc(a.client, 'sync_device_timezone', {
      expected_timezone: 'UTC',
      device_timezone: 'Asia/Tokyo',
    }),
    false,
  );
  await rpc(a.client, 'update_learning_preferences_timezone', {
    ...learning,
    automatic_timezone: true,
  });
  console.log(
    'PASS: authenticated automatic signup and concurrent device sync preserve explicit manual preference',
  );
  const challenge = await rpc(a.client, 'get_or_create_today_challenge');
  const assignment = challenge.words[0].id;
  const reservations = await Promise.all([
    reserve(a.client, assignment),
    reserve(a.client, assignment),
  ]);
  const s = reservations[0];
  assert.equal(s.id, reservations[1].id);
  assert.equal(s.visibility, 'private');
  const drafts = await Promise.all(
    ['Une promenade', 'Un moment tranquille'].map((title) =>
      a.client.rpc('set_submission_copy', {
        submission_id: s.id,
        expected_revision: 0,
        requested_title: title,
        requested_description: 'Je profite de cette promenade.',
      }),
    ),
  );
  assert.equal(drafts.filter((result) => !result.error).length, 1);
  assert.equal(drafts.filter((result) => result.error?.code === '40001').length, 1);
  const savedCopy = drafts.find((result) => !result.error).data;
  assert.equal(savedCopy.photo_copy_revision, 1);
  assert(
    (
      await b.client.rpc('set_submission_copy', {
        submission_id: s.id,
        expected_revision: 1,
        requested_title: 'Wrong owner',
      })
    ).error,
  );
  const repeatedCopy = await rpc(a.client, 'set_submission_copy', {
    submission_id: s.id,
    expected_revision: 0,
    requested_title: savedCopy.photo_title,
    requested_description: savedCopy.photo_description,
  });
  assert.equal(repeatedCopy.photo_copy_revision, 1);

  assert((await b.client.rpc('reserve_submission', { assignment_id: assignment })).error);
  assert((await a.client.rpc('finalize_submission', { submission_id: s.id })).error);
  assert(
    (
      await a.client
        .from('submissions')
        .insert({ daily_challenge_word_id: assignment, status: 'completed' })
    ).error,
  );
  console.log(
    'PASS: real authenticated reservation is private, concurrent/idempotent, and rejects wrong-owner/direct completion',
  );

  assert(
    (
      await b.client.storage
        .from(bucket)
        .upload(s.storage_path, jpeg, { contentType: 'image/jpeg' })
    ).error,
  );
  assert(
    (
      await a.client.storage
        .from(bucket)
        .upload(`${a.id}/${randomUUID()}.jpg`, jpeg, { contentType: 'image/jpeg' })
    ).error,
  );
  assert.equal(await preview(a.client, s.id), null);
  assert(
    (await a.client.storage.from(bucket).upload(s.storage_path, jpeg, { contentType: 'image/png' }))
      .error,
  );
  assert(
    (
      await a.client.storage
        .from(bucket)
        .upload(s.storage_path, Buffer.alloc(5242881), { contentType: 'image/jpeg' })
    ).error,
  );
  assert(
    (
      await a.client.storage
        .from(bucket)
        .upload(s.storage_path, jpeg, { contentType: 'image/jpeg', metadata: { gps: 'forbidden' } })
    ).error,
  );
  await upload(a.client, s);
  assert(
    (
      await a.client.storage
        .from(bucket)
        .upload(s.storage_path, jpeg, { contentType: 'image/jpeg', upsert: true })
    ).error,
  );
  assert((await b.client.storage.from(bucket).download(s.storage_path)).error);
  assert((await b.client.storage.from(bucket).createSignedUrl(s.storage_path, 60)).error);
  assert((await api.client().storage.from(bucket).download(s.storage_path)).error);
  const publicRead = await fetch(`${api.url}/storage/v1/object/public/${bucket}/${s.storage_path}`);
  assert.notEqual(publicRead.status, 200);
  console.log(
    'PASS: actual private Storage denies cross-user/anonymous reads, invented paths and overwrite',
  );

  // Simulate process restart after a successful upload but before finalization.
  const restored = api.client();
  assert.ifError(
    (await restored.auth.signInWithPassword({ email: a.email, password: a.password })).error,
  );
  const recovered = await rpc(restored, 'get_assignment_photo', { assignment_id: assignment });
  assert.equal(recovered.submission.id, s.id);
  assert.equal(recovered.submission.status, 'pending');
  assert.equal(recovered.submission.photo_description, savedCopy.photo_description);
  assert.equal(recovered.submission.photo_title, savedCopy.photo_title);
  const signedPreview = await preview(restored, s.id);
  assert.equal((await fetch(signedPreview)).status, 200);
  const finalizations = await Promise.all([
    rpc(restored, 'finalize_submission', { submission_id: s.id }),
    rpc(a.client, 'finalize_submission', { submission_id: s.id }),
  ]);
  finalizations.forEach((value) => assert.equal(value.id, s.id));
  assert.equal(finalizations[0].status, 'completed');
  assert.equal(finalizations[0].photo_description, savedCopy.photo_description);
  assert.equal(finalizations[0].photo_title, savedCopy.photo_title);
  assert.deepEqual(await rpc(restored, 'get_submission_copy', { submission_ids: [s.id] }), [
    { id: s.id, title: savedCopy.photo_title, description: savedCopy.photo_description },
  ]);
  console.log(
    'PASS: concurrent composition edits serialize; text survives failed uploads, restart and finalization',
  );
  assert(
    (await a.client.rpc('replace_daily_challenge_word', { active_assignment_id: assignment }))
      .error,
  );
  assert.equal(
    (await rpc(restored, 'get_or_create_today_challenge')).words[0].submission.status,
    'completed',
  );
  await a.client.storage.from(bucket).remove([s.storage_path]);
  assert.ifError((await a.client.storage.from(bucket).download(s.storage_path)).error);
  console.log(
    'PASS: uploaded photo survives restart; concurrent finalization completes once and blocks replacement/direct image deletion',
  );

  await rpc(a.client, 'set_submission_visibility', {
    submission_id: s.id,
    requested_visibility: 'public',
  });
  assert(
    (
      await b.client.rpc('set_submission_visibility', {
        submission_id: s.id,
        requested_visibility: 'private',
      })
    ).error,
  );
  assert.equal((await b.client.from('submissions').select('*').eq('id', s.id)).data.length, 0);
  assert((await b.client.storage.from(bucket).download(s.storage_path)).error);
  await b.client.storage.from(bucket).remove([s.storage_path]);
  assert.ifError((await a.client.storage.from(bucket).download(s.storage_path)).error);
  console.log(
    'PASS: public visibility preserves private Storage and all owner-only mutation rules',
  );

  await rpc(a.client, 'begin_submission_deletion', { submission_id: s.id });
  assert((await a.client.rpc('finish_submission_deletion', { submission_id: s.id })).error);
  const cleanup = await cleanupSubmissions(api.admin);
  assert(cleanup.removed >= 1);
  assert.equal(cleanup.retry, 0);
  assert.equal(
    (await rpc(a.client, 'finish_submission_deletion', { submission_id: s.id })).status,
    'deleted',
  );
  assert((await a.client.storage.from(bucket).download(s.storage_path)).error);
  assert.equal((await rpc(a.client, 'get_or_create_today_challenge')).words[0].submission, null);
  const next = await reserve(a.client, assignment);
  assert.notEqual(next.id, s.id);
  console.log(
    'PASS: interrupted deletion is repaired by cleanup; image disappears, completion clears, and a new photo is allowed',
  );

  await upload(a.client, next);
  await execute(`begin; alter table public.submissions disable trigger prepare_submission;
    update public.submissions set expires_at=clock_timestamp()-interval '1 second' where id='${next.id}';
    alter table public.submissions enable trigger prepare_submission; commit;`);
  assert((await a.client.rpc('finalize_submission', { submission_id: next.id })).error);
  const expired = await cleanupSubmissions(api.admin);
  assert(expired.removed >= 1);
  assert((await api.admin.storage.from(bucket).download(next.storage_path)).error);
  console.log(
    'PASS: abandoned expired upload is deleted through the Storage API and its reservation retired',
  );

  // Replacement and reserve compete under the same profile lock; one state wins.
  const secondAssignment = challenge.words[1].id;
  const held =
    query(`begin; set local role authenticated; select set_config('request.jwt.claim.sub','${a.id}',true);
    select public.reserve_submission('${secondAssignment}'); select 'AUDIT_LOCKED'; select pg_sleep(1); commit;`);
  assert.equal(await held.ready, true);
  const replace = await a.client.rpc('replace_daily_challenge_word', {
    active_assignment_id: secondAssignment,
  });
  assert(replace.error);
  assert.match(replace.error.message, /assignment_has_submission/);
  assert.equal((await held.result).code, 0);
  console.log(
    'PASS: concurrent reserve versus replacement cannot detach an upload from its active assignment',
  );

  const historicalId = randomUUID();
  await execute(`begin; insert into public.daily_challenges(id,user_id,user_language_profile_id,created_at)
    select '${historicalId}',user_id,id,clock_timestamp()-interval '1 day' from public.user_language_profiles where user_id='${a.id}';
    select private.assign_challenge_word('${historicalId}','review');
    select private.assign_challenge_word('${historicalId}','target');
    select private.assign_challenge_word('${historicalId}','stretch'); commit;`);
  const historicalAssignment = await execute(
    `select id from public.daily_challenge_words where daily_challenge_id='${historicalId}' and slot='review';`,
  );
  await reservePriorDailyFixture(a.id, historicalAssignment);
  const unfinished = await reserve(a.client, historicalAssignment);
  const recoveries = await a.client
    .from('submissions')
    .select('id,daily_challenge_word_id,target_term')
    .in('status', ['pending', 'deleting']);
  assert.ifError(recoveries.error);
  assert(recoveries.data.some((row) => row.id === unfinished.id));
  const recoveredOlder = await rpc(a.client, 'get_assignment_photo', {
    assignment_id: historicalAssignment,
  });
  assert.notEqual(
    recoveredOlder.challenge.local_challenge_date,
    challenge.challenge.local_challenge_date,
  );
  assert.equal(recoveredOlder.submission.id, unfinished.id);
  console.log(
    'PASS: owner can discover and resume an unfinished earlier-date assignment independently of Today',
  );

  // Camera and library share this exact byte-only authority. Source provenance
  // is intentionally not a caller claim accepted by Storage, finalization or XP.
  // App tests separately exercise the native picker entering this same pipeline.
  const sourceNeutral = await account();
  const currentDay = await rpc(sourceNeutral.client, 'get_or_create_today_challenge');
  const before = await rpc(sourceNeutral.client, 'get_my_progress');
  assert.equal(before.challenge_id, currentDay.challenge.id);
  assert.equal(before.local_date, currentDay.challenge.local_challenge_date);
  assert.equal(before.total_xp, 0);
  const metadata = Buffer.from('Exif\0\0GPS-test-location-not-for-upload');
  const metadataLength = metadata.length + 2;
  const libraryBytes = stripJpegMetadata(
    Buffer.concat([
      jpeg.subarray(0, 2),
      Buffer.from([0xff, 0xe1, metadataLength >> 8, metadataLength & 0xff]),
      metadata,
      jpeg.subarray(2),
    ]),
  );
  assert.deepEqual(libraryBytes, jpeg);
  const completed = [];
  for (const [index, word] of currentDay.words.entries()) {
    const photo = await reserve(sourceNeutral.client, word.id);
    await upload(sourceNeutral.client, photo, index === 0 ? jpeg : libraryBytes);
    const visibility = index === 0 ? 'private' : 'public';
    const finalized = await rpc(sourceNeutral.client, 'finalize_submission', {
      submission_id: photo.id,
      requested_visibility: visibility,
    });
    assert.equal(finalized.visibility, visibility);
    completed.push(finalized);
    // A lost acknowledgement retries the same reservation/finalization, never
    // supplies a second source key or a caller-generated reward amount.
    assert.equal((await reserve(sourceNeutral.client, word.id)).id, photo.id);
    await rpc(sourceNeutral.client, 'finalize_submission', {
      submission_id: photo.id,
      requested_visibility: visibility,
    });
    const progress = await rpc(sourceNeutral.client, 'get_my_progress');
    assert.equal(progress.total_xp, [10, 20, 40][index]);
    assert.equal(progress.completed_words, index + 1);
    assert.equal(progress.current_streak, 1);
    assert.equal(progress.total_challenges_completed, index === 2 ? 1 : 0);
    const stored = await sourceNeutral.client.storage.from(bucket).download(photo.storage_path);
    assert.ifError(stored.error);
    assert.deepEqual(new Uint8Array(await stored.data.arrayBuffer()), jpeg);
  }
  const vocabulary = await rpc(sourceNeutral.client, 'get_my_vocabulary');
  assert.equal(vocabulary.total_concepts, 3);
  assert.deepEqual(
    vocabulary.items.map((item) => item.id).sort(),
    completed.map((item) => item.id).sort(),
  );
  for (const photo of completed) {
    const publicDetail = await rpc(b.client, 'get_discover_submission', {
      submission_id: photo.id,
    });
    assert.equal(publicDetail.items.length, photo.visibility === 'public' ? 1 : 0);
    assert((await b.client.storage.from(bucket).download(photo.storage_path)).error);
  }
  const replaced = completed[1];
  await rpc(sourceNeutral.client, 'begin_submission_deletion', { submission_id: replaced.id });
  assert.ifError(
    (await sourceNeutral.client.storage.from(bucket).remove([replaced.storage_path])).error,
  );
  await rpc(sourceNeutral.client, 'finish_submission_deletion', { submission_id: replaced.id });
  assert.equal((await rpc(sourceNeutral.client, 'get_my_progress')).total_xp, 20);
  assert.equal((await rpc(sourceNeutral.client, 'get_my_vocabulary')).total_concepts, 2);
  assert.equal(
    (await rpc(b.client, 'get_discover_submission', { submission_id: replaced.id })).items.length,
    0,
  );
  const resubmitted = await reserve(sourceNeutral.client, replaced.daily_challenge_word_id);
  await upload(sourceNeutral.client, resubmitted, libraryBytes);
  await rpc(sourceNeutral.client, 'finalize_submission', { submission_id: resubmitted.id });
  assert.equal((await rpc(sourceNeutral.client, 'get_my_progress')).total_xp, 40);
  assert.equal((await rpc(sourceNeutral.client, 'get_my_vocabulary')).total_concepts, 3);
  const events = await sourceNeutral.client.from('xp_events').select('amount');
  assert.ifError(events.error);
  assert.equal(
    events.data.reduce((sum, event) => sum + event.amount, 0),
    40,
  );
  console.log(
    'PASS: source-neutral current-day images strip metadata, earn exactly 10/20/40 XP and one streak day, preserve private/public projections, and reconcile retries/deletion/resubmission',
  );

  const cascade = await reserve(a.client, assignment);
  await upload(a.client, cascade);
  await rpc(a.client, 'finalize_submission', { submission_id: cascade.id });
  await execute(`delete from auth.users where id='${a.id}';`);
  const cascadeClean = await cleanupSubmissions(api.admin);
  assert(cascadeClean.removed >= 1);
  assert((await api.admin.storage.from(bucket).download(cascade.storage_path)).error);
  console.log('PASS: account cascade retains cleanup work until the physical object is removed');

  // Even a pre-authorized upload must not recreate a path after cascade/deletion.
  assert(
    (
      await api.admin.storage
        .from(bucket)
        .upload(s.storage_path, jpeg, { contentType: 'image/jpeg' })
    ).error,
  );
  assert((await api.admin.storage.from(bucket).download(s.storage_path)).error);
  console.log('PASS: commit-time guard rejects late objects after account cleanup');
} finally {
  for (const id of users) await execute(`delete from auth.users where id='${id}';`);
  await cleanupSubmissions(api.admin);
}
