begin;
-- Revision-bound capability: older installations must never receive unknown push types.
create table if not exists private.push_notification_capabilities (
 installation_id uuid primary key references private.push_installations(id) on delete cascade,
 installation_revision bigint not null check(installation_revision>0)
);
alter table private.push_notification_capabilities enable row level security;
revoke all on private.push_notification_capabilities from public,anon,authenticated,service_role;
create or replace function public.sync_push_installation_v2(installation_id uuid,installation_secret text,installation_revision bigint,push_token text default null,device_platform text default null) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform public.sync_push_installation(installation_id,installation_secret,installation_revision,push_token,device_platform);
 if exists(select 1 from private.push_installations i where i.id=installation_id and i.revision=installation_revision
   and i.secret_hash=encode(extensions.digest(installation_secret,'sha256'),'hex')
   and ((push_token is null and i.token is null) or(i.user_id=auth.uid() and i.session_id=nullif(auth.jwt()->>'session_id','')::uuid and i.token=push_token))) then
  if push_token is null then
   delete from private.push_notification_capabilities c where c.installation_id=sync_push_installation_v2.installation_id;
  else
   insert into private.push_notification_capabilities(installation_id,installation_revision) values(installation_id,installation_revision)
   on conflict on constraint push_notification_capabilities_pkey do update set installation_revision=excluded.installation_revision;
  end if;
 end if;
end;$$;
revoke all on function public.sync_push_installation_v2(uuid,text,bigint,text,text) from public,anon,authenticated,service_role;
-- Anonymous calls retain ONLY the existing secret-capability revocation path.
grant execute on function public.sync_push_installation_v2(uuid,text,bigint,text,text) to anon,authenticated;
-- Reuse durable attempts, session-bound installations, result/receipt handling.
-- One social push per category per saved local date; uncertain attempts are never resent.
alter table private.notification_deliveries add column if not exists inbox_id uuid;
-- Retain consumed attempt tombstones if the source actor/comment is later erased.
alter table private.notification_deliveries drop constraint if exists notification_deliveries_inbox_id_fkey;
alter table private.notification_deliveries drop constraint if exists notification_deliveries_kind_check;
alter table private.notification_deliveries add constraint notification_deliveries_kind_check check(kind in('DAILY_WORDS','STREAK_AT_RISK','FRIEND_REQUEST','POST_ACTIVITY','COMMENTS_REPLIES'));
alter table private.notification_deliveries drop constraint if exists notification_deliveries_check;
alter table private.notification_deliveries drop constraint if exists notification_delivery_source_v2;
alter table private.notification_deliveries add constraint notification_delivery_source_v2 check(
 (kind='DAILY_WORDS' and cardinality(words)=3 and challenge_id is not null and inbox_id is null)
 or(kind='STREAK_AT_RISK' and words is null and inbox_id is null)
 or(kind in('FRIEND_REQUEST','POST_ACTIVITY','COMMENTS_REPLIES') and words is null and challenge_id is null and inbox_id is not null));
create index if not exists notifications_social_due on public.in_app_notifications(created_at,user_id,id) where read_at is null and kind in('FRIEND_REQUEST','NEW_RATING','NEW_COMMENT','COMMENT_REPLY');
create unique index if not exists notification_social_source on private.notification_deliveries(inbox_id) where inbox_id is not null;

create or replace function private.social_push_allowed(viewer uuid,n public.in_app_notifications) returns boolean
language sql stable security definer set search_path='' as $$
 select n.read_at is null and n.created_at>clock_timestamp()-interval '24 hours' and private.in_app_notification_visible_v2(viewer,n)
 and exists(select 1 from public.notification_preferences p where p.user_id=viewer and p.enabled and case n.kind
 when 'FRIEND_REQUEST' then p.push_friend_requests and p.friend_requests
 when 'NEW_RATING' then p.push_post_activity and p.post_activity
 when 'NEW_COMMENT' then p.push_comments_replies and p.comments_replies
 when 'COMMENT_REPLY' then p.push_comments_replies and p.comments_replies else false end);
$$;
create or replace function private.social_push_kind(event_kind text) returns text language sql immutable set search_path='' as $$
 select case event_kind when 'FRIEND_REQUEST' then 'FRIEND_REQUEST' when 'NEW_RATING' then 'POST_ACTIVITY' when 'NEW_COMMENT' then 'COMMENTS_REPLIES' when 'COMMENT_REPLY' then 'COMMENTS_REPLIES' end;
$$;
create or replace function public.claim_social_notification_attempts(batch_size integer default 10) returns jsonb
language plpgsql security definer set search_path='' as $$
declare ids uuid[];viewer uuid;zone text;day date;instant timestamptz;n public.in_app_notifications;device private.push_installations;attempt_id uuid;items jsonb:='[]'::jsonb;
begin
 if batch_size is null or batch_size not between 1 and 10 then raise exception using errcode='22023',message='invalid_notification_batch';end if;
 if not pg_try_advisory_xact_lock(101018002) then return jsonb_build_object('attempts',items,'failed',0);end if;
 select array_agg(c.user_id order by c.oldest,c.user_id) into ids from(
 select ev.user_id,min(ev.created_at) oldest from public.in_app_notifications ev join public.user_language_profiles l on l.user_id=ev.user_id
 where exists(select 1 from private.push_installations pi join private.push_notification_capabilities pc on pc.installation_id=pi.id and pc.installation_revision=pi.revision join auth.sessions ps on ps.id=pi.session_id and ps.user_id=pi.user_id where pi.user_id=ev.user_id and pi.token is not null and (ps.not_after is null or ps.not_after>clock_timestamp()))
 and ev.read_at is null and ev.created_at>clock_timestamp()-interval '24 hours' and ev.kind in('FRIEND_REQUEST','NEW_RATING','NEW_COMMENT','COMMENT_REPLY') and private.social_push_allowed(ev.user_id,ev)
 and not exists(select 1 from private.notification_deliveries d where d.inbox_id=ev.id or(d.user_id=ev.user_id and d.kind=private.social_push_kind(ev.kind) and d.local_date=(clock_timestamp() at time zone l.timezone)::date))
 and not exists(select 1 from private.notification_deliveries d where d.user_id=ev.user_id and d.inbox_id is not null and d.attempt_started_at>clock_timestamp()-interval '15 minutes')
 group by ev.user_id order by oldest,ev.user_id limit batch_size)c;
 -- Stage all Auth/profile/learning locks before any installation/preferences, just like daily claims.
 perform 1 from auth.users where id=any(ids) order by id for key share;
 perform 1 from public.profiles where id=any(ids) order by id for update;
 perform 1 from public.user_language_profiles where user_id=any(ids) order by user_id for update;
 for viewer in select unnest(ids) loop
  select timezone into zone from public.user_language_profiles where user_id=viewer;
  perform 1 from public.notification_preferences where user_id=viewer for update;
  instant:=clock_timestamp();day:=(instant at time zone zone)::date;
  select * into n from public.in_app_notifications e where e.user_id=viewer and private.social_push_allowed(viewer,e)
   and not exists(select 1 from private.notification_deliveries d where d.inbox_id=e.id or(d.user_id=viewer and d.kind=private.social_push_kind(e.kind) and d.local_date=day))
   and not exists(select 1 from private.notification_deliveries d where d.user_id=viewer and d.inbox_id is not null and d.attempt_started_at>instant-interval '15 minutes')
   order by e.created_at,e.id limit 1;
  if n.id is null or zone is null then continue;end if;
  select i.* into device from private.push_installations i join private.push_notification_capabilities pc on pc.installation_id=i.id and pc.installation_revision=i.revision join auth.sessions s on s.id=i.session_id and s.user_id=i.user_id
   where i.user_id=viewer and i.token is not null and (s.not_after is null or s.not_after>instant) order by i.updated_at desc,i.id desc limit 1;
  if device.id is null then continue;end if;
  insert into private.notification_deliveries(user_id,kind,local_date,timezone,inbox_id,title,body,state,blocked_reason,attempt_started_at,installation_id,installation_revision,token_hash)
  values(viewer,private.social_push_kind(n.kind),day,zone,n.id,'New activity in Langtify','Open Langtify to see your updates.','attempting',null,instant,device.id,device.revision,encode(extensions.digest(device.token,'sha256'),'hex')) on conflict do nothing returning id into attempt_id;
  if found then items:=items||jsonb_build_array(private.notification_attempt_payload(attempt_id,device.token));end if;
 end loop;
 return jsonb_build_object('attempts',items,'failed',0);
end;$$;
create or replace function private.authorize_social_notification_attempt(notification_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare d private.notification_deliveries;n public.in_app_notifications;i private.push_installations;zone text;instant timestamptz;owner_id uuid;parent_author uuid;
begin
 select * into d from private.notification_deliveries where id=notification_id;
 if not found or d.inbox_id is null or d.state<>'attempting' or d.send_authorized_at is not null then return false;end if;
 select * into n from public.in_app_notifications where id=d.inbox_id;
 select user_id into owner_id from public.submissions where id=n.submission_id;
 select parent.author_user_id into parent_author from public.submission_comments c join public.submission_comments parent on parent.id=c.parent_comment_id where c.id=n.comment_id;
 -- Admission serializes against blocks, comment removal, ratings, post visibility and account erasure.
 perform private.lock_social_users(array[d.user_id,n.actor_user_id,owner_id,parent_author]);
 perform 1 from public.profiles where id=d.user_id for update;
 select timezone into zone from public.user_language_profiles where user_id=d.user_id for update;
 select * into i from private.push_installations where id=d.installation_id for update;
 perform 1 from public.notification_preferences where user_id=d.user_id for update;
 perform 1 from public.submissions where id=n.submission_id for update;
 select * into n from public.in_app_notifications where id=d.inbox_id for update;
 select * into d from private.notification_deliveries where id=notification_id for update;
 instant:=clock_timestamp();
 if not coalesce(d.state='attempting' and d.send_authorized_at is null and zone=d.timezone and (instant at time zone zone)::date=d.local_date
 and private.social_push_allowed(d.user_id,n) and d.kind=private.social_push_kind(n.kind)
 and exists(select 1 from private.push_notification_capabilities pc where pc.installation_id=i.id and pc.installation_revision=i.revision)
 and i.user_id=d.user_id and i.revision=d.installation_revision and encode(extensions.digest(i.token,'sha256'),'hex')=d.token_hash
 and exists(select 1 from auth.sessions s where s.id=i.session_id and s.user_id=d.user_id and (s.not_after is null or s.not_after>instant)),false) then return false;end if;
 update private.notification_deliveries set send_authorized_at=instant where id=d.id;
 return true;
end;$$;
create or replace function private.notification_attempt_payload(attempt uuid,push_token text) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('id',n.id,'token',push_token,'title',n.title,'body',n.body,
  'type',n.kind,'userId',n.user_id,'notificationId',n.inbox_id,
  'expiresAt',extract(epoch from ((n.local_date+1)::timestamp at time zone n.timezone))::bigint)
 from private.notification_deliveries n where n.id=attempt;
$$;
create or replace function public.authorize_notification_attempt(notification_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare n private.notification_deliveries;device private.push_installations;p public.notification_preferences;zone text;instant timestamptz;
begin
 select * into n from private.notification_deliveries where id=notification_id;
 if not found or n.state<>'attempting' or n.send_authorized_at is not null then return false;end if;
 if n.inbox_id is not null then return private.authorize_social_notification_attempt(notification_id);end if;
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

revoke all on function private.social_push_allowed(uuid,public.in_app_notifications),private.social_push_kind(text),private.authorize_social_notification_attempt(uuid) from public,anon,authenticated,service_role;
revoke all on function public.claim_social_notification_attempts(integer) from public,anon,authenticated,service_role;
grant execute on function public.claim_social_notification_attempts(integer) to service_role;
commit;
