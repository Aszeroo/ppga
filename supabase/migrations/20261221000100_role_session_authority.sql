-- ============================================================================
-- Phase 0 security batch A (2026-12-21): role + session authority.
--
-- 1. `ppg_profiles.role` is the single source of truth for every role gate.
--    `ppg_caller_role()` resolves the caller's profile role and rejects a
--    session whose JWT `iat` predates `session_revoked_at`. Every RLS policy
--    and every public RPC that used to read the JWT role claim `auth.role()`
--    now reads this helper (regenerated from the live definitions so no gate
--    is missed).
-- 2. `ppg_change_role` now updates `auth.users.role` + metadata role, bumps
--    `session_revoked_at`, deletes GoTrue refresh tokens/sessions, refuses
--    self-changes, and writes one audit row - so demoted staff lose power at
--    the next request and promoted staff sign in with the new role.
-- 3. `ppg_student_reset_sessions_and_audit` now bumps `session_revoked_at`
--    so an already-issued access JWT stops working immediately instead of
--    surviving until its ~1h expiry.
-- 4. `ppg_session_valid()` is the server-side active-session probe;
--    `ppg_clear_must_change_password()` replaces the learner's direct
--    profile UPDATE path removed in migration B.
-- ============================================================================

set search_path = public, auth;

alter table public.ppg_profiles
  add column if not exists session_revoked_at timestamptz;

comment on column public.ppg_profiles.session_revoked_at is
  'Phase 0 security: when set, any JWT issued before this second (iat < session_revoked_at) is rejected by ppg_caller_role(); bumped on role change and staff password reset. Whole-second precision lets a fresh login in the same second remain valid.';

create or replace function public.ppg_caller_role()
returns text
language sql
stable
security definer
set search_path = public, auth
as $$
  select case
    when auth.uid() is null then coalesce(auth.role(), 'none')
    else coalesce(
      (
        select case
          when p.session_revoked_at is not null
           and to_timestamp(coalesce(nullif(auth.jwt() ->> 'iat', '')::bigint, 0)) < p.session_revoked_at
          then 'none'
          else p.role::text
        end
        from public.ppg_profiles p
        where p.id = auth.uid()
      ),
      'none'
    )
  end;
$$;

comment on function public.ppg_caller_role() is
  'Phase 0 security: the caller role from ppg_profiles.role (the single source of truth); returns the non-role sentinel none when the profile is missing or the session was revoked (JWT iat < session_revoked_at), so PL/pgSQL gates fail closed and RLS policies match no role. Service role/anon fall back to auth.role() because auth.uid() is null.';

grant execute on function public.ppg_caller_role() to authenticated, service_role;

create or replace function public.ppg_session_valid()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select auth.uid() is not null and public.ppg_caller_role() in ('learner', 'teacher', 'admin');
$$;

comment on function public.ppg_session_valid() is
  'Phase 0 security: true when the request carries an authenticated, non-revoked session with a profile row; used by middleware and route handlers for prompt 401/redirect after revocation.';

revoke execute on function public.ppg_session_valid()
  from public, anon, authenticator, supabase_auth_admin;
grant execute on function public.ppg_session_valid()
  to service_role, authenticated;

create or replace function public.ppg_clear_must_change_password(p_user uuid)
returns boolean
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if p_user is null then
    return false;
  end if;

  update public.ppg_profiles
     set must_change_password = false
   where id = p_user;

  return found;
end;
$$;

comment on function public.ppg_clear_must_change_password(uuid) is
  'Phase 0 security: service-role-only clearing of the one-time must_change_password flag after the server route successfully changed the password through Auth (the direct profile UPDATE policy was removed; a client-callable RPC would let a learner clear the flag without changing the password).';

revoke execute on function public.ppg_clear_must_change_password(uuid)
  from public, anon, authenticator, supabase_auth_admin, authenticated;
grant execute on function public.ppg_clear_must_change_password(uuid)
  to service_role;

-- ----------------------------------------------------------------------------
-- RPC role gates: replace auth.role() with public.ppg_caller_role().
-- Definitions below are regenerated from the applied schema.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.ppg_admin_audit_list(p_limit integer)
 RETURNS TABLE(id uuid, actor_id uuid, action text, target_type text, target_id text, details jsonb, created_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
begin
  if public.ppg_caller_role() != 'admin' then
    raise exception 'permission_denied: ppg_admin_audit_list is admin-only';
  end if;

  return query
  select e.id, e.actor_id, e.action, e.target_type, e.target_id, e.details, e.created_at
    from public.ppg_audit_events e
   order by e.created_at desc
   limit p_limit;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_admin_users_list(p_page integer)
 RETURNS TABLE(id uuid, student_id text, full_name text, role ppg_role, created_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
begin
  -- `RAISE` is a PL keyword (an SQL-language function cannot raise); the
  -- gate therefore rides plpgsql — the same authority as the role-change RPC.
  if public.ppg_caller_role() != 'admin' then
    raise exception 'permission_denied: ppg_admin_users_list is admin-only';
  end if;

  return query
  select t.id, t.student_id, t.full_name, t.role, t.created_at
    from public.ppg_profiles t
   order by t.student_id
   limit 20
   offset p_page * 20;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_attendance_overview()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_sessions jsonb;
begin
  if public.ppg_caller_role() not in ('teacher', 'admin') then
    raise exception 'permission_denied: ppg_attendance_overview is teacher/admin-only';
  end if;

  if not exists (
    select 1 from public.ppg_profiles p
     where p.id = auth.uid()
       and p.role in ('teacher', 'admin')
  ) then
    raise exception 'permission_denied: the caller profile is not staff';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'module_key', s.module_key,
        'session_date', s.session_date,
        'label_th', s.label_th,
        'label_en', s.label_en,
        'present_count', (
          select count(*) from public.ppg_attendance_records r
           where r.session_id = s.id and r.present
        ),
        'early_count', (
          select count(*) from public.ppg_attendance_records r
           where r.session_id = s.id and r.early_bird
        ),
        'early_submission_count', (
          select count(*) from public.ppg_attendance_records r
           where r.session_id = s.id and r.early_submission
        ),
        'behavior_total', (
          select coalesce(sum(r.behavior_points)::int, 0)
            from public.ppg_attendance_records r
           where r.session_id = s.id
        ),
        'xp_total', (
          select coalesce(sum(x.amount)::int, 0)
            from public.ppg_xp_ledger x
           where x.event_ref = s.id::text
             and x.event_type in (
               'attendance_present', 'attendance_early', 'early_submission', 'behavior_award'
             )
        ),
        'records', (
          select coalesce(
            jsonb_agg(
              jsonb_build_object(
                'learner_id', r.learner_id,
                'present', r.present,
                'early_bird', r.early_bird,
                'early_submission', r.early_submission,
                'behavior_points', r.behavior_points
              )
              order by r.learner_id
            ),
            '[]'::jsonb
          )
            from public.ppg_attendance_records r
           where r.session_id = s.id
        )
      )
      order by s.session_date desc, s.created_at desc
    ),
    '[]'::jsonb
  )
  into v_sessions
  from (
    select * from public.ppg_attendance_sessions
     order by session_date desc, created_at desc
     limit 100
  ) s;

  return jsonb_build_object('sessions', v_sessions);
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_chapter_test_state(p_chapter_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_chapter public.ppg_modules%rowtype;
  v_next text;
  v_pre jsonb;
  v_post jsonb;
begin
  if public.ppg_caller_role() not in ('learner', 'teacher', 'admin') then
    raise exception 'permission_denied: ppg_chapter_test_state is learner/teacher/admin only';
  end if;

  if p_chapter_key !~ '^chapter-[0-9]{2}$' then
    raise exception 'chapter_denied: p_chapter_key must look like chapter-NN';
  end if;

  select * into v_chapter
    from public.ppg_modules m
   where m.module_key = p_chapter_key;
  if not found then
    raise exception 'chapter_missing: no chapter row for %', p_chapter_key;
  end if;

  if public.ppg_caller_role() = 'learner' then
    if not public.ppg_learner_gated(auth.uid()) then
      raise exception 'gate_closed: the #8 gate must pass before chapter tests';
    end if;
    if v_chapter.publication_state <> 'published' then
      raise exception 'chapter_missing: the chapter is not published';
    end if;
    if not exists (
      select 1 from public.ppg_courses c
       where c.course_key = v_chapter.course_key and c.is_active
    ) then
      raise exception 'chapter_denied: the chapter is not on the active course';
    end if;
    if not public.ppg_module_unlocked(auth.uid(), p_chapter_key) then
      raise exception 'chapter_locked: the previous chapter post-test must reach 70%% before this chapter opens';
    end if;
  end if;

  v_next := 'chapter-' || lpad((substring(p_chapter_key from 9)::integer + 1)::text, 2, '0');

  v_pre := jsonb_build_object(
    'questions', public.ppg_chapter_test_bank(p_chapter_key, 'pre'),
    'total', (
      select count(distinct order_index)
        from public.ppg_chapter_test_questions
       where chapter_key = p_chapter_key and phase = 'pre' and form = 'a'
    ),
    'attempts', (
      select count(*) from public.ppg_chapter_test_attempts
       where learner_id = auth.uid() and chapter_key = p_chapter_key and phase = 'pre'
    ),
    'first_score', (
      select score from public.ppg_chapter_test_attempts
       where learner_id = auth.uid() and chapter_key = p_chapter_key and phase = 'pre'
       order by attempt_seq asc limit 1
    ),
    'best_score', (
      select max(score) from public.ppg_chapter_test_attempts
       where learner_id = auth.uid() and chapter_key = p_chapter_key and phase = 'pre'
    ),
    'last_score', (
      select score from public.ppg_chapter_test_attempts
       where learner_id = auth.uid() and chapter_key = p_chapter_key and phase = 'pre'
       order by attempt_seq desc limit 1
    ),
    'submitted_at', (
      select submitted_at from public.ppg_chapter_test_attempts
       where learner_id = auth.uid() and chapter_key = p_chapter_key and phase = 'pre'
       order by attempt_seq desc limit 1
    ),
    'feedback', public.ppg_chapter_test_feedback(auth.uid(), p_chapter_key, 'pre')
  );

  v_post := jsonb_build_object(
    'questions', public.ppg_chapter_test_bank(p_chapter_key, 'post'),
    'total', (
      select count(distinct order_index)
        from public.ppg_chapter_test_questions
       where chapter_key = p_chapter_key and phase = 'post' and form = 'b'
    ),
    'attempts', (
      select count(*) from public.ppg_chapter_test_attempts
       where learner_id = auth.uid() and chapter_key = p_chapter_key and phase = 'post'
    ),
    'first_score', (
      select score from public.ppg_chapter_test_attempts
       where learner_id = auth.uid() and chapter_key = p_chapter_key and phase = 'post'
       order by attempt_seq asc limit 1
    ),
    'best_score', (
      select max(score) from public.ppg_chapter_test_attempts
       where learner_id = auth.uid() and chapter_key = p_chapter_key and phase = 'post'
    ),
    'last_score', (
      select score from public.ppg_chapter_test_attempts
       where learner_id = auth.uid() and chapter_key = p_chapter_key and phase = 'post'
       order by attempt_seq desc limit 1
    ),
    'submitted_at', (
      select submitted_at from public.ppg_chapter_test_attempts
       where learner_id = auth.uid() and chapter_key = p_chapter_key and phase = 'post'
       order by attempt_seq desc limit 1
    ),
    'feedback', public.ppg_chapter_test_feedback(auth.uid(), p_chapter_key, 'post')
  );

  return jsonb_build_object(
    'chapter_key', v_chapter.module_key,
    'course_key', v_chapter.course_key,
    'title_th', v_chapter.title_th,
    'title_en', v_chapter.title_en,
    'pre', v_pre,
    'post', v_post,
    'next_chapter_key', v_next,
    'next_unlocked', public.ppg_module_unlocked(auth.uid(), v_next)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_chapter_test_submit(p_chapter_key text, p_phase text, p_language text, p_answers jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_chapter public.ppg_modules%rowtype;
  v_form text;
  v_total integer;
  v_score integer;
  v_seq integer;
  v_first integer;
  v_best integer;
  v_passed boolean;
  v_next text;
  v_next_unlocked boolean;
  v_reward jsonb := '{}'::jsonb;
  v_xp integer := 0;
  v_badges jsonb := '[]'::jsonb;
begin
  if public.ppg_caller_role() <> 'learner' then
    raise exception 'permission_denied: ppg_chapter_test_submit is learner-only';
  end if;

  if not public.ppg_learner_gated(auth.uid()) then
    raise exception 'gate_closed: the #8 gate must pass before chapter tests';
  end if;

  if p_chapter_key !~ '^chapter-[0-9]{2}$' then
    raise exception 'chapter_denied: p_chapter_key must look like chapter-NN';
  end if;

  if p_phase is null or p_phase not in ('pre', 'post') then
    raise exception 'phase_denied: p_phase must be pre|post';
  end if;

  if p_language is null or p_language not in ('th', 'en') then
    raise exception 'language_denied: the taken language is th|en ONLY';
  end if;

  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then
    raise exception 'answers_denied: p_answers must be a JSON object';
  end if;

  select * into v_chapter
    from public.ppg_modules m
   where m.module_key = p_chapter_key;
  if not found then
    raise exception 'chapter_missing: no chapter row for %', p_chapter_key;
  end if;

  if v_chapter.publication_state <> 'published' then
    raise exception 'chapter_missing: the chapter is not published';
  end if;

  if not exists (
    select 1 from public.ppg_courses c
     where c.course_key = v_chapter.course_key and c.is_active
  ) then
    raise exception 'chapter_denied: the chapter is not on the active course';
  end if;

  -- The progression gate: the previous chapter's 70% post-test. Checked
  -- before the bank read so a locked chapter never scores an attempt.
  if not public.ppg_module_unlocked(auth.uid(), p_chapter_key) then
    raise exception 'chapter_locked: the previous chapter post-test must reach 70%% before this chapter opens';
  end if;

  v_form := case p_phase when 'pre' then 'a' else 'b' end;

  select count(distinct order_index) into v_total
    from public.ppg_chapter_test_questions
   where chapter_key = p_chapter_key and phase = p_phase and form = v_form;
  if v_total = 0 then
    raise exception 'bank_missing: no % bank for %', p_phase, p_chapter_key;
  end if;

  if p_phase = 'pre' and exists (
    select 1 from public.ppg_chapter_test_attempts
     where learner_id = auth.uid() and chapter_key = p_chapter_key and phase = 'pre'
  ) then
    raise exception 'pre_already_submitted: the chapter pre-test is one attempt (diagnostic only)';
  end if;

  select count(*) into v_score
    from public.ppg_chapter_test_questions q
   where q.chapter_key = p_chapter_key
     and q.phase = p_phase
     and q.form = v_form
     and q.is_correct
     and (p_answers ->> q.order_index::text) = q.option_key;

  select coalesce(max(attempt_seq), 0) + 1 into v_seq
    from public.ppg_chapter_test_attempts
   where learner_id = auth.uid() and chapter_key = p_chapter_key and phase = p_phase;

  insert into public.ppg_chapter_test_attempts
    (learner_id, chapter_key, phase, attempt_seq, language, answers, score, item_count)
  values
    (auth.uid(), p_chapter_key, p_phase, v_seq, p_language, p_answers, v_score, v_total);

  select score into v_first
    from public.ppg_chapter_test_attempts
   where learner_id = auth.uid() and chapter_key = p_chapter_key and phase = p_phase
   order by attempt_seq asc limit 1;

  select max(score) into v_best
    from public.ppg_chapter_test_attempts
   where learner_id = auth.uid() and chapter_key = p_chapter_key and phase = p_phase;

  v_passed := (v_best * 100) >= (70 * v_total);
  v_next := 'chapter-' || lpad((substring(p_chapter_key from 9)::integer + 1)::text, 2, '0');

  if p_phase = 'post' and v_passed then
    -- The unlock record IS the progression source of truth.
    insert into public.ppg_chapter_unlocks
      (learner_id, chapter_key, unlocked_by_score, item_count)
    values
      (auth.uid(), v_next, v_best, v_total)
    on conflict (learner_id, chapter_key) do update
      set unlocked_by_score = greatest(public.ppg_chapter_unlocks.unlocked_by_score, excluded.unlocked_by_score);

    -- The rewards: fixed XP once per chapter pass, badges once. A retry
    -- re-enters here and the ledger/award PKs return 0/false.
    v_reward := public.ppg_grant_chapter_rewards(auth.uid(), p_chapter_key, v_best, v_total);
    v_xp := coalesce((v_reward ->> 'xp_granted')::integer, 0);
    v_badges := coalesce(v_reward -> 'badges_granted', '[]'::jsonb);
  end if;

  v_next_unlocked := public.ppg_module_unlocked(auth.uid(), v_next);

  return jsonb_build_object(
    'ok', true,
    'chapter_key', p_chapter_key,
    'phase', p_phase,
    'attempt_seq', v_seq,
    'score', v_score,
    'total', v_total,
    'first_score', v_first,
    'best_score', v_best,
    'passed', v_passed,
    'next_chapter_key', v_next,
    'next_unlocked', v_next_unlocked,
    'xp_granted', v_xp,
    'badges_granted', v_badges,
    'feedback', public.ppg_chapter_test_feedback(auth.uid(), p_chapter_key, p_phase)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_check_self_check(p_lesson_key text, p_answers jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_outcome text;
  v_correct_total integer;
  v_correct_matched integer;
  v_wrong_answers integer;
  v_attempts integer;
  v_granted_xp integer := 0;
  v_badge_granted boolean := false;
begin
  if public.ppg_caller_role() != 'learner' then
    raise exception 'permission_denied: ppg_check_self_check is learner-only (the JWT role claim must be learner)';
  end if;

  if not public.ppg_learner_gated(auth.uid()) then
    raise exception 'gate_closed: the #8 gate (consent AND the Pre-Test submitted, OR the audited override) must stand before a Self-Check runs';
  end if;

  if not public.ppg_self_check_visible(auth.uid(), p_lesson_key) then
    raise exception 'lesson_not_visible: the Lesson is locked/draft/arched server-side — no check runs on it (never a hidden UI)';
  end if;

  select count(*) INTO v_correct_total
    FROM public.ppg_self_check_questions q
   WHERE q.lesson_key = p_lesson_key
     AND q.is_correct;

  select count(*) INTO v_correct_matched
    FROM public.ppg_self_check_questions q
   WHERE q.lesson_key = p_lesson_key
     AND q.is_correct
     AND (p_answers ->> q.order_index::text) = q.option_key;

  select count(*) INTO v_wrong_answers
    FROM public.ppg_self_check_questions q
   WHERE q.lesson_key = p_lesson_key
     AND NOT q.is_correct
     AND (p_answers ->> q.order_index::text) = q.option_key;

  if v_correct_matched = v_correct_total AND v_wrong_answers = 0 then
    v_outcome := 'pass';
  else
    v_outcome := 'fail';
  end if;

  select coalesce(max(e.attempt_seq), 0) + 1 INTO v_attempts
    FROM public.ppg_self_check_events e
   WHERE e.learner_id = auth.uid()
     AND e.lesson_key = p_lesson_key;

  insert into public.ppg_self_check_events (learner_id, lesson_key, outcome, attempt_seq, created_at)
  values (
    auth.uid(),
    p_lesson_key,
    v_outcome,
    v_attempts,
    now()
  );

  -- #76: the chapter loop is reward-driven by its post-test. A chapter
  -- lesson reached through the legacy Self-Check path records the event
  -- (history stays) but awards nothing; the mini-checks in the lesson
  -- player are formative and write nothing at all.
  if v_outcome = 'pass' and p_lesson_key like 'module-%' then
    if not exists (
      select 1
        from public.ppg_xp_ledger x
       where x.learner_id = auth.uid()
         and x.event_type = 'self_check_pass'
         and x.event_ref = p_lesson_key
    ) then
      insert into public.ppg_xp_ledger (learner_id, event_type, event_ref, amount, created_at)
      values (auth.uid(), 'self_check_pass', p_lesson_key, 50, now());
      v_granted_xp := 50;
    end if;

    if not exists (
      select 1
        from public.ppg_badge_awards b
       where b.learner_id = auth.uid()
         and b.badge_key = 'first_steps'
    ) then
      insert into public.ppg_badge_awards (learner_id, badge_key, award_event, event_ref, awarded_at)
      values (auth.uid(), 'first_steps', 'self_check_pass', p_lesson_key, now());
      v_badge_granted := true;
    end if;

    if not exists (
      select 1
        from public.ppg_badge_awards b
       where b.learner_id = auth.uid()
         and b.badge_key = 'mission_ready'
    ) then
      insert into public.ppg_badge_awards (learner_id, badge_key, award_event, event_ref, awarded_at)
      values (auth.uid(), 'mission_ready', 'self_check_pass', p_lesson_key, now());
    end if;
  end if;

  return jsonb_build_object(
    'lesson_key', p_lesson_key,
    'outcome', v_outcome,
    'attempt_seq', v_attempts,
    'xp_granted', v_granted_xp,
    'badge_granted', v_badge_granted
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_course_map()
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  SELECT jsonb_agg(
    jsonb_build_object(
      'module_key', m.module_key,
      'order_index', m.order_index,
      'skill_domain', m.skill_domain,
      'title_th', m.title_th,
      'title_en', m.title_en,
      'summary_th', m.summary_th,
      'summary_en', m.summary_en,
      'publication_state', m.publication_state,
      'lock_state',
        CASE WHEN public.ppg_module_unlocked(auth.uid(), m.module_key) THEN 'open' ELSE 'locked' END
    ) ORDER BY m.order_index
  )
  FROM public.ppg_modules m
  JOIN public.ppg_courses c ON c.course_key = m.course_key
  WHERE public.ppg_caller_role() IN ('teacher', 'admin')
     OR (
       c.is_active
       AND m.publication_state = 'published'
       AND public.ppg_learner_gated(auth.uid())
     );
$function$;

CREATE OR REPLACE FUNCTION public.ppg_create_attendance_session(p_session_date date, p_module_key text, p_label_th text, p_label_en text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_id uuid;
begin
  if public.ppg_caller_role() not in ('teacher', 'admin') then
    raise exception 'permission_denied: ppg_create_attendance_session is teacher/admin-only';
  end if;

  if not exists (
    select 1 from public.ppg_profiles p
     where p.id = auth.uid()
       and p.role in ('teacher', 'admin')
  ) then
    raise exception 'permission_denied: the caller profile is not staff';
  end if;

  if p_session_date is null then
    raise exception 'session_date_required: a session needs a date';
  end if;

  if p_module_key is null or btrim(p_module_key) = '' then
    raise exception 'module_required: a session needs a module';
  end if;

  if not exists (
    select 1 from public.ppg_modules m where m.module_key = p_module_key
  ) then
    raise exception 'module_missing: no module row for %', p_module_key;
  end if;

  insert into public.ppg_attendance_sessions (
    module_key, session_date, label_th, label_en, created_by
  )
  values (
    p_module_key,
    p_session_date,
    nullif(btrim(coalesce(p_label_th, '')), ''),
    nullif(btrim(coalesce(p_label_en, '')), ''),
    auth.uid()
  )
  on conflict (module_key, session_date) do update
    set label_th = coalesce(excluded.label_th, public.ppg_attendance_sessions.label_th),
        label_en = coalesce(excluded.label_en, public.ppg_attendance_sessions.label_en)
  returning id into v_id;

  return jsonb_build_object(
    'ok', true,
    'session_id', v_id,
    'module_key', p_module_key,
    'session_date', p_session_date
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_final_test_state(p_learner uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_learner uuid := coalesce(p_learner, auth.uid());
  v_first_score integer;
  v_first_version text;
  v_first_at timestamptz;
  v_best integer;
  v_attempts integer;
begin
  if v_learner is null then
    raise exception 'learner_required: ppg_final_test_state needs a learner';
  end if;
  if v_learner <> auth.uid() and public.ppg_caller_role() not in ('teacher','admin') then
    raise exception 'permission_denied: a learner may read only their own Final Test state';
  end if;

  select score, instrument_version, submitted_at
    into v_first_score, v_first_version, v_first_at
    from public.ppg_posttest_responses
   where learner_id = v_learner;

  select count(*), max(score)
    into v_attempts, v_best
    from (
      select score from public.ppg_posttest_responses
       where learner_id = v_learner and submitted_at IS NOT NULL
      union all
      select score from public.ppg_posttest_retry_attempts
       where learner_id = v_learner and submitted_at IS NOT NULL
    ) s;

  return jsonb_build_object(
    'completed', coalesce(v_attempts, 0) > 0,
    'first_score', v_first_score,
    'best_score', v_best,
    'attempts', coalesce(v_attempts, 0),
    'instrument_version', v_first_version,
    'first_submitted_at', v_first_at,
    'reward_granted', exists (
      select 1 from public.ppg_xp_ledger
       where learner_id = v_learner and event_type = 'final_test_pass'
    ),
    'reward_xp', coalesce((
      select sum(amount) from public.ppg_xp_ledger
       where learner_id = v_learner and event_type = 'final_test_pass'
    ), 0),
    'badge_granted', exists (
      select 1 from public.ppg_badge_awards
       where learner_id = v_learner and badge_key = 'final_test_complete'
    )
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_grade_mini_check(p_lesson_key text, p_order_index integer, p_option_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_step record;
begin
  select s.check_answer_key, s.check_explanation_th, s.check_explanation_en
    into v_step
    from public.ppg_lesson_steps s
    join public.ppg_lessons l on l.lesson_key = s.lesson_key
   where s.lesson_key = p_lesson_key
     and s.order_index = p_order_index
     and s.kind = 'check'
     and (
       public.ppg_caller_role() in ('teacher', 'admin')
       or (
         l.publication_state = 'published'
         and public.ppg_module_published(l.module_key)
         and public.ppg_learner_gated(auth.uid())
         and public.ppg_module_unlocked(auth.uid(), l.module_key)
       )
     );

  if not found then
    raise exception 'check_not_found: no visible mini-check for lesson %, step %', p_lesson_key, p_order_index;
  end if;

  if not exists (
    select 1
      from public.ppg_lesson_step_options o
     where o.lesson_key = p_lesson_key
       and o.step_order_index = p_order_index
       and o.option_key = p_option_key
  ) then
    raise exception 'option_not_found: option % is not part of lesson %, step %', p_option_key, p_lesson_key, p_order_index;
  end if;

  -- Correctness + the explanation only. The answer key stays server-side.
  return jsonb_build_object(
    'correct', p_option_key = v_step.check_answer_key,
    'explanation_th', v_step.check_explanation_th,
    'explanation_en', v_step.check_explanation_en
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_insert_submission(p_learner_id uuid, p_mission_id text, p_submission_seq integer, p_storage_path text, p_file_magic text, p_file_size bigint, p_reflection text)
 RETURNS SETOF ppg_submission_status
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if public.ppg_caller_role() <> 'learner' or auth.uid() <> p_learner_id then
    raise exception 'denied_caller: the caller''s own uid NEVER inserts a stranger''s submission';
  end if;
  if not public.ppg_module_published(p_mission_id) then
    raise exception 'mission_not_visible: the parent module % is archived/draft server-side — no submission runs on it (never a hidden UI)', p_mission_id;
  end if;
  if p_file_magic not in ('pptx','ppt') then
    raise exception 'magic_byte_rejected: the file signature NEVER is .pptx/.ppt (round %1$2s)',
      p_submission_seq;
  end if;
  if p_file_size < 1 or p_file_size > 25000000 then
    raise exception 'submission_size_denied: 25 MB max, never an oversize smuggle (round %1$2s)',
      p_submission_seq;
  end if;
  if p_storage_path not like 'submissions/' || p_learner_id || '/' || p_mission_id || '/' || p_submission_seq then
    raise exception 'path_scheme_denied: submissions/{learnerId}/{missionId}/{submissionId} ONLY (round %1$2s)',
      p_submission_seq;
  end if;
  insert into public.ppg_submissions (learner_id, mission_id, submission_seq,
    storage_path, file_magic, file_size, reflection, status)
    values (p_learner_id, p_mission_id, p_submission_seq,
      p_storage_path, p_file_magic, p_file_size, p_reflection, 'in_progress');
  return query
    select status from public.ppg_submissions
    where learner_id = p_learner_id
      and mission_id = p_mission_id
      and submission_seq = p_submission_seq;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_lesson_steps(p_lesson_key text)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'lesson_key', s.lesson_key,
        'order_index', s.order_index,
        'kind', s.kind,
        'body_th', s.body_th,
        'body_en', s.body_en,
        'check',
          case when s.kind = 'check' then jsonb_build_object(
            'prompt_th', s.check_prompt_th,
            'prompt_en', s.check_prompt_en,
            'options', coalesce(
              (
                select jsonb_agg(
                  jsonb_build_object(
                    'option_key', o.option_key,
                    'option_th', o.option_th,
                    'option_en', o.option_en
                  ) order by o.option_key
                )
                from public.ppg_lesson_step_options o
                where o.lesson_key = s.lesson_key
                  and o.step_order_index = s.order_index
              ),
              '[]'::jsonb
            )
          )
          else null
          end
      ) order by s.order_index
    )::jsonb,
    '[]'::jsonb
  )
  from public.ppg_lesson_steps s
  join public.ppg_lessons l on l.lesson_key = s.lesson_key
  where s.lesson_key = p_lesson_key
    and (
      public.ppg_caller_role() in ('teacher', 'admin')
      or (
        l.publication_state = 'published'
        and public.ppg_module_published(l.module_key)
        and public.ppg_learner_gated(auth.uid())
        and public.ppg_module_unlocked(auth.uid(), l.module_key)
      )
    );
$function$;

CREATE OR REPLACE FUNCTION public.ppg_mark_lesson_read(p_lesson_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_rows integer;
  v_total integer;
begin
  if public.ppg_caller_role() <> 'learner' then
    raise exception 'permission_denied: ppg_mark_lesson_read is learner-only';
  end if;

  if v_uid is null then
    raise exception 'permission_denied: a learner session is required';
  end if;

  if p_lesson_key is null or p_lesson_key !~ '^(module|chapter)-[0-9]{2}-lesson-[0-9]{2}$' then
    raise exception 'lesson_denied: p_lesson_key must look like module-NN-lesson-NN or chapter-NN-lesson-NN';
  end if;

  if not public.ppg_learner_gated(v_uid) then
    raise exception 'gate_closed: the #8 gate must pass before a lesson read is claimed';
  end if;

  if not exists (
    select 1
      from public.ppg_lessons l
     where l.lesson_key = p_lesson_key
       and l.publication_state = 'published'
       and public.ppg_module_published(l.module_key)
       and public.ppg_module_unlocked(v_uid, l.module_key)
  ) then
    raise exception 'lesson_not_visible: the Lesson is locked/draft/archived server-side — no read credit is claimable';
  end if;

  insert into public.ppg_xp_ledger (learner_id, event_type, event_ref, amount)
  values (v_uid, 'lesson_read', p_lesson_key, 20)
  on conflict (learner_id, event_type, event_ref) do nothing;

  get diagnostics v_rows = row_count;

  select coalesce(sum(x.amount)::int, 0::int)
    into v_total
    from public.ppg_xp_ledger x
   where x.learner_id = v_uid;

  if v_rows > 0 then
    return jsonb_build_object(
      'ok', true,
      'awarded', true,
      'already', false,
      'amount', 20,
      'total', v_total
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'awarded', false,
    'already', true,
    'amount', 0,
    'total', v_total
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_mission_history(p_module_key text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'module_key', a.module_key,
        'attempt_seq', a.attempt_seq,
        'outcome', a.outcome,
        'score_pct', a.score_pct
      ) ORDER BY a.attempt_seq
    )::jsonb,
    '[]'::jsonb
  )
  FROM public.ppg_mission_attempts a
  WHERE a.module_key = p_module_key
    AND a.learner_id = auth.uid()
    AND public.ppg_caller_role() = 'learner'
    AND public.ppg_module_published(a.module_key);
$function$;

CREATE OR REPLACE FUNCTION public.ppg_module_lessons(p_module_key text)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'lesson_key', l.lesson_key,
        'module_key', l.module_key,
        'order_index', l.order_index,
        'title_th', l.title_th,
        'title_en', l.title_en,
        'what_learn_th', l.what_learn_th,
        'what_learn_en', l.what_learn_en,
        'why_th', l.why_th,
        'why_en', l.why_en,
        'body_th', l.body_th,
        'body_en', l.body_en,
        'what_next_th', l.what_next_th,
        'what_next_en', l.what_next_en,
        'publication_state', l.publication_state
      ) ORDER BY l.order_index
    )::jsonb,
    '[]'::jsonb
  )
  FROM public.ppg_lessons l
  JOIN public.ppg_modules m ON l.module_key = m.module_key
  WHERE l.module_key = p_module_key
    AND (
      public.ppg_caller_role() IN ('teacher', 'admin')
      OR (
        l.publication_state = 'published'
        AND public.ppg_module_published(m.module_key)
        AND public.ppg_learner_gated(auth.uid())
        AND public.ppg_module_unlocked(auth.uid(), m.module_key)
      )
    );
$function$;

CREATE OR REPLACE FUNCTION public.ppg_pdf_summary()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_count integer;
  v_pretest jsonb;
  v_posttest jsonb;
  v_rubric jsonb;
  v_satisfaction jsonb;
  v_pre_n integer;
  v_post_n integer;
  v_rub_n integer;
  v_sat_n integer;
begin
  -- Gate: the role. Teacher/Admin only — the JWT's role claim is the
  -- authority (never a Postgres role); a learner/stranger gets
  -- `permission_denied`. coalesce() so a MISSING role claim can never slip
  -- the `not in` (NULL is not TRUE in plpgsql IF). #16's pattern exactly.
  if coalesce(public.ppg_caller_role(), '') not in ('teacher', 'admin') then
    raise exception 'permission_denied: ppg_pdf_summary is teacher/admin-only (the JWT role claim is the authority)';
  end if;

  -- The cohort: every learner profile (the SAME population #16's extract
  -- ships — the report speaks about the very participants the export runs).
  select count(*) into v_count
    from public.ppg_profiles where role = 'learner';

  -- Pre-Test: the submitted-only mean/min/max (an autosaved draft has no
  -- score and never pollutes the mean). round(avg,2) is THE mean the PDF
  -- prints — the renderer never recomputes anything (a number the report
  -- shows is a number the database produced). Empty: count 0, mean NULL
  -- (json null → the renderer prints an em dash — never a NaN).
  select count(*),
         jsonb_build_object(
           'submitted_count', count(*),
           'mean', round(avg(score), 2),
           'min', min(score),
           'max', max(score))
    into v_pre_n, v_pretest
    from public.ppg_pretest_responses
   where submitted_at is not null;

  -- Post-Test: the same shape (#15's instrument; the pre/post comparison is
  -- the whole point of the research tables).
  select count(*),
         jsonb_build_object(
           'submitted_count', count(*),
           'mean', round(avg(score), 2),
           'min', min(score),
           'max', max(score))
    into v_post_n, v_posttest
    from public.ppg_posttest_responses
   where submitted_at is not null;

  -- Rubric: EVERY distribution the report draws —
  --   * the 7 criteria (each: how many reviews scored it 1/2/3/4/5 + the
  --     mean; the bilingual labels ride ppg_rubric_criteria so the report's
  --     criterion names are the seeded ones, not a renderer copy),
  --   * the total-score bands 7–13 / 14–20 / 21–27 / 28–35 (the 7×1–5 /
  --     total 7–35 rubric divided in quartiles — the headline distribution),
  --   * the decision tally (approved | needs_improvement).
  -- Every aggregate rides the WHOLE append-only review stream. Empty: the
  -- per-criterion arrays still ride (all counts 0, mean NULL) — the table
  -- prints its seven named rows, never an empty hole.
  select count(*),
         jsonb_build_object(
           'review_count', count(*),
           'total_mean', round(avg(total_score), 2),
           'decisions', jsonb_build_object(
             'approved',           count(*) filter (where decision = 'approved'),
             'needs_improvement',  count(*) filter (where decision = 'needs_improvement')),
           'total_distribution', jsonb_build_object(
             '7-13',   count(*) filter (where total_score between 7  and 13),
             '14-20',  count(*) filter (where total_score between 14 and 20),
             '21-27',  count(*) filter (where total_score between 21 and 27),
             '28-35',  count(*) filter (where total_score between 28 and 35)),
           'criteria', (
             select coalesce(
               jsonb_agg(
                 jsonb_build_object(
                   'ordinal',   b.ord,
                   'criterion', b.key,
                   'label_th',  coalesce(lb.label_th, b.key),
                   'label_en',  coalesce(lb.label_en, b.key),
                   'reviews',   b.n,
                   'mean',      round(b.avg_score, 2),
                   'counts',    b.counts)
                 order by b.ord),
               '[]'::jsonb)
             from (
               select 1 as ord, 'content_structure' as key,
                      count(r.score_content_structure) as n,
                      avg(r.score_content_structure)   as avg_score,
                      jsonb_build_object(
                        '1', count(*) filter (where r.score_content_structure = 1),
                        '2', count(*) filter (where r.score_content_structure = 2),
                        '3', count(*) filter (where r.score_content_structure = 3),
                        '4', count(*) filter (where r.score_content_structure = 4),
                        '5', count(*) filter (where r.score_content_structure = 5)) as counts
                 from public.ppg_rubric_reviews r
               union all
               select 2, 'text_formatting',
                      count(r.score_text_formatting),
                      avg(r.score_text_formatting),
                      jsonb_build_object(
                        '1', count(*) filter (where r.score_text_formatting = 1),
                        '2', count(*) filter (where r.score_text_formatting = 2),
                        '3', count(*) filter (where r.score_text_formatting = 3),
                        '4', count(*) filter (where r.score_text_formatting = 4),
                        '5', count(*) filter (where r.score_text_formatting = 5))
                 from public.ppg_rubric_reviews r
               union all
               select 3, 'images_visual',
                      count(r.score_images_visual),
                      avg(r.score_images_visual),
                      jsonb_build_object(
                        '1', count(*) filter (where r.score_images_visual = 1),
                        '2', count(*) filter (where r.score_images_visual = 2),
                        '3', count(*) filter (where r.score_images_visual = 3),
                        '4', count(*) filter (where r.score_images_visual = 4),
                        '5', count(*) filter (where r.score_images_visual = 5))
                 from public.ppg_rubric_reviews r
               union all
               select 4, 'slide_design',
                      count(r.score_slide_design),
                      avg(r.score_slide_design),
                      jsonb_build_object(
                        '1', count(*) filter (where r.score_slide_design = 1),
                        '2', count(*) filter (where r.score_slide_design = 2),
                        '3', count(*) filter (where r.score_slide_design = 3),
                        '4', count(*) filter (where r.score_slide_design = 4),
                        '5', count(*) filter (where r.score_slide_design = 5))
                 from public.ppg_rubric_reviews r
               union all
               select 5, 'powerpoint_tool_usage',
                      count(r.score_tool_usage),
                      avg(r.score_tool_usage),
                      jsonb_build_object(
                        '1', count(*) filter (where r.score_tool_usage = 1),
                        '2', count(*) filter (where r.score_tool_usage = 2),
                        '3', count(*) filter (where r.score_tool_usage = 3),
                        '4', count(*) filter (where r.score_tool_usage = 4),
                        '5', count(*) filter (where r.score_tool_usage = 5))
                 from public.ppg_rubric_reviews r
               union all
               select 6, 'creativity',
                      count(r.score_creativity),
                      avg(r.score_creativity),
                      jsonb_build_object(
                        '1', count(*) filter (where r.score_creativity = 1),
                        '2', count(*) filter (where r.score_creativity = 2),
                        '3', count(*) filter (where r.score_creativity = 3),
                        '4', count(*) filter (where r.score_creativity = 4),
                        '5', count(*) filter (where r.score_creativity = 5))
                 from public.ppg_rubric_reviews r
               union all
               select 7, 'completeness',
                      count(r.score_completeness),
                      avg(r.score_completeness),
                      jsonb_build_object(
                        '1', count(*) filter (where r.score_completeness = 1),
                        '2', count(*) filter (where r.score_completeness = 2),
                        '3', count(*) filter (where r.score_completeness = 3),
                        '4', count(*) filter (where r.score_completeness = 4),
                        '5', count(*) filter (where r.score_completeness = 5))
                 from public.ppg_rubric_reviews r
             ) b
             left join public.ppg_rubric_criteria lb on lb.criterion_key = b.key
           ))
    into v_rub_n, v_rubric
    from public.ppg_rubric_reviews;
  -- Satisfaction: the tally per survey item per choice (the survey has NO
  -- answer key — satisfaction has no right answer, so it is tallied, never
  -- averaged). The answers' jsonb rides jsonb_each_text (submitted-only).
  -- Empty: items = [] — the renderer prints its graceful 'no responses' line.
  select count(*),
         jsonb_build_object(
           'submitted_count', count(*),
           'items', coalesce((
             select jsonb_agg(jsonb_build_object('item', s.item, 'tallies', s.tallies)
                              order by s.item)
             from (
               select x.item,
                      jsonb_object_agg(x.choice, x.n) as tallies
               from (
                 select j.key as item, j.value as choice, count(*) as n
                   from public.ppg_survey_responses r
                   cross join lateral jsonb_each_text(r.answers) j
                  where r.submitted_at is not null
                    and r.answers is not null
                  group by j.key, j.value
               ) x
               group by x.item
             ) s),
             '[]'::jsonb))
    into v_sat_n, v_satisfaction
    from public.ppg_survey_responses
   where submitted_at is not null;

  -- Exactly ONE audit event, SAME transaction, SAME call — who (actor_id),
  -- what (action 'pdf_summary' — the #16 'research_export' vocabulary on the
  -- same append-only stream, ADR-0002 — + the participant/instrument counts
  -- the report carried), when (created_at = now(), pinned to this
  -- transaction). The empty-cohort run is audited too: opening the data is
  -- still the access event.
  insert into public.ppg_audit_events
    (actor_id, action, target_type, target_id, details, created_at)
  values (
    auth.uid(),
    'pdf_summary',
    'cohort',
    'all_participants',
    jsonb_build_object(
      'report', 'cohort_summary',
      'participant_count', v_count,
      'pretest_submitted', v_pre_n,
      'posttest_submitted', v_post_n,
      'rubric_review_count', v_rub_n,
      'survey_submitted', v_sat_n
    ),
    now()
  );

  return jsonb_build_object(
    'generated_at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'participant_count', v_count,
    'pretest', v_pretest,
    'posttest', v_posttest,
    'rubric', v_rubric,
    'satisfaction', v_satisfaction
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_posttest_start(p_language text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_version text;
  v_first_submitted timestamptz;
  v_latest integer;
begin
  if public.ppg_caller_role() != 'learner' then
    raise exception 'permission_denied: ppg_posttest_start is learner-only (JWT role claim must be learner)';
  end if;
  if p_language is null or p_language not in ('th','en') then
    raise exception 'language_denied: the taken language is th|en ONLY';
  end if;
  if not public.ppg_posttest_unlocked(auth.uid()) then
    raise exception 'final_project_not_accepted: the Final Test unlocks ONLY on the Final Project''s acceptance';
  end if;

  select i.version into v_version
    from public.ppg_posttest_instruments i
   order by i.version desc
   limit 1;
  if v_version is null then
    raise exception 'instrument_missing: no seeded Final Test instrument to start';
  end if;

  -- Attempt 1 is the research row.
  insert into public.ppg_posttest_responses (learner_id, instrument_version, language)
    values (auth.uid(), v_version, p_language)
  on conflict (learner_id) do nothing;

  -- An open research row may still point at an older test version; keep it
  -- current until it is submitted.
  update public.ppg_posttest_responses
     set instrument_version = v_version
   where learner_id = auth.uid()
     and submitted_at IS NULL
     and instrument_version <> v_version;

  select submitted_at into v_first_submitted
    from public.ppg_posttest_responses
   where learner_id = auth.uid();

  if v_first_submitted IS NULL then
    return; -- still on attempt 1
  end if;

  -- Retries: resume the newest open retry, otherwise open the next one.
  select max(attempt_no) into v_latest
    from public.ppg_posttest_retry_attempts
   where learner_id = auth.uid();

  if v_latest IS NULL then
    insert into public.ppg_posttest_retry_attempts
      (learner_id, attempt_no, instrument_version, language)
    values (auth.uid(), 2, v_version, p_language);
    return;
  end if;

  if exists (
    select 1 from public.ppg_posttest_retry_attempts
     where learner_id = auth.uid()
       and attempt_no = v_latest
       and submitted_at IS NULL
  ) then
    return; -- resume the open retry
  end if;

  insert into public.ppg_posttest_retry_attempts
    (learner_id, attempt_no, instrument_version, language)
  values (auth.uid(), v_latest + 1, v_version, p_language);
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_posttest_submit(p_answers jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_first_open boolean := false;
  v_attempt_no integer;
  v_version text;
  v_answer_key jsonb;
  v_score integer;
begin
  if public.ppg_caller_role() != 'learner' then
    raise exception 'permission_denied: ppg_posttest_submit is learner-only (JWT role claim must be learner)';
  end if;
  if not public.ppg_posttest_unlocked(auth.uid()) then
    raise exception 'final_project_not_accepted: the Final Test unlocks ONLY on the Final Project''s acceptance';
  end if;

  select true, instrument_version into v_first_open, v_version
    from public.ppg_posttest_responses
   where learner_id = auth.uid()
     and submitted_at IS NULL;

  if not found then
    v_first_open := false;
    select attempt_no, instrument_version into v_attempt_no, v_version
      from public.ppg_posttest_retry_attempts
     where learner_id = auth.uid()
       and submitted_at IS NULL
     order by attempt_no desc
     limit 1;
  end if;

  if v_version IS NULL then
    raise exception 'response_missing: no open Final Test attempt to submit (call ppg_posttest_start first)';
  end if;

  SELECT i.answer_key INTO v_answer_key
    FROM public.ppg_posttest_instruments i
   WHERE i.version = v_version;
  if v_answer_key IS NULL then
    raise exception 'instrument_missing: no answer key for instrument %', v_version;
  end if;

  v_score = (
    select count(*)
      from jsonb_each_text(v_answer_key) a
     where exists (
      select 1
        from jsonb_each_text(p_answers) p
       where p.key = a.key
         and p.value = a.value
    )
  );

  if v_first_open then
    update public.ppg_posttest_responses r
       set answers = p_answers,
           score = v_score,
           submitted_at = now()
     where r.learner_id = auth.uid()
       and r.submitted_at IS NULL;
  else
    update public.ppg_posttest_retry_attempts r
       set answers = p_answers,
           score = v_score,
           submitted_at = now()
     where r.learner_id = auth.uid()
       and r.attempt_no = v_attempt_no
       and r.submitted_at IS NULL;
  end if;

  if not found then
    raise exception 'already_submitted_or_missing: no open attempt to submit (a retry appends, it never overwrites)';
  end if;

  -- The one-time completion reward: 400 XP + final_test_complete, idempotent
  -- by the ledger PK and award PK, so repeated attempts grant nothing more.
  perform public.ppg_grant_final_test_reward(auth.uid(), 'final-test');

  return v_score;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_prettest_start(p_language text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_version text;
  v_consent boolean;
begin
  -- Gate 1: the caller is a learner (the JWT's role claim; a teacher/admin
  -- smuggling the start reaches `permission_denied` — never a staff row in
  -- the research instrument).
  if public.ppg_caller_role() != 'learner' then
    raise exception 'permission_denied: ppg_prettest_start is learner-only (JWT role claim must be learner)';
  end if;

  if p_language is null or p_language not in ('th','en') then
    raise exception 'language_denied: the taken language is th|en ONLY';
  end if;

  -- Gate 2 mirrors the submit's own gate: consent first — the flag lives in
  -- the learner's own profile row under their own SELECT (RLS); an
  -- unconsented learner never starts the instrument (the respectful
  -- explanation is the UI's state, never a silent start).
  SELECT p.consent
    INTO v_consent
    FROM public.ppg_profiles p
   WHERE p.id = auth.uid() AND p.consent;
  if not FOUND then
    raise exception 'consent_not_yet: the consent flag is unset; the Pre-Test is blocked (the respectful explanation is the UI''s state, never a silent start)';
  end if;

  select i.version into v_version
    from public.ppg_pretest_instruments i
   order by i.version desc
   limit 1;
  if v_version is null then
    raise exception 'instrument_missing: no seeded Pre-Test instrument to start';
  end if;

  insert into public.ppg_pretest_responses (learner_id, instrument_version, language)
    values (auth.uid(), v_version, p_language)
  on conflict (learner_id) do nothing;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_prettest_submit(p_answers jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_answer_key jsonb;
  v_score integer;
  v_consent boolean;
begin
  -- Gate 1: the caller is a learner (the JWT's role claim; a teacher/admin
  -- smuggling the submit reaches `permission_denied` — never a silent write
  -- on someone else's response). A learner's own row is the only row the
  -- UPDATE below may touch (the WHERE `learner_id = auth.uid()`).
  if public.ppg_caller_role() != 'learner' then
    raise exception 'permission_denied: ppg_prettest_submit is learner-only (JWT role claim must be learner)';
  end if;

  -- Gate 2: consent first — the flag lives in the learner's own profile row
  -- under their own SELECT (RLS); a unconsented learner has no response row
  -- to UPDATE (the 0-row UPDATE below is harmless, the gate raises).
  SELECT p.consent
    INTO v_consent
   FROM public.ppg_profiles p
  WHERE p.id = auth.uid() AND p.consent;
  if not FOUND then
    raise exception 'consent_not_yet: the consent flag is unset; the Pre-Test is blocked (the respectful explanation is the UI''s state, never a silent start)';
  end if;
  -- The key read below carries the instrument's answer key into v_answer_key.
  SELECT i.answer_key INTO v_answer_key
    FROM public.ppg_pretest_instruments i
  WHERE i.version = (
    select instrument_version
      from public.ppg_pretest_responses
    where learner_id = auth.uid()
  );
  if v_answer_key IS NULL then
    raise exception 'response_missing: no Pre-Test response row to submit (insert one first via ppg_prettest_upsert''s insert path)';
  end if;

  -- The score: the server-side sum of `p_answers` that match the key. The
  -- key read rides the definer's rights (RLS on the instrument's key column
  -- denies a client SELECT; the definer never bypasses the learner's own-row
  -- read on the response below).
  v_score = (
    select count(*)
      from jsonb_each_text(v_answer_key) a
     where exists (
      select 1
        from jsonb_each_text(p_answers) p
     where p.key = a.key
       and p.value = a.value
    )
  );

  -- The atomic stamp + score, same transaction: the UPDATE of the learner's
  -- own row (the definer's rights make it possible across RLS — the learner
  -- alone may UPDATE their own row pre-submission; the WHERE clause narrows
  -- to their own row, so a learner smuggling a submit on someone else's
  -- response reaches `UPDATE 0`, never a silent write; the immutable trigger
  -- denies a later UPDATE/DELETE).
  UPDATE public.ppg_pretest_responses r
     set answers = p_answers,
         score = v_score,
         submitted_at = now()
   WHERE r.learner_id = auth.uid()
     and r.submitted_at IS NULL;
  if not FOUND then
    raise exception 'already_submitted_or_missing: the response is already submitted (single-attempt) or no row to submit; the second submit cannot find an un-submitted row';
  end if;
  return v_score;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_prettest_unlock_override(p_target_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  old_override boolean;
begin
  if public.ppg_caller_role() != 'admin' then
    raise exception 'permission_denied: ppg_prettest_unlock_override is admin-only (JWT role claim must be admin)';
  end if;

  SELECT t.prettest_unlocked_override INTO old_override
    FROM public.ppg_profiles t
  WHERE t.id = p_target_id;

  if old_override IS NULL then
    raise exception 'target_missing: no profile for p_target_id';
  end if;

  UPDATE public.ppg_profiles t
     set prettest_unlocked_override = true
   WHERE t.id = p_target_id;

  insert into public.ppg_audit_events
    (actor_id, action, target_type, target_id, details, created_at)
  values (
    auth.uid(),
    'prettest_unlock_override',
    'profile',
    p_target_id::text,
    jsonb_build_object(
      'old_override', old_override::text,
      'new_override', 'true'
    ),
    now()
  );
  return;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_provision_finalize(p_target_id uuid, p_student_id text, p_full_name text, p_line_result text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  has_profile boolean;
begin
  -- Gate 1: an admin OR a teacher may call (Teacher/Admin both provision #7's
  -- story — the JWT's role claim, never a Postgres role — Supa ships only
  -- anon/authenticated/service_role as DB roles).
  if public.ppg_caller_role() != 'admin' and public.ppg_caller_role() != 'teacher' then
    raise exception 'permission_denied: ppg_provision_finalize is admin/teacher-only (JWT role claim must be admin or teacher)';
  end if;

  -- Gate 2: the target must exist when one is given (an admin/teacher can never
  -- silently-0-row a finalize for a never-created account). The assert rides
  -- the definer's (RLS-bypass) read; the profile row materialises from the
  -- admin createUser's own after-insert trigger, so its presence proves the
  -- trigger fired for the Auth-admin API's INSERT — not a hand-seed.
  if p_target_id is not null then
    SELECT t.id IS NOT NULL INTO has_profile
      FROM public.ppg_profiles t
     WHERE t.id = p_target_id;

    if has_profile is null or has_profile = false then
      raise exception 'target_missing: no profile for p_target_id';
    end if;

    -- The UPDATE of the created account's role claim — gotrue's admin
    -- createUser INSERTs the row with `role = 'authenticated'` (its default
    -- group), so the provisioned learner would otherwise sign in with a JWT
    -- whose `role` claim is `authenticated`: denied by every profile policy.
    -- The definer's rights make the UPDATE possible across auth.users (RLS is
    -- disabled on auth.users — the gotrue's own table, not the repo's); the
    -- gate above made it admin/teacher-only. The metadata rewrite carries the
    -- provisioned handle + name + the one-time-flag verbatim so the #56
    -- inspect (and a later re-trigger) has the raw material on the row.
    UPDATE auth.users u
       set role = 'learner'::text,
         raw_user_meta_data = jsonb_build_object(
           'student_id', p_student_id,
           'full_name', p_full_name,
           'role', 'learner'::text,
           'must_change_password', true
         )
     WHERE u.id = p_target_id;
  end if;

  -- Exactly one audit event, same transaction, same call — for every line
  -- result, created/duplicate/malformed alike (the bilingual report's per-line
  -- status rides this stream). No password material in `details`: the verb is
  -- the provision; the object is the account; the identity is the student_id
  -- handle (no FK keeps the stream append-only); the detail is the line's
  -- name + result.
  insert into public.ppg_audit_events
    (actor_id, action, target_type, target_id, details, created_at)
  values (
    auth.uid(),
    'provision',
    'account',
    p_student_id,
    jsonb_build_object(
      'student_id', p_student_id,
      'full_name', p_full_name,
      'line_result', p_line_result
    ),
    now()
  );

  return;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_read_latest_review(p_mission_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_latest jsonb := '{}'::jsonb;
  v_history jsonb := '[]'::jsonb;
begin
  if public.ppg_caller_role() not in ('learner','teacher','admin') then
    raise exception 'denied_role: the result read is learner/teacher/admin-only';
  end if;

  select jsonb_build_object(
    'submission_seq', r.submission_seq,
    'scores', jsonb_build_object(
      'content_structure', r.score_content_structure,
      'text_formatting', r.score_text_formatting,
      'images_visual', r.score_images_visual,
      'slide_design', r.score_slide_design,
      'powerpoint_tool_usage', r.score_tool_usage,
      'creativity', r.score_creativity,
      'completeness', r.score_completeness
    ),
    'total_score', r.total_score,
    'decision', r.decision,
    'feedback_th', r.feedback_th,
    'feedback_en', r.feedback_en
  ) into v_latest
    from public.ppg_rubric_reviews r
    where r.mission_id = p_mission_id
      and (
        public.ppg_caller_role() in ('teacher','admin')
        or (public.ppg_caller_role() = 'learner' and r.learner_id = auth.uid())
      )
    order by r.submission_seq desc
    limit 1;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'submission_seq', r.submission_seq,
        'scores', jsonb_build_object(
          'content_structure', r.score_content_structure,
          'text_formatting', r.score_text_formatting,
          'images_visual', r.score_images_visual,
          'slide_design', r.score_slide_design,
          'powerpoint_tool_usage', r.score_tool_usage,
          'creativity', r.score_creativity,
          'completeness', r.score_completeness
        ),
        'total_score', r.total_score,
        'decision', r.decision,
        'feedback_th', r.feedback_th,
        'feedback_en', r.feedback_en
      ) ORDER BY r.submission_seq asc
    )::jsonb,
    '[]'::jsonb
  ) into v_history
    from public.ppg_rubric_reviews r
    where r.mission_id = p_mission_id
      and (
        public.ppg_caller_role() in ('teacher','admin')
        or (public.ppg_caller_role() = 'learner' and r.learner_id = auth.uid())
      );

  return jsonb_build_object(
    'latest', v_latest,
    'history', v_history
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_read_mission(p_module_key text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  select jsonb_build_object(
    'module_key', m.module_key,
    'instructions_th', m.instructions_th,
    'instructions_en', m.instructions_en,
    'pass_threshold_pct', 70,
    'questions', q.agg
  )
  FROM public.ppg_knowledge_missions m
  JOIN LATERAL (
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'module_key', x.module_key,
          'order_index', x.order_index,
          'option_key', x.option_key,
          'prompt_th', x.prompt_th,
          'prompt_en', x.prompt_en,
          'option_th', x.option_th,
          'option_en', x.option_en
        ) ORDER BY x.order_index, x.option_key
      )::jsonb,
      '[]'::jsonb
    ) agg
    FROM public.ppg_knowledge_mission_questions x
    WHERE x.module_key = p_module_key
      AND (
        public.ppg_caller_role() in ('teacher', 'admin')
        OR (
          public.ppg_caller_role() = 'learner'
          AND public.ppg_knowledge_mission_visible(auth.uid(), p_module_key)
        )
      )
  ) q ON TRUE
  WHERE m.module_key = p_module_key
    AND (
      public.ppg_caller_role() in ('teacher', 'admin')
      OR (
        public.ppg_caller_role() = 'learner'
        AND public.ppg_knowledge_mission_visible(auth.uid(), p_module_key)
      )
    );
$function$;

CREATE OR REPLACE FUNCTION public.ppg_read_practical(p_module_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  return to_jsonb(p)
    from public.ppg_practical_missions p
    where p.module_key = p_module_key
      and (
        public.ppg_caller_role() in ('teacher','admin')
        or (
          public.ppg_caller_role() = 'learner'
          and public.ppg_learner_gated(auth.uid())
          and public.ppg_module_published(p.module_key)
          and p.archived_at is null
        )
      );
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_research_export(p_format text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_rows jsonb;
  v_columns jsonb := '[
    "student_id", "full_name",
    "pretest_instrument_version", "pretest_language", "pretest_score", "pretest_submitted_at",
    "posttest_instrument_version", "posttest_language", "posttest_score",
    "posttest_best_score", "posttest_attempts", "posttest_submitted_at",
    "chapter_test_results", "mission_results",
    "satisfaction_instrument_version", "satisfaction_language",
    "satisfaction_answers", "satisfaction_submitted_at",
    "legacy_practical_fields",
    "legacy_rubric_review_count", "legacy_rubric_latest_mission",
    "legacy_rubric_latest_round", "legacy_rubric_latest_total",
    "legacy_rubric_latest_decision"
  ]'::jsonb;
  v_count integer;
  v_dump text;
begin
  if coalesce(public.ppg_caller_role(), '') not in ('teacher', 'admin') then
    raise exception 'permission_denied: ppg_research_export is teacher/admin-only (the JWT role claim is the authority)';
  end if;

  if p_format is null or p_format not in ('csv', 'xlsx', 'sql') then
    raise exception 'export_format_denied: p_format must be csv | xlsx | sql (the PDF report is issue #17)';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'student_id', p.student_id,
        'full_name', p.full_name,
        'pretest_instrument_version', pre.instrument_version,
        'pretest_language', pre.language,
        'pretest_score', pre.score,
        'pretest_submitted_at',
          to_char(pre.submitted_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        -- The Final Test: ppg_posttest_responses is attempt 1 (the research
        -- measure and its version); the retry stream only adds attempts.
        'posttest_instrument_version', post.instrument_version,
        'posttest_language', post.language,
        'posttest_score', post.score,
        'posttest_best_score', ft.best_score,
        'posttest_attempts', coalesce(ft.attempts, 0),
        'posttest_submitted_at',
          to_char(post.submitted_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        -- The per-chapter parallel forms: one entry per chapter/phase with
        -- attempts, first/best/last scores and the item count.
        'chapter_test_results', coalesce(ch.results, '[]'::jsonb),
        -- Mission completion + append-only attempt history.
        'mission_results', jsonb_build_object(
          'completed_module_keys', coalesce(mc.completed, '[]'::jsonb),
          'attempts', coalesce(ma.attempts, '[]'::jsonb)
        ),
        'satisfaction_instrument_version', sur.instrument_version,
        'satisfaction_language', sur.language,
        'satisfaction_answers', sur.answers,
        'satisfaction_submitted_at',
          to_char(sur.submitted_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        -- The retired worksheet/rubric columns are kept, but clearly marked.
        'legacy_practical_fields',
          'legacy: practical worksheets + rubric scoring retired by the CAI course (ADR-0005); values preserved for cohort history',
        'legacy_rubric_review_count', coalesce(rub.review_count, 0),
        'legacy_rubric_latest_mission', rub.mission_id,
        'legacy_rubric_latest_round', rub.submission_seq,
        'legacy_rubric_latest_total', rub.total_score,
        'legacy_rubric_latest_decision', rub.decision
      )
      order by p.student_id
    ),
    '[]'::jsonb
  )
  into v_rows
  from public.ppg_profiles p
  left join public.ppg_pretest_responses pre on pre.learner_id = p.id
  left join public.ppg_posttest_responses post on post.learner_id = p.id
  left join public.ppg_survey_responses sur on sur.learner_id = p.id
  left join lateral (
    select count(*)::int as attempts, max(score) as best_score
      from (
        select score from public.ppg_posttest_responses r
         where r.learner_id = p.id and r.submitted_at is not null
        union all
        select score from public.ppg_posttest_retry_attempts ra
         where ra.learner_id = p.id and ra.submitted_at is not null
      ) s
  ) ft on true
  left join lateral (
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'chapter_key', x.chapter_key,
          'phase', x.phase,
          'attempts', x.attempts,
          'first_score', x.first_score,
          'best_score', x.best_score,
          'last_score', x.last_score,
          'item_count', x.item_count
        ) order by x.chapter_key, case x.phase when 'pre' then 0 else 1 end
      ),
      '[]'::jsonb
    ) as results
    from (
      select a.chapter_key,
             a.phase,
             count(*)::int as attempts,
             max(a.score) filter (where a.attempt_seq = 1) as first_score,
             max(a.score) as best_score,
             (array_agg(a.score order by a.attempt_seq desc))[1] as last_score,
             max(a.item_count) as item_count
        from public.ppg_chapter_test_attempts a
       where a.learner_id = p.id
       group by a.chapter_key, a.phase
    ) x
  ) ch on true
  left join lateral (
    select coalesce(jsonb_agg(m.module_key order by m.module_key), '[]'::jsonb) as completed
      from public.ppg_module_missions m
     where m.learner_id = p.id
       and m.status = 'complete'
       and m.module_key like 'chapter-%'
  ) mc on true
  left join lateral (
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'module_key', ma.module_key,
          'attempt_seq', ma.attempt_seq,
          'outcome', ma.outcome,
          'score_pct', ma.score_pct,
          'created_at', to_char(ma.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
        ) order by ma.module_key, ma.attempt_seq
      ),
      '[]'::jsonb
    ) as attempts
      from public.ppg_mission_attempts ma
     where ma.learner_id = p.id
  ) ma on true
  left join lateral (
    select r.total_score,
           r.decision::text as decision,
           r.mission_id,
           r.submission_seq,
           (select count(*)
              from public.ppg_rubric_reviews r0
             where r0.learner_id = p.id) as review_count
      from public.ppg_rubric_reviews r
     where r.learner_id = p.id
     order by r.created_at desc, r.mission_id asc, r.submission_seq desc
     limit 1
  ) rub on true
  where p.role = 'learner';

  select jsonb_array_length(v_rows) into v_count;

  if p_format = 'sql' then
    select
      '-- PPGA research export (issue #16, widened by #86): restorable dump of the research tables' || E'\n' ||
      '-- Practical worksheets + rubric scoring are LEGACY (retired by ADR-0005); their' || E'\n' ||
      '-- rows stay in the dump for history but are marked as legacy in this header.' || E'\n' ||
      '-- Single transaction; every INSERT carries ON CONFLICT DO NOTHING, so a' || E'\n' ||
      '-- re-run is a no-op, never a duplicate. Restore target: a database whose' || E'\n' ||
      '-- schema and auth.users accounts ALREADY EXIST (the accounts themselves are' || E'\n' ||
      '-- not part of the dump — only the learner profiles and the research tables).' || E'\n' ||
      '-- ppg_audit_events is NEVER dumped: the audit stream is append-only (ADR-0002).' || E'\n' ||
      'BEGIN;' || E'\n' ||
      '-- ppg_profiles (learner identity rows)' || E'\n' ||
      coalesce((
        select string_agg(
          'INSERT INTO public.ppg_profiles (id, student_id, full_name, role, locale, consent, prettest_unlocked_override, created_at) VALUES (' ||
          quote_nullable(t.id::text) || ', ' ||
          quote_nullable(t.student_id) || ', ' ||
          quote_nullable(t.full_name) || ', ' ||
          quote_nullable(t.role::text) || ', ' ||
          quote_nullable(t.locale::text) || ', ' ||
          coalesce(t.consent::text, 'NULL') || ', ' ||
          coalesce(t.prettest_unlocked_override::text, 'NULL') || ', ' ||
          quote_nullable(to_char(t.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) ||
          ') ON CONFLICT (id) DO NOTHING;',
          E'\n' order by t.student_id)
          from public.ppg_profiles t
         where t.role = 'learner'),
        '-- (0 rows)') || E'\n' ||
      '-- ppg_pretest_responses (global research pre-test)' || E'\n' ||
      coalesce((
        select string_agg(
          'INSERT INTO public.ppg_pretest_responses (learner_id, instrument_version, language, answers, autosave_state, score, submitted_at) VALUES (' ||
          quote_nullable(t.learner_id::text) || ', ' ||
          quote_nullable(t.instrument_version) || ', ' ||
          quote_nullable(t.language) || ', ' ||
          quote_nullable(t.answers::text) || ', ' ||
          quote_nullable(t.autosave_state::text) || ', ' ||
          coalesce(t.score::text, 'NULL') || ', ' ||
          quote_nullable(to_char(t.submitted_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) ||
          ') ON CONFLICT (learner_id) DO NOTHING;',
          E'\n' order by t.learner_id)
          from public.ppg_pretest_responses t),
        '-- (0 rows)') || E'\n' ||
      '-- ppg_posttest_responses (Final Test attempt 1 — the research measure)' || E'\n' ||
      coalesce((
        select string_agg(
          'INSERT INTO public.ppg_posttest_responses (learner_id, instrument_version, language, answers, autosave_state, score, submitted_at) VALUES (' ||
          quote_nullable(t.learner_id::text) || ', ' ||
          quote_nullable(t.instrument_version) || ', ' ||
          quote_nullable(t.language) || ', ' ||
          quote_nullable(t.answers::text) || ', ' ||
          quote_nullable(t.autosave_state::text) || ', ' ||
          coalesce(t.score::text, 'NULL') || ', ' ||
          quote_nullable(to_char(t.submitted_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) ||
          ') ON CONFLICT (learner_id) DO NOTHING;',
          E'\n' order by t.learner_id)
          from public.ppg_posttest_responses t),
        '-- (0 rows)') || E'\n' ||
      '-- ppg_posttest_retry_attempts (Final Test attempts 2+)' || E'\n' ||
      coalesce((
        select string_agg(
          'INSERT INTO public.ppg_posttest_retry_attempts (learner_id, attempt_no, instrument_version, language, answers, autosave_state, score, started_at, submitted_at) VALUES (' ||
          quote_nullable(t.learner_id::text) || ', ' ||
          coalesce(t.attempt_no::text, 'NULL') || ', ' ||
          quote_nullable(t.instrument_version) || ', ' ||
          quote_nullable(t.language) || ', ' ||
          quote_nullable(t.answers::text) || ', ' ||
          quote_nullable(t.autosave_state::text) || ', ' ||
          coalesce(t.score::text, 'NULL') || ', ' ||
          quote_nullable(to_char(t.started_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) || ', ' ||
          quote_nullable(to_char(t.submitted_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) ||
          ') ON CONFLICT (learner_id, attempt_no) DO NOTHING;',
          E'\n' order by t.learner_id, t.attempt_no)
          from public.ppg_posttest_retry_attempts t),
        '-- (0 rows)') || E'\n' ||
      '-- ppg_chapter_test_attempts (per-chapter pre/post forms)' || E'\n' ||
      coalesce((
        select string_agg(
          'INSERT INTO public.ppg_chapter_test_attempts (learner_id, chapter_key, phase, attempt_seq, language, answers, score, item_count, submitted_at) VALUES (' ||
          quote_nullable(t.learner_id::text) || ', ' ||
          quote_nullable(t.chapter_key) || ', ' ||
          quote_nullable(t.phase) || ', ' ||
          coalesce(t.attempt_seq::text, 'NULL') || ', ' ||
          quote_nullable(t.language) || ', ' ||
          quote_nullable(t.answers::text) || ', ' ||
          coalesce(t.score::text, 'NULL') || ', ' ||
          coalesce(t.item_count::text, 'NULL') || ', ' ||
          quote_nullable(to_char(t.submitted_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) ||
          ') ON CONFLICT (learner_id, chapter_key, phase, attempt_seq) DO NOTHING;',
          E'\n' order by t.learner_id, t.chapter_key, t.phase, t.attempt_seq)
          from public.ppg_chapter_test_attempts t),
        '-- (0 rows)') || E'\n' ||
      '-- ppg_mission_attempts (Knowledge Mission history)' || E'\n' ||
      coalesce((
        select string_agg(
          'INSERT INTO public.ppg_mission_attempts (learner_id, module_key, attempt_seq, outcome, score_pct, created_at) VALUES (' ||
          quote_nullable(t.learner_id::text) || ', ' ||
          quote_nullable(t.module_key) || ', ' ||
          coalesce(t.attempt_seq::text, 'NULL') || ', ' ||
          quote_nullable(t.outcome) || ', ' ||
          coalesce(t.score_pct::text, 'NULL') || ', ' ||
          quote_nullable(to_char(t.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) ||
          ') ON CONFLICT (learner_id, module_key, attempt_seq) DO NOTHING;',
          E'\n' order by t.learner_id, t.module_key, t.attempt_seq)
          from public.ppg_mission_attempts t),
        '-- (0 rows)') || E'\n' ||
      '-- ppg_survey_responses (satisfaction)' || E'\n' ||
      coalesce((
        select string_agg(
          'INSERT INTO public.ppg_survey_responses (learner_id, instrument_version, language, answers, autosave_state, submitted_at) VALUES (' ||
          quote_nullable(t.learner_id::text) || ', ' ||
          quote_nullable(t.instrument_version) || ', ' ||
          quote_nullable(t.language) || ', ' ||
          quote_nullable(t.answers::text) || ', ' ||
          quote_nullable(t.autosave_state::text) || ', ' ||
          quote_nullable(to_char(t.submitted_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) ||
          ') ON CONFLICT (learner_id) DO NOTHING;',
          E'\n' order by t.learner_id)
          from public.ppg_survey_responses t),
        '-- (0 rows)') || E'\n' ||
      '-- LEGACY: ppg_submissions (before the reviews'' FK)' || E'\n' ||
      coalesce((
        select string_agg(
          'INSERT INTO public.ppg_submissions (learner_id, mission_id, submission_seq, storage_path, file_magic, file_size, reflection, status, review_verdict, review_notes_th, review_notes_en, reviewed_by, reviewed_at, created_at, updated_at) VALUES (' ||
          quote_nullable(t.learner_id::text) || ', ' ||
          quote_nullable(t.mission_id) || ', ' ||
          coalesce(t.submission_seq::text, 'NULL') || ', ' ||
          quote_nullable(t.storage_path) || ', ' ||
          quote_nullable(t.file_magic) || ', ' ||
          coalesce(t.file_size::text, 'NULL') || ', ' ||
          quote_nullable(t.reflection) || ', ' ||
          quote_nullable(t.status::text) || ', ' ||
          quote_nullable(t.review_verdict) || ', ' ||
          quote_nullable(t.review_notes_th) || ', ' ||
          quote_nullable(t.review_notes_en) || ', ' ||
          quote_nullable(t.reviewed_by::text) || ', ' ||
          quote_nullable(to_char(t.reviewed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) || ', ' ||
          quote_nullable(to_char(t.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) || ', ' ||
          quote_nullable(to_char(t.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) ||
          ') ON CONFLICT (learner_id, mission_id, submission_seq) DO NOTHING;',
          E'\n' order by t.learner_id, t.mission_id, t.submission_seq)
          from public.ppg_submissions t),
        '-- (0 rows)') || E'\n' ||
      '-- LEGACY: ppg_rubric_reviews' || E'\n' ||
      coalesce((
        select string_agg(
          'INSERT INTO public.ppg_rubric_reviews (learner_id, mission_id, submission_seq, teacher_id, score_content_structure, score_text_formatting, score_images_visual, score_slide_design, score_tool_usage, score_creativity, score_completeness, total_score, decision, feedback_th, feedback_en, created_at) VALUES (' ||
          quote_nullable(t.learner_id::text) || ', ' ||
          quote_nullable(t.mission_id) || ', ' ||
          coalesce(t.submission_seq::text, 'NULL') || ', ' ||
          quote_nullable(t.teacher_id::text) || ', ' ||
          coalesce(t.score_content_structure::text, 'NULL') || ', ' ||
          coalesce(t.score_text_formatting::text, 'NULL') || ', ' ||
          coalesce(t.score_images_visual::text, 'NULL') || ', ' ||
          coalesce(t.score_slide_design::text, 'NULL') || ', ' ||
          coalesce(t.score_tool_usage::text, 'NULL') || ', ' ||
          coalesce(t.score_creativity::text, 'NULL') || ', ' ||
          coalesce(t.score_completeness::text, 'NULL') || ', ' ||
          coalesce(t.total_score::text, 'NULL') || ', ' ||
          quote_nullable(t.decision::text) || ', ' ||
          quote_nullable(t.feedback_th) || ', ' ||
          quote_nullable(t.feedback_en) || ', ' ||
          quote_nullable(to_char(t.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) ||
          ') ON CONFLICT (learner_id, mission_id, submission_seq) DO NOTHING;',
          E'\n' order by t.learner_id, t.mission_id, t.submission_seq)
          from public.ppg_rubric_reviews t),
        '-- (0 rows)') || E'\n' ||
      'COMMIT;'
    into v_dump;
  end if;

  insert into public.ppg_audit_events
    (actor_id, action, target_type, target_id, details, created_at)
  values (
    auth.uid(),
    'research_export',
    'cohort',
    'all_participants',
    jsonb_build_object('format', p_format, 'participant_count', v_count),
    now()
  );

  return jsonb_build_object(
    'format', p_format,
    'participant_count', v_count,
    'columns', v_columns,
    'rows', v_rows,
    'sql_dump', to_jsonb(v_dump)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_research_export_preview()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
begin
  if coalesce(public.ppg_caller_role(), '') not in ('teacher', 'admin') then
    raise exception 'permission_denied: ppg_research_export_preview is teacher/admin-only (the JWT role claim is the authority)';
  end if;

  return jsonb_build_object(
    'participant_count', (select count(*) from public.ppg_profiles where role = 'learner'),
    'pretest_submitted', (select count(*) from public.ppg_pretest_responses where submitted_at is not null),
    'posttest_submitted', (select count(*) from public.ppg_posttest_responses where submitted_at is not null),
    'survey_submitted', (select count(*) from public.ppg_survey_responses where submitted_at is not null),
    'chapter_pretest_submitted', (select count(*) from public.ppg_chapter_test_attempts where phase = 'pre'),
    'chapter_posttest_submitted', (select count(*) from public.ppg_chapter_test_attempts where phase = 'post'),
    'mission_attempt_count', (select count(*) from public.ppg_mission_attempts),
    'rubric_review_count', (select count(*) from public.ppg_rubric_reviews),
    'submission_count', (select count(*) from public.ppg_submissions)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_review_history(p_mission_id text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'mission_id', r.mission_id,
        'submission_seq', r.submission_seq,
        'scores', jsonb_build_object(
          'content_structure', r.score_content_structure,
          'text_formatting', r.score_text_formatting,
          'images_visual', r.score_images_visual,
          'slide_design', r.score_slide_design,
          'powerpoint_tool_usage', r.score_tool_usage,
          'creativity', r.score_creativity,
          'completeness', r.score_completeness
        ),
        'total_score', r.total_score,
        'decision', r.decision,
        'feedback_th', r.feedback_th,
        'feedback_en', r.feedback_en,
        'teacher_id', r.teacher_id,
        'created_at', r.created_at
      ) ORDER BY r.submission_seq asc
    )::jsonb,
    '[]'::jsonb
  )
    from public.ppg_rubric_reviews r
    where r.mission_id = p_mission_id
      and (
        public.ppg_caller_role() in ('teacher','admin')
        or (public.ppg_caller_role() = 'learner' and r.learner_id = auth.uid())
      );
$function$;

CREATE OR REPLACE FUNCTION public.ppg_review_queue(p_mission_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_rows jsonb;
begin
  if public.ppg_caller_role() not in ('teacher','admin') then
    raise exception 'denied_role: the review queue is teacher/admin-only (a learner''s read NEVER yields a queue)';
  end if;
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'learner_id', s.learner_id,
        'learner_name', p.full_name,
        'student_id', p.student_id,
        'mission_id', s.mission_id,
        'submission_seq', s.submission_seq,
        'reflection', s.reflection,
        'status', s.status
      ) ORDER BY s.submission_seq asc
    )::jsonb,
    '[]'::jsonb
  ) into v_rows
    from public.ppg_submissions s
    join public.ppg_profiles p on p.id = s.learner_id
    where s.mission_id = p_mission_id
      and s.status = 'submitted';
  return v_rows;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_save_attendance(p_session_id uuid, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_session public.ppg_attendance_sessions%rowtype;
  v_row jsonb;
  v_learner uuid;
  v_present boolean;
  v_early boolean;
  v_early_submission boolean;
  v_points integer;
  v_saved integer := 0;
  v_present_count integer := 0;
  v_early_count integer := 0;
  v_early_submission_count integer := 0;
  v_behavior_total integer := 0;
  v_awarded_present integer := 0;
  v_awarded_early integer := 0;
  v_awarded_early_submission integer := 0;
  v_awarded_behavior integer := 0;
  v_rows integer;
  v_xp_total integer;
begin
  if public.ppg_caller_role() not in ('teacher', 'admin') then
    raise exception 'permission_denied: ppg_save_attendance is teacher/admin-only';
  end if;

  if not exists (
    select 1 from public.ppg_profiles p
     where p.id = auth.uid()
       and p.role in ('teacher', 'admin')
  ) then
    raise exception 'permission_denied: the caller profile is not staff';
  end if;

  if p_session_id is null then
    raise exception 'session_required: a save needs a session id';
  end if;

  select * into v_session
    from public.ppg_attendance_sessions s
   where s.id = p_session_id;
  if not found then
    raise exception 'session_missing: no attendance session for %', p_session_id;
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'rows_required: p_rows must be a JSON array';
  end if;

  if jsonb_array_length(p_rows) > 500 then
    raise exception 'rows_denied: at most 500 rows per save';
  end if;

  for v_row in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(v_row) <> 'object' then
      raise exception 'row_denied: every row must be a JSON object';
    end if;

    if coalesce(v_row ->> 'learner_id', '') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      raise exception 'learner_required: every row needs a learner uuid';
    end if;
    v_learner := (v_row ->> 'learner_id')::uuid;

    if not exists (
      select 1 from public.ppg_profiles p
       where p.id = v_learner
         and p.role = 'learner'
    ) then
      raise exception 'forbidden_target: % is not a learner', v_learner;
    end if;

    v_present := coalesce((v_row ->> 'present')::boolean, false);
    v_early := v_present and coalesce((v_row ->> 'early_bird')::boolean, false);
    -- Older clients omit early_submission; default false, and it only ever
    -- counts while present (the record CHECK enforces the same rule).
    v_early_submission := v_present
      and coalesce((v_row ->> 'early_submission')::boolean, false);
    v_points := coalesce((v_row ->> 'behavior_points')::integer, 0);

    if v_points not in (0, 5, 10) then
      raise exception 'behavior_denied: behavior_points must be 0, 5 or 10';
    end if;

    insert into public.ppg_attendance_records (
      session_id, learner_id, present, early_bird, early_submission, behavior_points, updated_at
    )
    values (
      p_session_id, v_learner, v_present, v_early, v_early_submission, v_points, now()
    )
    on conflict (session_id, learner_id) do update
      set present = excluded.present,
          early_bird = excluded.early_bird,
          early_submission = excluded.early_submission,
          behavior_points = excluded.behavior_points,
          updated_at = now();

    v_saved := v_saved + 1;
    if v_present then v_present_count := v_present_count + 1; end if;
    if v_early then v_early_count := v_early_count + 1; end if;
    if v_early_submission then v_early_submission_count := v_early_submission_count + 1; end if;
    v_behavior_total := v_behavior_total + v_points;

    if v_present then
      insert into public.ppg_xp_ledger (learner_id, event_type, event_ref, amount)
      values (v_learner, 'attendance_present', p_session_id::text, 10)
      on conflict (learner_id, event_type, event_ref) do nothing;
      get diagnostics v_rows = row_count;
      v_awarded_present := v_awarded_present + v_rows;
    end if;

    if v_present and v_early then
      insert into public.ppg_xp_ledger (learner_id, event_type, event_ref, amount)
      values (v_learner, 'attendance_early', p_session_id::text, 5)
      on conflict (learner_id, event_type, event_ref) do nothing;
      get diagnostics v_rows = row_count;
      v_awarded_early := v_awarded_early + v_rows;
    end if;

    -- A true early_submission awards +5 exactly once per session. Re-saving
    -- the same true value hits the ledger PK (do nothing), and flipping the
    -- toggle off only changes the record: the earned row stays. The ledger is
    -- the award history, never revoked by an edit.
    if v_present and v_early_submission then
      insert into public.ppg_xp_ledger (learner_id, event_type, event_ref, amount)
      values (v_learner, 'early_submission', p_session_id::text, 5)
      on conflict (learner_id, event_type, event_ref) do nothing;
      get diagnostics v_rows = row_count;
      v_awarded_early_submission := v_awarded_early_submission + v_rows;
    end if;

    if v_points > 0 then
      insert into public.ppg_xp_ledger (learner_id, event_type, event_ref, amount)
      values (v_learner, 'behavior_award', p_session_id::text, v_points)
      on conflict (learner_id, event_type, event_ref) do nothing;
      get diagnostics v_rows = row_count;
      v_awarded_behavior := v_awarded_behavior + v_rows;
    end if;
  end loop;

  select coalesce(sum(x.amount)::int, 0::int)
    into v_xp_total
    from public.ppg_xp_ledger x
   where x.event_ref = p_session_id::text
     and x.event_type in (
       'attendance_present', 'attendance_early', 'early_submission', 'behavior_award'
     );

  insert into public.ppg_audit_events (actor_id, action, target_type, target_id, details)
  values (
    auth.uid(),
    'attendance_save',
    'session',
    p_session_id::text,
    jsonb_build_object(
      'module_key', v_session.module_key,
      'session_date', v_session.session_date,
      'rows', v_saved,
      'present', v_present_count,
      'early', v_early_count,
      'early_submission', v_early_submission_count,
      'behavior_points', v_behavior_total
    )
  );

  return jsonb_build_object(
    'ok', true,
    'session_id', p_session_id,
    'saved', v_saved,
    'present', v_present_count,
    'early', v_early_count,
    'early_submission', v_early_submission_count,
    'behavior_points', v_behavior_total,
    'xp_total', v_xp_total,
    'awarded', jsonb_build_object(
      'present', v_awarded_present,
      'early', v_awarded_early,
      'early_submission', v_awarded_early_submission,
      'behavior', v_awarded_behavior
    )
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_self_check_questions(p_lesson_key text)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'lesson_key', q.lesson_key,
        'order_index', q.order_index,
        'option_key', q.option_key,
        'prompt_th', q.prompt_th,
        'prompt_en', q.prompt_en,
        'option_th', q.option_th,
        'option_en', q.option_en
      ) ORDER BY q.order_index, q.option_key
    )::jsonb,
    '[]'::jsonb
  )
  -- the CALLER sees questions iff the Lesson is SEE-ABLE (the same authority
  -- the row policy speaks; the key column never rides out).
  from public.ppg_self_check_questions q
  where q.lesson_key = p_lesson_key
    and (
      public.ppg_caller_role() in ('teacher', 'admin')
      OR (
        public.ppg_caller_role() = 'learner'
        and public.ppg_self_check_visible(auth.uid(), p_lesson_key)
      )
    );
$function$;

CREATE OR REPLACE FUNCTION public.ppg_set_consent(p_target_id uuid, p_consent boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  old_consent boolean;
begin
  if public.ppg_caller_role() != 'admin' then
    raise exception 'permission_denied: ppg_set_consent is admin-only (JWT role claim must be admin)';
  end if;

  SELECT t.consent INTO old_consent
    FROM public.ppg_profiles t
  WHERE t.id = p_target_id;

  if old_consent IS NULL then
    raise exception 'target_missing: no profile for p_target_id';
  end if;

  UPDATE public.ppg_profiles t
     set consent = p_consent
   WHERE t.id = p_target_id;

  insert into public.ppg_audit_events
    (actor_id, action, target_type, target_id, details, created_at)
  values (
    auth.uid(),
    'consent',
    'profile',
    p_target_id::text,
    jsonb_build_object(
      'old_consent', old_consent::text,
      'new_consent', p_consent::text
    ),
    now()
  );
  return;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_set_publication(p_target_key text, p_new_state text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_old_state text;
  v_target_type text;
begin
  if public.ppg_caller_role() != 'admin' then
    raise exception 'permission_denied: ppg_set_publication is admin-only (JWT role claim must be admin)';
  end if;

  if p_new_state IS NULL or p_new_state not in ('draft', 'published', 'archived') then
    raise exception 'invalid_publication_state: p_new_state must be one of draft|published|archived (ADR-0003)';
  end if;

  SELECT m.publication_state, 'module' INTO v_old_state, v_target_type
    FROM public.ppg_modules m
  WHERE m.module_key = p_target_key;

  if not FOUND then
    SELECT l.publication_state, 'lesson' INTO v_old_state, v_target_type
      FROM public.ppg_lessons l
    WHERE l.lesson_key = p_target_key;
    if not FOUND then
      raise exception 'target_missing: no module/lesson row for p_target_key';
    end if;
  end if;

  UPDATE public.ppg_modules m
     SET publication_state = p_new_state
   WHERE m.module_key = p_target_key;
  UPDATE public.ppg_lessons l
     SET publication_state = p_new_state
   WHERE l.lesson_key = p_target_key;

  insert into public.ppg_audit_events
    (actor_id, action, target_type, target_id, details, created_at)
  VALUES (
    auth.uid(),
    'publication',
    v_target_type,
    p_target_key,
    jsonb_build_object(
      'old_state', v_old_state,
      'new_state', p_new_state
    ),
    now()
  );
  return;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_set_submission_status(p_learner_id uuid, p_mission_id text, p_submission_seq integer, p_new_status ppg_submission_status)
 RETURNS SETOF ppg_submission_status
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_old ppg_submission_status;
begin
  if public.ppg_caller_role() in ('teacher','admin') and
     p_learner_id <> v_uid and
     current_setting('ppg.rerun', true) is null then
    raise exception 'denied_role: a teacher/admin reads the review verdict, NEVER sets the status of a learner''s row (outside the review''s own definer RPC)';
  end if;
  if p_learner_id <> v_uid then
    if public.ppg_caller_role() = 'learner' then
      raise exception 'denied_caller: the caller''s own uid NEVER sets a stranger''s submission status';
    end if;
    -- the teacher/admin speaks past here ONLY under the review's own
    -- definer flag (ppg.rerun); a stranger's smuggle NEVER reaches the read.
  end if;
  if public.ppg_caller_role() = 'learner' and not public.ppg_module_published(p_mission_id) then
    raise exception 'mission_not_visible: the parent module % is archived/draft server-side — no submission runs on it (never a hidden UI)', p_mission_id;
  end if;
  select status into v_old
    from public.ppg_submissions
    where learner_id = p_learner_id
      and mission_id   = p_mission_id
      and submission_seq = p_submission_seq;
  if v_old is null then
    raise exception 'submission_missing: no row for this learner/mission/round (learner %1$2s, mission %3$4s, round %5$5s)',
      p_learner_id, p_mission_id, p_submission_seq;
  end if;
  if not (
       (v_old = 'in_progress'      and p_new_status = 'submitted')
    or (v_old = 'submitted'        and p_new_status in ('needs_improvement','approved'))
    or (v_old = 'needs_improvement' and p_new_status = 'approved')
  ) then
    raise exception 'invalid_transition: the only legal moves ride the lifecycle rule (learner %1$2s, mission %3$4s, round %5$5s)',
      p_learner_id, p_mission_id, p_submission_seq;
  end if;
  perform set_config('ppg.transition', 'on', true);
  update public.ppg_submissions
     set status = p_new_status
    where learner_id = p_learner_id
      and mission_id   = p_mission_id
      and submission_seq = p_submission_seq;
  return query
    select status from public.ppg_submissions
    where learner_id = p_learner_id
      and mission_id   = p_mission_id
      and submission_seq = p_submission_seq;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_signed_url_for(p_module_key text, p_submission_seq integer, p_expiry_secs integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_path text;
begin
  select s.storage_path into v_path
    from public.ppg_submissions s
    where s.mission_id = p_module_key
      and s.submission_seq = p_submission_seq
      and (
        public.ppg_caller_role() in ('teacher','admin')
        or (
          public.ppg_caller_role() = 'learner'
          and s.learner_id = auth.uid()
          and public.ppg_module_published(s.mission_id)
        )
      );
  if v_path is null then
    raise exception 'denied_or_missing: no own submission row for this learner/round (round %1$2s)',
      p_submission_seq;
  end if;
  return jsonb_build_object(
    'url', format('https://bucket.invalid/objects/%s?token=%s&expires=%s',
      v_path, public.ppg_caller_role()::text || auth.uid()::text, coalesce(p_expiry_secs, 60)),
    'expires_in', coalesce(p_expiry_secs, 60)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_submission_history(p_module_key text)
 RETURNS SETOF ppg_submissions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  return query
    select s.* from public.ppg_submissions s
    where s.mission_id = p_module_key
      and (
        public.ppg_caller_role() in ('teacher','admin')
        or (
          public.ppg_caller_role() = 'learner'
          and s.learner_id = auth.uid()
          and public.ppg_module_published(s.mission_id)
        )
      )
    order by s.submission_seq asc;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_submission_seq_next(p_learner_id uuid, p_mission_id text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_max integer;
begin
  if public.ppg_caller_role() <> 'learner' or auth.uid() <> p_learner_id then
    raise exception 'denied_caller: the caller''s own uid NEVER sets a stranger''s next round';
  end if;
  select coalesce(max(submission_seq), 0) + 1 into v_max
    from public.ppg_submissions
    where learner_id = p_learner_id and mission_id = p_mission_id;
  return v_max;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_submit_mission(p_module_key text, p_answers jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_correct_total integer;
  v_correct_matched integer;
  v_score_pct integer;
  v_outcome text;
  v_attempts integer;
  v_granted_xp integer := 0;
  v_badge_granted boolean := false;
  v_module_badge_key text;
  v_feedback jsonb := '[]'::jsonb;
begin
  if public.ppg_caller_role() != 'learner' then
    raise exception 'permission_denied: ppg_submit_mission is learner-only (the JWT role claim must be learner)';
  end if;

  if not public.ppg_learner_gated(auth.uid()) then
    raise exception 'gate_closed: the #8 gate (consent AND the Pre-Test submitted, OR the audited override) must stand before a Mission submits';
  end if;

  if not public.ppg_knowledge_mission_visible(auth.uid(), p_module_key) then
    raise exception 'mission_not_visible: the Mission is locked/un-gated/un-self-checked server-side — no submit runs on it (never a hidden UI)';
  end if;

  select count(*) INTO v_correct_total
    FROM public.ppg_knowledge_mission_questions q
  WHERE q.module_key = p_module_key
    AND q.is_correct;

  if v_correct_total = 0 then
    raise exception 'mission_content_missing: no questions for the Mission seeded server-side';
  end if;

  select count(*) INTO v_correct_matched
    FROM public.ppg_knowledge_mission_questions q
  WHERE q.module_key = p_module_key
    AND q.is_correct
    AND (p_answers ->> q.order_index::text) = q.option_key;

  v_score_pct := round(100::numeric * v_correct_matched::numeric / v_correct_total::numeric)::integer;

  if v_score_pct >= 70 then
    v_outcome := 'pass';
  else
    v_outcome := 'fail';
  end if;

  select coalesce(max(a.attempt_seq), 0) + 1 INTO v_attempts
    FROM public.ppg_mission_attempts a
  WHERE a.learner_id = auth.uid()
    AND a.module_key = p_module_key;

  insert into public.ppg_mission_attempts (learner_id, module_key, attempt_seq, outcome, score_pct, created_at)
  values (
    auth.uid(),
    p_module_key,
    v_attempts,
    v_outcome,
    v_score_pct,
    now()
  );

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'module_key', q.module_key,
        'order_index', q.order_index,
        'chosen_key', p_answers ->> q.order_index::text,
        'is_right', coalesce((p_answers ->> q.order_index::text) = c.option_key, false),
        'why_th', q.explanation_th,
        'why_en', q.explanation_en,
        'review_th', q.review_th,
        'review_en', q.review_en
      ) ORDER BY q.order_index
    )::jsonb,
    '[]'::jsonb
  ) INTO v_feedback
  FROM public.ppg_knowledge_mission_questions q
  JOIN LATERAL (
    select x.option_key
    FROM public.ppg_knowledge_mission_questions x
    WHERE x.module_key = q.module_key
      AND x.order_index = q.order_index
      AND x.is_correct
    LIMIT 1
  ) c ON TRUE
  WHERE q.module_key = p_module_key;

  if v_outcome = 'pass' then
    insert into public.ppg_module_missions (module_key, learner_id, status)
    values (p_module_key, auth.uid(), 'complete')
    on conflict (module_key, learner_id) do update
      set status = 'complete';

    if not exists (
      select 1
        from public.ppg_xp_ledger x
      where x.learner_id = auth.uid()
        and x.event_type = 'knowledge_mission_pass'
        and x.event_ref = p_module_key
    ) then
      insert into public.ppg_xp_ledger (learner_id, event_type, event_ref, amount, created_at)
      values (auth.uid(), 'knowledge_mission_pass', p_module_key, 100, now());
      v_granted_xp := 100;
    end if;

    -- #76: the legacy per-module badge stays for the archived module spine;
    -- a chapter Mission awards XP only (the four CAI badges mark the
    -- assessment milestones). Mission completion never affects unlocks.
    if p_module_key ~ '^module-[0-9]{2}$' then
      v_module_badge_key := 'module_' || right(p_module_key, 2) || '_mission';
      if not exists (
        select 1
          from public.ppg_badge_awards b
        where b.learner_id = auth.uid()
          and b.badge_key = v_module_badge_key
      ) then
        insert into public.ppg_badge_awards (learner_id, badge_key, award_event, event_ref, awarded_at)
        values (auth.uid(), v_module_badge_key, 'knowledge_mission_pass', p_module_key, now());
        v_badge_granted := true;
      end if;
    end if;

    return jsonb_build_object(
      'module_key', p_module_key,
      'outcome', v_outcome,
      'score_pct', v_score_pct,
      'pass_threshold_pct', 70,
      'attempt_seq', v_attempts,
      'xp_granted', v_granted_xp,
      'badge_granted', v_badge_granted,
      'module_badge_key', v_module_badge_key,
      'feedback', v_feedback
    );
  end if;

  return jsonb_build_object(
    'module_key', p_module_key,
    'outcome', v_outcome,
    'score_pct', v_score_pct,
    'pass_threshold_pct', 70,
    'attempt_seq', v_attempts,
    'xp_granted', v_granted_xp,
    'badge_granted', v_badge_granted,
    'feedback', v_feedback
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_submit_review(p_mission_id text, p_submission_seq integer, p_scores jsonb, p_decision ppg_review_decision, p_feedback_th text, p_feedback_en text, p_learner_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();           -- the teacher/admin caller's own uid
  v_learner_id uuid;                   -- the submission owner (the row read below)
  v_c1 integer;
  v_c2 integer;
  v_c3 integer;
  v_c4 integer;
  v_c5 integer;
  v_c6 integer;
  v_c7 integer;
  v_total integer;
  v_total_xp integer;                  -- the ledger's real total (level authority)
  v_status_before ppg_submission_status;
  v_granted_xp integer := 0;
  v_badge_granted boolean := false;
  v_module_badge_key text;
begin
  if public.ppg_caller_role() not in ('teacher','admin') then
    raise exception 'denied_role: the review is teacher/admin-only (a learner''s write NEVER yields a review row)';
  end if;
  if auth.uid() <> v_uid then
    raise exception 'denied_caller: the caller''s own uid NEVER writes a stranger''s review row';
  end if;

  select s.learner_id, s.status into v_learner_id, v_status_before
    from public.ppg_submissions s
    where s.mission_id = p_mission_id
      and s.submission_seq = p_submission_seq
      and (p_learner_id is null or s.learner_id = p_learner_id);
  if v_learner_id is null or v_status_before is null then
    raise exception 'submission_missing: no row to review for this mission/round (round %1$2s)',
      p_submission_seq;
  end if;
  if v_status_before <> 'submitted' then
    raise exception 'not_pending: the review runs on a `submitted` row ONLY (a round already reviewed NEVER speaks) (round %1$2s)',
      p_submission_seq;
  end if;

  v_c1 := (p_scores ->> 'content_structure')::integer;
  v_c2 := (p_scores ->> 'text_formatting')::integer;
  v_c3 := (p_scores ->> 'images_visual')::integer;
  v_c4 := (p_scores ->> 'slide_design')::integer;
  v_c5 := (p_scores ->> 'powerpoint_tool_usage')::integer;
  v_c6 := (p_scores ->> 'creativity')::integer;
  v_c7 := (p_scores ->> 'completeness')::integer;
  if v_c1 is null or v_c2 is null or v_c3 is null or v_c4 is null or
     v_c5 is null or v_c6 is null or v_c7 is null then
    raise exception 'rubric_validation_missing: the 7 criterion scores ride the jsonb ALL (round %1$2s)',
      p_submission_seq;
  end if;
  if v_c1 not between 1 and 5 or v_c2 not between 1 and 5 or v_c3 not between 1 and 5 or
     v_c4 not between 1 and 5 or v_c5 not between 1 and 5 or v_c6 not between 1 and 5 or
     v_c7 not between 1 and 5 then
    raise exception 'rubric_score_denied: 1–5 each ONLY; a 0/6/8 NEVER rides the rubric (round %1$2s)',
      p_submission_seq;
  end if;
  v_total := v_c1 + v_c2 + v_c3 + v_c4 + v_c5 + v_c6 + v_c7;          -- the SERVER-computed sum
  if v_total not between 7 and 35 then
    raise exception 'rubric_total_denied: 7–35 the server-computed sum ONLY (round %1$2s)',
      p_submission_seq;
  end if;

  -- the definer seam (#14): the review's own UPDATE of review_* carries
  -- `ppg_rerun = on` (the append-only trigger allows the review columns iff
  -- the flag rides; a hand replay update NEVER speaks).
  perform set_config('ppg.rerun', 'on', true);

  update public.ppg_submissions
     set review_verdict = p_decision::text,
         review_notes_th  = p_feedback_th,
         review_notes_en  = p_feedback_en,
         reviewed_by      = v_uid,
         reviewed_at      = now()
    where learner_id = v_learner_id
      and mission_id   = p_mission_id
      and submission_seq = p_submission_seq;

  -- the review row: the per-round rubric scores (append-only; the PK is the
  -- authority — a replay INSERT of the same round reaches conflict, never an
  -- overwrite; ADR-0002).
  insert into public.ppg_rubric_reviews
    (learner_id, mission_id, submission_seq, teacher_id,
      score_content_structure, score_text_formatting, score_images_visual,
      score_slide_design, score_tool_usage, score_creativity, score_completeness,
      total_score, decision, feedback_th, feedback_en, created_at)
    values (
      v_learner_id, p_mission_id, p_submission_seq, v_uid,
      v_c1, v_c2, v_c3, v_c4, v_c5, v_c6, v_c7,
      v_total, p_decision, p_feedback_th, p_feedback_en, now()
    );

  -- the status transition: #13's own function moves `submitted ->
  -- approved|needs_improvement` (the definer seam carries `ppg.rerun` past
  -- denied_role; the illegal pair NEVER moves, invalid_transition).
  perform * from public.ppg_set_submission_status(
    v_learner_id, p_mission_id, p_submission_seq,
    case p_decision
      when 'approved' then 'approved'::ppg_submission_status
      else 'needs_improvement'::ppg_submission_status
    end
  );

  if p_decision = 'approved' then
    -- The completion the linear rule (#9) reads: an approved Mission is the
    -- `complete` record — UPSERT (the PK (module_key, learner_id) — a replay
    -- rides do-update, never a second row). For module-11 this single write
    -- is ALSO the Post-Test's unlock authority below.
    insert into public.ppg_module_missions (module_key, learner_id, status)
      values (p_mission_id, v_learner_id, 'complete')
    on conflict (module_key, learner_id) do update set status = 'complete';

    if p_mission_id = 'module-11' then
      -- The Final Project's close grants (#15, ADR-0001):
      -- the +300 XP ONCE — the ONLY grant authority is the ledger's PK
      -- (learner_id, 'final_project', 'module-11'); a re-approval of another
      -- round NEVER conflicts a second +300 away from the learner, and never
      -- grants one either (the existence guard); `xp_granted` says what the
      -- CALLER actually received.
      if not exists (
        select 1
          from public.ppg_xp_ledger x
        where x.learner_id = v_learner_id
          and x.event_type = 'final_project'
          and x.event_ref  = 'module-11'
      ) then
        insert into public.ppg_xp_ledger (learner_id, event_type, event_ref, amount, created_at)
        values (v_learner_id, 'final_project', 'module-11', 300, now());
        v_granted_xp := 300;
      end if;

      -- Final Boss + Course Complete: the approval event's own record, once
      -- per learner (the award PK (learner_id, badge_key) is the authority; a
      -- replay reaches the guard, never a duplicate badge).
      if not exists (
        select 1
          from public.ppg_badge_awards b
        where b.learner_id = v_learner_id
          and b.badge_key = 'final_boss'
      ) then
        insert into public.ppg_badge_awards (learner_id, badge_key, award_event, event_ref, awarded_at)
        values (v_learner_id, 'final_boss', 'final_project', 'module-11', now());
        v_badge_granted := true;
      end if;
      if not exists (
        select 1
          from public.ppg_badge_awards b
        where b.learner_id = v_learner_id
          and b.badge_key = 'course_complete'
      ) then
        insert into public.ppg_badge_awards (learner_id, badge_key, award_event, event_ref, awarded_at)
        values (v_learner_id, 'course_complete', 'final_project', 'module-11', now());
        v_badge_granted := true;
      end if;

      -- Level 5 rides the REAL level: floor(total XP / 100) + 1 >= 5 — the
      -- ledger's own sum AFTER this grant (400 XP total). A learner whose
      -- real total is under 400 NEVER receives the Level 5 badge from this
      -- event (the level is the ledger's computation, never a claimed flag).
      select coalesce(sum(x.amount), 0) into v_total_xp
        from public.ppg_xp_ledger x
       where x.learner_id = v_learner_id;
      if v_total_xp >= 400 and not exists (
        select 1
          from public.ppg_badge_awards b
        where b.learner_id = v_learner_id
          and b.badge_key = 'level_5'
      ) then
        insert into public.ppg_badge_awards (learner_id, badge_key, award_event, event_ref, awarded_at)
        values (v_learner_id, 'level_5', 'final_project', 'module-11', now());
        v_badge_granted := true;
      end if;

      v_module_badge_key := 'final_boss';
    else
      -- the practical modules 8..10: #14's grant UNCHANGED — the +150 XP the
      -- FIRST approval (the ledger PK — a re-approval NEVER grants a second
      -- +150) + the module badge (the award PK ONCE).
      if not exists (
        select 1
          from public.ppg_xp_ledger x
        where x.learner_id = v_learner_id
          and x.event_type = 'practical_approval'
          and x.event_ref  = p_mission_id
      ) then
        insert into public.ppg_xp_ledger (learner_id, event_type, event_ref, amount, created_at)
        values (v_learner_id, 'practical_approval', p_mission_id, 150, now());
        v_granted_xp := 150;
      end if;

      v_module_badge_key := 'module_' || right(p_mission_id, 2) || '_mission';
      if not exists (
        select 1
          from public.ppg_badge_awards b
        where b.learner_id = v_learner_id
          and b.badge_key = v_module_badge_key
      ) then
        insert into public.ppg_badge_awards (learner_id, badge_key, award_event, event_ref, awarded_at)
        values (v_learner_id, v_module_badge_key, 'practical_approval', p_mission_id, now());
        v_badge_granted := true;
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'mission_id', p_mission_id,
    'submission_seq', p_submission_seq,
    'decision', p_decision,
    'total_score', v_total,
    'scores', p_scores,
    'xp_granted', v_granted_xp,
    'badge_granted', v_badge_granted,
    'module_badge_key', v_module_badge_key
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_survey_start(p_language text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_version text;
begin
  if public.ppg_caller_role() != 'learner' then
    raise exception 'permission_denied: ppg_survey_start is learner-only (JWT role claim must be learner)';
  end if;
  if p_language is null or p_language not in ('th','en') then
    raise exception 'language_denied: the taken language is th|en ONLY';
  end if;
  if not public.ppg_survey_unlocked(auth.uid()) then
    raise exception 'posttest_not_submitted: the Satisfaction Survey unlocks ONLY after the Post-Test is submitted';
  end if;

  select i.version into v_version
    from public.ppg_survey_instruments i
   order by i.version desc
   limit 1;
  if v_version is null then
    raise exception 'instrument_missing: no seeded Survey instrument to start';
  end if;

  insert into public.ppg_survey_responses (learner_id, instrument_version, language)
    values (auth.uid(), v_version, p_language)
  on conflict (learner_id) do nothing;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ppg_survey_submit(p_answers jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
begin
  -- Gate 1: the caller is a learner.
  if public.ppg_caller_role() != 'learner' then
    raise exception 'permission_denied: ppg_survey_submit is learner-only (JWT role claim must be learner)';
  end if;

  -- Gate 2: the sequencing (ADR-0002): the Survey follows the Post-Test and
  -- NEVER earlier — the learner's OWN Post-Test submitted stamp is the gate.
  if not public.ppg_survey_unlocked(auth.uid()) then
    raise exception 'posttest_not_submitted: the Satisfaction Survey unlocks ONLY after the Post-Test is submitted';
  end if;

  -- The atomic stamp — the survey has no key and no score (satisfaction is
  -- not an assessment); the answers + the recorded version + language ride
  -- the row the learner inserted. NO XP, NO badge — a research instrument
  -- grants nothing (ADR-0001; nothing is inserted anywhere near the ledger).
  UPDATE public.ppg_survey_responses r
     set answers = p_answers,
         submitted_at = now()
   WHERE r.learner_id = auth.uid()
     and r.submitted_at IS NULL;
  if not FOUND then
    raise exception 'already_submitted_or_missing: the response is already submitted (single-attempt) or no row to submit; the second submit cannot find an un-submitted row';
  end if;
end;
$function$;


-- ----------------------------------------------------------------------------
-- ppg_change_role: sync auth authority, revoke sessions, deny self-change.
-- ----------------------------------------------------------------------------
create or replace function public.ppg_change_role(
  p_new_role public.ppg_role,
  p_target_id uuid
) returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  old_role public.ppg_role;
  changed boolean := false;
begin
  if public.ppg_caller_role() != 'admin' then
    raise exception 'permission_denied: ppg_change_role is admin-only (profile role must be admin)';
  end if;

  if p_target_id = auth.uid() then
    raise exception 'self_change_denied: an admin cannot change their own role';
  end if;

  SELECT t.role INTO old_role
    FROM public.ppg_profiles t
   WHERE t.id = p_target_id
   FOR UPDATE;

  if old_role is null then
    raise exception 'target_missing: no profile for p_target_id';
  end if;

  changed := old_role is distinct from p_new_role;

  update public.ppg_profiles t
     set role = p_new_role,
         session_revoked_at = case when changed then date_trunc('second', now()) else t.session_revoked_at end
   WHERE t.id = p_target_id;

  if changed then
    update auth.users u
       set role = p_new_role::text,
           raw_user_meta_data = coalesce(u.raw_user_meta_data, '{}'::jsonb)
             || jsonb_build_object('role', p_new_role::text)
     where u.id = p_target_id;

    delete from auth.refresh_tokens where user_id = p_target_id::text;
    delete from auth.sessions where user_id = p_target_id;
  end if;

  insert into public.ppg_audit_events
    (actor_id, action, target_type, target_id, details, created_at)
  values (
    auth.uid(),
    'role_change',
    'profile',
    p_target_id::text,
    jsonb_build_object(
      'old_role', old_role::text,
      'new_role', p_new_role::text,
      'sessions_revoked', changed
    ),
    now()
  );

  return;
end;
$$;

comment on function public.ppg_change_role(public.ppg_role, uuid) is
  'Phase 0 security: admin-only role change; syncs ppg_profiles.role + auth.users.role + metadata role, revokes the target sessions on an actual change, denies self-change, writes one audit row.';

-- ----------------------------------------------------------------------------
-- Password-reset session revocation: bump session_revoked_at atomically with
-- the refresh-token/session delete + audit row.
-- ----------------------------------------------------------------------------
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

  update public.ppg_profiles
     set session_revoked_at = date_trunc('second', now())
   where id = p_target;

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

-- ----------------------------------------------------------------------------
-- RLS policies: replace auth.role() with public.ppg_caller_role().
-- ----------------------------------------------------------------------------

drop policy if exists "ppg_attendance_records_select" on public."ppg_attendance_records";
create policy "ppg_attendance_records_select" on public."ppg_attendance_records"
  for select
  to public
  using (((public.ppg_caller_role() = ANY (ARRAY['teacher'::text, 'admin'::text])) OR ((public.ppg_caller_role() = 'learner'::text) AND (learner_id = auth.uid()))));

drop policy if exists "ppg_attendance_sessions_select" on public."ppg_attendance_sessions";
create policy "ppg_attendance_sessions_select" on public."ppg_attendance_sessions"
  for select
  to public
  using (((public.ppg_caller_role() = ANY (ARRAY['teacher'::text, 'admin'::text])) OR ((public.ppg_caller_role() = 'learner'::text) AND (EXISTS ( SELECT 1
   FROM ppg_attendance_records r
  WHERE ((r.session_id = ppg_attendance_sessions.id) AND (r.learner_id = auth.uid())))))));

drop policy if exists "ppg_audit_events_select" on public."ppg_audit_events";
create policy "ppg_audit_events_select" on public."ppg_audit_events"
  for select
  to public
  using ((public.ppg_caller_role() = 'admin'::text));

drop policy if exists "ppg_badge_awards_select" on public."ppg_badge_awards";
create policy "ppg_badge_awards_select" on public."ppg_badge_awards"
  for select
  to public
  using ((((public.ppg_caller_role() = 'learner'::text) AND (learner_id = auth.uid())) OR (public.ppg_caller_role() = 'teacher'::text) OR (public.ppg_caller_role() = 'admin'::text)));

drop policy if exists "ppg_badge_types_select" on public."ppg_badge_types";
create policy "ppg_badge_types_select" on public."ppg_badge_types"
  for select
  to public
  using ((public.ppg_caller_role() = ANY (ARRAY['learner'::text, 'teacher'::text, 'admin'::text])));

drop policy if exists "ppg_chapter_test_attempts_select" on public."ppg_chapter_test_attempts";
create policy "ppg_chapter_test_attempts_select" on public."ppg_chapter_test_attempts"
  for select
  to public
  using ((((public.ppg_caller_role() = 'learner'::text) AND (learner_id = auth.uid())) OR (public.ppg_caller_role() = 'teacher'::text) OR (public.ppg_caller_role() = 'admin'::text)));

drop policy if exists "ppg_chapter_unlocks_select" on public."ppg_chapter_unlocks";
create policy "ppg_chapter_unlocks_select" on public."ppg_chapter_unlocks"
  for select
  to public
  using ((((public.ppg_caller_role() = 'learner'::text) AND (learner_id = auth.uid())) OR (public.ppg_caller_role() = 'teacher'::text) OR (public.ppg_caller_role() = 'admin'::text)));

drop policy if exists "ppg_courses_select" on public."ppg_courses";
create policy "ppg_courses_select" on public."ppg_courses"
  for select
  to public
  using ((ppg_learner_gated(auth.uid()) OR (public.ppg_caller_role() = 'teacher'::text) OR (public.ppg_caller_role() = 'admin'::text)));

drop policy if exists "ppg_knowledge_mission_questions_select" on public."ppg_knowledge_mission_questions";
create policy "ppg_knowledge_mission_questions_select" on public."ppg_knowledge_mission_questions"
  for select
  to public
  using ((((public.ppg_caller_role() = 'learner'::text) AND ppg_knowledge_mission_visible(auth.uid(), module_key)) OR (public.ppg_caller_role() = 'teacher'::text) OR (public.ppg_caller_role() = 'admin'::text)));

drop policy if exists "ppg_knowledge_missions_select" on public."ppg_knowledge_missions";
create policy "ppg_knowledge_missions_select" on public."ppg_knowledge_missions"
  for select
  to public
  using ((((public.ppg_caller_role() = 'learner'::text) AND ppg_knowledge_mission_visible(auth.uid(), module_key)) OR (public.ppg_caller_role() = 'teacher'::text) OR (public.ppg_caller_role() = 'admin'::text)));

drop policy if exists "ppg_lesson_slides_select" on public."ppg_lesson_slides";
create policy "ppg_lesson_slides_select" on public."ppg_lesson_slides"
  for select
  to authenticated
  using ((public.ppg_caller_role() = ANY (ARRAY['learner'::text, 'teacher'::text, 'admin'::text])));

drop policy if exists "ppg_lessons_select" on public."ppg_lessons";
create policy "ppg_lessons_select" on public."ppg_lessons"
  for select
  to public
  using ((((public.ppg_caller_role() = 'learner'::text) AND ppg_learner_gated(auth.uid()) AND (publication_state = 'published'::text) AND ppg_module_published(module_key) AND ppg_module_unlocked(auth.uid(), module_key)) OR (public.ppg_caller_role() = 'teacher'::text) OR (public.ppg_caller_role() = 'admin'::text)));

drop policy if exists "ppg_lessons_update" on public."ppg_lessons";
create policy "ppg_lessons_update" on public."ppg_lessons"
  for update
  to public
  using ((public.ppg_caller_role() = 'admin'::text));

drop policy if exists "ppg_mission_attempts_select" on public."ppg_mission_attempts";
create policy "ppg_mission_attempts_select" on public."ppg_mission_attempts"
  for select
  to public
  using ((((public.ppg_caller_role() = 'learner'::text) AND (learner_id = auth.uid()) AND ppg_module_published(module_key)) OR (public.ppg_caller_role() = 'teacher'::text) OR (public.ppg_caller_role() = 'admin'::text)));

drop policy if exists "ppg_module_missions_select" on public."ppg_module_missions";
create policy "ppg_module_missions_select" on public."ppg_module_missions"
  for select
  to public
  using ((((public.ppg_caller_role() = 'learner'::text) AND (learner_id = auth.uid())) OR (public.ppg_caller_role() = 'teacher'::text) OR (public.ppg_caller_role() = 'admin'::text)));

drop policy if exists "ppg_modules_select" on public."ppg_modules";
create policy "ppg_modules_select" on public."ppg_modules"
  for select
  to public
  using ((((public.ppg_caller_role() = 'learner'::text) AND ppg_learner_gated(auth.uid()) AND (publication_state = 'published'::text) AND ppg_module_unlocked(auth.uid(), module_key)) OR (public.ppg_caller_role() = 'teacher'::text) OR (public.ppg_caller_role() = 'admin'::text)));

drop policy if exists "ppg_modules_update" on public."ppg_modules";
create policy "ppg_modules_update" on public."ppg_modules"
  for update
  to public
  using ((public.ppg_caller_role() = 'admin'::text));

drop policy if exists "ppg_posttest_items" on public."ppg_posttest_instruments";
create policy "ppg_posttest_items" on public."ppg_posttest_instruments"
  for select
  to public
  using (((public.ppg_caller_role() = 'learner'::text) AND ppg_posttest_unlocked(auth.uid())));

drop policy if exists "ppg_posttest_responses_select" on public."ppg_posttest_responses";
create policy "ppg_posttest_responses_select" on public."ppg_posttest_responses"
  for select
  to public
  using ((((public.ppg_caller_role() = 'learner'::text) AND (learner_id = auth.uid()) AND ppg_posttest_unlocked(auth.uid())) OR (public.ppg_caller_role() = 'teacher'::text) OR (public.ppg_caller_role() = 'admin'::text)));

drop policy if exists "ppg_posttest_retry_select" on public."ppg_posttest_retry_attempts";
create policy "ppg_posttest_retry_select" on public."ppg_posttest_retry_attempts"
  for select
  to public
  using ((((public.ppg_caller_role() = 'learner'::text) AND (learner_id = auth.uid()) AND ppg_posttest_unlocked(auth.uid())) OR (public.ppg_caller_role() = 'teacher'::text) OR (public.ppg_caller_role() = 'admin'::text)));

drop policy if exists "ppg_practical_missions_select" on public."ppg_practical_missions";
create policy "ppg_practical_missions_select" on public."ppg_practical_missions"
  for select
  to public
  using ((((public.ppg_caller_role() = 'learner'::text) AND (archived_at IS NULL)) OR (public.ppg_caller_role() = 'teacher'::text) OR (public.ppg_caller_role() = 'admin'::text)));

drop policy if exists "ppg_pretest_items" on public."ppg_pretest_instruments";
create policy "ppg_pretest_items" on public."ppg_pretest_instruments"
  for select
  to public
  using (((public.ppg_caller_role() = 'learner'::text) AND (EXISTS ( SELECT 1
   FROM ppg_profiles p
  WHERE ((p.id = auth.uid()) AND p.consent)))));

drop policy if exists "ppg_pretest_responses_select" on public."ppg_pretest_responses";
create policy "ppg_pretest_responses_select" on public."ppg_pretest_responses"
  for select
  to public
  using ((((public.ppg_caller_role() = 'learner'::text) AND (learner_id = auth.uid())) OR (public.ppg_caller_role() = 'teacher'::text) OR (public.ppg_caller_role() = 'admin'::text)));

drop policy if exists "ppg_profiles_insert" on public."ppg_profiles";
create policy "ppg_profiles_insert" on public."ppg_profiles"
  for insert
  to public
  with check ((public.ppg_caller_role() = 'admin'::text));

drop policy if exists "ppg_profiles_select" on public."ppg_profiles";
create policy "ppg_profiles_select" on public."ppg_profiles"
  for select
  to public
  using ((((public.ppg_caller_role() = 'learner'::text) AND (id = auth.uid())) OR (public.ppg_caller_role() = 'teacher'::text) OR (public.ppg_caller_role() = 'admin'::text)));

drop policy if exists "ppg_r_descriptors_select" on public."ppg_rub_descriptors";
create policy "ppg_r_descriptors_select" on public."ppg_rub_descriptors"
  for select
  to public
  using ((public.ppg_caller_role() = ANY (ARRAY['learner'::text, 'teacher'::text, 'admin'::text])));

drop policy if exists "ppg_rubric_criteria_select" on public."ppg_rubric_criteria";
create policy "ppg_rubric_criteria_select" on public."ppg_rubric_criteria"
  for select
  to public
  using ((public.ppg_caller_role() = ANY (ARRAY['learner'::text, 'teacher'::text, 'admin'::text])));

drop policy if exists "ppg_r_r_reviews_select" on public."ppg_rubric_reviews";
create policy "ppg_r_r_reviews_select" on public."ppg_rubric_reviews"
  for select
  to public
  using ((((public.ppg_caller_role() = 'learner'::text) AND (learner_id = auth.uid())) OR (public.ppg_caller_role() = 'teacher'::text) OR (public.ppg_caller_role() = 'admin'::text)));

drop policy if exists "ppg_self_check_events_select" on public."ppg_self_check_events";
create policy "ppg_self_check_events_select" on public."ppg_self_check_events"
  for select
  to public
  using ((((public.ppg_caller_role() = 'learner'::text) AND (learner_id = auth.uid()) AND ppg_module_published(( SELECT l.module_key
   FROM ppg_lessons l
  WHERE (l.lesson_key = ppg_self_check_events.lesson_key)))) OR (public.ppg_caller_role() = 'teacher'::text) OR (public.ppg_caller_role() = 'admin'::text)));

drop policy if exists "ppg_self_check_questions_select" on public."ppg_self_check_questions";
create policy "ppg_self_check_questions_select" on public."ppg_self_check_questions"
  for select
  to public
  using ((((public.ppg_caller_role() = 'learner'::text) AND ppg_self_check_visible(auth.uid(), lesson_key)) OR (public.ppg_caller_role() = 'teacher'::text) OR (public.ppg_caller_role() = 'admin'::text)));

drop policy if exists "ppg_skill_domains_select" on public."ppg_skill_domains";
create policy "ppg_skill_domains_select" on public."ppg_skill_domains"
  for select
  to public
  using (((public.ppg_caller_role() = 'learner'::text) OR (public.ppg_caller_role() = 'teacher'::text) OR (public.ppg_caller_role() = 'admin'::text)));

drop policy if exists "ppg_submissions_insert" on public."ppg_submissions";
create policy "ppg_submissions_insert" on public."ppg_submissions"
  for insert
  to public
  with check (((public.ppg_caller_role() = 'learner'::text) AND (auth.uid() = learner_id)));

drop policy if exists "ppg_submissions_select" on public."ppg_submissions";
create policy "ppg_submissions_select" on public."ppg_submissions"
  for select
  to public
  using ((((public.ppg_caller_role() = 'learner'::text) AND (learner_id = auth.uid()) AND ppg_module_published(mission_id)) OR (public.ppg_caller_role() = 'teacher'::text) OR (public.ppg_caller_role() = 'admin'::text)));

drop policy if exists "ppg_survey_items" on public."ppg_survey_instruments";
create policy "ppg_survey_items" on public."ppg_survey_instruments"
  for select
  to public
  using (((public.ppg_caller_role() = 'learner'::text) AND ppg_survey_unlocked(auth.uid())));

drop policy if exists "ppg_survey_responses_select" on public."ppg_survey_responses";
create policy "ppg_survey_responses_select" on public."ppg_survey_responses"
  for select
  to public
  using ((((public.ppg_caller_role() = 'learner'::text) AND (learner_id = auth.uid()) AND ppg_survey_unlocked(auth.uid())) OR (public.ppg_caller_role() = 'teacher'::text) OR (public.ppg_caller_role() = 'admin'::text)));

drop policy if exists "ppg_xp_ledger_select" on public."ppg_xp_ledger";
create policy "ppg_xp_ledger_select" on public."ppg_xp_ledger"
  for select
  to public
  using ((((public.ppg_caller_role() = 'learner'::text) AND (learner_id = auth.uid())) OR (public.ppg_caller_role() = 'teacher'::text) OR (public.ppg_caller_role() = 'admin'::text)));
