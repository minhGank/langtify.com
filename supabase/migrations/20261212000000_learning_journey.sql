-- Add durable practice-day facts; keep all legacy XP and daily-award semantics.
begin;
lock table public.profiles in exclusive mode;
lock table public.submissions in share row exclusive mode;

-- Backfill exactly once: replay must not reinterpret old timestamps after travel.
do $$begin
  if to_regclass('private.practice_days') is null then
    -- If trusted maintenance removed every completion source for an assignment,
    -- do not silently invent its activity date from an XP reconciliation timestamp.
    if exists(select 1 from public.xp_events e
      where e.event_type='WORD_COMPLETED' and e.amount>0
      and not exists(select 1 from private.word_completions w
        where w.user_id=e.user_id and e.source_key='word:'||w.assignment_id::text)
      and not exists(select 1 from private.historical_captures h
        where h.user_id=e.user_id and e.source_key='word:'||h.assignment_id::text)
    ) then raise exception 'practice_day_history_requires_review'; end if;
    create table private.practice_days (
      user_id uuid not null references public.profiles(id) on delete cascade,
      local_date date not null check(isfinite(local_date)),
      primary key(user_id,local_date)
    );
    insert into private.practice_days(user_id,local_date)
      select user_id,local_date from private.qualified_days_seen
      union select user_id,local_date from private.word_completions
      union select h.user_id,(h.captured_at at time zone l.timezone)::date
        from private.historical_captures h
        join public.user_language_profiles l on l.user_id=h.user_id
      on conflict do nothing;
  end if;
end $$;
alter table private.practice_days enable row level security;
revoke all on private.practice_days from public,anon,authenticated,service_role;

create or replace function private.remember_practice_day() returns trigger
language plpgsql security definer set search_path='' as $$
declare day date; zone text;
begin
  if tg_table_name='word_completions' then
    day:=new.local_date;
  else
    select timezone into strict zone from public.user_language_profiles where user_id=new.user_id;
    day:=(new.captured_at at time zone zone)::date;
  end if;
  insert into private.practice_days(user_id,local_date) values(new.user_id,day)
    on conflict do nothing;
  return new;
end $$;
drop trigger if exists remember_practice_day on private.word_completions;
create trigger remember_practice_day after insert on private.word_completions
  for each row execute function private.remember_practice_day();
drop trigger if exists remember_practice_day on private.historical_captures;
create trigger remember_practice_day after insert on private.historical_captures
  for each row execute function private.remember_practice_day();

create or replace function private.preserve_practice_day() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' or exists(select 1 from public.profiles where id=old.user_id) then
    raise exception using errcode='23514',message='practice_day_immutable';
  end if;
  return old;
end $$;
drop trigger if exists preserve_practice_day on private.practice_days;
create trigger preserve_practice_day before update or delete on private.practice_days
  for each row execute function private.preserve_practice_day();

create or replace function private.learning_journey(owner_id uuid,today date) returns jsonb
language sql stable security definer set search_path='' as $$
  with days as (
    select local_date,local_date-(row_number() over(order by local_date))::integer as island
    from private.practice_days where user_id=owner_id and local_date<=today
  ), runs as (
    select min(local_date) start_day,max(local_date) end_day,count(*) days
    from days group by island
  ) select jsonb_build_object(
    'active_days',(select count(*) from private.practice_days where user_id=owner_id),
    'day_streak',coalesce((select days from runs where end_day>=today-1 order by end_day desc limit 1),0),
    'words_practiced',(select count(*) from private.completed_concepts where user_id=owner_id));
$$;
revoke all on function private.remember_practice_day(),private.preserve_practice_day(),
  private.learning_journey(uuid,date) from public,anon,authenticated,service_role;

-- Preserve the RPC signature, legacy payload, owner locks and existing ACL.
create or replace function public.get_my_progress(challenge_id uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare caller uuid:=auth.uid(); zone text; today date; xp bigint; current_days integer:=0; longest integer:=0; completed integer:=0; challenge uuid:=challenge_id;
begin
  perform 1 from public.profiles where id=caller and onboarding_completed_at is not null for update;
  if not found then raise exception using errcode='42501',message='onboarding_required'; end if;
  select timezone into strict zone from public.user_language_profiles where user_id=caller;
  today:=(private.progress_time() at time zone zone)::date;
  if challenge is not null and not exists(select 1 from public.daily_challenges c where c.id=challenge and c.user_id=caller) then
    raise exception using errcode='42501',message='challenge_unavailable'; end if;
  if challenge is null then select c.id into challenge from public.daily_challenges c where c.user_id=caller and c.local_challenge_date=today; end if;
  select count(*) into completed from private.word_completions w where w.user_id=caller and w.challenge_id=challenge and w.revoked_at is null;
  select coalesce(sum(amount),0) into xp from public.xp_events where user_id=caller;
  select coalesce(max(days),0) into longest from private.progress_runs(caller);
  select coalesce(max(least(r.end_day,today)-r.start_day+1),0) into current_days
    from private.progress_runs(caller) r where r.start_day<=today and r.end_day>=today-1;
  return private.learning_journey(caller,today)||private.level_progress(xp)||jsonb_build_object('user_id',caller,'local_date',today,'timezone',zone,'challenge_id',challenge,
    'completed_words',completed,'total_xp',xp,'current_streak',current_days,'longest_streak',longest,
    'total_words_completed',(select count(*) from private.word_completions where user_id=caller and revoked_at is null),
    'total_challenges_completed',(select count(*) from (select w.challenge_id from private.word_completions w
      where w.user_id=caller and w.revoked_at is null group by w.challenge_id having count(*)=3) full_challenges));
end;
$$;

-- Existing reminder type now follows the displayed day streak. Preserve all
-- locking, opt-in, session binding and one-provider-attempt authority.
create or replace function public.claim_notification_attempts(batch_size integer default 50) returns jsonb
language plpgsql security definer set search_path='' as $$
declare candidate record;candidate_ids uuid[];p public.notification_preferences;zone text;instant timestamptz;day date;
 payload jsonb;words text[];cid uuid;run_days integer;device private.push_installations;attempt_id uuid;items jsonb:='[]'::jsonb;before_items jsonb;n integer:=0;before_count integer;failures integer:=0;next_due timestamptz;old_claims text;old_sub text;
begin
 if batch_size is null or batch_size not between 1 and 50 then raise exception using errcode='22023',message='invalid_notification_batch';end if;
 if not pg_try_advisory_xact_lock(101018001) then return jsonb_build_object('attempts','[]'::jsonb,'failed',0);end if;
 old_claims:=current_setting('request.jwt.claims',true);old_sub:=current_setting('request.jwt.claim.sub',true);
 -- Acquire the whole bounded batch's upstream lifecycle locks before holding
 -- any preference rows. Otherwise B preferences -> A profile -> A installation
 -- -> B preferences can cycle with cross-account registration and authorization.
 select array_agg(d.user_id order by d.next_check_at,d.user_id) into candidate_ids
 from (select user_id,next_check_at from public.notification_preferences
       where enabled and next_check_at<=now() order by next_check_at,user_id limit batch_size) d;
 perform 1 from auth.users where id=any(candidate_ids) order by id for key share;
 perform 1 from public.profiles where id=any(candidate_ids) order by id for update;
 perform 1 from public.user_language_profiles where user_id=any(candidate_ids) order by user_id for update;
 for candidate in select user_id from unnest(candidate_ids) with ordinality u(user_id,ord) order by ord loop
  before_count:=n;before_items:=items;
  begin
   -- Match challenge/settings/lifecycle order: profile, learning, preferences.
   perform 1 from auth.users where id=candidate.user_id for key share;
   perform 1 from public.profiles where id=candidate.user_id for update;
   select timezone into zone from public.user_language_profiles where user_id=candidate.user_id for update;
   select * into p from public.notification_preferences where user_id=candidate.user_id for update;
   instant:=clock_timestamp();day:=(instant at time zone zone)::date;
   if p.enabled and zone is not null and exists(select 1 from auth.users u join public.profiles pr on pr.id=u.id where u.id=p.user_id and u.deleted_at is null and (u.banned_until is null or u.banned_until<=instant) and pr.onboarding_completed_at is not null)
    and exists(select 1 from private.push_installations i join auth.sessions s on s.id=i.session_id and s.user_id=i.user_id where i.user_id=p.user_id and i.token is not null and (s.not_after is null or s.not_after>instant)) then
    -- The binding is snapshotted for admission. Revocation after commit cannot
    -- retract a network/OS message already in flight.
    select i.* into device from private.push_installations i
    join auth.sessions s on s.id=i.session_id and s.user_id=i.user_id
    where i.user_id=p.user_id and i.token is not null and (s.not_after is null or s.not_after>instant)
    order by i.updated_at desc,i.id desc limit 1;
    if device.id is null then continue;end if;
    if p.daily_words and instant>=((day+p.daily_time) at time zone zone) and not exists(select 1 from private.notification_deliveries where user_id=p.user_id and kind='DAILY_WORDS' and local_date=day) then
     -- Delegate generation to the audited Auth-derived implementation; this RPC
     -- is service-only and restores the transaction's identity afterward.
     perform set_config('request.jwt.claim.sub',p.user_id::text,true);
     perform set_config('request.jwt.claims',jsonb_build_object('sub',p.user_id)::text,true);
     payload:=public.get_or_create_today_challenge();cid:=(payload->'challenge'->>'id')::uuid;
     if (payload->'challenge'->>'local_challenge_date')::date<>day or (clock_timestamp() at time zone zone)::date<>day then raise exception 'notification_day_changed';end if;
     select array_agg(w->>'target_term' order by ord) into words from jsonb_array_elements(payload->'words') with ordinality e(w,ord);
     if cardinality(words)<>3 or array_position(words,null) is not null then raise exception 'incomplete_notification_challenge';end if;
     insert into private.notification_deliveries(user_id,kind,local_date,timezone,challenge_id,title,body,words,state,blocked_reason,attempt_started_at,installation_id,installation_revision,token_hash)
      values(p.user_id,'DAILY_WORDS',day,zone,cid,'Today''s 3 words are ready',array_to_string(words,' · ')||E'\nOpen Langtify and find them in your day.',words,'attempting',null,clock_timestamp(),device.id,device.revision,encode(extensions.digest(device.token,'sha256'),'hex'))
      on conflict do nothing returning id into attempt_id;
     if found then
      items:=items||jsonb_build_array(private.notification_attempt_payload(attempt_id,device.token));
      n:=n+1;
     end if;
    end if;
    if p.streak_reminder and instant>=((day+p.streak_time) at time zone zone) and not exists(select 1 from private.practice_days where user_id=p.user_id and local_date=day) then
     run_days:=(private.learning_journey(p.user_id,day)->>'day_streak')::integer;
     if run_days>0 then
      insert into private.notification_deliveries(user_id,kind,local_date,timezone,title,body,state,blocked_reason,attempt_started_at,installation_id,installation_revision,token_hash)
       values(p.user_id,'STREAK_AT_RISK',day,zone,'Keep your '||run_days||'-day streak alive','Complete 1 word before today ends.','attempting',null,clock_timestamp(),device.id,device.revision,encode(extensions.digest(device.token,'sha256'),'hex'))
       on conflict do nothing returning id into attempt_id;
      if found then
       items:=items||jsonb_build_array(private.notification_attempt_payload(attempt_id,device.token));
       n:=n+1;
      end if;
     end if;
    end if;
   end if;
   next_due:=private.next_notification_check(zone,instant,case when p.daily_words then p.daily_time end,case when p.streak_reminder then p.streak_time end);
   update public.notification_preferences set next_check_at=coalesce(next_due,instant+interval '1 day') where user_id=candidate.user_id;
  exception when others then
   n:=before_count;items:=before_items;
   -- One insufficient catalog or invalid account cannot starve later users.
   update public.notification_preferences set next_check_at=now()+interval '15 minutes' where user_id=candidate.user_id;
   failures:=failures+1;
  end;
 end loop;
 perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);
 perform set_config('request.jwt.claims',coalesce(old_claims,''),true);
 return jsonb_build_object('attempts',items,'failed',failures);
end;$$;
create or replace function public.authorize_notification_attempt(notification_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare n private.notification_deliveries;device private.push_installations;p public.notification_preferences;zone text;instant timestamptz;
begin
 select * into n from private.notification_deliveries where id=notification_id;
 if not found or n.state<>'attempting' or n.send_authorized_at is not null then return false;end if;
 perform 1 from auth.users where id=n.user_id for key share;
 perform 1 from public.profiles where id=n.user_id for update;
 select timezone into zone from public.user_language_profiles where user_id=n.user_id for update;
 select * into device from private.push_installations where id=n.installation_id for update;
 select * into p from public.notification_preferences where user_id=n.user_id for update;
 select * into n from private.notification_deliveries where id=notification_id for update;
 instant:=clock_timestamp();
 if not found or n.state<>'attempting' or n.send_authorized_at is not null then return false;end if;
 if not coalesce(p.enabled and zone=n.timezone and (instant at time zone zone)::date=n.local_date
  and device.user_id=n.user_id and device.revision=n.installation_revision
  and encode(extensions.digest(device.token,'sha256'),'hex')=n.token_hash
  and exists(select 1 from auth.sessions s where s.id=device.session_id and s.user_id=n.user_id and (s.not_after is null or s.not_after>instant))
  and exists(select 1 from auth.users u join public.profiles pr on pr.id=u.id where u.id=n.user_id and u.deleted_at is null and (u.banned_until is null or u.banned_until<=instant) and pr.onboarding_completed_at is not null)
  and ((n.kind='DAILY_WORDS' and p.daily_words and instant>=((n.local_date+p.daily_time) at time zone zone))
    or (n.kind='STREAK_AT_RISK' and p.streak_reminder and instant>=((n.local_date+p.streak_time) at time zone zone)
      and not exists(select 1 from private.practice_days where user_id=n.user_id and local_date=n.local_date)
      and exists(select 1 from private.practice_days where user_id=n.user_id and local_date=n.local_date-1))),false) then return false;end if;
 update private.notification_deliveries set send_authorized_at=instant where id=n.id;
 return true;
end;$$;

commit;
