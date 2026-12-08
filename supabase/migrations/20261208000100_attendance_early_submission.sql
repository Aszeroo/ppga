-- ============================================================================
-- PPGA teacher request: the third point source, "submitted work early".
--
-- The attendance console already awards present (+10) and early-bird (+5), and
-- the lesson summary claim awards +20 per lesson. This adds the missing one: a
-- per-learner "ส่งงานเร็ว" (submitted work early) toggle worth +5 ONCE per
-- session, awarded only while the learner is present and the teacher ticked it.
--
-- Same rules as the existing attendance components:
--   * the attendance record is EDITABLE current state; the XP award lives
--     append-only in ppg_xp_ledger and is never revoked by an edit,
--   * the ledger primary key (learner_id, event_type, event_ref) is the
--     idempotency authority, with event_ref = session id::text,
--   * re-saving the same true value awards nothing new (ON CONFLICT DO
--     NOTHING), and turning the toggle back off does NOT delete an award that
--     was already earned. A save never duplicates and never revokes.
--
-- No data backfill: existing records default early_submission = false.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Records gain the editable per-learner toggle. The CHECK mirrors
--    ppg_attendance_early_requires_present: it may only be true while present.
-- ----------------------------------------------------------------------------
alter table public.ppg_attendance_records
  add column early_submission boolean not null default false;

alter table public.ppg_attendance_records
  add constraint ppg_attendance_early_submission_requires_present
  check (not early_submission or present);

comment on column public.ppg_attendance_records.early_submission is
  'PPGA teacher request: the teacher ticked "submitted work early" for this learner in this session. Editable current state only; the +5 award lives in ppg_xp_ledger and is never revoked by turning the toggle back off.';

-- ----------------------------------------------------------------------------
-- 2. Extend the ledger's event-type check with early_submission. Existing rows
--    and types are untouched; no badge event is added.
-- ----------------------------------------------------------------------------
alter table public.ppg_xp_ledger
  drop constraint ppg_xp_event_type_check;

alter table public.ppg_xp_ledger
  add constraint ppg_xp_event_type_check check (
    event_type in (
      'self_check_pass',
      'knowledge_mission_pass',
      'practical_approval',
      'final_project',
      'chapter_posttest_pass',
      'final_test_pass',
      'lesson_read',
      'attendance_present',
      'attendance_early',
      'behavior_award',
      'early_submission'
    )
  );

comment on column public.ppg_xp_ledger.event_type is
  'PPGA #10/#76/#141 + teacher request: the awardable events — self_check_pass (+50, legacy content), knowledge_mission_pass (+100), practical_approval (+150, legacy), final_project (+300, legacy), chapter_posttest_pass (+200), final_test_pass (+400), lesson_read (+20 once per lesson), attendance_present (+10 per attended session), attendance_early (+5 when present and early), behavior_award (+5/+10 per session), early_submission (+5 when present and work submitted early). Research instruments award nothing.';

-- ----------------------------------------------------------------------------
-- 3. Save attendance rows: accept + upsert early_submission, then write the
--    append-only award once per learner per session like every other component.
-- ----------------------------------------------------------------------------
create or replace function public.ppg_save_attendance(
  p_session_id uuid,
  p_rows jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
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
  if auth.role() not in ('teacher', 'admin') then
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
$$;

revoke execute on function public.ppg_save_attendance(uuid, jsonb)
  from public, anon, authenticator, supabase_auth_admin;
grant execute on function public.ppg_save_attendance(uuid, jsonb)
  to service_role, authenticated;

comment on function public.ppg_save_attendance(uuid, jsonb) is
  'PPGA #141 + teacher request: teacher/admin save of one session roster. Upserts the editable records (present / early-bird / early-submission / behaviour), then writes append-only ledger awards (present +10, present+early +5, present+early_submission +5, behaviour +5/+10) with ON CONFLICT DO NOTHING. An edit never duplicates or revokes an already-awarded row. Exactly one audit event per save.';

-- ----------------------------------------------------------------------------
-- 4. Staff overview read: sessions + counts + nested records + XP totals, now
--    including the early-submission count and per-record flag.
-- ----------------------------------------------------------------------------
create or replace function public.ppg_attendance_overview()
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_sessions jsonb;
begin
  if auth.role() not in ('teacher', 'admin') then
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
$$;

revoke execute on function public.ppg_attendance_overview()
  from public, anon, authenticator, supabase_auth_admin;
grant execute on function public.ppg_attendance_overview()
  to service_role, authenticated;

comment on function public.ppg_attendance_overview() is
  'PPGA #141 + teacher request: teacher/admin overview — the latest 100 sessions with present/early/early-submission counts, behaviour and ledger XP totals, and each session''s saved records. The RPC gate is staff only; learners read their own rows through the table policies instead.';
