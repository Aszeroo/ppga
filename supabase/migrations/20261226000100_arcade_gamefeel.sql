-- ============================================================================
-- Learning Arcade Game Feel upgrade (Phase 3 backend follow-up):
--
--   1. ppg_game_check_item(p_game_key, p_order_index, p_answer) returns jsonb
--      Immediate per-item check for the learner's game HUD. It applies the
--      exact same caller/gate/publication gating as ppg_game_start and the
--      same answer validation (length/control-character/template syntax) as
--      ppg_game_submit, then reveals the submitted item's canonical answer and
--      Thai explanation WITHOUT writing an attempt, XP ledger row or any other
--      state. No throttling: the call is read-only and bounded per request.
--
--      Practice-only answer-reveal risk (documented in
--      docs/plans/2026-12-21-learning-arcade-mvp.md): because a learner can now
--      check each item before submitting, they can read every answer key and
--      then submit a perfect first attempt for the provisional +10 XP clear
--      reward. D8 reward policy sign-off must decide whether to keep this,
--      withhold answers until after submit, or gate XP differently. The RPC is
--      read-only by design; no attempt/ledger writes happen here.
--
--   2. ppg_game_catalog(p_chapter_key) adds per-caller cabinet statistics to
--      every published catalog row: best {score, stars}, attempts and cleared.
--      Stats are scoped to auth.uid() and only computed for the learner role;
--      teacher/admin calls receive neutral zero stats. Existing catalog columns
--      and ordering are preserved. The function signature changes (returns
--      table gains three columns), so it is dropped and recreated; the
--      availability predicate, RLS policy and execute grants are unchanged.
--
-- Local migration count: 56 files after this migration.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Immediate per-item answer check (gated learner, read-only).
-- ----------------------------------------------------------------------------
create or replace function public.ppg_game_check_item(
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

  if v_role <> 'learner' then
    return jsonb_build_object('ok', false, 'status', 'denied', 'detail', 'forbidden');
  end if;

  if not public.ppg_learner_gated(v_uid) then
    return jsonb_build_object('ok', false, 'status', 'denied', 'detail', 'gate_closed');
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

  if not public.ppg_game_catalog_available(p_game_key) then
    return jsonb_build_object('ok', false, 'status', 'not_found', 'detail', 'game_not_found');
  end if;

  select g.*
    into v_game
    from public.ppg_games g
   where g.game_key = p_game_key
     and g.publication_state = 'published';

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

revoke execute on function public.ppg_game_check_item(text, integer, text)
  from public, anon, authenticator, supabase_auth_admin, service_role;
grant execute on function public.ppg_game_check_item(text, integer, text)
  to authenticated;

comment on function public.ppg_game_check_item(text, integer, text) is
  'Phase 3 Game Feel: gated learner immediate check of one arcade item. Requires the same active learner role + consent/Pre-Test gate + playable game (published game + published chapter + active course) as start/submit, validates the order_index and the same 512-char/control-char/per-template answer syntax as ppg_game_submit, and returns {ok:true, correct, correct_answer, explanation_th} for the submitted item only. Returns stable failures {ok:false, status, detail}; a valid-format answer for a missing item is not_found/invalid_item. Read-only: never writes attempts or the XP ledger. Execute is granted to authenticated only (not anon/service_role); teacher/admin are denied forbidden and ungated/revoked callers are denied.';

-- ----------------------------------------------------------------------------
-- 2. Catalog per-caller cabinet stats.
-- ----------------------------------------------------------------------------
-- The return type gains best/attempts/cleared, so drop + recreate is required.
drop function if exists public.ppg_game_catalog(text);

create function public.ppg_game_catalog(p_chapter_key text default null)
returns table (
  game_key text,
  chapter_key text,
  template text,
  title_th text,
  description_th text,
  best jsonb,
  attempts integer,
  cleared boolean
)
language sql
stable
security definer
set search_path = public, auth
as $$
  with caller as (
    select auth.uid() as uid, public.ppg_caller_role() as role
  )
  select
    g.game_key,
    g.chapter_key,
    g.template,
    g.title_th,
    g.description_th,
    case
      when c.role = 'learner' then
        jsonb_build_object(
          'score', coalesce((
            select max(a.score)
              from public.ppg_game_attempts a
             where a.learner_id = c.uid
               and a.game_key = g.game_key
          ), 0),
          'stars', coalesce((
            select a.stars
              from public.ppg_game_attempts a
             where a.learner_id = c.uid
               and a.game_key = g.game_key
             order by a.score desc, a.created_at asc, a.id asc
             limit 1
          ), 0)
        )
      else
        jsonb_build_object('score', 0, 'stars', 0)
    end as best,
    case
      when c.role = 'learner' then (
        select count(*)::integer
          from public.ppg_game_attempts a
         where a.learner_id = c.uid
           and a.game_key = g.game_key
      )
      else 0
    end as attempts,
    case
      when c.role = 'learner' then exists (
        select 1
          from public.ppg_xp_ledger x
         where x.learner_id = c.uid
           and x.event_type = 'game_clear'
           and x.event_ref = g.game_key
      )
      else false
    end as cleared
  from public.ppg_games g
  cross join caller c
  where public.ppg_game_catalog_available(g.game_key)
    and (
          p_chapter_key is null
          or (
            p_chapter_key ~ '^chapter-[0-9]{2}$'
            and g.chapter_key = p_chapter_key
          )
        )
  order by g.order_index asc, g.game_key asc;
$$;

revoke execute on function public.ppg_game_catalog(text)
  from public, anon, authenticator, supabase_auth_admin, service_role;
grant execute on function public.ppg_game_catalog(text)
  to authenticated;

comment on function public.ppg_game_catalog(text) is
  'Phase 3 Game Feel catalog read: published games whose chapter is published and course active, for an active gated learner or teacher/admin (same predicate as ppg_game_catalog_available). Optional p_chapter_key filters to chapter-NN; rows are ordered by order_index, game_key. Every row carries per-caller cabinet stats: best {score, stars} (0/0 when no attempts), attempts (count) and cleared (a game_clear ledger row exists). Stats are computed for auth.uid() only for the learner role; teacher/admin get neutral zero stats, and other learners'' rows are never read. service_role has no execute grant because it cannot satisfy the caller predicate.';
