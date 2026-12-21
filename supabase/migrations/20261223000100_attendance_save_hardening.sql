-- ============================================================================
-- TEACH-02: attendance save hardening.
--
-- 1. Reject duplicate learner ids in one save payload. Before this, two rows
--    for the same learner overwrote the record with the last row while the
--    ledger award came from the first row (and counts double-counted).
-- 2. Lock behaviour points once the +5/+10 behaviour_award ledger row exists.
--    The ledger is append-only and never revoked by an edit; keeping the
--    editable record aligned with the awarded value makes the preview, the
--    saved total and the ledger agree. A different value is rejected with
--    `behavior_locked` (the API returns HTTP 400 with Thai copy).
--
-- Present / early-bird / early-submission records stay editable current state;
-- their ledger awards are still append-only and never revoked. The API/UI
-- preview now counts already-awarded ledger rows, so the preview matches the
-- saved `xp_total` in every edit case.
-- ============================================================================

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
  v_seen_learners uuid[] := '{}';
  v_locked_behavior integer;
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

    if v_learner = any(v_seen_learners) then
      raise exception 'duplicate_learner: learner % appears more than once in p_rows', v_learner;
    end if;
    v_seen_learners := array_append(v_seen_learners, v_learner);

    -- Serialise concurrent saves for the same learner/session so the
    -- behaviour-lock read and the ledger insert cannot race into mismatched
    -- record/ledger values.
    perform pg_advisory_xact_lock(hashtext(p_session_id::text || ':' || v_learner::text));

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

    -- Once a behaviour award row exists for this learner/session, the ledger
    -- amount is locked (append-only). A save must carry that same value.
    v_locked_behavior := null;
    select x.amount into v_locked_behavior
      from public.ppg_xp_ledger x
     where x.learner_id = v_learner
       and x.event_type = 'behavior_award'
       and x.event_ref = p_session_id::text
     limit 1;
    if found and v_points <> v_locked_behavior then
      raise exception 'behavior_locked: behaviour points for learner % in this session are locked at %',
        v_learner, v_locked_behavior;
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

revoke execute on function public.ppg_save_attendance(uuid, jsonb)
  from public, anon, authenticator, supabase_auth_admin;
grant execute on function public.ppg_save_attendance(uuid, jsonb)
  to service_role, authenticated;

comment on function public.ppg_save_attendance(uuid, jsonb) is
  'PPGA #141 + TEACH-02: teacher/admin save of one session roster. Rejects duplicate learner rows; upserts editable records (present / early-bird / early-submission / behaviour), writes append-only ledger awards (present +10, present+early +5, present+early_submission +5, behaviour +5/+10) with ON CONFLICT DO NOTHING, and locks behaviour points at their awarded value. Exactly one audit event per save.';
