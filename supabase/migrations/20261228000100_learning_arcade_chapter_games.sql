-- ============================================================================
-- Learning Arcade chapter roster (Phase 3 GAME-05): complete the nine-chapter
-- arcade with story_order and hotspot item templates plus six new draft games
-- (36 new items). Existing three games/items are unchanged.
--
--   * chapter-01-slide-storyline    (chapter-01, story_order) - 6 items
--   * chapter-02-storyboard-builder (chapter-02, story_order) - 6 items
--   * chapter-03-ribbon-rush        (chapter-03, hotspot)     - 6 items
--   * chapter-05-object-fixer       (chapter-05, slide_clinic)- 6 items
--   * chapter-07-diagram-detective  (chapter-07, hotspot)     - 6 items
--   * chapter-09-presentation-day   (chapter-09, hotspot)     - 6 items
--
-- 1. The ppg_games template check gains 'story_order' and 'hotspot'
--    ('scenario_branch' stays allowed but unsupported by the scorer/UI).
-- 2. ppg_game_submit and ppg_game_check_item gain template answer-syntax
--    branches only: story_order uses the same sN=<card> assignment regex as
--    stage_cue; hotspot requires ^pick=[a-z0-9_]+$. Caller role/gate,
--    availability, publication, input bounds, control-character rejection,
--    rate limit, advisory lock, scoring, stars and reward logic are unchanged.
-- 3. New content is seeded draft (D7 gate); ON CONFLICT omits publication_state
--    so an owner-approved published game is not silently reverted. Local
--    development/tests publish all nine keys in supabase/seed.sql only.
-- 4. GAME-05 QA content fixes: natural Thai copy without inserted spaces
--    between Thai words; varied/shuffled card, tool, group and hotspot
--    presentation order with non-sequential, non-first answer patterns;
--    chapter 2/3/7/9 prompt and option corrections against the lessons.
-- 5. Catalog cleared badge is pass-based: true when any passed attempt
--    (score >= 600) OR a game_clear ledger row exists. Attempts/best and the
--    ledger/cap-based XP reward are unchanged.
--
-- D7 content review remains pending (Thai copy grounded in the chapter 1/2/3/
-- 5/7/9 lesson content, missions, and mini-checks). Production publication
-- needs a separate owner-approved step.
--
-- Local migration count: 57 files after this migration.
-- ============================================================================

begin;

alter table public.ppg_games
  drop constraint if exists ppg_games_template_check;

alter table public.ppg_games
  add constraint ppg_games_template_check check (
    template in ('slide_clinic', 'chart_lab', 'stage_cue', 'story_order', 'hotspot', 'scenario_branch')
  );

comment on column public.ppg_games.template is
  'Reusable game template: slide_clinic | chart_lab | stage_cue | story_order | hotspot | scenario_branch. Catalog/UI support the first five; scenario_branch stays allowed but unsupported until its player exists. The server scorer validates per-template answer syntax before exact-match comparison against check_answer_key.';

comment on column public.ppg_game_items.check_answer_key is
  'Server-only canonical answer key. slide_clinic: z1=<tool>|z2=<tool> sorted by zone key; chart_lab: type=<chart>|elements=<sorted + joined keys> (elements may be empty); stage_cue: s1=<cue>|s2=<cue>|s3=<cue> sorted by slot key; story_order: s1=<card>|s2=<card>|... sorted by slot key using every card once (GAME-05 content varies card keys and keeps payload card presentation order different from the answer order); hotspot: pick=<hotspotKey> (GAME-05 content varies hotspot order/positions). Never projected before submit.';

comment on column public.ppg_game_items.payload is
  'Client-safe interactive template payload. slide_clinic: {kind, slide:{title_th,lines[]}, zones:[{key,label_th}], tools:[{key,label_th}]}; chart_lab: {kind, story_th, data:{labels[],values[]}, chartOptions:[{key,label_th}], elementOptions:[{key,label_th}]}; stage_cue: {kind, scene:{title_th,objects[]}, slots:[{key,label_th}], cueOptions:[{key,label_th,effect}]}; story_order: {kind, scene_title_th, slots:[{key,label_th}], cards:[{key,text_th}]}; hotspot: {kind, surface, headline_th, groups:[{key,label_th,hotspots:[{key,label_th}]}]}.';

-- ----------------------------------------------------------------------------
-- 1. Scorer branches for the two new templates (all other logic unchanged).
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

revoke execute on function public.ppg_game_check_item(text, integer, text)
  from public, anon, authenticator, supabase_auth_admin, service_role;
grant execute on function public.ppg_game_check_item(text, integer, text)
  to authenticated;


create or replace function public.ppg_game_submit(
  p_game_key text,
  p_answers jsonb,
  p_mode text default 'practice',
  p_duration_ms integer default null
)
returns jsonb
language plpgsql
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
  v_prior_attempts integer := 0;
  v_prev_best integer := 0;
  v_prev_best_stars integer := 0;
  v_best_score integer;
  v_best_stars integer;
  v_is_personal_best boolean := false;
  v_daily_before integer := 0;
  v_xp_awarded integer := 0;
  v_reward_reason text;
  v_rows integer := 0;
  v_recent_attempts integer := 0;
  v_template_re text;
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

  -- Serialize every submit for this learner (across all games) for this tx,
  -- so the daily XP cap, attempt rows and reward decision cannot race.
  perform pg_advisory_xact_lock(
    hashtextextended('ppg_game_submit:learner:' || v_uid::text, 0)
  );

  -- Per-learner submission throttle: at most 30 accepted attempts per rolling
  -- 60 seconds. Checked under the learner lock so concurrent calls agree.
  select count(*)
    into v_recent_attempts
    from public.ppg_game_attempts a
   where a.learner_id = v_uid
     and a.created_at > now() - interval '60 seconds';

  if v_recent_attempts >= 30 then
    return jsonb_build_object('ok', false, 'status', 'too_many_requests', 'detail', 'rate_limited');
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

  select count(*), coalesce(max(a.score), 0)
    into v_prior_attempts, v_prev_best
    from public.ppg_game_attempts a
   where a.learner_id = v_uid
     and a.game_key = p_game_key;

  if v_prior_attempts > 0 then
    select a.stars
      into v_prev_best_stars
      from public.ppg_game_attempts a
     where a.learner_id = v_uid
       and a.game_key = p_game_key
     order by a.score desc, a.created_at asc, a.id asc
     limit 1;
    v_prev_best_stars := coalesce(v_prev_best_stars, 0);
  end if;

  insert into public.ppg_game_attempts (
    learner_id, game_key, mode, score, accuracy, correct_count, total_items,
    longest_streak, stars, duration_ms
  ) values (
    v_uid, p_game_key, v_mode, v_score, round(v_accuracy, 4), v_correct, v_total,
    v_longest, v_stars, p_duration_ms
  );

  if v_prior_attempts = 0 or v_score > v_prev_best then
    v_best_score := v_score;
    v_best_stars := v_stars;
    v_is_personal_best := true;
  else
    v_best_score := v_prev_best;
    v_best_stars := v_prev_best_stars;
    v_is_personal_best := false;
  end if;

  v_daily_before := public.ppg_game_daily_xp(v_uid);

  if not v_passed then
    v_reward_reason := 'not_cleared';
  elsif exists (
    select 1
      from public.ppg_xp_ledger x
     where x.learner_id = v_uid
       and x.event_type = 'game_clear'
       and x.event_ref = p_game_key
  ) then
    v_reward_reason := 'replay';
  elsif v_daily_before + 10 > 50 then
    v_reward_reason := 'daily_cap';
  else
    insert into public.ppg_xp_ledger (learner_id, event_type, event_ref, amount)
    values (v_uid, 'game_clear', p_game_key, 10)
    on conflict (learner_id, event_type, event_ref) do nothing;
    get diagnostics v_rows = row_count;

    if v_rows > 0 then
      v_xp_awarded := 10;
      v_reward_reason := 'first_clear';
      v_daily_before := v_daily_before + 10;
    else
      v_reward_reason := 'replay';
    end if;
  end if;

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
      'score', v_best_score,
      'stars', v_best_stars,
      'is_personal_best', v_is_personal_best
    ),
    'reward', jsonb_build_object(
      'xp_awarded', v_xp_awarded,
      'daily_xp', v_daily_before,
      'daily_cap', 50,
      'reason', v_reward_reason
    )
  );
end;
$$;

revoke execute on function public.ppg_game_submit(text, jsonb, text, integer)
  from public, anon, authenticator, supabase_auth_admin, service_role;
grant execute on function public.ppg_game_submit(text, jsonb, text, integer)
  to authenticated;

-- ----------------------------------------------------------------------------
-- 2. Six new draft games + 36 new items (existing games/items untouched).
-- ----------------------------------------------------------------------------

insert into public.ppg_games (game_key, chapter_key, template, title_th, description_th, publication_state, order_index, config) values ('chapter-01-slide-storyline', 'chapter-01', 'story_order', 'เรื่องเล่าบนสไลด์', 'เรียงการ์ดเนื้อหาให้เป็นโครงเรื่องที่ชัดเจนเพื่อทบทวนบทที่ 1', 'draft', 4, '{"source": "chapter-01", "concept": "story_order"}'::jsonb)
on conflict (game_key) do update set chapter_key = excluded.chapter_key, template = excluded.template, title_th = excluded.title_th, description_th = excluded.description_th, order_index = excluded.order_index, config = excluded.config, updated_at = now();
insert into public.ppg_games (game_key, chapter_key, template, title_th, description_th, publication_state, order_index, config) values ('chapter-02-storyboard-builder', 'chapter-02', 'story_order', 'ช่างสร้างสตอรีบอร์ด', 'เรียงกรอบและขั้นตอนการทำสตอรีบอร์ดให้ครบถ้วนเพื่อทบทวนบทที่ 2', 'draft', 5, '{"source": "chapter-02", "concept": "story_order"}'::jsonb)
on conflict (game_key) do update set chapter_key = excluded.chapter_key, template = excluded.template, title_th = excluded.title_th, description_th = excluded.description_th, order_index = excluded.order_index, config = excluded.config, updated_at = now();
insert into public.ppg_games (game_key, chapter_key, template, title_th, description_th, publication_state, order_index, config) values ('chapter-03-ribbon-rush', 'chapter-03', 'hotspot', 'ลุยริบบอน', 'แตะแท็บและคำสั่งบนริบบอนให้ตรงกับงานเพื่อทบทวนบทที่ 3', 'draft', 6, '{"source": "chapter-03", "concept": "hotspot"}'::jsonb)
on conflict (game_key) do update set chapter_key = excluded.chapter_key, template = excluded.template, title_th = excluded.title_th, description_th = excluded.description_th, order_index = excluded.order_index, config = excluded.config, updated_at = now();
insert into public.ppg_games (game_key, chapter_key, template, title_th, description_th, publication_state, order_index, config) values ('chapter-05-object-fixer', 'chapter-05', 'slide_clinic', 'ช่างซ่อมวัตถุ', 'จับคู่เครื่องมือกับปัญหาภาพและรูปร่างบนสไลด์เพื่อทบทวนบทที่ 5', 'draft', 7, '{"source": "chapter-05", "concept": "slide_clinic"}'::jsonb)
on conflict (game_key) do update set chapter_key = excluded.chapter_key, template = excluded.template, title_th = excluded.title_th, description_th = excluded.description_th, order_index = excluded.order_index, config = excluded.config, updated_at = now();
insert into public.ppg_games (game_key, chapter_key, template, title_th, description_th, publication_state, order_index, config) values ('chapter-07-diagram-detective', 'chapter-07', 'hotspot', 'นักสืบแผนภาพ', 'แตะชนิดแผนภาพและคำสั่งตารางให้ตรงกับงานเพื่อทบทวนบทที่ 7', 'draft', 8, '{"source": "chapter-07", "concept": "hotspot"}'::jsonb)
on conflict (game_key) do update set chapter_key = excluded.chapter_key, template = excluded.template, title_th = excluded.title_th, description_th = excluded.description_th, order_index = excluded.order_index, config = excluded.config, updated_at = now();
insert into public.ppg_games (game_key, chapter_key, template, title_th, description_th, publication_state, order_index, config) values ('chapter-09-presentation-day', 'chapter-09', 'hotspot', 'วันนำเสนอ', 'แตะตัวเลือกการเตรียมและส่งมอบงานนำเสนอให้ตรงกับสถานการณ์เพื่อทบทวนบทที่ 9', 'draft', 9, '{"source": "chapter-09", "concept": "hotspot"}'::jsonb)
on conflict (game_key) do update set chapter_key = excluded.chapter_key, template = excluded.template, title_th = excluded.title_th, description_th = excluded.description_th, order_index = excluded.order_index, config = excluded.config, updated_at = now();

delete from public.ppg_game_items where game_key in ('chapter-01-slide-storyline', 'chapter-02-storyboard-builder', 'chapter-03-ribbon-rush', 'chapter-05-object-fixer', 'chapter-07-diagram-detective', 'chapter-09-presentation-day');
insert into public.ppg_game_items (game_key, order_index, prompt_th, payload, check_answer_key, explanation_th) values
  ('chapter-01-slide-storyline', 1, 'เรียงการ์ดให้เป็นโครงเรื่องที่ถูกต้องจากเปิดเรื่องถึงปิดเรื่อง', '{"kind": "story_order", "cards": [{"key": "solution", "text_th": "เสนอทางเลือกหรือข้อเสนอที่นำไปใช้ได้"}, {"key": "opening", "text_th": "ทักทายผู้ฟังและบอกเป้าหมายเดียวของการนำเสนอ"}, {"key": "closing", "text_th": "สรุปสาระสำคัญและชวนผู้ฟังลงมือทำ"}, {"key": "problem", "text_th": "ระบุปัญหาหรือคำถามที่ผู้ฟังกำลังสนใจ"}, {"key": "evidence", "text_th": "แสดงข้อมูลและข้อเท็จจริงที่สนับสนุนประเด็น"}], "slots": [{"key": "s1", "label_th": "จุดเปิดเรื่อง"}, {"key": "s2", "label_th": "จุดปัญหา"}, {"key": "s3", "label_th": "จุดหลักฐาน"}, {"key": "s4", "label_th": "จุดทางออก"}, {"key": "s5", "label_th": "จุดปิดเรื่อง"}], "scene_title_th": "เปิดปิดและลำดับเรื่อง"}'::jsonb, 's1=opening|s2=problem|s3=evidence|s4=solution|s5=closing', 'เริ่มจากเป้าหมายเดียวแล้วเรียงเรื่องตามลำดับเปิดเรื่องปัญหาหลักฐานทางออกและปิดเรื่อง'),
  ('chapter-01-slide-storyline', 2, 'เรียงการ์ดให้เป็นขั้นตอนการวิเคราะห์ผู้ฟังก่อนออกแบบสไลด์', '{"kind": "story_order", "cards": [{"key": "content", "text_th": "เลือกข้อเท็จจริงและข้อคิดเห็นที่ตรงกับเป้าหมาย"}, {"key": "audience", "text_th": "ศึกษาลักษณะและความต้องการของกลุ่มผู้ฟัง"}, {"key": "check", "text_th": "ตรวจว่าข้อความและภาพช่วยให้ผู้ฟังเข้าใจตรงกัน"}, {"key": "goal", "text_th": "กำหนดเป้าหมายเดียวที่ต้องการให้ผู้ฟังเข้าใจ"}], "slots": [{"key": "s1", "label_th": "ขั้นรู้จักผู้ฟัง"}, {"key": "s2", "label_th": "ขั้นกำหนดเป้าหมาย"}, {"key": "s3", "label_th": "ขั้นเลือกเนื้อหา"}, {"key": "s4", "label_th": "ขั้นตรวจความเข้าใจ"}], "scene_title_th": "รู้จักผู้ฟังก่อนออกแบบ"}'::jsonb, 's1=audience|s2=goal|s3=content|s4=check', 'การวางโครงสร้างเริ่มจากศึกษากลุ่มผู้ฟังแล้วจึงกำหนดเป้าหมายเลือกเนื้อหาและตรวจความเข้าใจ'),
  ('chapter-01-slide-storyline', 3, 'เรียงการ์ดให้ตรงกับลำดับสไลด์ในตัวอย่างงานสัมมนา', '{"kind": "story_order", "cards": [{"key": "purpose", "text_th": "แสดงวัตถุประสงค์ของการนำเสนอ"}, {"key": "details", "text_th": "แสดงรายละเอียดของหัวข้อที่หนึ่งถึงสาม"}, {"key": "cover", "text_th": "แสดงเฉพาะชื่อเรื่องและชื่อผู้นำเสนอ"}, {"key": "wrapup", "text_th": "แสดงสรุปเนื้อหาสำคัญและช่วงถามตอบ"}, {"key": "outline", "text_th": "แสดงหัวข้อในการบรรยาย"}], "slots": [{"key": "s1", "label_th": "สไลด์เปิดเรื่อง"}, {"key": "s2", "label_th": "สไลด์เป้าหมาย"}, {"key": "s3", "label_th": "สไลด์หัวข้อ"}, {"key": "s4", "label_th": "สไลด์เนื้อหา"}, {"key": "s5", "label_th": "สไลด์ปิดท้าย"}], "scene_title_th": "โครงสไลด์งานสัมมนา"}'::jsonb, 's1=cover|s2=purpose|s3=outline|s4=details|s5=wrapup', 'สไลด์แต่ละแผ่นมีหน้าที่ชัดเจนตั้งแต่หน้าปกวัตถุประสงค์หัวข้อเนื้อหาจนถึงสรุปและถามตอบ'),
  ('chapter-01-slide-storyline', 4, 'เรียงการ์ดให้เป็นลำดับการวางแผนงานนำเสนอ', '{"kind": "story_order", "cards": [{"key": "tool", "text_th": "เลือกโปรแกรมที่ทีมและอุปกรณ์ใช้งานได้"}, {"key": "rehearse", "text_th": "ซ้อมกับนาฬิกาจับเวลาและเตรียมคำตอบ"}, {"key": "goal", "text_th": "กำหนดเป้าหมายเดียวและกลุ่มผู้ฟังให้ชัดเจน"}, {"key": "data", "text_th": "เลือกข้อเท็จจริงหรือข้อคิดเห็นให้ตรงกับคำถาม"}, {"key": "design", "text_th": "จัดหัวข้อหลักหัวข้อรองและเนื้อหาให้กระชับ"}], "slots": [{"key": "s1", "label_th": "กำหนดเป้าหมาย"}, {"key": "s2", "label_th": "เลือกข้อมูล"}, {"key": "s3", "label_th": "เลือกโปรแกรม"}, {"key": "s4", "label_th": "ออกแบบสไลด์"}, {"key": "s5", "label_th": "ซ้อมนำเสนอ"}], "scene_title_th": "วางแผนงานนำเสนอ"}'::jsonb, 's1=goal|s2=data|s3=tool|s4=design|s5=rehearse', 'งานนำเสนอที่ดีเริ่มจากเป้าหมายและผู้ฟังจากนั้นจึงเลือกข้อมูลโปรแกรมออกแบบและซ้อมก่อนนำเสนอจริง'),
  ('chapter-01-slide-storyline', 5, 'เรียงการ์ดให้เป็นลำดับการออกแบบสไลด์ให้อ่านง่าย', '{"kind": "story_order", "cards": [{"key": "amount", "text_th": "เน้นหนึ่งหรือสองจุดสำคัญต่อสไลด์"}, {"key": "type", "text_th": "ใช้ตัวอักษรใหญ่อ่านชัดแม้อยู่ไกล"}, {"key": "background", "text_th": "ใช้พื้นหลังเรียบและสีที่อ่านง่าย"}, {"key": "image", "text_th": "เลือกภาพที่ช่วยเสริมข้อความและไม่รก"}], "slots": [{"key": "s1", "label_th": "พื้นหลัง"}, {"key": "s2", "label_th": "ตัวอักษร"}, {"key": "s3", "label_th": "ภาพประกอบ"}, {"key": "s4", "label_th": "ปริมาณเนื้อหา"}], "scene_title_th": "ออกแบบสไลด์ให้อ่านง่าย"}'::jsonb, 's1=background|s2=type|s3=image|s4=amount', 'หลักการออกแบบที่ดีคือเรียบง่ายอ่านชัดภาพช่วยเสริมข้อความและไม่ใส่ทุกอย่างลงในสไลด์เดียว'),
  ('chapter-01-slide-storyline', 6, 'เรียงการ์ดให้เป็นขั้นตอนการเตรียมงานก่อนนำเสนอ', '{"kind": "story_order", "cards": [{"key": "present", "text_th": "นำเสนอตามลำดับและเปิดโอกาสให้ถามตอบ"}, {"key": "media", "text_th": "ตรวจภาพเสียงและไฟล์ให้เปิดได้ก่อนนำเสนอ"}, {"key": "structure", "text_th": "ศึกษากลุ่มผู้ฟังและกำหนดหัวข้อหลักกับหัวข้อรอง"}, {"key": "rehearse", "text_th": "ซ้อมจับเวลาและปรับความยาวของแต่ละหัวข้อ"}, {"key": "detail", "text_th": "เขียนเนื้อหาแต่ละสไลด์ให้กระชับและตรงเป้าหมาย"}], "slots": [{"key": "s1", "label_th": "วางโครงสร้าง"}, {"key": "s2", "label_th": "ร่างรายละเอียด"}, {"key": "s3", "label_th": "ตรวจสื่อ"}, {"key": "s4", "label_th": "ซ้อมนำเสนอ"}, {"key": "s5", "label_th": "นำเสนอ"}], "scene_title_th": "เตรียมงานก่อนวันนำเสนอ"}'::jsonb, 's1=structure|s2=detail|s3=media|s4=rehearse|s5=present', 'การเตรียมงานที่ดีเริ่มจากวางโครงสร้างจัดทำรายละเอียดตรวจสื่อซ้อมและจึงนำเสนอ');

insert into public.ppg_game_items (game_key, order_index, prompt_th, payload, check_answer_key, explanation_th) values
  ('chapter-02-storyboard-builder', 1, 'เรียงการ์ดให้เป็นขั้นตอนการสร้างงานแอนิเมชัน', '{"kind": "story_order", "cards": [{"key": "animate", "text_th": "สร้างภาพเคลื่อนไหวและเสียงตามโครงร่าง"}, {"key": "content", "text_th": "กำหนดเนื้อหาโดยย่อและเป้าหมายของเรื่อง"}, {"key": "review", "text_th": "ตรวจสอบความต่อเนื่องและแก้ไขก่อนเผยแพร่"}, {"key": "characters", "text_th": "ออกแบบตัวละครและฉากให้โดดเด่น"}, {"key": "board", "text_th": "จัดทำสตอรีบอร์ดตามลำดับ"}], "slots": [{"key": "s1", "label_th": "กำหนดเนื้อหาโดยย่อ"}, {"key": "s2", "label_th": "ออกแบบตัวละคร"}, {"key": "s3", "label_th": "จัดทำสตอรีบอร์ด"}, {"key": "s4", "label_th": "พัฒนาแอนิเมชัน"}, {"key": "s5", "label_th": "ตรวจสอบและเผยแพร่"}], "scene_title_th": "ลำดับการสร้างงานแอนิเมชัน"}'::jsonb, 's1=content|s2=characters|s3=board|s4=animate|s5=review', 'การสร้างงานแอนิเมชันเริ่มจากกำหนดเนื้อหาโดยย่อออกแบบตัวละครจัดทำสตอรีบอร์ดสร้างภาพเคลื่อนไหวและเสียงแล้วจึงตรวจสอบ'),
  ('chapter-02-storyboard-builder', 2, 'เรียงการ์ดให้ตรงกับส่วนต่างๆของสตอรีบอร์ด', '{"kind": "story_order", "cards": [{"key": "cast", "text_th": "ระบุตัวละครหรือฉากและการเคลื่อนไหวของสิ่งเหล่านั้น"}, {"key": "image", "text_th": "วาดภาพในกรอบสี่เหลี่ยมและระบุข้อความหรือสื่อ"}, {"key": "camera", "text_th": "ระบุขนาดภาพมุมภาพและการเคลื่อนกล้อง"}, {"key": "sound", "text_th": "เขียนบทบรรยายเสียงสนทนาเสียงเพลงและเสียงประกอบ"}], "slots": [{"key": "s1", "label_th": "ส่วนภาพ"}, {"key": "s2", "label_th": "ส่วนเสียง"}, {"key": "s3", "label_th": "ตัวละครและฉาก"}, {"key": "s4", "label_th": "มุมกล้อง"}], "scene_title_th": "ส่วนต่างๆของสตอรีบอร์ด"}'::jsonb, 's1=image|s2=sound|s3=cast|s4=camera', 'สตอรีบอร์ดมีสองส่วนคือส่วนภาพและส่วนเสียงพร้อมบอกตัวละครและฉากกับมุมกล้อง'),
  ('chapter-02-storyboard-builder', 3, 'เรียงการ์ดให้เป็นขั้นตอนการสร้างสตอรีบอร์ด', '{"kind": "story_order", "scene_title_th": "ขั้นตอนการสร้างสตอรีบอร์ด", "slots": [{"key": "s1", "label_th": "กำหนดเป้าหมายและผู้ฟัง"}, {"key": "s2", "label_th": "รวบรวมข้อมูล"}, {"key": "s3", "label_th": "เลือกข้อมูลที่จำเป็น"}, {"key": "s4", "label_th": "ร่างกรอบตามลำดับ"}, {"key": "s5", "label_th": "ตรวจสอบความต่อเนื่อง"}], "cards": [{"key": "draft", "text_th": "ร่างกรอบสตอรีบอร์ดตามลำดับเปิดประเด็นหลักและปิด"}, {"key": "goal", "text_th": "เริ่มจากเป้าหมายและผู้ฟังก่อนกำหนดเนื้อหา"}, {"key": "check", "text_th": "ตรวจสอบความต่อเนื่องและแก้ไขก่อนสร้างสไลด์"}, {"key": "gather", "text_th": "รวบรวมข้อมูลจากแหล่งข้อมูลที่เชื่อถือได้"}, {"key": "select", "text_th": "เลือกเฉพาะข้อมูลที่จำเป็นต่อการนำเสนอ"}]}'::jsonb, 's1=goal|s2=gather|s3=select|s4=draft|s5=check', 'ขั้นตอนการสร้างสตอรีบอร์ดเริ่มจากกำหนดเป้าหมายและผู้ฟังรวบรวมข้อมูลจากแหล่งที่เชื่อถือได้เลือกเฉพาะที่จำเป็นร่างกรอบตามลำดับแล้วตรวจสอบความต่อเนื่องก่อนสร้างสไลด์'),
  ('chapter-02-storyboard-builder', 4, 'เรียงการ์ดให้เป็นลำดับการวางโครงเรื่องหลัก', '{"kind": "story_order", "cards": [{"key": "character", "text_th": "ออกแบบตัวละครให้มีรูปลักษณ์โดดเด่นและไม่คล้ายกัน"}, {"key": "scene", "text_th": "กำหนดฉากและสถานที่ที่จะเล่าเรื่อง"}, {"key": "message", "text_th": "กำหนดแก่นเรื่องหรือข้อคิดที่ต้องการสื่อ"}, {"key": "theme", "text_th": "กำหนดแนวเรื่องและหัวข้อหลักของงาน"}, {"key": "synopsis", "text_th": "เขียนเนื้อเรื่องย่อให้เห็นลำดับเหตุการณ์"}], "slots": [{"key": "s1", "label_th": "แนวเรื่อง"}, {"key": "s2", "label_th": "ฉาก"}, {"key": "s3", "label_th": "เนื้อเรื่องย่อ"}, {"key": "s4", "label_th": "แก่นเรื่อง"}, {"key": "s5", "label_th": "ตัวละคร"}], "scene_title_th": "วางโครงเรื่องหลัก"}'::jsonb, 's1=theme|s2=scene|s3=synopsis|s4=message|s5=character', 'การวางโครงเรื่องหลักเริ่มจากแนวเรื่องฉากเนื้อเรื่องย่อแก่นเรื่องและตัวละครให้โดดเด่นต่างกัน'),
  ('chapter-02-storyboard-builder', 5, 'เรียงการ์ดให้เป็นลำดับการเตรียมข้อมูลสำหรับสตอรีบอร์ด', '{"kind": "story_order", "cards": [{"key": "audio", "text_th": "เตรียมเสียงบรรยายเสียงดนตรีและเสียงประกอบ"}, {"key": "motion", "text_th": "สร้างภาพเคลื่อนไหว (Animation File) ให้พร้อมใช้"}, {"key": "content", "text_th": "เตรียมเนื้อหาหรือเนื้อเรื่องย่อก่อนลงมือวาด"}, {"key": "visuals", "text_th": "เตรียมรูปภาพและออกแบบตัวละคร"}], "slots": [{"key": "s1", "label_th": "เนื้อหา"}, {"key": "s2", "label_th": "ภาพและตัวละคร"}, {"key": "s3", "label_th": "เสียง"}, {"key": "s4", "label_th": "ภาพเคลื่อนไหว"}], "scene_title_th": "เตรียมข้อมูลทำสตอรีบอร์ด"}'::jsonb, 's1=content|s2=visuals|s3=audio|s4=motion', 'ข้อมูลที่ต้องเตรียมก่อนทำสตอรีบอร์ดมีเนื้อหารูปภาพและตัวละครเสียงและภาพเคลื่อนไหว'),
  ('chapter-02-storyboard-builder', 6, 'เรียงการ์ดให้เป็นลำดับการตรวจสตอรีบอร์ดก่อนลงมือทำ', '{"kind": "story_order", "cards": [{"key": "flow", "text_th": "ตรวจว่าเนื้อเรื่องต่อเนื่องและไม่ออกนอกเรื่อง"}, {"key": "pages", "text_th": "ตรวจว่างานจะจบได้ภายในจำนวนหน้าที่กำหนด"}, {"key": "readthrough", "text_th": "อ่านเนื้อเรื่องตั้งแต่ต้นจนจบก่อนลงมือทำจริง"}, {"key": "dialogue", "text_th": "กำหนดปริมาณบทพูดให้พอดีกับหน้ากระดาษและบอลลูน"}], "slots": [{"key": "s1", "label_th": "อ่านตั้งแต่ต้น"}, {"key": "s2", "label_th": "ตรวจความต่อเนื่อง"}, {"key": "s3", "label_th": "กำหนดบทพูด"}, {"key": "s4", "label_th": "ตรวจจำนวนหน้า"}], "scene_title_th": "ตรวจก่อนลงมือทำจริง"}'::jsonb, 's1=readthrough|s2=flow|s3=dialogue|s4=pages', 'ข้อดีของสตอรีบอร์ดช่วยให้อ่านเรื่องตั้งแต่ต้นจนจบเนื้อเรื่องต่อเนื่องบทพูดพอดีและจบตามจำนวนหน้า');

insert into public.ppg_game_items (game_key, order_index, prompt_th, payload, check_answer_key, explanation_th) values
  ('chapter-03-ribbon-rush', 1, 'ต้องการแทรกตาราง 4 คอลัมน์ 6 แถวควรคลิกคำสั่งใด', '{"kind": "hotspot", "groups": [{"key": "insert", "hotspots": [{"key": "pictures", "label_th": "Pictures (รูปภาพ)"}, {"key": "table", "label_th": "Table (ตาราง)"}, {"key": "chart", "label_th": "Chart (แผนภูมิ)"}, {"key": "smartart", "label_th": "SmartArt (กราฟิก)"}], "label_th": "แท็บ Insert"}, {"key": "home", "hotspots": [{"key": "layout", "label_th": "Layout (เค้าโครง)"}, {"key": "new_slide", "label_th": "New Slide (สไลด์ใหม่)"}], "label_th": "แท็บ Home"}], "surface": "ribbon", "headline_th": "แท็บ Insert และแท็บ Home"}'::jsonb, 'pick=table', 'แท็บ Insert มีปุ่ม Table ให้ลากเลือกจำนวนแถวและคอลัมน์เพื่อแทรกตาราง'),
  ('chapter-03-ribbon-rush', 2, 'ต้องการเรียงลำดับสไลด์ใหม่ควรใช้มุมมองใด', '{"kind": "hotspot", "groups": [{"key": "view", "hotspots": [{"key": "slide_show", "label_th": "Slide Show (นำเสนอเต็มจอ)"}, {"key": "reading_view", "label_th": "Reading View (มุมมองการอ่าน)"}, {"key": "slide_sorter", "label_th": "Slide Sorter (ตัวเรียงลำดับสไลด์)"}, {"key": "normal", "label_th": "Normal (มุมมองปกติ)"}], "label_th": "แท็บ View"}], "surface": "ribbon", "headline_th": "มุมมองในแท็บ View"}'::jsonb, 'pick=slide_sorter', 'Slide Sorter แสดงสไลด์ทั้งหมดเป็นรูปภาพเล็กเรียงลำดับสไลด์ใหม่ได้ง่าย'),
  ('chapter-03-ribbon-rush', 3, 'ต้องการเริ่มนำเสนอตั้งแต่สไลด์แรกควรคลิกคำสั่งใด', '{"kind": "hotspot", "groups": [{"key": "slide_show_tab", "hotspots": [{"key": "rehearse", "label_th": "Rehearse Timings (ฝึกซ้อมกำหนดเวลา)"}, {"key": "setup_show", "label_th": "Set Up Slide Show (ตั้งค่าการนำเสนอ)"}, {"key": "from_current", "label_th": "From Current Slide (เริ่มตั้งแต่สไลด์ปัจจุบัน)"}, {"key": "from_beginning", "label_th": "From Beginning (เริ่มตั้งแต่สไลด์แรก)"}], "label_th": "แท็บ Slide Show"}], "surface": "ribbon", "headline_th": "คำสั่งการนำเสนอ"}'::jsonb, 'pick=from_beginning', 'คลิก From Beginning ในแท็บ Slide Show เพื่อเริ่มนำเสนอจากสไลด์แรก'),
  ('chapter-03-ribbon-rush', 4, 'ต้องการแก้แบบอักษรให้ทุกสไลด์เหมือนกันควรไปที่ใด', '{"kind": "hotspot", "groups": [{"key": "file", "hotspots": [{"key": "save_file", "label_th": "Save (บันทึก)"}, {"key": "new_file", "label_th": "New (สร้างใหม่)"}, {"key": "save_as", "label_th": "Save As (บันทึกเป็น)"}, {"key": "open_file", "label_th": "Open (เปิด)"}], "label_th": "แท็บ File"}, {"key": "view", "hotspots": [{"key": "notes_master", "label_th": "Notes Master (ต้นแบบบันทึกย่อ)"}, {"key": "handout_master", "label_th": "Handout Master (ต้นแบบเอกสารแจก)"}, {"key": "slide_master", "label_th": "Slide Master (ต้นแบบสไลด์)"}], "label_th": "แท็บ View"}], "surface": "ribbon", "headline_th": "แท็บ View และแท็บ File"}'::jsonb, 'pick=slide_master', 'Slide Master คือต้นแบบของทุกสไลด์แก้ครั้งเดียวช่วยให้แบบอักษรสีและตำแหน่งเหมือนกันทั้งชุด'),
  ('chapter-03-ribbon-rush', 5, 'ต้องการบันทึกไฟล์ PowerPoint เป็นไฟล์ใหม่ควรเลือกคำสั่งใด', '{"kind": "hotspot", "groups": [{"key": "home", "hotspots": [{"key": "new_slide", "label_th": "New Slide (สไลด์ใหม่)"}, {"key": "layout", "label_th": "Layout (เค้าโครง)"}], "label_th": "แท็บ Home"}, {"key": "file", "hotspots": [{"key": "save_file", "label_th": "Save (บันทึก)"}, {"key": "open_file", "label_th": "Open (เปิด)"}, {"key": "close_file", "label_th": "Close (ปิด)"}, {"key": "recent", "label_th": "Recent (ไฟล์ล่าสุด)"}, {"key": "save_as", "label_th": "Save As (บันทึกเป็น)"}], "label_th": "แท็บ File"}], "surface": "ribbon", "headline_th": "แท็บ File และแท็บ Home"}'::jsonb, 'pick=save_as', 'Save As ช่วยให้ตั้งชื่อและที่เก็บไฟล์ใหม่ส่วน Save จะบันทึกทับไฟล์เดิม'),
  ('chapter-03-ribbon-rush', 6, 'ส่วนใดของหน้าต่าง PowerPoint ที่รวมทุกแท็บคำสั่งไว้ด้วยกัน', '{"kind": "hotspot", "groups": [{"key": "window", "hotspots": [{"key": "menu_bar", "label_th": "Menu Bar (แถบเมนู)"}, {"key": "status_bar", "label_th": "Status Bar (แถบสถานะ)"}, {"key": "slide_area", "label_th": "Slide Area (พื้นที่สไลด์)"}, {"key": "title_bar", "label_th": "Title Bar (แถบชื่อเรื่อง)"}, {"key": "ribbon", "label_th": "Ribbon / ToolBar (แถบเครื่องมือ)"}], "label_th": "ส่วนประกอบหน้าต่าง"}], "surface": "ribbon", "headline_th": "ส่วนประกอบของหน้าต่าง PowerPoint"}'::jsonb, 'pick=ribbon', 'Ribbon หรือ ToolBar เป็นแถบเครื่องมือที่รวมทุกแท็บคำสั่งไว้ด้วยกัน');

insert into public.ppg_game_items (game_key, order_index, prompt_th, payload, check_answer_key, explanation_th) values
  ('chapter-05-object-fixer', 1, 'จับคู่เครื่องมือกับปัญหาภาพและรูปร่างบนสไลด์', '{"kind": "slide_clinic", "slide": {"lines": ["ภาพมืดเกินไปจนเห็นรายละเอียดไม่ชัด", "ขอบภาพมีส่วนเกินที่ไม่ได้ใช้"], "title_th": "ภาพในสไลด์ลูกค้า"}, "tools": [{"key": "crop", "label_th": "Crop (ครอบตัด)"}, {"key": "shape_outline", "label_th": "Shape Outline (เส้นขอบรูปร่าง)"}, {"key": "corrections", "label_th": "Corrections (การแก้ไข)"}, {"key": "send_to_back", "label_th": "Send to Back (ย้ายไปข้างหลังสุด)"}, {"key": "change_picture", "label_th": "Change Picture (เปลี่ยนรูปภาพ)"}], "zones": [{"key": "z1", "label_th": "ภาพมืดและรายละเอียดไม่ชัด"}, {"key": "z2", "label_th": "มีขอบภาพเกินความจำเป็น"}]}'::jsonb, 'z1=corrections|z2=crop', 'Corrections ช่วยปรับความสว่างและความคมชัดส่วน Crop ซ่อนขอบภาพโดยภาพยังอยู่ครบ'),
  ('chapter-05-object-fixer', 2, 'จับคู่เครื่องมือกับปัญหาภาพและรูปร่างบนสไลด์', '{"kind": "slide_clinic", "slide": {"lines": ["ต้องการเปลี่ยนภาพเดี่ยวให้เป็นชุดพร้อมข้อความอัตโนมัติ", "เส้นขอบภาพหนาเกินและต้องปรับความหนา"], "title_th": "ภาพและป้ายชื่อ"}, "tools": [{"key": "shape_fill", "label_th": "Shape Fill (เติมสีรูปร่าง)"}, {"key": "edit_points", "label_th": "Edit Points (แก้ไขจุด)"}, {"key": "picture_border", "label_th": "Picture Border (เส้นขอบรูปภาพ)"}, {"key": "picture_layout", "label_th": "Picture Layout (เค้าโครงรูปภาพ)"}, {"key": "crop", "label_th": "Crop (ครอบตัด)"}], "zones": [{"key": "z1", "label_th": "เปลี่ยนภาพเป็น Layout พร้อมข้อความ"}, {"key": "z2", "label_th": "ปรับเส้นขอบภาพ"}]}'::jsonb, 'z1=picture_layout|z2=picture_border', 'Picture Layout เปลี่ยนภาพเป็นชุดพร้อมข้อความส่วน Picture Border กำหนดสีความหนาและแบบเส้นขอบ'),
  ('chapter-05-object-fixer', 3, 'จับคู่เครื่องมือกับปัญหาภาพและรูปร่างบนสไลด์', '{"kind": "slide_clinic", "slide": {"lines": ["รูปร่างสี่เหลี่ยมยังไม่มีสีพื้น", "ขอบรูปร่างจางเกินไปจนมองไม่เห็น"], "title_th": "ป้ายโฆษณาบนสไลด์"}, "tools": [{"key": "picture_effects", "label_th": "Picture Effects (เอฟเฟกต์รูปภาพ)"}, {"key": "corrections", "label_th": "Corrections (การแก้ไข)"}, {"key": "shape_fill", "label_th": "Shape Fill (เติมสีรูปร่าง)"}, {"key": "bring_forward", "label_th": "Bring Forward (นำไปข้างหน้า)"}, {"key": "shape_outline", "label_th": "Shape Outline (เส้นขอบรูปร่าง)"}], "zones": [{"key": "z1", "label_th": "เติมสีภายในรูปร่าง"}, {"key": "z2", "label_th": "กำหนดเส้นขอบรูปร่าง"}]}'::jsonb, 'z1=shape_fill|z2=shape_outline', 'Shape Fill เติมสีภายในรูปร่างส่วน Shape Outline กำหนดสีความหนาและแบบเส้นขอบรูปร่าง'),
  ('chapter-05-object-fixer', 4, 'จับคู่เครื่องมือกับปัญหาภาพและรูปร่างบนสไลด์', '{"kind": "slide_clinic", "slide": {"lines": ["ข้อความป้ายชื่อถูกวงกลมบังอยู่ด้านหลัง", "วงกลมต้องอยู่หลังข้อความ"], "title_th": "ป้ายชื่อถูกบัง"}, "tools": [{"key": "crop", "label_th": "Crop (ครอบตัด)"}, {"key": "group", "label_th": "Group (จัดกลุ่ม)"}, {"key": "send_to_back", "label_th": "Send to Back (ย้ายไปข้างหลังสุด)"}, {"key": "bring_forward", "label_th": "Bring Forward (นำไปข้างหน้า)"}, {"key": "shape_fill", "label_th": "Shape Fill (เติมสีรูปร่าง)"}], "zones": [{"key": "z1", "label_th": "นำข้อความขึ้นมาข้างหน้า"}, {"key": "z2", "label_th": "ย้ายวงกลมไปด้านหลัง"}]}'::jsonb, 'z1=bring_forward|z2=send_to_back', 'Arrange มี Bring Forward นำวัตถุขึ้นมาข้างหน้าส่วน Send to Back ย้ายวัตถุไปข้างหลังสุด'),
  ('chapter-05-object-fixer', 5, 'จับคู่เครื่องมือกับปัญหาภาพและรูปร่างบนสไลด์', '{"kind": "slide_clinic", "slide": {"lines": ["ต้องรวมรูปร่างสองชิ้นเป็นชิ้นเดียวเพื่อย้ายพร้อมกัน", "ต้องเปลี่ยนรูปหัวใจให้เป็นรูปดาวโดยยังคงจุดแก้ไข"], "title_th": "รูปร่างและกลุ่ม"}, "tools": [{"key": "change_shape", "label_th": "Change Shape (เปลี่ยนรูปร่าง)"}, {"key": "shape_outline", "label_th": "Shape Outline (เส้นขอบรูปร่าง)"}, {"key": "reset_picture", "label_th": "Reset Picture (รีเซ็ตรูปภาพ)"}, {"key": "crop", "label_th": "Crop (ครอบตัด)"}, {"key": "group", "label_th": "Group (จัดกลุ่ม)"}], "zones": [{"key": "z1", "label_th": "รวมรูปร่างเป็นชิ้นเดียว"}, {"key": "z2", "label_th": "เปลี่ยนรูปร่างที่เลือก"}]}'::jsonb, 'z1=group|z2=change_shape', 'Group รวมวัตถุให้เป็นชิ้นเดียวส่วน Change Shape เปลี่ยนรูปร่างที่เลือกโดยยังคงจุดแก้ไข'),
  ('chapter-05-object-fixer', 6, 'จับคู่เครื่องมือกับปัญหาภาพและรูปร่างบนสไลด์', '{"kind": "slide_clinic", "slide": {"lines": ["ภาพต้องมีเงาและการสะท้อนเพื่อให้เข้ากับธีม", "ภาพถูกขยายและเปลี่ยนโทนสีแล้วต้องกลับเหมือนเดิม"], "title_th": "ภาพประกอบในสไลด์"}, "tools": [{"key": "shape_fill", "label_th": "Shape Fill (เติมสีรูปร่าง)"}, {"key": "picture_effects", "label_th": "Picture Effects (เอฟเฟกต์รูปภาพ)"}, {"key": "crop", "label_th": "Crop (ครอบตัด)"}, {"key": "bring_forward", "label_th": "Bring Forward (นำไปข้างหน้า)"}, {"key": "reset_picture", "label_th": "Reset Picture (รีเซ็ตรูปภาพ)"}], "zones": [{"key": "z1", "label_th": "เพิ่มเงาและการสะท้อนให้ภาพ"}, {"key": "z2", "label_th": "ยกเลิกการเปลี่ยนแปลงรูปภาพ"}]}'::jsonb, 'z1=picture_effects|z2=reset_picture', 'Picture Effects เพิ่มเงาและการสะท้อนให้ภาพส่วน Reset Picture ยกเลิกการเปลี่ยนแปลงรูปภาพกลับเป็นแบบเดิม');

insert into public.ppg_game_items (game_key, order_index, prompt_th, payload, check_answer_key, explanation_th) values
  ('chapter-07-diagram-detective', 1, 'เลือกชนิด SmartArt สำหรับแสดงสายงานขององค์กร', '{"kind": "hotspot", "groups": [{"key": "smartart_types", "hotspots": [{"key": "matrix", "label_th": "Matrix (เมทริกซ์)"}, {"key": "pyramid", "label_th": "Pyramid (พีระมิด)"}, {"key": "relationship", "label_th": "Relationship (ความสัมพันธ์)"}, {"key": "hierarchy", "label_th": "Hierarchy (ลำดับขั้น)"}, {"key": "list", "label_th": "List (รายการ)"}, {"key": "cycle", "label_th": "Cycle (วงกลม)"}, {"key": "process", "label_th": "Process (กระบวนการ)"}], "label_th": "กลุ่ม SmartArt"}], "surface": "smartart", "headline_th": "กลุ่ม SmartArt"}'::jsonb, 'pick=hierarchy', 'ลำดับขั้นเหมาะสมกับแผนภาพองค์กรและสายงานส่วน Cycle แสดงการวนกลับ'),
  ('chapter-07-diagram-detective', 2, 'ต้องการแสดงความคิดที่วนกลับไปยังจุดเริ่มต้น', '{"kind": "hotspot", "groups": [{"key": "smartart_types", "hotspots": [{"key": "list", "label_th": "List (รายการ)"}, {"key": "process", "label_th": "Process (กระบวนการ)"}, {"key": "hierarchy", "label_th": "Hierarchy (ลำดับขั้น)"}, {"key": "pyramid", "label_th": "Pyramid (พีระมิด)"}, {"key": "matrix", "label_th": "Matrix (เมทริกซ์)"}, {"key": "relationship", "label_th": "Relationship (ความสัมพันธ์)"}, {"key": "cycle", "label_th": "Cycle (วงกลม)"}], "label_th": "กลุ่ม SmartArt"}], "surface": "smartart", "headline_th": "กลุ่ม SmartArt"}'::jsonb, 'pick=cycle', 'Cycle แสดงความคิดที่วนกลับไปยังจุดเริ่มต้นส่วน Process แสดงลำดับขั้นตอนที่จบ'),
  ('chapter-07-diagram-detective', 3, 'ในแผนผังองค์กรหลังเพิ่มรูปร่างใหม่แล้วคำสั่งใดย้ายตำแหน่งใหม่ให้อยู่ใต้ตำแหน่งที่เลือก', '{"kind": "hotspot", "groups": [{"key": "org_commands", "hotspots": [{"key": "text_pane", "label_th": "Text Pane (หน้าต่างข้อความ)"}, {"key": "add_shape", "label_th": "Add Shape (เพิ่มรูปร่าง)"}, {"key": "demote", "label_th": "Demote (ลดระดับ)"}, {"key": "add_after", "label_th": "Add Shape After (เพิ่มรูปร่างหลังจาก)"}, {"key": "promote", "label_th": "Promote (เลื่อนขึ้น)"}], "label_th": "คำสั่งแผนภาพองค์กร"}], "surface": "smartart", "headline_th": "คำสั่งแผนภาพองค์กร"}'::jsonb, 'pick=demote', 'Demote ทำให้ตำแหน่งใหม่อยู่ใต้ตำแหน่งที่เลือกส่วน Promote เลื่อนขึ้นหนึ่งระดับ'),
  ('chapter-07-diagram-detective', 4, 'ตารางเมนูเครื่องดื่มต้องการเน้นแถวหัวตารางให้แตกต่างจากข้อมูล', '{"kind": "hotspot", "groups": [{"key": "table_design", "hotspots": [{"key": "last_row", "label_th": "Last Row (แถวสุดท้าย)"}, {"key": "banded_rows", "label_th": "Banded Rows (แถบสีสลับแถว)"}, {"key": "header_row", "label_th": "Header Row (แถวหัวตาราง)"}, {"key": "first_column", "label_th": "First Column (คอลัมน์แรก)"}, {"key": "shading", "label_th": "Shading (แรเงา)"}], "label_th": "แท็บ Table Design"}, {"key": "table_layout", "hotspots": [{"key": "merge_cells", "label_th": "Merge Cells (ผสานเซลล์)"}, {"key": "split_cells", "label_th": "Split Cells (แยกเซลล์)"}], "label_th": "แท็บ Layout"}], "surface": "table", "headline_th": "แท็บ Table Design"}'::jsonb, 'pick=header_row', 'Header Row เน้นแถวหัวตารางให้แตกต่างจากข้อมูลและ Banded Rows ช่วยให้อ่านแถวสลับได้ง่าย'),
  ('chapter-07-diagram-detective', 5, 'ต้องการรวมสองเซลล์หัวตารางให้เป็นช่องเดียว', '{"kind": "hotspot", "groups": [{"key": "table_layout", "hotspots": [{"key": "insert_right", "label_th": "Insert Right (แทรกขวา)"}, {"key": "merge_cells", "label_th": "Merge Cells (ผสานเซลล์)"}, {"key": "split_cells", "label_th": "Split Cells (แยกเซลล์)"}, {"key": "delete_rows", "label_th": "Delete Rows (ลบแถว)"}, {"key": "insert_left", "label_th": "Insert Left (แทรกซ้าย)"}], "label_th": "แท็บ Layout (เค้าโครง)"}], "surface": "table", "headline_th": "แท็บ Layout (เค้าโครง)"}'::jsonb, 'pick=merge_cells', 'Merge Cells รวมสองเซลล์เป็นช่องเดียวเหมาะสมกับหัวตารางที่คร่อมหลายคอลัมน์'),
  ('chapter-07-diagram-detective', 6, 'ต้องการแยกเซลล์เครื่องดื่มหนึ่งเซลล์เป็นสองคอลัมน์ควรใช้คำสั่งใด', '{"kind": "hotspot", "groups": [{"key": "table_design", "hotspots": [{"key": "header_row", "label_th": "Header Row (แถวหัวตาราง)"}, {"key": "shading", "label_th": "Shading (แรเงา)"}, {"key": "banded_rows", "label_th": "Banded Rows (แถบสีสลับแถว)"}], "label_th": "แท็บ Table Design"}, {"key": "table_layout", "hotspots": [{"key": "split_cells", "label_th": "Split Cells (แยกเซลล์)"}, {"key": "insert_left", "label_th": "Insert Left (แทรกซ้าย)"}, {"key": "delete_rows", "label_th": "Delete Rows (ลบแถว)"}, {"key": "insert_right", "label_th": "Insert Right (แทรกขวา)"}, {"key": "merge_cells", "label_th": "Merge Cells (ผสานเซลล์)"}], "label_th": "แท็บ Layout (เค้าโครง)"}], "surface": "table", "headline_th": "แท็บ Layout และแท็บ Table Design"}'::jsonb, 'pick=split_cells', 'Split Cells แยกเซลล์หนึ่งเป็นหลายเซลล์ตามจำนวนคอลัมน์และแถวที่กำหนด');

insert into public.ppg_game_items (game_key, order_index, prompt_th, payload, check_answer_key, explanation_th) values
  ('chapter-09-presentation-day', 1, 'ต้องการเตรียมเอกสารสรุปหนึ่งหน้าสำหรับแจกผู้ฟังควรเลือกสิ่งใด', '{"kind": "hotspot", "groups": [{"key": "screens", "hotspots": [{"key": "presenter_view", "label_th": "Presenter View (มุมมองผู้นำเสนอ)"}, {"key": "slide_sorter", "label_th": "Slide Sorter (ตัวเรียงลำดับสไลด์)"}], "label_th": "มุมมองหน้าจอ"}, {"key": "documents", "hotspots": [{"key": "notes_master", "label_th": "Notes Master (ต้นแบบบันทึกย่อ)"}, {"key": "handout_master", "label_th": "Handout Master (ต้นแบบเอกสารแจก)"}, {"key": "notes_page", "label_th": "Notes Page (หน้าบันทึกย่อ)"}, {"key": "handout", "label_th": "Handout (เอกสารแจก)"}], "label_th": "เอกสารประกอบ"}], "surface": "delivery", "headline_th": "เอกสารประกอบและมุมมองหน้าจอ"}'::jsonb, 'pick=handout', 'เอกสารแจกคือหน้าสรุปสำหรับผู้ฟังส่วน Notes Page สำหรับบันทึกผู้นำเสนอ'),
  ('chapter-09-presentation-day', 2, 'ระหว่างนำเสนอต้องการเห็นบันทึกและสไลด์ถัดไปขณะที่ผู้ฟังเห็นเฉพาะสไลด์ปัจจุบัน', '{"kind": "hotspot", "groups": [{"key": "documents", "hotspots": [{"key": "handout", "label_th": "Handout (เอกสารแจก)"}, {"key": "notes_master", "label_th": "Notes Master (ต้นแบบบันทึกย่อ)"}, {"key": "handout_master", "label_th": "Handout Master (ต้นแบบเอกสารแจก)"}, {"key": "notes_page", "label_th": "Notes Page (หน้าบันทึกย่อ)"}], "label_th": "เอกสารประกอบ"}, {"key": "screens", "hotspots": [{"key": "presenter_view", "label_th": "Presenter View (มุมมองผู้นำเสนอ)"}, {"key": "slide_sorter", "label_th": "Slide Sorter (ตัวเรียงลำดับสไลด์)"}], "label_th": "มุมมองหน้าจอ"}], "surface": "delivery", "headline_th": "เอกสารประกอบและมุมมองหน้าจอ"}'::jsonb, 'pick=presenter_view', 'Presenter View แสดงบันทึกและสไลด์ถัดไปสำหรับผู้บรรยายขณะที่ผู้ฟังเห็นเฉพาะสไลด์ปัจจุบัน'),
  ('chapter-09-presentation-day', 3, 'ผู้ฟังจะเปิดไฟล์ภายหลังและไม่ต้องแก้ไขควรส่งไฟล์รูปแบบใด', '{"kind": "hotspot", "groups": [{"key": "share", "hotspots": [{"key": "share_link", "label_th": "Share Link (แชร์ลิงก์)"}, {"key": "screen_share", "label_th": "Share Screen (แชร์หน้าจอ)"}], "label_th": "การแชร์"}, {"key": "deliverables", "hotspots": [{"key": "video", "label_th": "ไฟล์วิดีโอ"}, {"key": "image", "label_th": "ไฟล์รูปภาพ"}, {"key": "link", "label_th": "ลิงก์สำหรับเข้าร่วมออนไลน์"}, {"key": "pptx", "label_th": "ไฟล์ PowerPoint (แก้ไขได้)"}, {"key": "pdf", "label_th": "PDF (ไฟล์อ่านอย่างเดียว)"}], "label_th": "ไฟล์ส่งมอบ"}], "surface": "delivery", "headline_th": "ไฟล์ส่งมอบและการแชร์"}'::jsonb, 'pick=pdf', 'PDF เปิดภายหลังได้และแก้ไขไม่ได้ส่วนไฟล์สไลด์ที่แก้ไขได้สำหรับผู้บรรยาย'),
  ('chapter-09-presentation-day', 4, 'ต้องการฝึกซ้อมและให้โปรแกรมบันทึกเวลาของแต่ละสไลด์ควรใช้คำสั่งใด', '{"kind": "hotspot", "groups": [{"key": "view", "hotspots": [{"key": "notes_page", "label_th": "Notes Page (หน้าบันทึกย่อ)"}, {"key": "presenter_view", "label_th": "Presenter View (มุมมองผู้นำเสนอ)"}], "label_th": "แท็บ View"}, {"key": "slide_show", "hotspots": [{"key": "from_beginning", "label_th": "From Beginning (เริ่มจากสไลด์แรก)"}, {"key": "pause", "label_th": "Pause (หยุดชั่วคราว)"}, {"key": "from_current", "label_th": "From Current Slide (เริ่มจากสไลด์ปัจจุบัน)"}, {"key": "rehearse", "label_th": "Rehearse Timings (ฝึกซ้อมกำหนดเวลา)"}, {"key": "setup_show", "label_th": "Set Up Slide Show (ตั้งค่าการนำเสนอ)"}], "label_th": "แท็บ Slide Show"}], "surface": "delivery", "headline_th": "แท็บ Slide Show และแท็บ View"}'::jsonb, 'pick=rehearse', 'Rehearse Timings บันทึกเวลาที่ใช้ในแต่ละสไลด์และมีปุ่ม Next Pause Repeat Previous ควบคุมการซ้อม'),
  ('chapter-09-presentation-day', 5, 'ต้องการเปิดหน้าต่างตั้งค่าการนำเสนอเพื่อกำหนดรูปแบบการแสดงสไลด์และเวลาเปลี่ยนสไลด์ควรใช้คำสั่งใด', '{"kind": "hotspot", "groups": [{"key": "slide_show", "hotspots": [{"key": "from_current", "label_th": "From Current Slide (เริ่มจากสไลด์ปัจจุบัน)"}, {"key": "setup_show", "label_th": "Set Up Slide Show (ตั้งค่าการนำเสนอ)"}, {"key": "rehearse", "label_th": "Rehearse Timings (ฝึกซ้อมกำหนดเวลา)"}, {"key": "from_beginning", "label_th": "From Beginning (เริ่มจากสไลด์แรก)"}], "label_th": "แท็บ Slide Show"}], "surface": "delivery", "headline_th": "ตั้งค่าการนำเสนอสไลด์"}'::jsonb, 'pick=setup_show', 'Set Up Slide Show ตั้งค่า Presented by a speaker (Full Screen) และ Using timings, if present ให้สไลด์เปลี่ยนตามเวลาที่บันทึกไว้'),
  ('chapter-09-presentation-day', 6, 'ก่อนประชุมออนไลน์ต้องส่งลิงก์ให้ผู้เข้าร่วมล่วงหน้าควรเลือกตัวเลือกใด', '{"kind": "hotspot", "groups": [{"key": "during_meeting", "hotspots": [{"key": "close_early", "label_th": "ปิดการประชุมก่อนกำหนด"}, {"key": "presenter_view", "label_th": "Presenter View (มุมมองผู้นำเสนอ)"}, {"key": "screen_share", "label_th": "Share Screen (แชร์หน้าจอ)"}], "label_th": "ระหว่างประชุมออนไลน์"}, {"key": "before_meeting", "hotspots": [{"key": "share_link", "label_th": "แชร์ลิงก์"}, {"key": "skip_rehearsal", "label_th": "ข้ามการซ้อม"}, {"key": "prepare_handout", "label_th": "เตรียมเอกสารแจก"}, {"key": "test_equipment", "label_th": "ตรวจอุปกรณ์"}, {"key": "rehearse_timer", "label_th": "ซ้อมกับนาฬิกาจับเวลา"}], "label_th": "ก่อนประชุมออนไลน์"}], "surface": "delivery", "headline_th": "ก่อนและระหว่างประชุมออนไลน์"}'::jsonb, 'pick=share_link', 'ก่อนประชุมออนไลน์ต้องเตรียมเอกสารซ้อมกับนาฬิกาจับเวลาและแชร์ลิงก์ให้ผู้เข้าร่วม');

-- ----------------------------------------------------------------------------
-- 3. Catalog cleared badge is pass-based (GAME-05 QA fix).
-- ----------------------------------------------------------------------------
-- cleared is true when the learner has any passed attempt (score >= 600) OR
-- a game_clear XP ledger row for the game. A passed attempt that was denied
-- first-clear XP by the daily cap therefore still shows as cleared in the
-- catalog; attempts/best stay unchanged and XP rewards remain ledger/cap
-- based.
create or replace function public.ppg_game_catalog(p_chapter_key text default null)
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
      when c.role = 'learner' then (
        exists (
          select 1
            from public.ppg_game_attempts a
           where a.learner_id = c.uid
             and a.game_key = g.game_key
             and a.score >= 600
        )
        or exists (
          select 1
            from public.ppg_xp_ledger x
           where x.learner_id = c.uid
             and x.event_type = 'game_clear'
             and x.event_ref = g.game_key
        )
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
  'Phase 3 catalog read: published games whose chapter is published and course active, for an active gated learner or teacher/admin (same predicate as ppg_game_catalog_available). Optional p_chapter_key filters to chapter-NN; rows are ordered by order_index, game_key. Every row carries per-caller cabinet stats: best {score, stars} (0/0 when no attempts), attempts (count) and cleared (true when any passed attempt with score >= 600 OR a game_clear XP ledger row exists; pass-based badge, XP reward stays ledger/cap based). Stats are computed for auth.uid() only for the learner role; teacher/admin get neutral zero stats, and other learners'' rows are never read. service_role has no execute grant because it cannot satisfy the caller predicate.';

commit;
