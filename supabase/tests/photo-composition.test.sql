begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
insert into auth.users(id,email) values
 ('35000000-0000-4000-8000-000000000001','composition_a@example.test'),
 ('35000000-0000-4000-8000-000000000002','composition_b@example.test');
select set_config('request.jwt.claim.sub','35000000-0000-4000-8000-000000000001',true);
select public.complete_onboarding('composition_a','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','B1','UTC');
select public.get_or_create_today_challenge();
create temporary table copy_fixture as select (public.reserve_submission((select w.id from public.daily_challenge_words w join public.daily_challenges c on c.id=w.daily_challenge_id where c.user_id=auth.uid() and w.replaced_at is null order by w.id limit 1))).*;
select is((select photo_copy_revision from copy_fixture),0,'Existing/photo-only defaults have revision zero');
select is((select photo_title from copy_fixture),null::text,'Title is optional');
select ok(not has_function_privilege(role,'public.set_submission_copy(uuid,integer,text,text)','execute'),role||' cannot write copy') from unnest(array['anon','service_role']) role;
select ok(not has_function_privilege(role,'public.get_submission_copy(uuid[])','execute'),role||' cannot read copy') from unnest(array['anon','service_role']) role;
select ok(not has_column_privilege('authenticated','public.submissions',col,'UPDATE'),'No raw client write to '||col) from unnest(array['photo_title','photo_description','photo_copy_revision']) col;
select is((public.set_submission_copy((select id from copy_fixture),0,'  Une promenade  ',E'  Je me promène.\r\nIl fait beau.  ')).photo_title,'Une promenade','Trims optional title');
select is((select photo_description from public.submissions where id=(select id from copy_fixture)),E'Je me promène.\nIl fait beau.','Normalizes description line endings');
select is((public.set_submission_copy((select id from copy_fixture),0,'Une promenade',E'Je me promène.\nIl fait beau.')).photo_copy_revision,1,'Lost acknowledgement replay is idempotent');
select throws_ok($$select public.set_submission_copy((select id from copy_fixture),0,'Different',null)$$,'40001','photo_copy_conflict','Stale draft cannot overwrite text');
select throws_ok($$select public.set_submission_copy((select id from copy_fixture),1,repeat('x',81),null)$$,'23514',null,'Title bounded');
select throws_ok($$select public.set_submission_copy((select id from copy_fixture),1,null,repeat('x',1001))$$,'23514',null,'Description bounded');
select throws_ok($$select public.set_submission_copy((select id from copy_fixture),1,E'x\ty',null)$$,'23514',null,'Control characters rejected');
select is(public.get_my_progress()->>'active_days','0','Writing text is not a successful photo');
select is(public.get_my_progress()->>'total_xp','0','Writing text never awards XP');
select is(public.get_submission_copy(array[(select id from copy_fixture)]),'[]'::jsonb,'Pending copy is never publicly projected');
select set_config('request.jwt.claim.sub','35000000-0000-4000-8000-000000000002',true);
select public.complete_onboarding('composition_b','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','B1','UTC');
select throws_ok($$select public.set_submission_copy((select id from copy_fixture),1,'Stolen',null)$$,'42501',null,'Another user cannot write copy');
select set_config('request.jwt.claim.sub','35000000-0000-4000-8000-000000000001',true);
-- Fixture metadata only; real byte/Storage verification is in the integration suite.
insert into storage.objects(bucket_id,name,owner_id,version,metadata)
 select 'challenge-submissions',storage_path,user_id::text,'copy-test','{"mimetype":"image/jpeg","size":100}' from copy_fixture;
select public.attest_submission_photo(s.id,s.user_id,o.id,o.version,repeat('a',64),16,16)
 from copy_fixture s join storage.objects o on o.name=s.storage_path;
select public.finalize_submission((select id from copy_fixture));
select is(public.get_submission_copy(array[(select id from copy_fixture)])->0->>'title','Une promenade','Owner reads persisted private copy');
select throws_ok($$select public.set_submission_copy((select id from copy_fixture),1,'After completion',null)$$,'23514','submission_unavailable','Completed copy cannot be mutated');
select throws_ok($$update public.submissions set photo_title='Bypass',photo_copy_revision=2 where id=(select id from copy_fixture)$$,'23514','photo_copy_immutable','Trigger guards trusted updates too');
select set_config('request.jwt.claim.sub','35000000-0000-4000-8000-000000000002',true);
select is(public.get_submission_copy(array[(select id from copy_fixture)]),'[]'::jsonb,'Other user cannot read private copy');
select set_config('request.jwt.claim.sub','35000000-0000-4000-8000-000000000001',true);
select public.set_submission_visibility((select id from copy_fixture),'public');
select set_config('request.jwt.claim.sub','35000000-0000-4000-8000-000000000002',true);
select is(jsonb_array_length(public.get_submission_copy(array[(select id from copy_fixture)])),1,'Eligible public copy readable');
select public.report_public_content((select id from copy_fixture),'submission','other','Text review fixture');
select throws_ok($$select public.get_moderation_report((select id from public.safety_reports where context_submission_id=(select id from copy_fixture) limit 1))$$,'42501','moderation_unavailable','Ordinary reporter cannot read moderator projection');
insert into public.user_blocks(blocker_user_id,blocked_user_id) values(auth.uid(),'35000000-0000-4000-8000-000000000001');
select is(public.get_submission_copy(array[(select id from copy_fixture)]),'[]'::jsonb,'Mutual blocking hides text too');
select throws_ok($$select public.get_submission_copy(array_fill(gen_random_uuid(),array[25]))$$,'22023','invalid_photo_copy_batch','Read batch bounded');
insert into private.moderators(user_id) values(auth.uid());
select is(public.get_moderation_report((select id from public.safety_reports where context_submission_id=(select id from copy_fixture) limit 1))->>'photo_title','Une promenade','Authorized report-scoped moderator can review text despite public block');
select * from finish();
rollback;
