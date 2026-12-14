-- QA #36: optional plain-text composition; no completion or Storage authority changes.
begin;
alter table public.submissions
  add column if not exists photo_title text,
  add column if not exists photo_description text,
  add column if not exists photo_copy_revision integer not null default 0;
do $$begin
 if not exists(select 1 from pg_constraint where conrelid='public.submissions'::regclass and conname='submissions_photo_copy_valid') then
  alter table public.submissions add constraint submissions_photo_copy_valid check (
    photo_copy_revision>=0
    and (photo_title is null or (char_length(photo_title) between 1 and 80
      and photo_title=btrim(photo_title) and photo_title !~ '[[:cntrl:]]'))
    and (photo_description is null or (char_length(photo_description) between 1 and 1000
      and photo_description=btrim(photo_description) and translate(photo_description,E'\n','') !~ '[[:cntrl:]]'))
  );
 end if;
end $$;
create or replace function private.prepare_submission() returns trigger
language plpgsql security definer set search_path='' as $$
declare w public.daily_challenge_words; c public.daily_challenges;
begin
  if tg_op='INSERT' then
    select * into strict w from public.daily_challenge_words where id=new.daily_challenge_word_id for update;
    select * into strict c from public.daily_challenges where id=w.daily_challenge_id;
    if w.replaced_at is not null then raise exception using errcode='23514',message='assignment_unavailable'; end if;
    new.user_id:=c.user_id; new.daily_challenge_id:=c.id;
    new.concept_id:=w.concept_id; new.vocabulary_term_id:=w.vocabulary_term_id; new.reference_term_id:=w.reference_term_id;
    new.target_term:=w.target_term; new.reference_term:=w.reference_term;
    new.storage_path:=c.user_id::text||'/'||new.id::text||'.jpg';
    new.photo_title:=null; new.photo_description:=null; new.photo_copy_revision:=0;
    new.visibility:='private'; new.status:='pending'; new.submitted_at:=null; new.deleted_at:=null;
    new.created_at:=clock_timestamp(); new.expires_at:=new.created_at+interval '24 hours';
  else
    if (new.photo_title,new.photo_description,new.photo_copy_revision) is distinct from
       (old.photo_title,old.photo_description,old.photo_copy_revision) then
      if old.status<>'pending' or new.status<>'pending' or old.expires_at<=clock_timestamp()
        or new.photo_copy_revision<>old.photo_copy_revision+1 then
        raise exception using errcode='23514',message='photo_copy_immutable';
      end if;
    end if;
    if (to_jsonb(new)-array['visibility','status','updated_at','submitted_at','deleted_at','photo_title','photo_description','photo_copy_revision']) is distinct from
       (to_jsonb(old)-array['visibility','status','updated_at','submitted_at','deleted_at','photo_title','photo_description','photo_copy_revision']) then
      raise exception using errcode='23514',message='submission_identity_immutable';
    end if;
    new.submitted_at:=old.submitted_at; new.deleted_at:=old.deleted_at;
    if new.status is distinct from old.status then
      if old.status='pending' and new.status='completed' then
        perform 1 from public.daily_challenge_words where id=old.daily_challenge_word_id and replaced_at is null for update;
        if not found or old.expires_at<=clock_timestamp() then raise exception using errcode='23514',message='upload_expired'; end if;
        perform 1 from storage.objects where bucket_id='challenge-submissions' and name=old.storage_path
          and metadata->>'mimetype'='image/jpeg' and (metadata->>'size')::bigint between 1 and 5242880 for share;
        if not found then raise exception using errcode='23514',message='photo_not_uploaded'; end if;
        new.submitted_at:=clock_timestamp();
      elsif old.status in ('pending','completed') and new.status='deleting' then null;
      elsif old.status='deleting' and new.status='deleted' then
        if private.submission_object_exists(old.storage_path) then raise exception using errcode='23514',message='photo_not_deleted'; end if;
        new.deleted_at:=clock_timestamp();
      else raise exception using errcode='23514',message='invalid_submission_transition'; end if;
    end if;
    if new.visibility is distinct from old.visibility and new.status<>'completed' then
      raise exception using errcode='23514',message='submission_unavailable';
    end if;
  end if;
  new.updated_at:=clock_timestamp(); return new;
end;
$$;

-- Reuse the existing profile -> assignment -> submission lock ordering. Retries
-- with the same text are idempotent, but stale drafts cannot replace newer text.
create or replace function public.set_submission_copy(
 submission_id uuid, expected_revision integer, requested_title text default null,
 requested_description text default null
) returns public.submissions
language plpgsql security definer set search_path='' as $$
declare s public.submissions; title text:=nullif(btrim(requested_title),'');
 description text:=nullif(btrim(replace(replace(requested_description,E'\r\n',E'\n'),E'\r',E'\n')),'');
begin
 s:=private.lock_owned_submission(submission_id);
 if s.status<>'pending' or s.expires_at<=clock_timestamp() then
  raise exception using errcode='23514',message='submission_unavailable';
 end if;
 if expected_revision is null or expected_revision<0 then
  raise exception using errcode='22023',message='invalid_photo_copy_revision';
 end if;
 if (s.photo_title,s.photo_description) is not distinct from (title,description) then return s;end if;
 if s.photo_copy_revision<>expected_revision then
  raise exception using errcode='40001',message='photo_copy_conflict';
 end if;
 update public.submissions set photo_title=title,photo_description=description,
   photo_copy_revision=photo_copy_revision+1 where id=s.id returning * into s;
 return s;
end $$;

-- Bounded metadata projection only. Reuse existing Discover eligibility,
-- saved target language, blocks, moderation and trusted-object checks.
create or replace function public.get_submission_copy(submission_ids uuid[]) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare viewer uuid:=auth.uid(); target uuid; result jsonb;
begin
 if viewer is null then raise exception using errcode='42501',message='photo_copy_unavailable';end if;
 if submission_ids is null or cardinality(submission_ids)>24 or array_position(submission_ids,null) is not null then
  raise exception using errcode='22023',message='invalid_photo_copy_batch';end if;
 begin target:=private.discover_target(viewer);
 exception when insufficient_privilege then target:=null;end;
 select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'title',s.photo_title,'description',s.photo_description) order by s.id),'[]'::jsonb)
 into result from public.submissions s where s.id=any(submission_ids) and s.status='completed'
 and (s.user_id=viewer or exists(select 1 from private.discover_candidates c where c.id=s.id
   and c.target_language_id=target and not private.users_blocked(viewer,c.owner_id)));
 return result;
end $$;
revoke all on function public.set_submission_copy(uuid,integer,text,text),public.get_submission_copy(uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.set_submission_copy(uuid,integer,text,text),public.get_submission_copy(uuid[]) to authenticated;
revoke all on function private.prepare_submission() from public,anon,authenticated;
-- Existing report-scoped moderation can review the new user-supplied text.
create or replace function public.get_moderation_report(report_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare viewer uuid:=private.require_moderator();r public.safety_reports;
begin
 select * into r from public.safety_reports where id=report_id;
 if not found then raise exception using errcode='42501',message='moderation_unavailable';end if;
 return jsonb_build_object('viewer_id',viewer,'report',to_jsonb(r)-'reporter_user_id',
 'photo_title',(select photo_title from public.submissions where id=r.context_submission_id and status='completed'),
 'photo_description',(select photo_description from public.submissions where id=r.context_submission_id and status='completed'),
 'submission_exists',exists(select 1 from public.submissions where id=r.context_submission_id and status='completed'),
 'comment_exists',r.target_kind='comment' and exists(select 1 from public.submission_comments where id=r.target_id and deleted_at is null),
 'comment_removed',coalesce((select removed from public.submission_comments where id=r.target_id and r.target_kind='comment'),false),
 'user_exists',exists(select 1 from auth.users where id=r.subject_user_id and deleted_at is null),
 'removed',coalesce((select removed from private.submission_moderation where submission_id=r.context_submission_id),false),
 'restricted',coalesce((select restricted from private.safety_accounts where user_id=r.subject_user_id),false),
 'audit',coalesce((select jsonb_agg(to_jsonb(e) order by id desc) from(select * from public.moderation_audit where moderation_audit.report_id=r.id or (target_kind='user' and target_id=r.subject_user_id) or (target_kind='submission' and target_id=r.context_submission_id) or (target_kind='comment' and target_id=r.target_id and r.target_kind='comment') order by id desc limit 20)e),'[]'::jsonb));
end;$$;

commit;
