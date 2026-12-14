-- QA #35: explicit automatic/manual preference; existing saved choices stay manual.
begin;
alter table public.user_language_profiles add column if not exists timezone_automatic boolean not null default false;

create or replace function public.complete_onboarding_automatic(
 p_username text,p_reference_language_id uuid,p_target_language_id uuid,p_cefr_level text,p_timezone text
) returns void language plpgsql security definer set search_path='' as $$
declare viewer uuid:=auth.uid(); completed timestamptz;
begin
 if viewer is null then raise exception using errcode='42501',message='authentication_required';end if;
 insert into public.profiles(id) values(viewer) on conflict(id) do nothing;
 select onboarding_completed_at into completed from public.profiles where id=viewer for update;
 -- A lost response/retry cannot reset a later manual choice or learning settings.
 if completed is not null then return;end if;
 perform public.complete_onboarding(p_username,p_reference_language_id,p_target_language_id,p_cefr_level,p_timezone);
 update public.user_language_profiles set timezone_automatic=true where user_id=viewer;
end $$;

-- Preserve the old Settings API: an explicit timezone saved by an older client
-- is a manual preference. Keep its original authority, validation and lock order.
create or replace function public.update_learning_preferences(reference_language_id uuid,target_language_id uuid,cefr_level text,timezone text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare viewer uuid:=private.safety_actor();
begin
 perform 1 from public.profiles p where p.id=viewer for update;
 update public.user_language_profiles l set
  reference_language_id=update_learning_preferences.reference_language_id,
  target_language_id=update_learning_preferences.target_language_id,
  cefr_level=update_learning_preferences.cefr_level,
  timezone=update_learning_preferences.timezone,timezone_automatic=false where l.user_id=viewer;
 if not found then raise exception using errcode='42501',message='learning_profile_required';end if;
 return jsonb_build_object('viewer_id',viewer,'ok',true);
end $$;

create or replace function public.update_learning_preferences_timezone(
 reference_language_id uuid,target_language_id uuid,cefr_level text,timezone text,automatic_timezone boolean
) returns jsonb language plpgsql security definer set search_path='' as $$
declare receipt jsonb;
begin
 if automatic_timezone is null then raise exception using errcode='22023',message='timezone_preference_required';end if;
 receipt:=public.update_learning_preferences(reference_language_id,target_language_id,cefr_level,timezone);
 update public.user_language_profiles set timezone_automatic=automatic_timezone where user_id=auth.uid();
 return receipt;
end $$;

create or replace function public.sync_device_timezone(expected_timezone text,device_timezone text) returns boolean
language plpgsql security definer set search_path='' as $$
declare viewer uuid:=private.safety_actor(); changed boolean;
begin
 perform 1 from public.profiles p where p.id=viewer for update;
 -- Compare-and-set and the persisted preference protect manual changes on any device.
 -- Existing validation and notification triggers handle the saved timezone. Never
 -- rewrite challenge snapshots, activity dates, completion or reward history.
 update public.user_language_profiles l set timezone=device_timezone
 where l.user_id=viewer and l.timezone_automatic and l.timezone=expected_timezone and l.timezone is distinct from device_timezone;
 changed:=found;
 return changed;
end $$;
revoke all on function public.complete_onboarding_automatic(text,uuid,uuid,text,text),public.update_learning_preferences_timezone(uuid,uuid,text,text,boolean),public.sync_device_timezone(text,text) from public,anon,authenticated,service_role;
grant execute on function public.complete_onboarding_automatic(text,uuid,uuid,text,text),public.update_learning_preferences_timezone(uuid,uuid,text,text,boolean),public.sync_device_timezone(text,text) to authenticated;
commit;
