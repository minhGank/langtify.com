begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
-- Test-only capacity for long streak histories. Production seed stays at 36;
-- valid completed concepts are intentionally never recycled by the selector.
create temporary table completion_pool as select gen_random_uuid() id from generate_series(1,120);
insert into public.vocabulary_concepts(id,concept_key,category,is_photographable)
 select id,'XP_FIXTURE_'||upper(replace(id::text,'-','')),'test',true from completion_pool;
insert into public.vocabulary_terms(concept_id,language_id,term,cefr_level,part_of_speech)
 select id,l,'Fixture '||id::text,'A2','noun' from completion_pool
 cross join unnest(array['00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002']::uuid[]) l;

-- Test-only server clock replacement, rolled back with every fixture.
create temporary table progress_clock(instant timestamptz);
insert into progress_clock values('2026-01-01 12:00:00+00');
create or replace function private.progress_time() returns timestamptz language sql volatile set search_path='' as $$select instant from pg_temp.progress_clock$$;
create function pg_temp.clock_at(stamp timestamptz) returns void language sql as $$update pg_temp.progress_clock set instant=stamp$$;
create function pg_temp.photo(day date,slot_name text default 'review') returns uuid language plpgsql as $$
declare c uuid; s public.submissions; o storage.objects; finalization_time timestamptz;
begin
 select id into c from public.daily_challenges where user_id=auth.uid() and local_challenge_date=day;
 if c is null then
  insert into public.daily_challenges(user_id,user_language_profile_id,created_at)
   select user_id,id,day::timestamp at time zone timezone from public.user_language_profiles where user_id=auth.uid() returning id into c;
  perform private.assign_challenge_word(c,'review'); perform private.assign_challenge_word(c,'target'); perform private.assign_challenge_word(c,'stretch');
 end if;
 -- Admit this legacy daily fixture on its actual assignment date, then restore
 -- the independent finalization clock to exercise interrupted-upload recovery.
 finalization_time:=private.progress_time();
 perform pg_temp.clock_at((day::timestamp+interval '12 hours') at time zone (select timezone from public.user_language_profiles where user_id=auth.uid()));
 s:=public.reserve_submission((select id from public.daily_challenge_words where daily_challenge_id=c and slot=slot_name and replaced_at is null));
 perform pg_temp.clock_at(finalization_time);
 if s.status='completed' then perform public.finalize_submission(s.id); return s.id; end if;
 insert into storage.objects(bucket_id,name,owner_id,version,metadata) values('challenge-submissions',s.storage_path,s.user_id::text,'xp-fixture','{"mimetype":"image/jpeg","size":100}') returning * into o;
 -- Metadata fixture only. Real byte verification is exercised by Auth/Storage integration.
 perform public.attest_submission_photo(s.id,s.user_id,o.id,o.version,repeat('a',64),16,16);
 perform public.finalize_submission(s.id);
 return s.id;
end;
$$;
create function pg_temp.erase(sid uuid) returns void language plpgsql as $$
begin
 perform public.begin_submission_deletion(sid);
 perform set_config('storage.allow_delete_query','true',true);
 delete from storage.objects where name=(select storage_path from public.submissions where id=sid);
 perform public.finish_submission_deletion(sid);
end;
$$;
insert into auth.users(id,email) values('55000000-0000-4000-8000-000000000001','xp_a@example.test'),('55000000-0000-4000-8000-000000000002','xp_b@example.test');
select set_config('request.jwt.claim.sub','55000000-0000-4000-8000-000000000001',true);
select public.complete_onboarding('xp_a','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','B1','UTC');
select is(public.get_my_progress()->>'active_days','0','New account has zero active days');
select is(public.get_my_progress()->>'words_practiced','0','New account has zero practiced concepts');
create temporary table journey_photos(label text,id uuid);
insert into journey_photos values('first',pg_temp.photo('2026-01-01'));
select is(public.get_my_progress()->>'active_days','1','Finalized photo records one day');
select is(public.get_my_progress()->>'words_practiced','1','Finalized concept records one word');
select is(public.get_my_progress()->>'day_streak','1','First successful day starts streak');
select pg_temp.photo('2026-01-01');
select is(public.get_my_progress()->>'words_practiced','1','Finalization retry is idempotent');
insert into journey_photos values('second',pg_temp.photo('2026-01-01','target'));
select is(public.get_my_progress()->>'active_days','1','Two photos share one calendar day');
select is(public.get_my_progress()->>'words_practiced','2','Distinct concepts counted once');
select pg_temp.erase((select id from journey_photos where label='first'));
select pg_temp.erase((select id from journey_photos where label='second'));
select is(public.get_my_progress()->>'active_days','1','Photo deletion preserves active days');
select is(public.get_my_progress()->>'words_practiced','2','Photo deletion preserves words practiced');
select is(public.get_my_progress()->>'day_streak','1','Photo deletion preserves new streak');
select is(public.get_my_progress()->>'current_streak','0','Legacy reversible streak remains unchanged');
select is(public.get_my_progress()->>'total_xp','0','Legacy XP reversals remain unchanged');
select pg_temp.clock_at('2026-01-02 23:59:59+00');
select is(public.get_my_progress()->>'day_streak','1','Yesterday streak remains through current day');
select pg_temp.clock_at('2026-01-03 00:00:00+00');
select is(public.get_my_progress()->>'day_streak','0','Missing an entire day breaks streak');
insert into journey_photos values('restart',pg_temp.photo('2026-01-03'));
select is(public.get_my_progress()->>'day_streak','1','Streak restarts after gap');
select is(public.get_my_progress()->>'active_days','2','Lifetime days never reset with streak');
select pg_temp.clock_at('2026-01-04 12:00:00+00');
insert into journey_photos values('next',pg_temp.photo('2026-01-04'));
select is(public.get_my_progress()->>'day_streak','2','Consecutive calendar dates extend streak');
select throws_ok($$update private.practice_days set local_date=local_date+1 where user_id=auth.uid()$$,'23514','practice_day_immutable','Activity dates cannot be rewritten');
select throws_ok($$delete from private.practice_days where user_id=auth.uid()$$,'23514','practice_day_immutable','Owner activity cannot be erased by ordinary maintenance');
-- Freeze dates when timezone changes. Future local dates do not inflate today's streak.
select public.complete_onboarding('xp_a','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','B1','America/Los_Angeles');
select pg_temp.clock_at('2026-01-04 00:30:00+00');
select is(public.get_my_progress()->>'local_date','2026-01-03','Read uses saved account timezone');
select is(public.get_my_progress()->>'active_days','3','Timezone change preserves frozen day identities');
create temporary table frozen_practice as select * from private.practice_days where user_id=auth.uid();
select public.update_learning_preferences_timezone('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','B1','America/Los_Angeles',true);
select is(public.sync_device_timezone('America/Los_Angeles','Pacific/Auckland'),true,'Automatic travel timezone accepted');
select is((select jsonb_agg(to_jsonb(d) order by local_date) from private.practice_days d where user_id=auth.uid()),(select jsonb_agg(to_jsonb(d) order by local_date) from frozen_practice d),'Automatic travel never rewrites recorded practice dates');
select public.update_learning_preferences_timezone('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','B1','America/Los_Angeles',false);

select is(public.get_my_progress()->>'day_streak','1','Future day is excluded from current streak');
select set_config('request.jwt.claim.sub','55000000-0000-4000-8000-000000000002',true);
select public.complete_onboarding('xp_b','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','B1','UTC');
set local role authenticated;
select is(public.get_my_progress()->>'active_days','0','RPC cannot read another owner activity');
select is(public.get_my_progress()->>'words_practiced','0','RPC cannot read another owner concepts');
reset role;
select ok((select relrowsecurity from pg_class where oid='private.practice_days'::regclass),'Activity table enables RLS');
select ok(not has_table_privilege(role,'private.practice_days',permission),role||' cannot '||permission||' activity')
 from unnest(array['anon','authenticated','service_role']) role cross join unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) permission;
select ok(not has_function_privilege(role,'private.learning_journey(uuid,date)','EXECUTE'),role||' cannot supply an arbitrary owner') from unnest(array['anon','authenticated','service_role']) role;
select ok(not has_function_privilege('anon','public.get_my_progress(uuid)','EXECUTE'),'Anonymous progress denied');
select ok(has_function_privilege('authenticated','public.get_my_progress(uuid)','EXECUTE'),'Existing authenticated RPC grant retained');
select ok(has_function_privilege('service_role','public.get_my_progress(uuid)','EXECUTE'),'Existing service RPC grant retained');
select set_config('request.jwt.claim.sub','55000000-0000-4000-8000-000000000001',true);
select lives_ok($$delete from auth.users where id=auth.uid()$$,'Account deletion cascades immutable practice days');
select is((select count(*) from private.practice_days where user_id='55000000-0000-4000-8000-000000000001'),0::bigint,'Account deletion removes personal activity');

-- Historical completions use their actual completion day, never assignment day.
select set_config('request.jwt.claim.sub','55000000-0000-4000-8000-000000000002',true);
select public.complete_onboarding('xp_b','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','B1','Europe/Paris');
insert into public.daily_challenges(user_id,user_language_profile_id,created_at)
 select user_id,id,'2026-03-20 12:00:00+00' from public.user_language_profiles where user_id=auth.uid();
select private.assign_challenge_word(c.id,slot) from public.daily_challenges c cross join unnest(array['review','target','stretch']) slot where c.user_id=auth.uid();
create function pg_temp.history(slot_name text) returns uuid language plpgsql as $$
declare s public.submissions;o storage.objects;
begin
 s:=public.reserve_historical_submission((select w.id from public.daily_challenge_words w join public.daily_challenges c on c.id=w.daily_challenge_id where c.user_id=auth.uid() and w.slot=slot_name));
 insert into storage.objects(bucket_id,name,owner_id,version,metadata) values('challenge-submissions',s.storage_path,s.user_id::text,'journey-history','{"mimetype":"image/jpeg","size":100}') returning * into o;
 perform public.attest_submission_photo(s.id,s.user_id,o.id,o.version,repeat('a',64),16,16);
 perform public.finalize_submission(s.id);
 return s.id;
end $$;
select pg_temp.clock_at('2026-03-28 22:59:00+00');
select public.reserve_historical_submission((select w.id from public.daily_challenge_words w join public.daily_challenges c on c.id=w.daily_challenge_id where c.user_id=auth.uid() and w.slot='review'));
select is(public.get_my_progress()->>'active_days','0','Pending reservation earns no activity');
select throws_ok($$select public.finalize_submission((select id from public.submissions where user_id=auth.uid() and status='pending'))$$,'23514','photo_not_uploaded','Unverified upload cannot earn activity');
select is(public.get_my_progress()->>'words_practiced','0','Failed finalization earns no concept credit');
select pg_temp.history('review');
select is(public.get_my_progress()->>'local_date','2026-03-28','Before local midnight');
select is(public.get_my_progress()->>'active_days','1','Historical completion counts actual date');
select ok(not exists(select 1 from private.practice_days where user_id=auth.uid() and local_date='2026-03-20'),'Historical capture never backdates to assignment');
select pg_temp.clock_at('2026-03-28 23:01:00+00');
select pg_temp.history('target');
select is(public.get_my_progress()->>'day_streak','2','Local midnight counts a new consecutive date');
select pg_temp.clock_at('2026-03-29 01:01:00+00');
select pg_temp.clock_at('2026-03-30 12:00:00+00');
create function pg_temp.fail_journey_xp() returns trigger language plpgsql as $$begin raise exception 'journey_test_failure';end$$;
create trigger journey_test_failure before insert on public.xp_events for each row execute function pg_temp.fail_journey_xp();
select throws_ok($$select pg_temp.history('stretch')$$,'P0001','journey_test_failure','Late transaction failure rolls back finalization');
select is(public.get_my_progress()->>'words_practiced','2','Rolled-back concept credit is absent');
select is(public.get_my_progress()->>'active_days','2','Rolled-back activity creates no extra day');
drop trigger journey_test_failure on public.xp_events;
select pg_temp.clock_at('2026-03-29 01:01:00+00');
select pg_temp.history('stretch');
select is(public.get_my_progress()->>'active_days','2','Spring DST transition does not create another day');
select is(public.get_my_progress()->>'words_practiced','3','Three historical concepts counted independently of days');
select is(public.get_my_progress()->>'current_streak','0','Historical practice still does not award old daily streak bonuses');
select public.complete_onboarding('xp_b','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','B1','America/Toronto');
select is(public.get_my_progress()->>'words_practiced','3','Language switching preserves semantic count');

select pg_temp.clock_at('2026-04-02 12:00:00+00');
select pg_temp.photo('2026-04-01');
select ok(exists(select 1 from private.practice_days where user_id=auth.uid() and local_date='2026-04-02'),'Interrupted daily upload counts finalization day');
select ok(not exists(select 1 from private.practice_days where user_id=auth.uid() and local_date='2026-04-01'),'Interrupted upload does not backdate activity');
select is(public.get_my_progress()->>'active_days','3','Interrupted completion adds one real activity day');
select * from finish();
rollback;
