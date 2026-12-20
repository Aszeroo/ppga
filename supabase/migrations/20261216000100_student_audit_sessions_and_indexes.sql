-- ============================================================================
-- Technical hardening batch (2026-12-16).
--
-- 1. Student edit: the profile update and its audit row now commit in ONE
--    security-definer function, so a failed audit insert cannot leave an
--    unaudited change behind. Execute is limited to service_role (the server
--    admin path); the function re-checks the target is a learner.
-- 2. Student password reset: revoke every GoTrue session / refresh token for
--    the learner and write the audit row in ONE transaction, so an old device
--    cannot keep refreshing its session after the teacher resets the password.
-- 3. Indexes for the hot staff/learner reads (audit stream, module
--    completions, attendance history, profile roster order).
-- ============================================================================

create or replace function public.ppg_student_edit_with_audit(
  p_actor uuid,
  p_target uuid,
  p_student_id text,
  p_full_name text,
  p_old_student_id text,
  p_new_student_id text,
  p_old_full_name text,
  p_new_full_name text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text;
begin
  select role into v_role
  from public.ppg_profiles
  where id = p_target
  for update;

  if not found then
    raise exception 'target_missing' using errcode = 'P0001';
  end if;
  if v_role <> 'learner' then
    raise exception 'forbidden_target' using errcode = 'P0001';
  end if;

  update public.ppg_profiles
  set student_id = p_student_id,
      full_name = p_full_name
  where id = p_target;

  insert into public.ppg_audit_events (actor_id, action, target_type, target_id, details)
  values (
    p_actor,
    'student_edit',
    'account',
    p_student_id,
    jsonb_build_object(
      'target_profile_id', p_target::text,
      'old_student_id', p_old_student_id,
      'new_student_id', p_new_student_id,
      'old_full_name', p_old_full_name,
      'new_full_name', p_new_full_name
    )
  );
end;
$$;

revoke all on function public.ppg_student_edit_with_audit(uuid, uuid, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.ppg_student_edit_with_audit(uuid, uuid, text, text, text, text, text, text) to service_role;

create or replace function public.ppg_student_reset_sessions_and_audit(
  p_actor uuid,
  p_target uuid,
  p_student_id text,
  p_full_name text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text;
begin
  select role into v_role
  from public.ppg_profiles
  where id = p_target
  for update;

  if not found then
    raise exception 'target_missing' using errcode = 'P0001';
  end if;
  if v_role <> 'learner' then
    raise exception 'forbidden_target' using errcode = 'P0001';
  end if;

  -- GoTrue stores refresh_tokens.user_id as text; sessions.user_id is uuid.
  delete from auth.refresh_tokens where user_id = p_target::text;
  delete from auth.sessions where user_id = p_target;

  insert into public.ppg_audit_events (actor_id, action, target_type, target_id, details)
  values (
    p_actor,
    'student_password_reset',
    'account',
    p_student_id,
    jsonb_build_object(
      'target_profile_id', p_target::text,
      'student_id', p_student_id,
      'full_name', p_full_name,
      'sessions_revoked', true
    )
  );
end;
$$;

revoke all on function public.ppg_student_reset_sessions_and_audit(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.ppg_student_reset_sessions_and_audit(uuid, uuid, text, text) to service_role;

create index if not exists ppg_audit_events_created_at_idx
  on public.ppg_audit_events (created_at desc);

create index if not exists ppg_audit_events_target_id_idx
  on public.ppg_audit_events (target_id);

create index if not exists ppg_module_missions_learner_idx
  on public.ppg_module_missions (learner_id);

create index if not exists ppg_attendance_records_learner_idx
  on public.ppg_attendance_records (learner_id);

create index if not exists ppg_attendance_sessions_date_idx
  on public.ppg_attendance_sessions (session_date desc);

create index if not exists ppg_profiles_role_student_idx
  on public.ppg_profiles (role, student_id);
