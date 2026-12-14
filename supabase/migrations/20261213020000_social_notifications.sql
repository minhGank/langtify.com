begin;
-- Friendship is independent of following and never grants access to private photos.
create table if not exists public.friend_requests (
 id uuid primary key default gen_random_uuid(),
 requester_id uuid not null references auth.users(id) on delete cascade,
 recipient_id uuid not null references auth.users(id) on delete cascade,
 request_key uuid not null,
 state text not null default 'pending' check(state in('pending','accepted','declined','cancelled','removed')),
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 check(requester_id<>recipient_id),unique(requester_id,request_key)
);
create unique index if not exists friend_pair_live on public.friend_requests(least(requester_id,recipient_id),greatest(requester_id,recipient_id)) where state in('pending','accepted');
create index if not exists friend_request_recipient on public.friend_requests(recipient_id,created_at desc,id desc);
create index if not exists friend_request_requester on public.friend_requests(requester_id,created_at desc,id desc);
alter table public.friend_requests enable row level security;
revoke all on public.friend_requests from public,anon,authenticated,service_role;

create or replace function public.get_friendship(profile_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare viewer uuid:=private.safety_actor();subject uuid;r public.friend_requests;
begin
 select id into subject from public.profiles where public_id=profile_id;
 if subject is null or subject=viewer or not private.social_profile_visible(viewer,subject) then raise exception using errcode='42501',message='friendship_unavailable';end if;
 select * into r from public.friend_requests f where (f.requester_id,f.recipient_id) in((viewer,subject),(subject,viewer)) and f.state in('pending','accepted');
 return jsonb_build_object('viewer_id',viewer,'request_id',r.id,'state',case when r.state='accepted' then 'accepted' when r.requester_id=viewer then 'outgoing' when r.recipient_id=viewer then 'incoming' else 'none' end);
end;$$;

create or replace function public.send_friend_request(profile_id uuid,request_key uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare viewer uuid:=private.safety_actor();subject uuid;r public.friend_requests;
begin
 if request_key is null then raise exception using errcode='22023',message='invalid_friend_request';end if;
 select id into subject from public.profiles where public_id=profile_id;
 if subject is null or subject=viewer then raise exception using errcode='42501',message='friendship_unavailable';end if;
 perform private.lock_social_users(array[viewer,subject]);
 if not private.social_profile_visible(viewer,subject) then raise exception using errcode='42501',message='friendship_unavailable';end if;
 select * into r from public.friend_requests f where f.requester_id=viewer and f.request_key=send_friend_request.request_key;
 if found then
  if r.recipient_id<>subject then raise exception using errcode='22023',message='request_identity_conflict';end if;
  return public.get_friendship(profile_id);
 end if;
 -- Crossing requests do not silently accept a friendship. The recipient must accept.
 if exists(select 1 from public.friend_requests f where (f.requester_id,f.recipient_id) in((viewer,subject),(subject,viewer)) and f.state in('pending','accepted')) then return public.get_friendship(profile_id);end if;
 if (select count(*) from public.friend_requests where requester_id=viewer and created_at>clock_timestamp()-interval '1 day')>=20
  or exists(select 1 from public.friend_requests where requester_id=viewer and recipient_id=subject and updated_at>clock_timestamp()-interval '7 days') then
  raise exception using errcode='P0001',message='friend_request_rate_limit';end if;
 insert into public.friend_requests(requester_id,recipient_id,request_key) values(viewer,subject,request_key);
 return public.get_friendship(profile_id);
end;$$;

create or replace function public.respond_friend_request(request_id uuid,action text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare viewer uuid:=private.safety_actor();r public.friend_requests;subject uuid;target_state text;
begin
 if action is null or action not in('accept','decline','cancel','remove') then raise exception using errcode='22023',message='invalid_friend_action';end if;
 select * into r from public.friend_requests where id=request_id;
 if not found or viewer not in(r.requester_id,r.recipient_id) then raise exception using errcode='42501',message='friendship_unavailable';end if;
 perform private.lock_social_users(array[r.requester_id,r.recipient_id]);
 select * into r from public.friend_requests where id=request_id for update;
 subject:=case when viewer=r.requester_id then r.recipient_id else r.requester_id end;
 if (action in('accept','decline') and viewer<>r.recipient_id) or (action='cancel' and viewer<>r.requester_id) then raise exception using errcode='42501',message='friendship_unavailable';end if;
 if action='accept' and not private.social_profile_visible(viewer,subject) then raise exception using errcode='42501',message='friendship_unavailable';end if;
 target_state:=case action when 'accept' then 'accepted' when 'decline' then 'declined' when 'cancel' then 'cancelled' else 'removed' end;
 if r.state<>target_state then
  if (action='remove' and r.state<>'accepted') or (action<>'remove' and r.state<>'pending') then raise exception using errcode='40001',message='friendship_changed';end if;
  update public.friend_requests set state=target_state,updated_at=clock_timestamp() where id=r.id;
 end if;
 return jsonb_build_object('viewer_id',viewer,'ok',true);
end;$$;

create or replace function private.cancel_blocked_friendships() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 update public.friend_requests set state=case when state='accepted' then 'removed' else 'cancelled' end,updated_at=clock_timestamp()
 where (requester_id,recipient_id) in((new.blocker_user_id,new.blocked_user_id),(new.blocked_user_id,new.blocker_user_id)) and state in('pending','accepted');
 return new;
end;$$;
drop trigger if exists cancel_blocked_friendships on public.user_blocks;
create trigger cancel_blocked_friendships after insert on public.user_blocks for each row execute function private.cancel_blocked_friendships();

-- One-level replies retain existing moderation, deletion, request tombstones and post authority.
alter table public.submission_comments add column if not exists parent_comment_id uuid references public.submission_comments(id) on delete cascade;
create index if not exists submission_comments_parent on public.submission_comments(parent_comment_id) where parent_comment_id is not null;
create or replace function private.comment_visible_v2(viewer uuid,comment_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.submission_comments c where c.id=comment_id and c.deleted_at is null and not c.removed
 and private.social_profile_visible(viewer,c.author_user_id) and private.comment_post_visible(viewer,c.submission_id)
 and (c.parent_comment_id is null or exists(select 1 from public.submission_comments p where p.id=c.parent_comment_id and p.parent_comment_id is null
 and p.submission_id=c.submission_id and p.deleted_at is null and not p.removed and private.social_profile_visible(viewer,p.author_user_id))));
$$;
create or replace function private.prepare_submission_comment() returns trigger
language plpgsql security definer set search_path='' as $$
declare owner_id uuid;parent_author uuid;
begin
 if tg_op='UPDATE' then
  if (new.id,new.submission_id,new.author_user_id,new.request_id,new.body,new.created_at,new.parent_comment_id)
   is distinct from (old.id,old.submission_id,old.author_user_id,old.request_id,old.body,old.created_at,old.parent_comment_id)
   or (old.deleted_at is not null and new.deleted_at is distinct from old.deleted_at) then
   raise exception using errcode='23514',message='immutable_comment';
  end if;
 else
  select s.user_id into owner_id from public.submissions s where s.id=new.submission_id;
  select author_user_id into parent_author from public.submission_comments where id=new.parent_comment_id;
  perform private.lock_social_users(array[new.author_user_id,owner_id,parent_author]);
  perform 1 from public.submissions s where s.id=new.submission_id for update;
  if not private.comment_post_visible(new.author_user_id,new.submission_id) then raise exception using errcode='42501',message='comment_unavailable';end if;
  if new.parent_comment_id is not null and not exists(select 1 from public.submission_comments p where p.id=new.parent_comment_id and p.parent_comment_id is null and p.submission_id=new.submission_id and private.comment_visible_v2(new.author_user_id,p.id)) then raise exception using errcode='42501',message='reply_unavailable';end if;
  new.created_at:=statement_timestamp();new.deleted_at:=null;new.removed:=false;
 end if;
 return new;
end;$$;
create or replace function public.create_submission_comment_v2(submission_id uuid,body text,request_id uuid,parent_comment_id uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare viewer uuid:=private.safety_actor();owner_id uuid;parent_author uuid;previous public.submission_comments;comment_id uuid;
begin
 if submission_id is null or request_id is null or body is null or char_length(btrim(body)) not between 1 and 500
  or btrim(body,E' \t\n\r\f'||chr(11)||U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')='' then
  raise exception using errcode='22023',message='invalid_comment';
 end if;
 select s.user_id into owner_id from public.submissions s where s.id=submission_id;
 select author_user_id into parent_author from public.submission_comments where id=create_submission_comment_v2.parent_comment_id;
 perform private.lock_social_users(array[viewer,owner_id,parent_author]);
 -- Durable request tombstones prevent retry resurrection after owner deletion.
 select * into previous from public.submission_comments c where c.author_user_id=viewer and c.request_id=create_submission_comment_v2.request_id;
 if found then
  if previous.submission_id is distinct from submission_id or previous.body is distinct from btrim(body) or previous.parent_comment_id is distinct from parent_comment_id then raise exception using errcode='22023',message='request_identity_conflict';end if;
  return jsonb_build_object('viewer_id',viewer,'ok',true,'comment_id',previous.id);
 end if;
 perform 1 from public.submissions s where s.id=submission_id for update;
 if not private.comment_post_visible(viewer,submission_id) then raise exception using errcode='42501',message='comment_unavailable';end if;
 insert into public.submission_comments(submission_id,author_user_id,request_id,body,parent_comment_id)
 values(submission_id,viewer,request_id,btrim(body),parent_comment_id) returning id into comment_id;
 return jsonb_build_object('viewer_id',viewer,'ok',true,'comment_id',comment_id);
end;$$;
create or replace function public.get_submission_comments(submission_id uuid,before_time timestamptz default null,before_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare viewer uuid:=private.safety_actor();result jsonb;
begin
 if (before_time is null)<>(before_id is null) or (before_time is not null and not isfinite(before_time)) then raise exception using errcode='22023',message='invalid_comment_query';end if;
 if not private.comment_post_visible(viewer,submission_id) then raise exception using errcode='42501',message='comment_unavailable';end if;
 with page as materialized (
  select c.author_user_id,c.id,c.body,p.username,p.public_id as profile_id,c.created_at,c.author_user_id=viewer as is_own
  from public.submission_comments c join public.profiles p on p.id=c.author_user_id
  where c.submission_id=get_submission_comments.submission_id and c.parent_comment_id is null and c.deleted_at is null and not c.removed
   and private.social_profile_visible(viewer,c.author_user_id)
   and (c.created_at,c.id)<(coalesce(before_time,'infinity'::timestamptz),coalesce(before_id,'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid))
  order by c.created_at desc,c.id desc limit 21
 ),shown as(select * from page order by created_at desc,id desc limit 20)
 select jsonb_build_object('viewer_id',viewer,'items',coalesce((select jsonb_agg((to_jsonb(s)-'author_user_id')||jsonb_build_object('avatar_id',private.current_avatar_id(s.author_user_id)) order by created_at desc,id desc) from shown s),'[]'::jsonb),'has_more',(select count(*)>20 from page)) into result;
 return result;
end;$$;
create or replace function public.get_submission_comments_v2(submission_id uuid,before_time timestamptz default null,before_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare viewer uuid:=private.safety_actor();result jsonb;
begin
 if (before_time is null)<>(before_id is null) or (before_time is not null and not isfinite(before_time)) then raise exception using errcode='22023',message='invalid_comment_query';end if;
 if not private.comment_post_visible(viewer,submission_id) then raise exception using errcode='42501',message='comment_unavailable';end if;
 with page as materialized (
  select c.author_user_id,c.parent_comment_id,c.id,c.body,p.username,p.public_id as profile_id,c.created_at,c.author_user_id=viewer as is_own
  from public.submission_comments c join public.profiles p on p.id=c.author_user_id
  where c.submission_id=get_submission_comments_v2.submission_id and c.deleted_at is null and not c.removed
   and private.comment_visible_v2(viewer,c.id)
   and (c.created_at,c.id)<(coalesce(before_time,'infinity'::timestamptz),coalesce(before_id,'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid))
  order by c.created_at desc,c.id desc limit 21
 ),shown as(select * from page order by created_at desc,id desc limit 20)
 select jsonb_build_object('viewer_id',viewer,'items',coalesce((select jsonb_agg((to_jsonb(s)-'author_user_id')||jsonb_build_object('avatar_id',private.current_avatar_id(s.author_user_id)) order by created_at desc,id desc) from shown s),'[]'::jsonb),'has_more',(select count(*)>20 from page)) into result;
 return result;
end;$$;

create or replace function public.get_comment_context(comment_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare viewer uuid:=private.safety_actor();result jsonb;
begin
 if not private.comment_visible_v2(viewer,comment_id) then raise exception using errcode='42501',message='comment_unavailable';end if;
 select jsonb_build_object('viewer_id',viewer,'submission_id',c.submission_id,'items',
 (select jsonb_agg(jsonb_build_object('id',x.id,'parent_comment_id',x.parent_comment_id,'body',x.body,'username',p.username,'profile_id',p.public_id,'avatar_id',private.current_avatar_id(p.id),'created_at',x.created_at,'is_own',x.author_user_id=viewer) order by x.created_at,x.id)
 from public.submission_comments x join public.profiles p on p.id=x.author_user_id where x.id in(c.id,c.parent_comment_id))) into result
 from public.submission_comments c where c.id=comment_id;
 return result;
end;$$;

alter table public.notification_preferences
 add column if not exists friend_requests boolean not null default true,
 add column if not exists post_activity boolean not null default true,
 add column if not exists comments_replies boolean not null default true,
 add column if not exists push_friend_requests boolean not null default false,
 add column if not exists push_post_activity boolean not null default false,
 add column if not exists push_comments_replies boolean not null default false;
create or replace function public.save_notification_categories(friends boolean,activity boolean,comments boolean,push_friends boolean,push_activity boolean,push_comments boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare viewer uuid:=private.safety_actor();
begin
 if friends is null or activity is null or comments is null or push_friends is null or push_activity is null or push_comments is null then raise exception using errcode='22023',message='invalid_notification_preferences';end if;
 perform 1 from auth.users where id=viewer for key share;
 insert into public.notification_preferences(user_id,friend_requests,post_activity,comments_replies,push_friend_requests,push_post_activity,push_comments_replies)
 values(viewer,friends,activity,comments,push_friends,push_activity,push_comments)
 on conflict(user_id) do update set friend_requests=excluded.friend_requests,post_activity=excluded.post_activity,comments_replies=excluded.comments_replies,
 push_friend_requests=excluded.push_friend_requests,push_post_activity=excluded.push_post_activity,push_comments_replies=excluded.push_comments_replies;
 return public.get_notification_preferences();
end;$$;

alter table public.in_app_notifications
 add column if not exists friend_request_id uuid references public.friend_requests(id) on delete cascade,
 add column if not exists comment_id uuid references public.submission_comments(id) on delete cascade;
alter table public.in_app_notifications drop constraint if exists in_app_notifications_kind_check;
alter table public.in_app_notifications add constraint in_app_notifications_kind_check check(kind in('NEW_FOLLOWER','NEW_RATING','DAILY_WORDS_READY','FRIEND_REQUEST','NEW_COMMENT','COMMENT_REPLY'));
-- Replace only the original shape constraint, not self/owner/read-state constraints.
alter table public.in_app_notifications drop constraint if exists in_app_notifications_check2;
alter table public.in_app_notifications drop constraint if exists notification_source_shape_v2;
alter table public.in_app_notifications add constraint notification_source_shape_v2 check(
 (kind='NEW_FOLLOWER' and actor_user_id is not null and submission_id is null and challenge_id is null and friend_request_id is null and comment_id is null)
 or(kind='NEW_RATING' and actor_user_id is not null and submission_id is not null and challenge_id is null and friend_request_id is null and comment_id is null)
 or(kind='DAILY_WORDS_READY' and actor_user_id is null and submission_id is null and challenge_id is not null and friend_request_id is null and comment_id is null)
 or(kind='FRIEND_REQUEST' and actor_user_id is not null and friend_request_id is not null and submission_id is null and challenge_id is null and comment_id is null)
 or(kind in('NEW_COMMENT','COMMENT_REPLY') and actor_user_id is not null and submission_id is not null and comment_id is not null and challenge_id is null and friend_request_id is null));
create index if not exists notifications_comment on public.in_app_notifications(comment_id) where comment_id is not null;
create index if not exists notifications_friend_request on public.in_app_notifications(friend_request_id) where friend_request_id is not null;
create or replace function private.preserve_in_app_notification() returns trigger
language plpgsql set search_path='' as $$
begin
 if (new.id,new.user_id,new.kind,new.source_key,new.actor_user_id,new.submission_id,new.challenge_id,new.created_at,new.friend_request_id,new.comment_id)
  is distinct from (old.id,old.user_id,old.kind,old.source_key,old.actor_user_id,old.submission_id,old.challenge_id,old.created_at,old.friend_request_id,old.comment_id) then
  raise exception using errcode='23514',message='immutable_notification_source';
 end if;
 return new;
end;$$;

create or replace function private.notify_friend_request() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if coalesce((select friend_requests from public.notification_preferences where user_id=new.recipient_id),true) then
  insert into public.in_app_notifications(user_id,kind,source_key,actor_user_id,friend_request_id) values(new.recipient_id,'FRIEND_REQUEST',new.id::text,new.requester_id,new.id) on conflict do nothing;
 end if;return new;
end;$$;
drop trigger if exists notify_friend_request on public.friend_requests;
create trigger notify_friend_request after insert on public.friend_requests for each row execute function private.notify_friend_request();
create or replace function private.notify_comment() returns trigger
language plpgsql security definer set search_path='' as $$
declare owner_id uuid;parent_author uuid;
begin
 select user_id into owner_id from public.submissions where id=new.submission_id;
 select author_user_id into parent_author from public.submission_comments where id=new.parent_comment_id;
 -- A parent author who also owns the post receives only the more specific reply event.
 insert into public.in_app_notifications(user_id,kind,source_key,actor_user_id,submission_id,comment_id)
 select v.recipient,v.kind,new.id::text,new.author_user_id,new.submission_id,new.id
 from(values(owner_id,'NEW_COMMENT'),(parent_author,'COMMENT_REPLY')) v(recipient,kind)
 where v.recipient is not null and v.recipient<>new.author_user_id and (v.kind='COMMENT_REPLY' or owner_id is distinct from parent_author)
 and private.comment_visible_v2(v.recipient,new.id)
 and coalesce((select comments_replies from public.notification_preferences where user_id=v.recipient),true)
 on conflict do nothing;return new;
end;$$;
drop trigger if exists notify_comment on public.submission_comments;
create trigger notify_comment after insert on public.submission_comments for each row execute function private.notify_comment();
create or replace function private.notify_new_rating() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into public.in_app_notifications(user_id,kind,source_key,actor_user_id,submission_id)
 select s.user_id,'NEW_RATING',new.rater_user_id::text||':'||new.submission_id::text,new.rater_user_id,s.id
 from public.submissions s where s.id=new.submission_id and s.user_id<>new.rater_user_id and coalesce((select post_activity from public.notification_preferences where user_id=s.user_id),true)
 on conflict do nothing;
 return new;
end;$$;

create or replace function private.in_app_notification_visible(viewer uuid,n public.in_app_notifications) returns boolean
language sql stable security definer set search_path='' as $$
 select n.user_id=viewer and case n.kind
 when 'NEW_FOLLOWER' then private.social_profile_visible(viewer,n.actor_user_id)
  and exists(select 1 from public.user_follows f where f.follower_user_id=n.actor_user_id and f.followed_user_id=viewer)
 when 'NEW_RATING' then private.social_profile_visible(viewer,n.actor_user_id)
  and coalesce((select post_activity from public.notification_preferences where user_id=viewer),true)
  and exists(select 1 from private.discover_candidates c where c.id=n.submission_id and c.owner_id=viewer)
  and exists(select 1 from public.submission_ratings r where r.submission_id=n.submission_id and r.rater_user_id=n.actor_user_id)
 when 'DAILY_WORDS_READY' then exists(select 1 from public.daily_challenges c where c.id=n.challenge_id and c.user_id=viewer
  and (select count(*) from public.daily_challenge_words w where w.daily_challenge_id=c.id and w.replaced_at is null)=3)
 else false end;
$$;

create or replace function private.in_app_notification_visible_v2(viewer uuid,n public.in_app_notifications) returns boolean
language sql stable security definer set search_path='' as $$
 select n.user_id=viewer and case
 when n.kind='FRIEND_REQUEST' then private.social_profile_visible(viewer,n.actor_user_id)
  and coalesce((select friend_requests from public.notification_preferences where user_id=viewer),true)
  and exists(select 1 from public.friend_requests f where f.id=n.friend_request_id and f.recipient_id=viewer and f.requester_id=n.actor_user_id and f.state='pending')
 when n.kind in('NEW_COMMENT','COMMENT_REPLY') then private.comment_visible_v2(viewer,n.comment_id)
  and coalesce((select comments_replies from public.notification_preferences where user_id=viewer),true)
  and exists(select 1 from public.submission_comments c join public.submissions s on s.id=c.submission_id
   left join public.submission_comments p on p.id=c.parent_comment_id
   where c.id=n.comment_id and c.author_user_id=n.actor_user_id and c.submission_id=n.submission_id
   and ((n.kind='NEW_COMMENT' and s.user_id=viewer) or(n.kind='COMMENT_REPLY' and p.author_user_id=viewer)))
 when n.kind='NEW_RATING' then private.in_app_notification_visible(viewer,n) and private.comment_post_visible(viewer,n.submission_id)
  and coalesce((select post_activity from public.notification_preferences where user_id=viewer),true)
 else private.in_app_notification_visible(viewer,n) end;
$$;
create or replace function private.in_app_notification_summary_v2(viewer uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('viewer_id',viewer,'unread_count',
  (select count(*) from public.in_app_notifications n where n.user_id=viewer and n.read_at is null and private.in_app_notification_visible_v2(viewer,n)),
  'read_cursor',(select jsonb_build_object('time',n.created_at,'id',n.id) from public.in_app_notifications n
   where n.user_id=viewer and private.in_app_notification_visible_v2(viewer,n) order by n.created_at desc,n.id desc limit 1));
$$;
create or replace function public.get_notification_summary_v2() returns jsonb
language plpgsql security definer set search_path='' as $$
declare viewer uuid:=private.safety_actor();
begin
 perform private.ensure_daily_in_app_notification(viewer);
 return private.in_app_notification_summary_v2(viewer);
end;$$;
create or replace function public.get_notification_inbox_v2(
 before_time timestamptz default null,before_id uuid default null,page_size integer default 20
) returns jsonb language plpgsql security definer set search_path='' as $$
declare viewer uuid:=private.safety_actor();result jsonb;
begin
 if page_size is null or page_size not between 1 and 24 or (before_time is null)<>(before_id is null)
  or (before_time is not null and not isfinite(before_time)) then raise exception using errcode='22023',message='invalid_inbox_query';end if;
 perform private.ensure_daily_in_app_notification(viewer);
 with page as materialized (
  select n.* from public.in_app_notifications n where n.user_id=viewer and private.in_app_notification_visible_v2(viewer,n)
   and (n.created_at,n.id)<(coalesce(before_time,'infinity'::timestamptz),coalesce(before_id,'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid))
  order by n.created_at desc,n.id desc limit page_size+1
 ),shown as(select * from page order by created_at desc,id desc limit page_size)
 select private.in_app_notification_summary_v2(viewer)||jsonb_build_object(
  'items',coalesce((select jsonb_agg(jsonb_build_object(
   'id',n.id,'kind',n.kind,'created_at',n.created_at,'read_at',n.read_at,
   'profile_id',case when n.kind in('NEW_FOLLOWER','FRIEND_REQUEST') then p.public_id end,
   'username',case when n.kind in('NEW_FOLLOWER','FRIEND_REQUEST') then p.username end,
   'avatar_id',case when n.kind in('NEW_FOLLOWER','FRIEND_REQUEST') then private.current_avatar_id(p.id) end,
   'submission_id',n.submission_id,'assignment_id',s.daily_challenge_word_id,
   'target_term',s.target_term,'challenge_id',n.challenge_id,'comment_id',n.comment_id,'friend_request_id',n.friend_request_id) order by n.created_at desc,n.id desc)
   from shown n left join public.profiles p on p.id=n.actor_user_id and n.kind in('NEW_FOLLOWER','FRIEND_REQUEST')
    left join public.submissions s on s.id=n.submission_id),'[]'::jsonb),
  'has_more',(select count(*)>page_size from page)) into result;
 return result;
end;$$;
create or replace function public.set_notification_read_v2(notification_id uuid,"read" boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare viewer uuid:=private.safety_actor();
begin
 if notification_id is null or "read" is null then raise exception using errcode='22023',message='invalid_notification_read';end if;
 update public.in_app_notifications n set read_at=case when "read" then coalesce(n.read_at,greatest(clock_timestamp(),n.created_at)) else null end
 where n.id=notification_id and n.user_id=viewer and private.in_app_notification_visible_v2(viewer,n);
 if not found then raise exception using errcode='42501',message='notification_unavailable';end if;
 return private.in_app_notification_summary_v2(viewer)||jsonb_build_object('ok',true);
end;$$;
create or replace function public.mark_notifications_read_v2(through_time timestamptz,through_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare viewer uuid:=private.safety_actor();
begin
 if through_time is null or not isfinite(through_time) or through_id is null then
  raise exception using errcode='22023',message='invalid_notification_cursor';
 end if;
 -- Lock the existing owner rows in the same deterministic order for competing
 -- mark-all calls. A newer notification outside this response snapshot stays unread.
 perform 1 from public.in_app_notifications n where n.user_id=viewer and n.read_at is null
  and (n.created_at,n.id)<=(through_time,through_id) and private.in_app_notification_visible_v2(viewer,n)
  order by n.id for update;
 update public.in_app_notifications n set read_at=greatest(clock_timestamp(),n.created_at)
 where n.user_id=viewer and n.read_at is null and (n.created_at,n.id)<=(through_time,through_id)
  and private.in_app_notification_visible_v2(viewer,n);
 return private.in_app_notification_summary_v2(viewer)||jsonb_build_object('ok',true);
end;$$;
create or replace function public.open_notification_inbox_v2(request_id uuid,displayed_ids uuid[] default '{}'::uuid[]) returns jsonb
language plpgsql security definer set search_path='' as $$
declare viewer uuid:=private.safety_actor();cutoff timestamptz;
begin
 if request_id is null or displayed_ids is null or cardinality(displayed_ids)>60
  or exists(select 1 from unnest(displayed_ids) x where x is null)
  or (select count(distinct x) from unnest(displayed_ids) x)<>cardinality(displayed_ids) then
  raise exception using errcode='22023',message='invalid_inbox_open';end if;
 -- Own Auth row precedes all FK/notification locks, matching account erasure.
 perform 1 from auth.users where id=viewer for share;
 if not found then raise exception using errcode='42501',message='account_unavailable';end if;
 -- Serialize only inbox opens for this owner, not social producers. Capturing
 -- membership in the UPDATE statement snapshot leaves uncommitted inserts unread.
 perform pg_advisory_xact_lock(hashtextextended('inbox-open:'||viewer::text,0));
 select o.opened_at into cutoff from private.inbox_openings o
 where o.user_id=viewer and o.request_id=open_notification_inbox_v2.request_id;
 if not found then
  perform private.ensure_daily_in_app_notification(viewer);
  cutoff:=clock_timestamp();
  with candidates as materialized (
   select n.id from public.in_app_notifications n where n.user_id=viewer
    and n.read_at is null and n.created_at<=cutoff and private.in_app_notification_visible_v2(viewer,n)
   order by n.id for update
  )
  update public.in_app_notifications n set read_at=greatest(cutoff,n.created_at)
  from candidates c where n.id=c.id and n.user_id=viewer and n.read_at is null;
  insert into private.inbox_openings(user_id,request_id,opened_at)
  values(viewer,request_id,cutoff);
 end if;
 return private.in_app_notification_summary_v2(viewer)||jsonb_build_object('ok',true,'opened_at',cutoff,
  'read_states',coalesce((select jsonb_agg(jsonb_build_object('id',n.id,'read',n.read_at is not null))
   from public.in_app_notifications n where n.user_id=viewer and n.id=any(displayed_ids)
    and private.in_app_notification_visible_v2(viewer,n)),'[]'::jsonb));
end;$$;
create or replace function public.resolve_notification_target_v2(notification_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare viewer uuid:=private.safety_actor();result jsonb;
begin
 select jsonb_build_object('viewer_id',viewer,'kind',n.kind,
  'profile_id',case when n.kind in('NEW_FOLLOWER','FRIEND_REQUEST') then p.public_id end,
  'submission_id',s.id,'assignment_id',s.daily_challenge_word_id,'challenge_id',n.challenge_id,'comment_id',n.comment_id,'friend_request_id',n.friend_request_id) into result
 from public.in_app_notifications n left join public.profiles p on p.id=n.actor_user_id and n.kind in('NEW_FOLLOWER','FRIEND_REQUEST')
 left join public.submissions s on s.id=n.submission_id
 where n.id=notification_id and n.user_id=viewer and private.in_app_notification_visible_v2(viewer,n);
 if result is null then raise exception using errcode='42501',message='notification_unavailable';end if;
 return result;
end;$$;

create or replace function public.save_notification_preferences_v2(notifications_enabled boolean,daily_enabled boolean,streak_enabled boolean,daily_at text,streak_at text,friends boolean,activity boolean,comments boolean,push_friends boolean,push_activity boolean,push_comments boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare viewer uuid:=private.safety_actor();
begin
 perform 1 from auth.users where id=viewer for key share;
 perform public.save_notification_preferences(notifications_enabled,daily_enabled,streak_enabled,daily_at,streak_at);
 return public.save_notification_categories(friends,activity,comments,push_friends,push_activity,push_comments);
end;$$;

-- Explicit ACLs are independent of Supabase project default privileges.
do $$declare f record;begin
 for f in select oid::regprocedure signature from pg_proc where pronamespace='private'::regnamespace and proname in('cancel_blocked_friendships','comment_visible_v2','notify_friend_request','notify_comment','in_app_notification_visible_v2','in_app_notification_summary_v2') loop
 execute format('revoke all on function %s from public,anon,authenticated,service_role',f.signature);end loop;
 for f in select oid::regprocedure signature from pg_proc where pronamespace='public'::regnamespace and proname in('save_notification_preferences_v2','get_friendship','send_friend_request','respond_friend_request','create_submission_comment_v2','get_submission_comments_v2','get_comment_context','save_notification_categories','get_notification_summary_v2','get_notification_inbox_v2','set_notification_read_v2','mark_notifications_read_v2','open_notification_inbox_v2','resolve_notification_target_v2') loop
 execute format('revoke all on function %s from public,anon,authenticated,service_role',f.signature);
 execute format('grant execute on function %s to authenticated',f.signature);end loop;
end;$$;
commit;
