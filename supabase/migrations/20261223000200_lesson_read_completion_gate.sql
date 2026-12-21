-- ============================================================================
-- LEARN-05 (D2) hardening: enforce the completed-lesson read-claim policy
-- inside the database RPC, not only in the Next server route.
--
-- The client may call `ppg_mark_lesson_read` directly through PostgREST with
-- its access token. An existing lesson_read row still returns already=true
-- (idempotent); a NEW claim is rejected with `lesson_completed` when the
-- lesson's chapter post-test passed, the Final Test was passed, or a legacy
-- module Mission row is complete.
-- ============================================================================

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
  v_module_key text;
  v_completed boolean := false;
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

  -- Idempotent revisit: an existing lesson_read row always answers already=true
  -- (even when the chapter/module is completed), never a new award.
  if exists (
    select 1
      from public.ppg_xp_ledger x
     where x.learner_id = v_uid
       and x.event_type = 'lesson_read'
       and x.event_ref = p_lesson_key
  ) then
    select coalesce(sum(x.amount)::int, 0::int)
      into v_total
      from public.ppg_xp_ledger x
     where x.learner_id = v_uid;
    return jsonb_build_object(
      'ok', true,
      'awarded', false,
      'already', true,
      'amount', 0,
      'total', v_total
    );
  end if;

  v_module_key := split_part(p_lesson_key, '-lesson-', 1);

  -- D2 completion policy (mirrors lib/lessonRead.ts + lib/sup/lessonRead.ts):
  -- course complete (Final Test passed), chapter post-test passed (>=70% or
  -- recorded reward row), or legacy module Mission complete.
  if exists (
    select 1
      from public.ppg_xp_ledger x
     where x.learner_id = v_uid
       and x.event_type = 'final_test_pass'
       and x.event_ref = 'final-test'
  ) then
    v_completed := true;
  elsif v_module_key ~ '^chapter-[0-9]{2}$' then
    v_completed := exists (
      select 1
        from public.ppg_xp_ledger x
       where x.learner_id = v_uid
         and x.event_type = 'chapter_posttest_pass'
         and x.event_ref = v_module_key
    ) or exists (
      select 1
        from public.ppg_chapter_test_attempts a
       where a.learner_id = v_uid
         and a.chapter_key = v_module_key
         and a.phase = 'post'
         and a.item_count > 0
         and a.score * 100 >= 70 * a.item_count
    );
  else
    v_completed := exists (
      select 1
        from public.ppg_module_missions m
       where m.learner_id = v_uid
         and m.module_key = v_module_key
         and m.status = 'complete'
    );
  end if;

  if v_completed then
    raise exception 'lesson_completed: this lesson belongs to a completed chapter/module — the read reward is not claimable retroactively';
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

revoke execute on function public.ppg_mark_lesson_read(text)
  from public, anon, authenticator, supabase_auth_admin;
grant execute on function public.ppg_mark_lesson_read(text)
  to service_role, authenticated;

comment on function public.ppg_mark_lesson_read(text) is
  'PPGA #141 + LEARN-05: learner read-claim RPC. Existing rows return already=true; new claims are rejected with lesson_completed when the chapter post-test passed, the Final Test passed, or a legacy module Mission is complete.';
