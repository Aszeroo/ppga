-- ============================================================================
-- Learning Arcade admin-only preview (Phase 3 pre-publication preview):
--
--   Owner wants to deploy Phase 3 now while ONLY admins can preview/play the
--   draft (and published) games. Students/teachers see no game changes: the
--   learner-gated RPCs, availability predicate, RLS policies and table
--   privileges from the Phase 3 migrations are untouched.
--
--   1. ppg_game_admin_catalog() returns jsonb
--      Admin-only JSON array of every game with publication_state in
--      ('draft', 'published') (archived excluded), ordered by order_index
--      (game_key tie-break). Row shape:
--      {game_key, chapter_key, template, title_th, description_th,
--       publication_state}. No stats. Non-admin callers raise
--      permission_denied (same style as the other admin-only RPCs).
--   2. ppg_game_admin_start(p_game_key text) returns jsonb
--      Admin-only start payload for a draft or published game, independent of
--      the learner consent/Pre-Test gate, chapter publication state, course
--      active flag and chapter unlock. Returns the same client-safe shape as
--      ppg_game_start (catalog fields, items with order_index/prompt_th/
--      payload only — never check_answer_key or explanation_th), with
--      neutral preview progress: best {0,0}, attempts 0 and reward
--      {xp_per_clear 0, daily_cap 50, daily_xp 0, cleared false}.
--   3. ppg_game_admin_check_item(p_game_key, p_order_index, p_answer)
--      Admin-only per-item check with the same validation/response as
--      ppg_game_check_item ({ok:true, correct, correct_answer,
--      explanation_th} or {ok:false, status, detail}). Read-only.
--   4. ppg_game_admin_submit(p_game_key, p_answers, p_mode, p_duration_ms)
--      Admin-only scoring/feedback with the same answer/count/control/syntax/
--      mode/duration validation, scoring formula, stars, passed and feedback
--      as ppg_game_submit, but NO writes to ppg_game_attempts or
--      ppg_xp_ledger and no reward grant. Success shape matches submit with
--      best {score, stars, is_personal_best:false} and reward {xp_awarded 0,
--      daily_xp 0, daily_cap 50, reason:'preview'}.
--
--   All four functions are SECURITY DEFINER with search_path public, auth,
--   execute granted to authenticated only (revoked from public, anon,
--   authenticator, supabase_auth_admin, service_role), and verify the
--   profile-backed role via ppg_caller_role() = 'admin'. A caller with no
--   JWT subject (auth.uid() is null) is unauthorized: start/check/submit
--   return the unauthorized token; catalog raises permission_denied.
--
-- Local migration count: 58 files after this migration.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Admin catalog (draft + published, no archived, no stats).
-- ----------------------------------------------------------------------------
create or replace function public.ppg_game_admin_catalog()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth
as $$
begin
  if auth.uid() is null or public.ppg_caller_role() <> 'admin' then
    raise exception 'permission_denied: ppg_game_admin_catalog is admin-only';
  end if;

  return coalesce(
    (
      select jsonb_agg(
        jsonb_build_object(
          'game_key', g.game_key,
          'chapter_key', g.chapter_key,
          'template', g.template,
          'title_th', g.title_th,
          'description_th', g.description_th,
          'publication_state', g.publication_state
        )
        order by g.order_index asc, g.game_key asc
      )
        from public.ppg_games g
       where g.publication_state in ('draft', 'published')
    ),
    '[]'::jsonb
  );
end;
$$;

revoke execute on function public.ppg_game_admin_catalog()
  from public, anon, authenticated, authenticator, supabase_auth_admin, service_role;
grant execute on function public.ppg_game_admin_catalog()
  to authenticated;

comment on function public.ppg_game_admin_catalog() is
  'Learning Arcade admin preview: admin-only JSON array of draft/published games (archived excluded) ordered by order_index, with catalog columns only (game_key, chapter_key, template, title_th, description_th, publication_state) and no stats. Non-admin callers raise permission_denied. Execute is granted to authenticated only.';

-- ----------------------------------------------------------------------------
-- 2. Admin start payload (draft or published, no learner gate/availability).
-- ----------------------------------------------------------------------------
create or replace function public.ppg_game_admin_start(p_game_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_role text := public.ppg_caller_role();
  v_game public.ppg_games%rowtype;
  v_items jsonb;
  v_item_count integer := 0;
begin
  if v_uid is null then
    return jsonb_build_object('status', 'unauthorized', 'detail', 'unauthorized');
  end if;

  if v_role <> 'admin' then
    return jsonb_build_object('status', 'denied', 'detail', 'forbidden');
  end if;

  if p_game_key is null or btrim(p_game_key) = '' or p_game_key !~ '^[a-z0-9][a-z0-9-]{2,63}$' then
    return jsonb_build_object('status', 'invalid_input', 'detail', 'invalid_game_key');
  end if;

  select g.*
    into v_game
    from public.ppg_games g
   where g.game_key = p_game_key
     and g.publication_state in ('draft', 'published');

  if not found then
    return jsonb_build_object('status', 'not_found', 'detail', 'game_not_found');
  end if;

  select
    count(*),
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'order_index', i.order_index,
          'prompt_th', i.prompt_th,
          'payload', i.payload
        ) order by i.order_index
      ),
      '[]'::jsonb
    )
    into v_item_count, v_items
    from public.ppg_game_items i
   where i.game_key = p_game_key;

  if v_item_count = 0 then
    return jsonb_build_object('status', 'not_found', 'detail', 'game_empty');
  end if;

  if v_game.template not in ('slide_clinic', 'chart_lab', 'stage_cue', 'story_order', 'hotspot') then
    return jsonb_build_object('status', 'error', 'detail', 'unsupported_template');
  end if;

  return jsonb_build_object(
    'status', 'ok',
    'game', jsonb_build_object(
      'game_key', v_game.game_key,
      'chapter_key', v_game.chapter_key,
      'template', v_game.template,
      'title_th', v_game.title_th,
      'description_th', v_game.description_th
    ),
    'items', v_items,
    'best', jsonb_build_object('score', 0, 'stars', 0),
    'attempts', 0,
    'reward', jsonb_build_object(
      'xp_per_clear', 0,
      'daily_cap', 50,
      'daily_xp', 0,
      'cleared', false
    )
  );
end;
$$;

revoke execute on function public.ppg_game_admin_start(text)
  from public, anon, authenticated, authenticator, supabase_auth_admin, service_role;
grant execute on function public.ppg_game_admin_start(text)
  to authenticated;

comment on function public.ppg_game_admin_start(text) is
  'Learning Arcade admin preview: admin-only start payload for a draft or published game (archived excluded), without the learner gate, chapter publication, course active or unlock requirements. Returns the same client-safe shape as ppg_game_start (client-safe item payloads only; never answer keys/explanations) with neutral preview progress: best {0,0}, attempts 0, reward {xp_per_clear 0, daily_cap 50, daily_xp 0, cleared false}. Subject-less callers are unauthorized; non-admin roles are denied/forbidden. Execute is granted to authenticated only.';

-- ----------------------------------------------------------------------------
-- 3. Admin per-item check (draft or published, read-only).
-- ----------------------------------------------------------------------------
create or replace function public.ppg_game_admin_check_item(
  p_game_key text,
  p_order_index integer,
  p_answer text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_role text := public.ppg_caller_role();
  v_game public.ppg_games%rowtype;
  v_item public.ppg_game_items%rowtype;
  v_answer text;
  v_correct_answer text;
  v_template_re text;
  v_total integer := 0;
  v_is_correct boolean := false;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'status', 'unauthorized', 'detail', 'unauthorized');
  end if;

  if v_role <> 'admin' then
    return jsonb_build_object('ok', false, 'status', 'denied', 'detail', 'forbidden');
  end if;

  if p_game_key is null or btrim(p_game_key) = '' or p_game_key !~ '^[a-z0-9][a-z0-9-]{2,63}$' then
    return jsonb_build_object('ok', false, 'status', 'invalid_input', 'detail', 'invalid_game_key');
  end if;

  if p_order_index is null or p_order_index < 1 or p_order_index > 50 then
    return jsonb_build_object('ok', false, 'status', 'invalid_input', 'detail', 'invalid_item');
  end if;

  if p_answer is null
     or length(btrim(p_answer)) = 0
     or length(p_answer) > 512
     or p_answer ~ '[[:cntrl:]]' then
    return jsonb_build_object('ok', false, 'status', 'invalid_input', 'detail', 'invalid_answer_format');
  end if;

  select g.*
    into v_game
    from public.ppg_games g
   where g.game_key = p_game_key
     and g.publication_state in ('draft', 'published');

  if not found then
    return jsonb_build_object('ok', false, 'status', 'not_found', 'detail', 'game_not_found');
  end if;

  select count(*)
    into v_total
    from public.ppg_game_items i
   where i.game_key = p_game_key;

  if v_total = 0 then
    return jsonb_build_object('ok', false, 'status', 'not_found', 'detail', 'game_empty');
  end if;

  v_template_re := case v_game.template
    when 'slide_clinic' then '^z[1-9][0-9]*=[a-z0-9_]+(\|z[1-9][0-9]*=[a-z0-9_]+)*$'
    when 'chart_lab' then '^type=[a-z0-9_]+\|elements=([a-z0-9_]+(\+[a-z0-9_]+)*)?$'
    when 'stage_cue' then '^s[1-9][0-9]*=[a-z0-9_]+(\|s[1-9][0-9]*=[a-z0-9_]+)*$'
    when 'story_order' then '^s[1-9][0-9]*=[a-z0-9_]+(\|s[1-9][0-9]*=[a-z0-9_]+)*$'
    when 'hotspot' then '^pick=[a-z0-9_]+$'
    else null
  end;

  if v_template_re is null then
    return jsonb_build_object('ok', false, 'status', 'error', 'detail', 'unsupported_template');
  end if;

  v_answer := btrim(p_answer);

  if v_answer !~ v_template_re then
    return jsonb_build_object('ok', false, 'status', 'invalid_input', 'detail', 'invalid_answer_format');
  end if;

  select i.*
    into v_item
    from public.ppg_game_items i
   where i.game_key = p_game_key
     and i.order_index = p_order_index;

  if not found then
    return jsonb_build_object('ok', false, 'status', 'not_found', 'detail', 'invalid_item');
  end if;

  v_correct_answer := v_item.check_answer_key;
  v_is_correct := (v_answer = v_correct_answer);

  return jsonb_build_object(
    'ok', true,
    'correct', v_is_correct,
    'correct_answer', v_correct_answer,
    'explanation_th', v_item.explanation_th
  );
end;
$$;

revoke execute on function public.ppg_game_admin_check_item(text, integer, text)
  from public, anon, authenticated, authenticator, supabase_auth_admin, service_role;
grant execute on function public.ppg_game_admin_check_item(text, integer, text)
  to authenticated;

comment on function public.ppg_game_admin_check_item(text, integer, text) is
  'Learning Arcade admin preview: admin-only per-item check with the same validation and response shape as ppg_game_check_item ({ok:true, correct, correct_answer, explanation_th} or {ok:false, status, detail}) for draft or published games, without learner gate/chapter availability. Read-only: no attempt, XP or other writes. Execute is granted to authenticated only.';

-- ----------------------------------------------------------------------------
-- 4. Admin preview submit (same validation/scoring, no writes/rewards).
-- ----------------------------------------------------------------------------
create or replace function public.ppg_game_admin_submit(
  p_game_key text,
  p_answers jsonb,
  p_mode text default 'practice',
  p_duration_ms integer default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_role text := public.ppg_caller_role();
  v_mode text := coalesce(p_mode, 'practice');
  v_game public.ppg_games%rowtype;
  v_item record;
  v_total integer := 0;
  v_correct integer := 0;
  v_streak integer := 0;
  v_longest integer := 0;
  v_feedback jsonb := '[]'::jsonb;
  v_answer text;
  v_correct_answer text;
  v_is_correct boolean;
  v_accuracy numeric;
  v_completion numeric;
  v_streak_ratio numeric;
  v_score integer;
  v_stars integer;
  v_passed boolean;
  v_template_re text;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'status', 'unauthorized', 'detail', 'unauthorized');
  end if;

  if v_role <> 'admin' then
    return jsonb_build_object('ok', false, 'status', 'denied', 'detail', 'forbidden');
  end if;

  if p_game_key is null or btrim(p_game_key) = '' or p_game_key !~ '^[a-z0-9][a-z0-9-]{2,63}$' then
    return jsonb_build_object('ok', false, 'status', 'invalid_input', 'detail', 'invalid_game_key');
  end if;

  if v_mode not in ('practice', 'challenge') then
    return jsonb_build_object('ok', false, 'status', 'invalid_input', 'detail', 'invalid_mode');
  end if;

  if p_duration_ms is not null and p_duration_ms < 0 then
    return jsonb_build_object('ok', false, 'status', 'invalid_input', 'detail', 'invalid_duration');
  end if;

  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then
    return jsonb_build_object('ok', false, 'status', 'invalid_input', 'detail', 'invalid_answers');
  end if;

  -- Bound the answers object before any key/item scans: a game has at most
  -- 50 items and each answer value is a short option/card string.
  if (select count(*) from jsonb_object_keys(p_answers)) > 50 then
    return jsonb_build_object('ok', false, 'status', 'invalid_input', 'detail', 'invalid_answers');
  end if;

  if exists (
    select 1
      from jsonb_each(p_answers) e
     where jsonb_typeof(e.value) <> 'string'
        or length(btrim(e.value #>> '{}')) = 0
        or length(e.value #>> '{}') > 512
        or (e.value #>> '{}') ~ '[[:cntrl:]]'
  ) then
    return jsonb_build_object('ok', false, 'status', 'invalid_input', 'detail', 'invalid_answer_format');
  end if;

  select g.*
    into v_game
    from public.ppg_games g
   where g.game_key = p_game_key
     and g.publication_state in ('draft', 'published');

  if not found then
    return jsonb_build_object('ok', false, 'status', 'not_found', 'detail', 'game_not_found');
  end if;

  select count(*) into v_total
    from public.ppg_game_items i
   where i.game_key = p_game_key;

  if v_total = 0 then
    return jsonb_build_object('ok', false, 'status', 'not_found', 'detail', 'game_empty');
  end if;

  v_template_re := case v_game.template
    when 'slide_clinic' then '^z[1-9][0-9]*=[a-z0-9_]+(\|z[1-9][0-9]*=[a-z0-9_]+)*$'
    when 'chart_lab' then '^type=[a-z0-9_]+\|elements=([a-z0-9_]+(\+[a-z0-9_]+)*)?$'
    when 'stage_cue' then '^s[1-9][0-9]*=[a-z0-9_]+(\|s[1-9][0-9]*=[a-z0-9_]+)*$'
    when 'story_order' then '^s[1-9][0-9]*=[a-z0-9_]+(\|s[1-9][0-9]*=[a-z0-9_]+)*$'
    when 'hotspot' then '^pick=[a-z0-9_]+$'
    else null
  end;

  if v_template_re is null then
    return jsonb_build_object('ok', false, 'status', 'error', 'detail', 'unsupported_template');
  end if;

  if exists (
    select 1
      from public.ppg_game_items i
     where i.game_key = p_game_key
       and not (p_answers ? (i.order_index::text))
  ) then
    return jsonb_build_object('ok', false, 'status', 'invalid_input', 'detail', 'incomplete_answers');
  end if;

  if exists (
    select 1
      from jsonb_object_keys(p_answers) k
     where not exists (
       select 1
         from public.ppg_game_items i
        where i.game_key = p_game_key
          and i.order_index::text = k
     )
  ) then
    return jsonb_build_object('ok', false, 'status', 'invalid_input', 'detail', 'unknown_answers');
  end if;

  for v_item in
    select i.order_index, i.payload, i.check_answer_key, i.explanation_th
      from public.ppg_game_items i
     where i.game_key = p_game_key
     order by i.order_index
  loop
    v_answer := btrim(p_answers ->> (v_item.order_index::text));
    v_is_correct := false;

    if v_answer !~ v_template_re then
      return jsonb_build_object('ok', false, 'status', 'invalid_input', 'detail', 'invalid_answer_format');
    end if;

    v_correct_answer := v_item.check_answer_key;
    v_is_correct := (v_answer = v_correct_answer);

    if v_is_correct then
      v_correct := v_correct + 1;
      v_streak := v_streak + 1;
      if v_streak > v_longest then
        v_longest := v_streak;
      end if;
    else
      v_streak := 0;
    end if;

    v_feedback := v_feedback || jsonb_build_array(
      jsonb_build_object(
        'order_index', v_item.order_index,
        'correct', v_is_correct,
        'correct_answer', v_correct_answer,
        'explanation_th', v_item.explanation_th
      )
    );
  end loop;

  v_accuracy := v_correct::numeric / v_total::numeric;
  v_completion := 1::numeric;
  v_streak_ratio := v_longest::numeric / v_total::numeric;
  v_score := round(
    1000::numeric * (
      0.7::numeric * v_accuracy
      + 0.2::numeric * v_completion
      + 0.1::numeric * v_streak_ratio
    )
  )::integer;

  if v_score >= 900 then
    v_stars := 3;
  elsif v_score >= 700 then
    v_stars := 2;
  else
    v_stars := 1;
  end if;

  v_passed := v_score >= 600;

  return jsonb_build_object(
    'ok', true,
    'score', v_score,
    'accuracy', round(v_accuracy, 4)::float8,
    'stars', v_stars,
    'correct_count', v_correct,
    'total_items', v_total,
    'longest_streak', v_longest,
    'passed', v_passed,
    'feedback', v_feedback,
    'best', jsonb_build_object(
      'score', v_score,
      'stars', v_stars,
      'is_personal_best', false
    ),
    'reward', jsonb_build_object(
      'xp_awarded', 0,
      'daily_xp', 0,
      'daily_cap', 50,
      'reason', 'preview'
    )
  );
end;
$$;

revoke execute on function public.ppg_game_admin_submit(text, jsonb, text, integer)
  from public, anon, authenticated, authenticator, supabase_auth_admin, service_role;
grant execute on function public.ppg_game_admin_submit(text, jsonb, text, integer)
  to authenticated;

comment on function public.ppg_game_admin_submit(text, jsonb, text, integer) is
  'Learning Arcade admin preview: admin-only scoring/feedback for draft or published games (archived excluded), identical validation/scoring to ppg_game_submit but read-only: NO ppg_game_attempts or ppg_xp_ledger writes and no reward. Success shape matches submit with best {score, stars, is_personal_best:false} and reward {xp_awarded 0, daily_xp 0, daily_cap 50, reason:preview}. Execute is granted to authenticated only.';

commit;
