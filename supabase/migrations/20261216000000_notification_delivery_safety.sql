begin;
-- Additive server-only delivery control. Replay never resets operator state.
-- Standard mode preserves existing deployments; Dev rollout MUST pause/bind it
-- before provisioning credentials. The Edge entry point separately pins host/mode.
create table if not exists private.notification_delivery_control (
 singleton boolean primary key default true check(singleton),
 mode text not null default 'standard' check(mode in('standard','paused','dev-test')),
 project_ref text,
 expires_at timestamptz,
 check(mode<>'dev-test' or (project_ref is not null and project_ref='ssuyyrfncvyqsgkirvpq' and expires_at is not null))
);
insert into private.notification_delivery_control(singleton) values(true) on conflict do nothing;
create table if not exists private.notification_test_recipients (
 user_id uuid primary key references auth.users(id) on delete cascade,
 added_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null,
 check(expires_at>added_at and expires_at<=added_at+interval '7 days')
);
create table if not exists private.notification_monitor_state (
 singleton boolean primary key default true check(singleton),
 sampled_at timestamptz not null,
 mode text not null,
 cohort_hash text not null,
 backlog bigint not null check(backlog>=0),
 growth_samples integer not null default 0 check(growth_samples>=0)
);
alter table private.notification_delivery_control enable row level security;
alter table private.notification_test_recipients enable row level security;
alter table private.notification_monitor_state enable row level security;
revoke all on private.notification_delivery_control,private.notification_test_recipients,private.notification_monitor_state from public,anon,authenticated,service_role;
create index if not exists notification_event_monitor_time on private.notification_attempt_events(recorded_at);

-- Control changes wait for the current RPC to finish. Recipient membership is
-- snapshotted for each RPC; revocation/expiry is checked again before sending.
-- Only trusted SQL can enroll recipients. A reserved, non-deliverable email shape
-- ensures an ordinary account cannot accidentally be enrolled just by UUID.
create or replace function private.notification_recipient_scope(require_test boolean default false) returns uuid[]
language plpgsql security definer set search_path='' as $$
declare c private.notification_delivery_control; ids uuid[];
begin
 select * into c from private.notification_delivery_control where singleton for share;
 if not found or c.mode='paused' then raise exception using errcode='42501',message='notification_delivery_paused';end if;
 if c.mode='standard' then
  if require_test then raise exception using errcode='42501',message='notification_test_scope_required';end if;
  return null;
 end if;
 if c.project_ref is distinct from 'ssuyyrfncvyqsgkirvpq' or c.expires_at<=clock_timestamp() or c.expires_at is null then
  raise exception using errcode='42501',message='notification_test_scope_expired';end if;
 select coalesce(array_agg(r.user_id order by r.user_id),'{}'::uuid[]) into ids
 from private.notification_test_recipients r join auth.users u on u.id=r.user_id
 where r.expires_at>clock_timestamp() and u.email ~ '^notification-test-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}@example[.]invalid$';
 if cardinality(ids)>50 then raise exception using errcode='22023',message='notification_test_scope_too_large';end if;
 return ids;
end;$$;
revoke all on function private.notification_recipient_scope(boolean) from public,anon,authenticated,service_role;

create or replace function public.claim_notification_attempts(batch_size integer default 50) returns jsonb
language plpgsql security definer set search_path='' as $$
declare cohort uuid[]:=private.notification_recipient_scope();candidate record;candidate_ids uuid[];p public.notification_preferences;zone text;instant timestamptz;day date;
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
       where (cohort is null or user_id=any(cohort)) and enabled and next_check_at<=now() order by next_check_at,user_id limit batch_size) d;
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

create or replace function public.claim_social_notification_attempts(batch_size integer default 10) returns jsonb
language plpgsql security definer set search_path='' as $$
declare cohort uuid[]:=private.notification_recipient_scope();ids uuid[];viewer uuid;zone text;day date;instant timestamptz;n public.in_app_notifications;device private.push_installations;attempt_id uuid;items jsonb:='[]'::jsonb;
begin
 if batch_size is null or batch_size not between 1 and 10 then raise exception using errcode='22023',message='invalid_notification_batch';end if;
 if not pg_try_advisory_xact_lock(101018002) then return jsonb_build_object('attempts',items,'failed',0);end if;
 select array_agg(c.user_id order by c.oldest,c.user_id) into ids from(
 select ev.user_id,min(ev.created_at) oldest from public.in_app_notifications ev join public.user_language_profiles l on l.user_id=ev.user_id
 where (cohort is null or ev.user_id=any(cohort)) and exists(select 1 from private.push_installations pi join private.push_notification_capabilities pc on pc.installation_id=pi.id and pc.installation_revision=pi.revision join auth.sessions ps on ps.id=pi.session_id and ps.user_id=pi.user_id where pi.user_id=ev.user_id and pi.token is not null and (ps.not_after is null or ps.not_after>clock_timestamp()))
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

create or replace function public.claim_notification_receipts(batch_size integer default 100) returns jsonb
language plpgsql security definer set search_path='' as $$
declare cohort uuid[]:=private.notification_recipient_scope();n private.notification_deliveries;items jsonb:='[]'::jsonb;
begin
 if batch_size is null or batch_size not between 1 and 100 then
  raise exception using errcode='22023',message='invalid_notification_batch';end if;
 -- Lost workers never make a notification sendable again. Recovery is bounded.
 for n in select * from private.notification_deliveries where (cohort is null or user_id=any(cohort)) and state='attempting'
  and attempt_started_at<now()-interval '10 minutes' order by attempt_started_at,id limit batch_size for update skip locked loop
  update private.notification_deliveries set state='uncertain',error_code='WorkerInterrupted',result_at=clock_timestamp() where id=n.id;
 end loop;
 for n in select * from private.notification_deliveries where (cohort is null or user_id=any(cohort)) and state='ticket_accepted'
  and next_receipt_at<=now() order by next_receipt_at,id limit batch_size for update skip locked loop
  if n.attempt_started_at<=now()-interval '24 hours' then
   update private.notification_deliveries set state='receipt_unavailable',next_receipt_at=null,
    error_code='ReceiptExpired',result_at=clock_timestamp() where id=n.id;
  else
   -- Lease only the read. Expiry permits another receipt lookup, never a resend.
   update private.notification_deliveries set next_receipt_at=now()+interval '15 minutes' where id=n.id;
   items:=items||jsonb_build_array(jsonb_build_object('id',n.id,'ticketId',n.ticket_id));
  end if;
 end loop;
 return items;
end;$$;

create or replace function public.authorize_notification_attempt(notification_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare cohort uuid[]:=private.notification_recipient_scope();n private.notification_deliveries;device private.push_installations;p public.notification_preferences;zone text;instant timestamptz;
begin
 select * into n from private.notification_deliveries where id=notification_id and (cohort is null or user_id=any(cohort));
 if not found or n.state<>'attempting' or n.send_authorized_at is not null then return false;end if;
 if n.inbox_id is not null then return private.authorize_social_notification_attempt(notification_id);end if;
 perform 1 from auth.users where id=n.user_id for key share;
 perform 1 from public.profiles where id=n.user_id for update;
 select timezone into zone from public.user_language_profiles where user_id=n.user_id for update;
 select * into device from private.push_installations where id=n.installation_id for update;
 select * into p from public.notification_preferences where user_id=n.user_id for update;
 select * into n from private.notification_deliveries where id=notification_id and (cohort is null or user_id=any(cohort)) for update;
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

create or replace function public.record_notification_result(notification_id uuid,result_status text,provider_ticket uuid default null,provider_error text default null) returns void
language plpgsql security definer set search_path='' as $$
declare cohort uuid[]:=private.notification_recipient_scope();n private.notification_deliveries;
begin
 if result_status is null or result_status not in('ticket_accepted','send_rejected','uncertain')
 or (result_status='ticket_accepted') is distinct from (provider_ticket is not null)
 or (result_status='ticket_accepted' and provider_error is not null)
 or (result_status<>'ticket_accepted' and provider_error is null)
 or (provider_error is not null and provider_error !~ '^(DeviceNotRegistered|MessageTooBig|MessageRateExceeded|MismatchSenderId|InvalidCredentials|UNAUTHORIZED|ProviderError|NetworkError|MalformedResponse|WindowExpired|EligibilityChanged|HTTP_[1-5][0-9]{2})$') then
  raise exception using errcode='22023',message='invalid_notification_result';
 end if;
 select * into n from private.notification_deliveries where id=notification_id and (cohort is null or user_id=any(cohort));
 if not found then return;end if;
 -- Shared deletion/registration order: Auth user, installation, notification.
 perform 1 from auth.users where id=n.user_id for key share;
 perform 1 from private.push_installations where id=n.installation_id for update;
 select * into n from private.notification_deliveries where id=notification_id and (cohort is null or user_id=any(cohort)) for update;
 if not found or n.state not in('attempting','uncertain') then return;end if;
 if n.state='uncertain' and result_status='uncertain' then return;end if;
 if provider_error='EligibilityChanged' and n.send_authorized_at is not null then return;end if;
 update private.notification_deliveries set state=result_status,ticket_id=provider_ticket,
  error_code=provider_error,result_at=clock_timestamp(),
  next_receipt_at=case when result_status='ticket_accepted' then now()+interval '15 minutes' end
 where id=n.id;
 if provider_error='DeviceNotRegistered' then
  update private.push_installations set token=null,session_id=null,user_id=null,platform=null
  where id=n.installation_id and user_id=n.user_id and revision=n.installation_revision
   and encode(extensions.digest(token,'sha256'),'hex')=n.token_hash;
 end if;
end;$$;

create or replace function public.record_notification_receipt(notification_id uuid,provider_ticket uuid,receipt_status text,provider_error text default null) returns void
language plpgsql security definer set search_path='' as $$
declare cohort uuid[]:=private.notification_recipient_scope();n private.notification_deliveries;
begin
 if receipt_status is null or receipt_status not in('ok','error') or provider_ticket is null
 or (receipt_status='ok' and provider_error is not null)
 or (receipt_status='error' and provider_error is null)
 or (provider_error is not null and provider_error !~ '^(DeviceNotRegistered|MessageTooBig|MessageRateExceeded|MismatchSenderId|InvalidCredentials|UNAUTHORIZED|ProviderError)$') then
  raise exception using errcode='22023',message='invalid_notification_receipt';end if;
 select * into n from private.notification_deliveries where id=notification_id and (cohort is null or user_id=any(cohort));
 if not found then return;end if;
 perform 1 from auth.users where id=n.user_id for key share;
 perform 1 from private.push_installations where id=n.installation_id for update;
 select * into n from private.notification_deliveries where id=notification_id and (cohort is null or user_id=any(cohort)) for update;
 if not found or n.state<>'ticket_accepted' or n.ticket_id<>provider_ticket then return;end if;
 update private.notification_deliveries set state=case when receipt_status='ok' then 'provider_accepted' else 'provider_rejected' end,
  error_code=provider_error,result_at=clock_timestamp(),next_receipt_at=null where id=n.id;
 if provider_error='DeviceNotRegistered' then
  update private.push_installations set token=null,session_id=null,user_id=null,platform=null
  where id=n.installation_id and user_id=n.user_id and revision=n.installation_revision
   and encode(extensions.digest(token,'sha256'),'hex')=n.token_hash;
 end if;
end;$$;

-- Only aggregate numbers leave the service boundary. Terminal rows are history,
-- never a resend queue. Social backlog respects eligibility, caps and cooldown.
create or replace function public.notification_delivery_health(expected_mode text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare cohort uuid[];c private.notification_delivery_control;previous private.notification_monitor_state;
 instant timestamptz:=clock_timestamp();learning bigint;social bigint;oldest timestamptz;social_oldest timestamptz;
 pending bigint;overdue bigint;sends bigint;receipts bigint;credentials bigint;backlog bigint;growth integer:=0;fingerprint text;
begin
 if expected_mode is null or expected_mode not in('dev-test','production') then raise exception using errcode='22023',message='invalid_notification_mode';end if;
 cohort:=private.notification_recipient_scope(expected_mode='dev-test');
 select * into c from private.notification_delivery_control where singleton;
 if expected_mode='production' and c.mode<>'standard' then raise exception using errcode='42501',message='notification_mode_mismatch';end if;
 if expected_mode='dev-test' and cardinality(cohort)=0 then raise exception using errcode='42501',message='notification_test_scope_empty';end if;
 select count(*),min(p.next_check_at) into learning,oldest from public.notification_preferences p
 join public.user_language_profiles l on l.user_id=p.user_id join public.profiles pr on pr.id=p.user_id join auth.users u on u.id=p.user_id
 where (cohort is null or p.user_id=any(cohort)) and p.enabled and (p.daily_words or p.streak_reminder) and p.next_check_at<=instant
 and pr.onboarding_completed_at is not null and u.deleted_at is null and (u.banned_until is null or u.banned_until<=instant)
 and exists(select 1 from private.push_installations i join auth.sessions s on s.id=i.session_id and s.user_id=i.user_id where i.user_id=p.user_id and i.token is not null and (s.not_after is null or s.not_after>instant));
 select count(*),min(oldest_event) into social,social_oldest from (
  select ev.user_id,min(ev.created_at) oldest_event from public.in_app_notifications ev join public.user_language_profiles l on l.user_id=ev.user_id
  where (cohort is null or ev.user_id=any(cohort)) and ev.read_at is null and ev.created_at>instant-interval '24 hours'
  and ev.kind in('FRIEND_REQUEST','NEW_RATING','NEW_COMMENT','COMMENT_REPLY') and private.social_push_allowed(ev.user_id,ev)
  and exists(select 1 from private.push_installations i join private.push_notification_capabilities pc on pc.installation_id=i.id and pc.installation_revision=i.revision join auth.sessions s on s.id=i.session_id and s.user_id=i.user_id where i.user_id=ev.user_id and i.token is not null and (s.not_after is null or s.not_after>instant))
  and not exists(select 1 from private.notification_deliveries d where d.inbox_id=ev.id or(d.user_id=ev.user_id and d.kind=private.social_push_kind(ev.kind) and d.local_date=(instant at time zone l.timezone)::date))
  and not exists(select 1 from private.notification_deliveries d where d.user_id=ev.user_id and d.inbox_id is not null and d.attempt_started_at>instant-interval '15 minutes')
  group by ev.user_id
 ) due;
 oldest:=least(oldest,social_oldest);backlog:=learning+social;
 select count(*) filter(where state='attempting' and attempt_started_at<instant-interval '10 minutes'),
 count(*) filter(where state='ticket_accepted' and (next_receipt_at<instant-interval '5 minutes' or attempt_started_at<instant-interval '30 minutes'))
 into pending,overdue from private.notification_deliveries where (cohort is null or user_id=any(cohort)) and state in('attempting','ticket_accepted');
 select count(*) filter(where e.state in('send_rejected','uncertain')),
 count(*) filter(where e.state in('provider_rejected','receipt_unavailable')),
 count(*) filter(where e.error_code in('UNAUTHORIZED','InvalidCredentials','MismatchSenderId','HTTP_401','HTTP_403'))
 into sends,receipts,credentials from private.notification_attempt_events e join private.notification_deliveries d on d.id=e.notification_id
 where e.recorded_at>=instant-interval '15 minutes' and (cohort is null or d.user_id=any(cohort));
 -- Small private state is a sampling baseline, not a history of users/content.
 -- Serialize only monitor snapshots; concurrent jobs cannot inflate the trend.
 perform pg_advisory_xact_lock(101018003);
 fingerprint:=md5(coalesce(cohort::text,'standard'));
 select * into previous from private.notification_monitor_state where singleton for update;
 if found and previous.mode=c.mode and previous.cohort_hash=fingerprint then
  growth:=previous.growth_samples;
  if previous.sampled_at<=instant-interval '45 seconds' then
   growth:=case when backlog>previous.backlog then least(growth+1,1000000) else 0 end;
  end if;
 end if;
 if previous.singleton is null or previous.mode<>c.mode or previous.cohort_hash<>fingerprint or previous.sampled_at<=instant-interval '45 seconds' then
  insert into private.notification_monitor_state(singleton,sampled_at,mode,cohort_hash,backlog,growth_samples)
  values(true,instant,c.mode,fingerprint,backlog,growth)
  on conflict(singleton) do update set sampled_at=excluded.sampled_at,mode=excluded.mode,cohort_hash=excluded.cohort_hash,backlog=excluded.backlog,growth_samples=excluded.growth_samples;
 end if;
 return jsonb_build_object('dueLearning',learning,'dueSocial',social,
 'oldestDueSeconds',coalesce(greatest(0,floor(extract(epoch from instant-oldest)))::bigint,0),
 'staleAttempts',pending,'overdueReceipts',overdue,'recentSendFailures',sends,'recentReceiptFailures',receipts,
 'credentialFailures',credentials,'backlogGrowing',case when growth>=3 and backlog>=3 then 1 else 0 end);
end;$$;
revoke all on function public.notification_delivery_health(text) from public,anon,authenticated,service_role;
grant execute on function public.notification_delivery_health(text) to service_role;

-- Dev entry point: refuses standard/paused/expired/empty configuration on EVERY
-- call. No caller-supplied recipient, project or mode can change the cohort.
-- Existing RPCs remain guarded too, so old sender versions cannot evade it.
create or replace function public.dispatch_test_notification(operation text,arguments jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare cohort uuid[];allowed text[];
begin
 cohort:=private.notification_recipient_scope(true);
 if cardinality(cohort)=0 then raise exception using errcode='42501',message='notification_test_scope_empty';end if;
 if operation is null or operation not in('claim_learning','claim_social','authorize','result','receipts','receipt','health') or jsonb_typeof(arguments) is distinct from 'object' then
  raise exception using errcode='22023',message='invalid_notification_operation';end if;
 allowed:=case operation
 when 'authorize' then array['notification_id']
 when 'result' then array['notification_id','result_status','provider_ticket','provider_error']
 when 'receipt' then array['notification_id','provider_ticket','receipt_status','provider_error']
 else '{}'::text[] end;
 if exists(select 1 from jsonb_object_keys(arguments) k where not k=any(allowed)) then
  raise exception using errcode='22023',message='invalid_notification_arguments';end if;
 case operation
 when 'claim_learning' then return public.claim_notification_attempts(4);
 when 'claim_social' then return public.claim_social_notification_attempts(4);
 when 'receipts' then return public.claim_notification_receipts(100);
 when 'health' then return public.notification_delivery_health('dev-test');
 when 'authorize' then return to_jsonb(public.authorize_notification_attempt((arguments->>'notification_id')::uuid));
 when 'result' then perform public.record_notification_result((arguments->>'notification_id')::uuid,arguments->>'result_status',(arguments->>'provider_ticket')::uuid,arguments->>'provider_error');
 when 'receipt' then perform public.record_notification_receipt((arguments->>'notification_id')::uuid,(arguments->>'provider_ticket')::uuid,arguments->>'receipt_status',arguments->>'provider_error');
 end case;
 return 'null'::jsonb;
end;$$;
revoke all on function public.dispatch_test_notification(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.dispatch_test_notification(text,jsonb) to service_role;
notify pgrst, 'reload schema';
commit;
