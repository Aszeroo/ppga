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
  'Server-only canonical answer key. slide_clinic: z1=<tool>|z2=<tool> sorted by zone key; chart_lab: type=<chart>|elements=<sorted + joined keys> (elements may be empty); stage_cue: s1=<cue>|s2=<cue>|s3=<cue> sorted by slot key; story_order: s1=<card>|s2=<card>|... sorted by slot key using every card once; hotspot: pick=<hotspotKey>. Never projected before submit.';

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

insert into public.ppg_games (game_key, chapter_key, template, title_th, description_th, publication_state, order_index, config) values ('chapter-01-slide-storyline', 'chapter-01', 'story_order', 'เรื่อง เล่า บน สไลด์', 'เรียง การ์ด เนื้อหา ให้ เป็น โครงเรื่อง ที่ ชัดเจน ทบทวน บท ที่ 1', 'draft', 4, '{"concept": "story_order", "source": "chapter-01"}'::jsonb)
on conflict (game_key) do update set chapter_key = excluded.chapter_key, template = excluded.template, title_th = excluded.title_th, description_th = excluded.description_th, order_index = excluded.order_index, config = excluded.config, updated_at = now();
insert into public.ppg_games (game_key, chapter_key, template, title_th, description_th, publication_state, order_index, config) values ('chapter-02-storyboard-builder', 'chapter-02', 'story_order', 'ช่าง สร้าง สตอรีบอร์ด', 'เรียง กรอบ และ ขั้นตอน การ ทำ สตอรีบอร์ด ให้ ครบ ถ้วน ทบทวน บท ที่ 2', 'draft', 5, '{"concept": "story_order", "source": "chapter-02"}'::jsonb)
on conflict (game_key) do update set chapter_key = excluded.chapter_key, template = excluded.template, title_th = excluded.title_th, description_th = excluded.description_th, order_index = excluded.order_index, config = excluded.config, updated_at = now();
insert into public.ppg_games (game_key, chapter_key, template, title_th, description_th, publication_state, order_index, config) values ('chapter-03-ribbon-rush', 'chapter-03', 'hotspot', 'ลุย ริบบอน', 'แตะ แท็บ และ คำสั่ง บน ริบบอน ให้ ตรงกับ งาน ทบทวน บท ที่ 3', 'draft', 6, '{"concept": "hotspot", "source": "chapter-03"}'::jsonb)
on conflict (game_key) do update set chapter_key = excluded.chapter_key, template = excluded.template, title_th = excluded.title_th, description_th = excluded.description_th, order_index = excluded.order_index, config = excluded.config, updated_at = now();
insert into public.ppg_games (game_key, chapter_key, template, title_th, description_th, publication_state, order_index, config) values ('chapter-05-object-fixer', 'chapter-05', 'slide_clinic', 'ช่าง ซ่อม วัตถุ', 'จับคู่ เครื่องมือ กับ ปัญหา ภาพ และ รูปร่าง บน สไลด์ ทบทวน บท ที่ 5', 'draft', 7, '{"concept": "slide_clinic", "source": "chapter-05"}'::jsonb)
on conflict (game_key) do update set chapter_key = excluded.chapter_key, template = excluded.template, title_th = excluded.title_th, description_th = excluded.description_th, order_index = excluded.order_index, config = excluded.config, updated_at = now();
insert into public.ppg_games (game_key, chapter_key, template, title_th, description_th, publication_state, order_index, config) values ('chapter-07-diagram-detective', 'chapter-07', 'hotspot', 'นักสืบ แผนภาพ', 'แตะ ชนิด แผนภาพ และ คำสั่ง ตาราง ให้ ตรงกับ งาน ทบทวน บท ที่ 7', 'draft', 8, '{"concept": "hotspot", "source": "chapter-07"}'::jsonb)
on conflict (game_key) do update set chapter_key = excluded.chapter_key, template = excluded.template, title_th = excluded.title_th, description_th = excluded.description_th, order_index = excluded.order_index, config = excluded.config, updated_at = now();
insert into public.ppg_games (game_key, chapter_key, template, title_th, description_th, publication_state, order_index, config) values ('chapter-09-presentation-day', 'chapter-09', 'hotspot', 'วัน นำเสนอ', 'แตะ ตัวเลือก การ เตรียม และ ส่งมอบ งาน นำเสนอ ให้ ตรงกับ สถานการณ์ ทบทวน บท ที่ 9', 'draft', 9, '{"concept": "hotspot", "source": "chapter-09"}'::jsonb)
on conflict (game_key) do update set chapter_key = excluded.chapter_key, template = excluded.template, title_th = excluded.title_th, description_th = excluded.description_th, order_index = excluded.order_index, config = excluded.config, updated_at = now();

delete from public.ppg_game_items where game_key in ('chapter-01-slide-storyline', 'chapter-02-storyboard-builder', 'chapter-03-ribbon-rush', 'chapter-05-object-fixer', 'chapter-07-diagram-detective', 'chapter-09-presentation-day');
insert into public.ppg_game_items (game_key, order_index, prompt_th, payload, check_answer_key, explanation_th) values
  ('chapter-01-slide-storyline', 1, 'เรียง การ์ด ให้ เป็น โครงเรื่อง ที่ ถูกต้อง จาก เปิด เรื่อง ถึง ปิด เรื่อง', '{"kind": "story_order", "scene_title_th": "เปิด ปิด และ ลำดับ เรื่อง", "slots": [{"key": "s1", "label_th": "จุด เปิด เรื่อง"}, {"key": "s2", "label_th": "จุด ปัญหา"}, {"key": "s3", "label_th": "จุด หลักฐาน"}, {"key": "s4", "label_th": "จุด ทางออก"}, {"key": "s5", "label_th": "จุด ปิด เรื่อง"}], "cards": [{"key": "a", "text_th": "ทักทาย ผู้ฟัง และ บอก เป้าหมาย เดียว ของ การ นำเสนอ"}, {"key": "b", "text_th": "ระบุ ปัญหา หรือ คำถาม ที่ ผู้ฟัง กำลัง สนใจ"}, {"key": "c", "text_th": "แสดง ข้อมูล และ ข้อเท็จจริง ที่ สนับสนุน ประเด็น"}, {"key": "d", "text_th": "เสนอ ทางเลือก หรือ ข้อเสนอ ที่ นำไปใช้ ได้"}, {"key": "e", "text_th": "สรุป สาระสำคัญ และ ชวน ผู้ฟัง ลงมือทำ"}]}'::jsonb, 's1=a|s2=b|s3=c|s4=d|s5=e', 'เริ่ม จาก เป้าหมาย เดียว แล้ว เรียง เรื่อง ตาม ลำดับ เปิด เรื่อง ปัญหา หลักฐาน ทางออก และ ปิด เรื่อง'),
  ('chapter-01-slide-storyline', 2, 'เรียง การ์ด ให้ เป็น ขั้นตอน การ วิเคราะห์ ผู้ฟัง ก่อน ออกแบบ สไลด์', '{"kind": "story_order", "scene_title_th": "รู้จัก ผู้ฟัง ก่อน ออกแบบ", "slots": [{"key": "s1", "label_th": "ขั้น รู้จัก ผู้ฟัง"}, {"key": "s2", "label_th": "ขั้น กำหนด เป้าหมาย"}, {"key": "s3", "label_th": "ขั้น เลือก เนื้อหา"}, {"key": "s4", "label_th": "ขั้น ตรวจ ความ เข้าใจ"}], "cards": [{"key": "a", "text_th": "ศึกษา ลักษณะ และ ความ ต้องการ ของ กลุ่ม ผู้ฟัง"}, {"key": "b", "text_th": "กำหนด เป้าหมาย เดียว ที่ ต้องการ ให้ ผู้ฟัง เข้าใจ"}, {"key": "c", "text_th": "เลือก ข้อเท็จจริง และ ข้อคิดเห็น ที่ ตรงกับ เป้าหมาย"}, {"key": "d", "text_th": "ตรวจ ว่า ข้อความ และ ภาพ ช่วย ให้ ผู้ฟัง เข้าใจ ตรงกัน"}]}'::jsonb, 's1=a|s2=b|s3=c|s4=d', 'การ วาง โครงสร้าง เริ่ม จาก ศึกษา กลุ่ม ผู้ฟัง แล้ว จึง กำหนด เป้าหมาย เลือก เนื้อหา และ ตรวจ ความ เข้าใจ'),
  ('chapter-01-slide-storyline', 3, 'เรียง การ์ด ให้ ตรงกับ ลำดับ สไลด์ ใน ตัวอย่าง งาน สัมมนา', '{"kind": "story_order", "scene_title_th": "โครง สไลด์ งาน สัมมนา", "slots": [{"key": "s1", "label_th": "สไลด์ เปิด เรื่อง"}, {"key": "s2", "label_th": "สไลด์ เป้าหมาย"}, {"key": "s3", "label_th": "สไลด์ หัวข้อ"}, {"key": "s4", "label_th": "สไลด์ เนื้อหา"}, {"key": "s5", "label_th": "สไลด์ ปิด ท้าย"}], "cards": [{"key": "a", "text_th": "แสดง เฉพาะ ชื่อ เรื่อง และ ชื่อ ผู้ นำเสนอ"}, {"key": "b", "text_th": "แสดง วัตถุประสงค์ ของ การ นำเสนอ"}, {"key": "c", "text_th": "แสดง หัวข้อ ใน การ บรรยาย"}, {"key": "d", "text_th": "แสดง รายละเอียด ของ หัวข้อ ที่ หนึ่ง ถึง สาม"}, {"key": "e", "text_th": "แสดง สรุป เนื้อหา สำคัญ และ ช่วง ถามตอบ"}]}'::jsonb, 's1=a|s2=b|s3=c|s4=d|s5=e', 'สไลด์ แต่ละ แผ่น มี หน้าที่ ชัดเจน ตั้งแต่ หน้า ปก วัตถุประสงค์ หัวข้อ เนื้อหา จน ถึง สรุป และ ถามตอบ'),
  ('chapter-01-slide-storyline', 4, 'เรียง การ์ด ให้ เป็น ลำดับ การ วาง แผน งาน นำเสนอ', '{"kind": "story_order", "scene_title_th": "วาง แผน งาน นำเสนอ", "slots": [{"key": "s1", "label_th": "กำหนด เป้าหมาย"}, {"key": "s2", "label_th": "เลือก ข้อมูล"}, {"key": "s3", "label_th": "เลือก โปรแกรม"}, {"key": "s4", "label_th": "ออกแบบ สไลด์"}, {"key": "s5", "label_th": "ซ้อม นำเสนอ"}], "cards": [{"key": "a", "text_th": "กำหนด เป้าหมาย เดียว และ กลุ่ม ผู้ฟัง ให้ ชัดเจน"}, {"key": "b", "text_th": "เลือก ข้อเท็จจริง หรือ ข้อคิดเห็น ให้ ตรงกับ คำถาม"}, {"key": "c", "text_th": "เลือก โปรแกรม ที่ ทีม และ อุปกรณ์ ใช้งาน ได้"}, {"key": "d", "text_th": "จัด หัวข้อ หลัก หัวข้อ รอง และ เนื้อหา ให้ กระชับ"}, {"key": "e", "text_th": "ซ้อม กับ นาฬิกา จับเวลา และ เตรียม คำตอบ"}]}'::jsonb, 's1=a|s2=b|s3=c|s4=d|s5=e', 'งาน นำเสนอ ที่ ดี เริ่ม จาก เป้าหมาย และ ผู้ฟัง จาก นั้น จึง เลือก ข้อมูล โปรแกรม ออกแบบ และ ซ้อม ก่อน นำเสนอ จริง'),
  ('chapter-01-slide-storyline', 5, 'เรียง การ์ด ให้ เป็น ลำดับ การ ออกแบบ สไลด์ ให้ อ่าน ง่าย', '{"kind": "story_order", "scene_title_th": "ออกแบบ สไลด์ ให้ อ่าน ง่าย", "slots": [{"key": "s1", "label_th": "พื้นหลัง"}, {"key": "s2", "label_th": "ตัวอักษร"}, {"key": "s3", "label_th": "ภาพ ประกอบ"}, {"key": "s4", "label_th": "ปริมาณ เนื้อหา"}], "cards": [{"key": "a", "text_th": "ใช้ พื้นหลัง เรียบ และ สี ที่ อ่าน ง่าย"}, {"key": "b", "text_th": "ใช้ ตัวอักษร ใหญ่ อ่าน ชัด แม้ อยู่ ไกล"}, {"key": "c", "text_th": "เลือก ภาพ ที่ ช่วย เสริม ข้อความ และ ไม่ รก"}, {"key": "d", "text_th": "เน้น หนึ่ง หรือ สอง จุด สำคัญ ต่อ สไลด์"}]}'::jsonb, 's1=a|s2=b|s3=c|s4=d', 'หลัก การ ออกแบบ ที่ ดี คือ เรียบ ง่าย อ่าน ชัด ภาพ ช่วย เสริม ข้อความ และ ไม่ ใส่ ทุก อย่าง ลง ใน สไลด์ เดียว'),
  ('chapter-01-slide-storyline', 6, 'เรียง การ์ด ให้ เป็น ขั้นตอน การ เตรียม งาน ก่อน นำเสนอ', '{"kind": "story_order", "scene_title_th": "เตรียม งาน ก่อน วัน นำเสนอ", "slots": [{"key": "s1", "label_th": "วาง โครงสร้าง"}, {"key": "s2", "label_th": "ร่าง รายละเอียด"}, {"key": "s3", "label_th": "ตรวจ สื่อ"}, {"key": "s4", "label_th": "ซ้อม นำเสนอ"}, {"key": "s5", "label_th": "นำเสนอ"}], "cards": [{"key": "a", "text_th": "ศึกษา กลุ่ม ผู้ฟัง และ กำหนด หัวข้อ หลัก กับ หัวข้อ รอง"}, {"key": "b", "text_th": "เขียน เนื้อหา แต่ละ สไลด์ ให้ กระชับ และ ตรง เป้าหมาย"}, {"key": "c", "text_th": "ตรวจ ภาพ เสียง และ ไฟล์ ให้ เปิด ได้ ก่อน นำเสนอ"}, {"key": "d", "text_th": "ซ้อม จับเวลา และ ปรับ ความ ยาว ของ แต่ละ หัวข้อ"}, {"key": "e", "text_th": "นำเสนอ ตาม ลำดับ และ เปิด โอกาส ให้ ถามตอบ"}]}'::jsonb, 's1=a|s2=b|s3=c|s4=d|s5=e', 'การ เตรียม งาน ที่ ดี เริ่ม จาก วาง โครงสร้าง จัด ทำ รายละเอียด ตรวจ สื่อ ซ้อม และ จึง นำเสนอ');

insert into public.ppg_game_items (game_key, order_index, prompt_th, payload, check_answer_key, explanation_th) values
  ('chapter-02-storyboard-builder', 1, 'เรียง การ์ด ให้ เป็น ขั้นตอน การ สร้าง งาน แอนิเมชัน', '{"kind": "story_order", "scene_title_th": "ลำดับ การ สร้าง งาน แอนิเมชัน", "slots": [{"key": "s1", "label_th": "ขั้น หนึ่ง"}, {"key": "s2", "label_th": "ขั้น สอง"}, {"key": "s3", "label_th": "ขั้น สาม"}, {"key": "s4", "label_th": "ขั้น สี่"}, {"key": "s5", "label_th": "ขั้น ห้า"}], "cards": [{"key": "a", "text_th": "กำหนด เนื้อหา โดย ย่อ และ เป้าหมาย ของ เรื่อง"}, {"key": "b", "text_th": "ออกแบบ ตัวละคร และ ฉาก ให้ โดดเด่น"}, {"key": "c", "text_th": "จัด ทำ สตอรีบอร์ด ตาม ลำดับ"}, {"key": "d", "text_th": "สร้าง ภาพเคลื่อนไหว และ เสียง ตาม โครงร่าง"}, {"key": "e", "text_th": "ตรวจ สอบ ความ ต่อเนื่อง และ แก้ ไข ก่อน เผยแพร่"}]}'::jsonb, 's1=a|s2=b|s3=c|s4=d|s5=e', 'การ สร้าง งาน แอนิเมชัน เริ่ม จาก กำหนด เนื้อหา โดย ย่อ ออกแบบ ตัวละคร จัด ทำ สตอรีบอร์ด สร้าง ภาพเคลื่อนไหว และ เสียง แล้ว จึง ตรวจ สอบ'),
  ('chapter-02-storyboard-builder', 2, 'เรียง การ์ด ให้ ตรงกับ ส่วน ต่าง ๆ ของ สตอรีบอร์ด', '{"kind": "story_order", "scene_title_th": "สอง ส่วน ของ สตอรีบอร์ด", "slots": [{"key": "s1", "label_th": "ส่วน ภาพ"}, {"key": "s2", "label_th": "ส่วน เสียง"}, {"key": "s3", "label_th": "ตัวละคร และ ฉาก"}, {"key": "s4", "label_th": "มุมกล้อง"}, {"key": "s5", "label_th": "เสียง ประกอบ"}], "cards": [{"key": "a", "text_th": "วาด ภาพ ใน กรอบ สี่เหลี่ยม และ ระบุ ข้อความ หรือ สื่อ"}, {"key": "b", "text_th": "เขียน บท บรรยาย เสียง สนทนา เสียง เพลง และ เสียง ประกอบ"}, {"key": "c", "text_th": "ระบุ ตัวละคร หรือ ฉาก และ การ เคลื่อนไหว ของ สิ่ง เหล่านั้น"}, {"key": "d", "text_th": "ระบุ ขนาด ภาพ มุม ภาพ และ การ เคลื่อน กล้อง"}, {"key": "e", "text_th": "ระบุ เสียง พูด ระหว่าง ตัวละคร หรือ เสียง ดนตรี"}]}'::jsonb, 's1=a|s2=b|s3=c|s4=d|s5=e', 'สตอรีบอร์ด มี สอง ส่วน คือ ส่วน ภาพ และ ส่วน เสียง พร้อม บอก ตัวละคร ฉาก มุมกล้อง และ เสียง ประกอบ'),
  ('chapter-02-storyboard-builder', 3, 'เรียง การ์ด ให้ เป็น หลัก การ ใช้ ภาษา ใน สตอรีบอร์ด', '{"kind": "story_order", "scene_title_th": "หลัก ภาษา ใน สตอรีบอร์ด", "slots": [{"key": "s1", "label_th": "หลัก ภาษา หนึ่ง"}, {"key": "s2", "label_th": "หลัก ภาษา สอง"}, {"key": "s3", "label_th": "หลัก ภาษา สาม"}, {"key": "s4", "label_th": "หลัก ภาษา สี่"}], "cards": [{"key": "a", "text_th": "ใช้ ประโยค สั้น กระชับ และ สมบูรณ์"}, {"key": "b", "text_th": "ใช้ ถ้อยคำ ที่ เหมาะสม และ ตรง กับ ความหมาย"}, {"key": "c", "text_th": "ใช้ ภาษา สื่อสาร ตรง ไป ตรง มา ไม่ วกวน"}, {"key": "d", "text_th": "ใช้ ภาษา สุภาพ และ เป็น กันเอง กับ ผู้ฟัง"}]}'::jsonb, 's1=a|s2=b|s3=c|s4=d', 'หลัก ภาษา ใน การ บรรยาย สตอรีบอร์ด ใช้ ประโยค สั้น กระชับ ถ้อยคำ เหมาะสม สื่อสาร ตรง ไป ตรง มา และ สุภาพ'),
  ('chapter-02-storyboard-builder', 4, 'เรียง การ์ด ให้ เป็น ลำดับ การ วาง โครงเรื่อง หลัก', '{"kind": "story_order", "scene_title_th": "วาง โครงเรื่อง หลัก", "slots": [{"key": "s1", "label_th": "ขั้น หนึ่ง"}, {"key": "s2", "label_th": "ขั้น สอง"}, {"key": "s3", "label_th": "ขั้น สาม"}, {"key": "s4", "label_th": "ขั้น สี่"}, {"key": "s5", "label_th": "ขั้น ห้า"}], "cards": [{"key": "a", "text_th": "กำหนด แนวเรื่อง และ หัวข้อ หลัก ของ งาน"}, {"key": "b", "text_th": "กำหนด ฉาก และ สถานที่ ที่ จะ เล่า เรื่อง"}, {"key": "c", "text_th": "เขียน เนื้อเรื่อง ย่อ ให้ เห็น ลำดับ เหตุการณ์"}, {"key": "d", "text_th": "กำหนด แก่นเรื่อง หรือ ข้อคิด ที่ ต้องการ สื่อ"}, {"key": "e", "text_th": "ออกแบบ ตัวละคร ให้ มี รูปลักษณ์ โดดเด่น และ ไม่ คล้าย กัน"}]}'::jsonb, 's1=a|s2=b|s3=c|s4=d|s5=e', 'การ วาง โครงเรื่อง หลัก เริ่ม จาก แนวเรื่อง ฉาก เนื้อเรื่อง ย่อ แก่นเรื่อง และ ตัวละคร ให้ โดดเด่น ต่าง กัน'),
  ('chapter-02-storyboard-builder', 5, 'เรียง การ์ด ให้ เป็น ลำดับ การ เตรียม ข้อมูล สำหรับ สตอรีบอร์ด', '{"kind": "story_order", "scene_title_th": "เตรียม ข้อมูล ทำ สตอรีบอร์ด", "slots": [{"key": "s1", "label_th": "เนื้อหา"}, {"key": "s2", "label_th": "ภาพ และ ตัวละคร"}, {"key": "s3", "label_th": "เสียง"}, {"key": "s4", "label_th": "ภาพเคลื่อนไหว"}], "cards": [{"key": "a", "text_th": "เตรียม เนื้อหา หรือ เนื้อเรื่อง ย่อ ก่อน ลงมือ วาด"}, {"key": "b", "text_th": "เตรียม รูปภาพ และ ออกแบบ ตัวละคร"}, {"key": "c", "text_th": "เตรียม เสียง บรรยาย เสียง ดนตรี และ เสียง ประกอบ"}, {"key": "d", "text_th": "สร้าง ภาพเคลื่อนไหว (Animation File) ให้ พร้อม ใช้"}]}'::jsonb, 's1=a|s2=b|s3=c|s4=d', 'ข้อมูล ที่ ต้อง เตรียม ก่อน ทำ สตอรีบอร์ด มี เนื้อหา รูปภาพ และ ตัวละคร เสียง และ ภาพเคลื่อนไหว'),
  ('chapter-02-storyboard-builder', 6, 'เรียง การ์ด ให้ เป็น ลำดับ การ ตรวจ สตอรีบอร์ด ก่อน ลงมือ ทำ', '{"kind": "story_order", "scene_title_th": "ตรวจ ก่อน ลงมือ ทำ จริง", "slots": [{"key": "s1", "label_th": "อ่าน ตั้งแต่ ต้น"}, {"key": "s2", "label_th": "ตรวจ ความ ต่อเนื่อง"}, {"key": "s3", "label_th": "กำหนด บทพูด"}, {"key": "s4", "label_th": "ตรวจ จำนวน หน้า"}], "cards": [{"key": "a", "text_th": "อ่าน เนื้อเรื่อง ตั้งแต่ ต้น จน จบ ก่อน ลงมือ ทำ จริง"}, {"key": "b", "text_th": "ตรวจ ว่า เนื้อเรื่อง ต่อเนื่อง และ ไม่ ออก นอก เรื่อง"}, {"key": "c", "text_th": "กำหนด ปริมาณ บทพูด ให้ พอดี กับ หน้า กระดาษ และ บอลลูน"}, {"key": "d", "text_th": "ตรวจ ว่า งาน จะ จบ ได้ ภายใน จำนวน หน้า ที่ กำหนด"}]}'::jsonb, 's1=a|s2=b|s3=c|s4=d', 'ข้อดี ของ สตอรีบอร์ด ช่วย ให้ อ่าน เรื่อง ตั้งแต่ ต้น จน จบ เนื้อเรื่อง ต่อเนื่อง บทพูด พอดี และ จบ ตาม จำนวน หน้า');

insert into public.ppg_game_items (game_key, order_index, prompt_th, payload, check_answer_key, explanation_th) values
  ('chapter-03-ribbon-rush', 1, 'ต้องการ แทรก ตาราง 4 คอลัมน์ 6 แถว ควร คลิก คำสั่ง ใด', '{"kind": "hotspot", "surface": "ribbon", "headline_th": "แท็บ Insert และ แท็บ Home", "groups": [{"key": "insert", "label_th": "แท็บ Insert", "hotspots": [{"key": "pictures", "label_th": "Pictures (รูปภาพ)"}, {"key": "table", "label_th": "Table (ตาราง)"}, {"key": "smartart", "label_th": "SmartArt (กราฟิก)"}, {"key": "chart", "label_th": "Chart (แผนภูมิ)"}]}, {"key": "home", "label_th": "แท็บ Home", "hotspots": [{"key": "new_slide", "label_th": "New Slide (สไลด์ ใหม่)"}, {"key": "layout", "label_th": "Layout (เค้าโครง)"}]}]}'::jsonb, 'pick=table', 'แท็บ Insert มี ปุ่ม Table ให้ ลาก เลือก จำนวน แถว และ คอลัมน์ เพื่อ แทรก ตาราง'),
  ('chapter-03-ribbon-rush', 2, 'ต้องการ เรียง ลำดับ สไลด์ ใหม่ ควร ใช้ มุมมอง ใด', '{"kind": "hotspot", "surface": "ribbon", "headline_th": "มุมมอง ใน แท็บ View", "groups": [{"key": "view", "label_th": "แท็บ View", "hotspots": [{"key": "normal", "label_th": "Normal (มุมมอง ปกติ)"}, {"key": "slide_sorter", "label_th": "Slide Sorter (ตัว เรียง ลำดับ สไลด์)"}, {"key": "reading_view", "label_th": "Reading View (มุมมอง การ อ่าน)"}, {"key": "slide_show", "label_th": "Slide Show (นำเสนอ เต็ม จอ)"}]}]}'::jsonb, 'pick=slide_sorter', 'Slide Sorter แสดง สไลด์ ทั้งหมด เป็น รูปภาพ เล็ก เรียง ลำดับ สไลด์ ใหม่ ได้ ง่าย'),
  ('chapter-03-ribbon-rush', 3, 'ต้องการ เริ่ม นำเสนอ ตั้งแต่ สไลด์ แรก ควร คลิก คำสั่ง ใด', '{"kind": "hotspot", "surface": "ribbon", "headline_th": "คำสั่ง การ นำเสนอ", "groups": [{"key": "slide_show_tab", "label_th": "แท็บ Slide Show", "hotspots": [{"key": "from_beginning", "label_th": "From Beginning (เริ่ม ตั้งแต่ สไลด์ แรก)"}, {"key": "from_current", "label_th": "From Current Slide (เริ่ม ตั้งแต่ สไลด์ ปัจจุบัน)"}, {"key": "setup_show", "label_th": "Set Up Slide Show (ตั้งค่า การ นำเสนอ)"}, {"key": "rehearse", "label_th": "Rehearse Timings (ฝึก ซ้อม กำหนด เวลา)"}]}, {"key": "keyboard", "label_th": "ทางลัด แป้นพิมพ์", "hotspots": [{"key": "key_f5", "label_th": "F5"}, {"key": "key_shift_f5", "label_th": "Shift+F5"}]}]}'::jsonb, 'pick=from_beginning', 'คลิก From Beginning ใน แท็บ Slide Show เพื่อ เริ่ม นำเสนอ จาก สไลด์ แรก'),
  ('chapter-03-ribbon-rush', 4, 'ต้องการ แก้ แบบ อักษร ให้ ทุก สไลด์ เหมือนกัน ควร ไป ที่ ใด', '{"kind": "hotspot", "surface": "ribbon", "headline_th": "แท็บ View และ แท็บ File", "groups": [{"key": "view", "label_th": "แท็บ View", "hotspots": [{"key": "slide_master", "label_th": "Slide Master (ต้นแบบ สไลด์)"}, {"key": "handout_master", "label_th": "Handout Master (ต้นแบบ เอกสาร แจก)"}, {"key": "notes_master", "label_th": "Notes Master (ต้นแบบ บันทึก ย่อ)"}]}, {"key": "file", "label_th": "แท็บ File", "hotspots": [{"key": "new_file", "label_th": "New (สร้าง ใหม่)"}, {"key": "save_file", "label_th": "Save (บันทึก)"}, {"key": "save_as", "label_th": "Save As (บันทึก เป็น)"}, {"key": "open_file", "label_th": "Open (เปิด)"}]}]}'::jsonb, 'pick=slide_master', 'Slide Master คือ ต้นแบบ ของ ทุก สไลด์ แก้ ครั้ง เดียว ช่วย ให้ แบบ อักษร สี และ ตำแหน่ง เหมือนกัน ทั้ง ชุด'),
  ('chapter-03-ribbon-rush', 5, 'ต้องการ บันทึก ไฟล์ PowerPoint เป็น ไฟล์ ใหม่ ควร เลือก คำสั่ง ใด', '{"kind": "hotspot", "surface": "ribbon", "headline_th": "แท็บ File และ แท็บ Home", "groups": [{"key": "file", "label_th": "แท็บ File", "hotspots": [{"key": "save_file", "label_th": "Save (บันทึก)"}, {"key": "save_as", "label_th": "Save As (บันทึก เป็น)"}, {"key": "open_file", "label_th": "Open (เปิด)"}, {"key": "close_file", "label_th": "Close (ปิด)"}, {"key": "recent", "label_th": "Recent (ไฟล์ ล่าสุด)"}]}, {"key": "home", "label_th": "แท็บ Home", "hotspots": [{"key": "new_slide", "label_th": "New Slide (สไลด์ ใหม่)"}, {"key": "layout", "label_th": "Layout (เค้าโครง)"}]}]}'::jsonb, 'pick=save_as', 'Save As ช่วย ให้ ตั้ง ชื่อ และ ที่เก็บ ไฟล์ ใหม่ ส่วน Save จะ บันทึก ทับ ไฟล์ เดิม'),
  ('chapter-03-ribbon-rush', 6, 'แท็บ ใด รวม ทุก แท็บ คำสั่ง ไว้ ด้วยกัน', '{"kind": "hotspot", "surface": "ribbon", "headline_th": "ส่วน ประกอบ ของ หน้าต่าง PowerPoint", "groups": [{"key": "window", "label_th": "ส่วน ประกอบ หน้าต่าง", "hotspots": [{"key": "title_bar", "label_th": "Title Bar (แถบ ชื่อ เรื่อง)"}, {"key": "menu_bar", "label_th": "Menu Bar (แถบ เมนู)"}, {"key": "ribbon", "label_th": "Ribbon / ToolBar (แถบ เครื่องมือ)"}, {"key": "status_bar", "label_th": "Status Bar (แถบ สถานะ)"}, {"key": "slide_area", "label_th": "Slide Area (พื้นที่ สไลด์)"}]}]}'::jsonb, 'pick=ribbon', 'Ribbon หรือ ToolBar เป็น แถบ เครื่องมือ ที่ รวม ทุก แท็บ คำสั่ง ไว้ ด้วยกัน');

insert into public.ppg_game_items (game_key, order_index, prompt_th, payload, check_answer_key, explanation_th) values
  ('chapter-05-object-fixer', 1, 'จับคู่ เครื่องมือ กับ ปัญหา ภาพ และ รูปร่าง บน สไลด์', '{"kind": "slide_clinic", "slide": {"title_th": "ภาพ ใน สไลด์ ลูกค้า", "lines": ["ภาพ มืด เกิน ไป จน เห็น รายละเอียด ไม่ ชัด", "ขอบ ภาพ มี ส่วน เกิน ที่ ไม่ ได้ ใช้"]}, "zones": [{"key": "z1", "label_th": "ภาพ มืด และ รายละเอียด ไม่ ชัด"}, {"key": "z2", "label_th": "มี ขอบ ภาพ เกิน ความ จำเป็น"}], "tools": [{"key": "a", "label_th": "Corrections (การ แก้ ไข)"}, {"key": "b", "label_th": "Crop (ครอบตัด)"}, {"key": "c", "label_th": "Change Picture (เปลี่ยน รูปภาพ)"}, {"key": "d", "label_th": "Shape Outline (เส้น ขอบ รูปร่าง)"}, {"key": "e", "label_th": "Send to Back (ย้าย ไป ข้าง หลัง สุด)"}]}'::jsonb, 'z1=a|z2=b', 'Corrections ช่วย ปรับ ความ สว่าง และ ความ คมชัด ส่วน Crop ซ่อน ขอบ ภาพ โดย ภาพ ยัง อยู่ ครบ'),
  ('chapter-05-object-fixer', 2, 'จับคู่ เครื่องมือ กับ ปัญหา ภาพ และ รูปร่าง บน สไลด์', '{"kind": "slide_clinic", "slide": {"title_th": "ภาพ และ ป้ายชื่อ", "lines": ["ต้องการ เปลี่ยน ภาพ เดี่ยว ให้ เป็น ชุด พร้อม ข้อความ อัตโนมัติ", "เส้น ขอบ ภาพ หนา เกิน และ ต้อง ปรับ ความ หนา"]}, "zones": [{"key": "z1", "label_th": "เปลี่ยน ภาพ เป็น Layout พร้อม ข้อความ"}, {"key": "z2", "label_th": "ปรับ เส้น ขอบ ภาพ"}], "tools": [{"key": "a", "label_th": "Picture Layout (เค้าโครง รูปภาพ)"}, {"key": "b", "label_th": "Picture Border (เส้น ขอบ รูปภาพ)"}, {"key": "c", "label_th": "Crop (ครอบตัด)"}, {"key": "d", "label_th": "Shape Fill (เติม สี รูปร่าง)"}, {"key": "e", "label_th": "Edit Points (แก้ ไข จุด)"}]}'::jsonb, 'z1=a|z2=b', 'Picture Layout เปลี่ยน ภาพ เป็น ชุด พร้อม ข้อความ ส่วน Picture Border กำหนด สี ความ หนา และ แบบ เส้น ขอบ'),
  ('chapter-05-object-fixer', 3, 'จับคู่ เครื่องมือ กับ ปัญหา ภาพ และ รูปร่าง บน สไลด์', '{"kind": "slide_clinic", "slide": {"title_th": "ป้าย โฆษณา บน สไลด์", "lines": ["รูปร่าง สี่เหลี่ยม ยัง ไม่ มี สี พื้น", "ขอบ รูปร่าง จาง เกิน ไป จน มอง ไม่ เห็น"]}, "zones": [{"key": "z1", "label_th": "เติม สี ภายใน รูปร่าง"}, {"key": "z2", "label_th": "กำหนด เส้น ขอบ รูปร่าง"}], "tools": [{"key": "a", "label_th": "Shape Fill (เติม สี รูปร่าง)"}, {"key": "b", "label_th": "Shape Outline (เส้น ขอบ รูปร่าง)"}, {"key": "c", "label_th": "Corrections (การ แก้ ไข)"}, {"key": "d", "label_th": "Bring Forward (นำ ไป ข้าง หน้า)"}, {"key": "e", "label_th": "Picture Effects (เอฟเฟกต์ รูปภาพ)"}]}'::jsonb, 'z1=a|z2=b', 'Shape Fill เติม สี ภายใน รูปร่าง ส่วน Shape Outline กำหนด สี ความ หนา และ แบบ เส้น ขอบ รูปร่าง'),
  ('chapter-05-object-fixer', 4, 'จับคู่ เครื่องมือ กับ ปัญหา ภาพ และ รูปร่าง บน สไลด์', '{"kind": "slide_clinic", "slide": {"title_th": "ป้ายชื่อ ถูก บัง", "lines": ["ข้อความ ป้ายชื่อ ถูก วงกลม บัง อยู่ ด้านหลัง", "วงกลม ต้อง อยู่ หลัง ข้อความ"]}, "zones": [{"key": "z1", "label_th": "นำ ข้อความ ขึ้น มา ข้าง หน้า"}, {"key": "z2", "label_th": "ย้าย วงกลม ไป ด้านหลัง"}], "tools": [{"key": "a", "label_th": "Bring Forward (นำ ไป ข้าง หน้า)"}, {"key": "b", "label_th": "Send to Back (ย้าย ไป ข้าง หลัง สุด)"}, {"key": "c", "label_th": "Crop (ครอบตัด)"}, {"key": "d", "label_th": "Shape Fill (เติม สี รูปร่าง)"}, {"key": "e", "label_th": "Group (จัด กลุ่ม)"}]}'::jsonb, 'z1=a|z2=b', 'Arrange มี Bring Forward นำ วัตถุ ขึ้น มา ข้าง หน้า ส่วน Send to Back ย้าย วัตถุ ไป ข้าง หลัง สุด'),
  ('chapter-05-object-fixer', 5, 'จับคู่ เครื่องมือ กับ ปัญหา ภาพ และ รูปร่าง บน สไลด์', '{"kind": "slide_clinic", "slide": {"title_th": "รูปร่าง และ กลุ่ม", "lines": ["ต้อง รวม รูปร่าง สอง ชิ้น เป็น ชิ้น เดียว เพื่อ ย้าย พร้อมกัน", "ต้อง เปลี่ยน รูปหัวใจ ให้ เป็น รูปดาว โดย ยัง คง จุด แก้ ไข"]}, "zones": [{"key": "z1", "label_th": "รวม รูปร่าง เป็น ชิ้น เดียว"}, {"key": "z2", "label_th": "เปลี่ยน รูปร่าง ที่ เลือก"}], "tools": [{"key": "a", "label_th": "Group (จัด กลุ่ม)"}, {"key": "b", "label_th": "Change Shape (เปลี่ยน รูปร่าง)"}, {"key": "c", "label_th": "Crop (ครอบตัด)"}, {"key": "d", "label_th": "Reset Picture (รีเซ็ต รูปภาพ)"}, {"key": "e", "label_th": "Shape Outline (เส้น ขอบ รูปร่าง)"}]}'::jsonb, 'z1=a|z2=b', 'Group รวม วัตถุ ให้ เป็น ชิ้น เดียว ส่วน Change Shape เปลี่ยน รูปร่าง ที่ เลือก โดย ยัง คง จุด แก้ ไข'),
  ('chapter-05-object-fixer', 6, 'จับคู่ เครื่องมือ กับ ปัญหา ภาพ และ รูปร่าง บน สไลด์', '{"kind": "slide_clinic", "slide": {"title_th": "ภาพ ประกอบ ใน สไลด์", "lines": ["ภาพ ต้อง มี เงา และ การ สะท้อน เพื่อ ให้ เข้ากับ ธีม", "ภาพ ถูก ขยาย และ เปลี่ยน โทน สี แล้ว ต้อง กลับ เหมือน เดิม"]}, "zones": [{"key": "z1", "label_th": "เพิ่ม เงา และ การ สะท้อน ให้ ภาพ"}, {"key": "z2", "label_th": "ยกเลิก การ เปลี่ยนแปลง รูปภาพ"}], "tools": [{"key": "a", "label_th": "Picture Effects (เอฟเฟกต์ รูปภาพ)"}, {"key": "b", "label_th": "Reset Picture (รีเซ็ต รูปภาพ)"}, {"key": "c", "label_th": "Crop (ครอบตัด)"}, {"key": "d", "label_th": "Shape Fill (เติม สี รูปร่าง)"}, {"key": "e", "label_th": "Bring Forward (นำ ไป ข้าง หน้า)"}]}'::jsonb, 'z1=a|z2=b', 'Picture Effects เพิ่ม เงา และ การ สะท้อน ให้ ภาพ ส่วน Reset Picture ยกเลิก การ เปลี่ยนแปลง รูปภาพ กลับ เป็น แบบ เดิม');

insert into public.ppg_game_items (game_key, order_index, prompt_th, payload, check_answer_key, explanation_th) values
  ('chapter-07-diagram-detective', 1, 'เลือก ชนิด SmartArt สำหรับ แสดง สายงาน ของ องค์กร', '{"kind": "hotspot", "surface": "smartart", "headline_th": "กลุ่ม SmartArt", "groups": [{"key": "smartart_types", "label_th": "กลุ่ม SmartArt", "hotspots": [{"key": "list", "label_th": "List (รายการ)"}, {"key": "process", "label_th": "Process (กระบวนการ)"}, {"key": "cycle", "label_th": "Cycle (วงกลม)"}, {"key": "hierarchy", "label_th": "Hierarchy (ลำดับ ขั้น)"}, {"key": "relationship", "label_th": "Relationship (ความ สัมพันธ์)"}, {"key": "matrix", "label_th": "Matrix (เมทริกซ์)"}, {"key": "pyramid", "label_th": "Pyramid (พีระมิด)"}]}]}'::jsonb, 'pick=hierarchy', 'ลำดับ ขั้น เหมาะสม กับ แผนภาพ องค์กร และ สายงาน ส่วน Cycle แสดง การ วนกลับ'),
  ('chapter-07-diagram-detective', 2, 'ต้องการ แสดง ความคิด ที่ วนกลับ ไป ยัง จุด เริ่มต้น', '{"kind": "hotspot", "surface": "smartart", "headline_th": "กลุ่ม SmartArt", "groups": [{"key": "smartart_types", "label_th": "กลุ่ม SmartArt", "hotspots": [{"key": "list", "label_th": "List (รายการ)"}, {"key": "process", "label_th": "Process (กระบวนการ)"}, {"key": "cycle", "label_th": "Cycle (วงกลม)"}, {"key": "hierarchy", "label_th": "Hierarchy (ลำดับ ขั้น)"}, {"key": "relationship", "label_th": "Relationship (ความ สัมพันธ์)"}, {"key": "matrix", "label_th": "Matrix (เมทริกซ์)"}, {"key": "pyramid", "label_th": "Pyramid (พีระมิด)"}]}]}'::jsonb, 'pick=cycle', 'Cycle แสดง ความคิด ที่ วนกลับ ไป ยัง จุด เริ่มต้น ส่วน Process แสดง ลำดับ ขั้นตอน ที่ จบ'),
  ('chapter-07-diagram-detective', 3, 'แผนภาพ องค์กร: ต้องการ เพิ่ม ตำแหน่ง ใหม่ ให้ อยู่ ใต้ ตำแหน่ง ที่ เลือก', '{"kind": "hotspot", "surface": "smartart", "headline_th": "คำสั่ง แผนภาพ องค์กร", "groups": [{"key": "org_commands", "label_th": "คำสั่ง แผนภาพ องค์กร", "hotspots": [{"key": "add_shape", "label_th": "Add Shape (เพิ่ม รูปร่าง)"}, {"key": "promote", "label_th": "Promote (เลื่อน ขึ้น)"}, {"key": "demote", "label_th": "Demote (ลด ระดับ)"}, {"key": "add_after", "label_th": "Add Shape After (เพิ่ม รูปร่าง หลังจาก)"}, {"key": "text_pane", "label_th": "Text Pane (หน้าต่าง ข้อความ)"}]}]}'::jsonb, 'pick=demote', 'Demote ทำ ให้ ตำแหน่ง ใหม่ อยู่ ใต้ ตำแหน่ง ที่ เลือก ส่วน Promote เลื่อน ขึ้น หนึ่ง ระดับ'),
  ('chapter-07-diagram-detective', 4, 'ตาราง เมนู เครื่องดื่ม ต้องการ เน้น แถว หัวตาราง ให้ แตกต่าง จาก ข้อมูล', '{"kind": "hotspot", "surface": "table", "headline_th": "แท็บ Table Design", "groups": [{"key": "table_design", "label_th": "แท็บ Table Design", "hotspots": [{"key": "header_row", "label_th": "Header Row (แถว หัวตาราง)"}, {"key": "banded_rows", "label_th": "Banded Rows (แถบ สี สลับ แถว)"}, {"key": "first_column", "label_th": "First Column (คอลัมน์ แรก)"}, {"key": "last_row", "label_th": "Last Row (แถว สุด ท้าย)"}, {"key": "shading", "label_th": "Shading (แรเงา)"}]}, {"key": "table_layout", "label_th": "แท็บ Layout", "hotspots": [{"key": "merge_cells", "label_th": "Merge Cells (ผสาน เซลล์)"}, {"key": "split_cells", "label_th": "Split Cells (แยก เซลล์)"}]}]}'::jsonb, 'pick=header_row', 'Header Row เน้น แถว หัวตาราง ให้ แตกต่าง จาก ข้อมูล และ Banded Rows ช่วย ให้ อ่าน แถว สลับ ได้ ง่าย'),
  ('chapter-07-diagram-detective', 5, 'ต้องการ รวม สอง เซลล์ หัวตาราง ให้ เป็น ช่อง เดียว', '{"kind": "hotspot", "surface": "table", "headline_th": "แท็บ Layout (เค้าโครง)", "groups": [{"key": "table_layout", "label_th": "แท็บ Layout (เค้าโครง)", "hotspots": [{"key": "merge_cells", "label_th": "Merge Cells (ผสาน เซลล์)"}, {"key": "split_cells", "label_th": "Split Cells (แยก เซลล์)"}, {"key": "insert_left", "label_th": "Insert Left (แทรก ซ้าย)"}, {"key": "insert_right", "label_th": "Insert Right (แทรก ขวา)"}, {"key": "delete_rows", "label_th": "Delete Rows (ลบ แถว)"}]}]}'::jsonb, 'pick=merge_cells', 'Merge Cells รวม สอง เซลล์ เป็น ช่อง เดียว เหมาะสม กับ หัวตาราง ที่ คร่อม หลาย คอลัมน์'),
  ('chapter-07-diagram-detective', 6, 'ต้องการ แยก เซลล์ เครื่องดื่ม หนึ่ง เซลล์ เป็น สอง คอลัมน์ ควร ใช้ คำสั่ง ใด', '{"kind": "hotspot", "surface": "table", "headline_th": "แท็บ Layout และ แท็บ Table Design", "groups": [{"key": "table_layout", "label_th": "แท็บ Layout (เค้าโครง)", "hotspots": [{"key": "merge_cells", "label_th": "Merge Cells (ผสาน เซลล์)"}, {"key": "split_cells", "label_th": "Split Cells (แยก เซลล์)"}, {"key": "insert_left", "label_th": "Insert Left (แทรก ซ้าย)"}, {"key": "insert_right", "label_th": "Insert Right (แทรก ขวา)"}, {"key": "delete_rows", "label_th": "Delete Rows (ลบ แถว)"}]}, {"key": "table_design", "label_th": "แท็บ Table Design", "hotspots": [{"key": "header_row", "label_th": "Header Row (แถว หัวตาราง)"}, {"key": "banded_rows", "label_th": "Banded Rows (แถบ สี สลับ แถว)"}, {"key": "shading", "label_th": "Shading (แรเงา)"}]}]}'::jsonb, 'pick=split_cells', 'Split Cells แยก เซลล์ หนึ่ง เป็น หลาย เซลล์ ตาม จำนวน คอลัมน์ และ แถว ที่ กำหนด');

insert into public.ppg_game_items (game_key, order_index, prompt_th, payload, check_answer_key, explanation_th) values
  ('chapter-09-presentation-day', 1, 'ต้องการ เตรียม เอกสาร สรุป หนึ่ง หน้า สำหรับ แจก ผู้ฟัง ควร เลือก สิ่ง ใด', '{"kind": "hotspot", "surface": "delivery", "headline_th": "เอกสาร ประกอบ และ มุมมอง หน้าจอ", "groups": [{"key": "documents", "label_th": "เอกสาร ประกอบ", "hotspots": [{"key": "handout", "label_th": "Handout (เอกสาร แจก)"}, {"key": "notes_page", "label_th": "Notes Page (หน้า บันทึก ย่อ)"}, {"key": "handout_master", "label_th": "Handout Master (ต้นแบบ เอกสาร แจก)"}, {"key": "notes_master", "label_th": "Notes Master (ต้นแบบ บันทึก ย่อ)"}]}, {"key": "screens", "label_th": "มุมมอง หน้าจอ", "hotspots": [{"key": "presenter_view", "label_th": "Presenter View (มุมมอง ผู้ นำเสนอ)"}, {"key": "slide_sorter", "label_th": "Slide Sorter (ตัว เรียง ลำดับ สไลด์)"}]}]}'::jsonb, 'pick=handout', 'เอกสาร แจก คือ หน้า สรุป สำหรับ ผู้ฟัง ส่วน Notes Page สำหรับ บันทึก ผู้ นำเสนอ'),
  ('chapter-09-presentation-day', 2, 'ระหว่าง นำเสนอ ต้องการ เห็น บันทึก และ สไลด์ ถัดไป ขณะ ที่ ผู้ฟัง เห็น เฉพาะ สไลด์ ปัจจุบัน', '{"kind": "hotspot", "surface": "delivery", "headline_th": "เอกสาร ประกอบ และ มุมมอง หน้าจอ", "groups": [{"key": "documents", "label_th": "เอกสาร ประกอบ", "hotspots": [{"key": "handout", "label_th": "Handout (เอกสาร แจก)"}, {"key": "notes_page", "label_th": "Notes Page (หน้า บันทึก ย่อ)"}, {"key": "handout_master", "label_th": "Handout Master (ต้นแบบ เอกสาร แจก)"}, {"key": "notes_master", "label_th": "Notes Master (ต้นแบบ บันทึก ย่อ)"}]}, {"key": "screens", "label_th": "มุมมอง หน้าจอ", "hotspots": [{"key": "presenter_view", "label_th": "Presenter View (มุมมอง ผู้ นำเสนอ)"}, {"key": "slide_sorter", "label_th": "Slide Sorter (ตัว เรียง ลำดับ สไลด์)"}]}]}'::jsonb, 'pick=presenter_view', 'Presenter View แสดง บันทึก และ สไลด์ ถัดไป สำหรับ ผู้ บรรยาย ขณะ ที่ ผู้ฟัง เห็น เฉพาะ สไลด์ ปัจจุบัน'),
  ('chapter-09-presentation-day', 3, 'ผู้ฟัง จะ เปิด ไฟล์ ภายหลัง และ ไม่ ต้อง แก้ ไข ควร ส่ง ไฟล์ รูปแบบ ใด', '{"kind": "hotspot", "surface": "delivery", "headline_th": "ไฟล์ ส่งมอบ และ การ แชร์", "groups": [{"key": "deliverables", "label_th": "ไฟล์ ส่งมอบ", "hotspots": [{"key": "pdf", "label_th": "PDF (ไฟล์ อ่าน อย่าง เดียว)"}, {"key": "pptx", "label_th": "ไฟล์ PowerPoint (แก้ ไข ได้)"}, {"key": "image", "label_th": "ไฟล์ รูปภาพ"}, {"key": "video", "label_th": "ไฟล์ วิดีโอ"}, {"key": "link", "label_th": "ลิงก์ สำหรับ เข้าร่วม ออนไลน์"}]}, {"key": "share", "label_th": "การ แชร์", "hotspots": [{"key": "share_link", "label_th": "Share Link (แชร์ ลิงก์)"}, {"key": "screen_share", "label_th": "Share Screen (แชร์ หน้า จอ)"}]}]}'::jsonb, 'pick=pdf', 'PDF เปิด ภายหลัง ได้ และ แก้ ไข ไม่ ได้ ส่วน ไฟล์ สไลด์ ที่ แก้ ไข ได้ สำหรับ ผู้ บรรยาย'),
  ('chapter-09-presentation-day', 4, 'ต้องการ ฝึก ซ้อม และ ให้ โปรแกรม บันทึก เวลา ของ แต่ละ สไลด์ ควร ใช้ คำสั่ง ใด', '{"kind": "hotspot", "surface": "delivery", "headline_th": "แท็บ Slide Show และ แท็บ View", "groups": [{"key": "slide_show", "label_th": "แท็บ Slide Show", "hotspots": [{"key": "rehearse", "label_th": "Rehearse Timings (ฝึก ซ้อม กำหนด เวลา)"}, {"key": "setup_show", "label_th": "Set Up Slide Show (ตั้งค่า การ นำเสนอ)"}, {"key": "from_beginning", "label_th": "From Beginning (เริ่ม จาก สไลด์ แรก)"}, {"key": "from_current", "label_th": "From Current Slide (เริ่ม จาก สไลด์ ปัจจุบัน)"}, {"key": "pause", "label_th": "Pause (หยุด ชั่วคราว)"}]}, {"key": "view", "label_th": "แท็บ View", "hotspots": [{"key": "notes_page", "label_th": "Notes Page (หน้า บันทึก ย่อ)"}, {"key": "presenter_view", "label_th": "Presenter View (มุมมอง ผู้ นำเสนอ)"}]}]}'::jsonb, 'pick=rehearse', 'Rehearse Timings บันทึก เวลา ที่ ใช้ ใน แต่ละ สไลด์ และ มี ปุ่ม Next Pause Repeat Previous ควบคุม การ ซ้อม'),
  ('chapter-09-presentation-day', 5, 'ต้องการ ตั้งค่า ให้ สไลด์ เปลี่ยน ตาม เวลา ที่ บันทึก ไว้ และ แสดง แบบ ผู้ บรรยาย เต็ม หน้าจอ ควร ใช้ คำสั่ง ใด', '{"kind": "hotspot", "surface": "delivery", "headline_th": "ตั้งค่า การ นำเสนอ สไลด์", "groups": [{"key": "slide_show", "label_th": "แท็บ Slide Show", "hotspots": [{"key": "setup_show", "label_th": "Set Up Slide Show (ตั้งค่า การ นำเสนอ)"}, {"key": "rehearse", "label_th": "Rehearse Timings (ฝึก ซ้อม กำหนด เวลา)"}, {"key": "from_current", "label_th": "From Current Slide (เริ่ม จาก สไลด์ ปัจจุบัน)"}]}, {"key": "delivery_options", "label_th": "ตัวเลือก การ นำเสนอ", "hotspots": [{"key": "speaker_full", "label_th": "Presented by a speaker (Full Screen)"}, {"key": "individual_window", "label_th": "Browsed by an individual (Window)"}, {"key": "kiosk_full", "label_th": "Browsed at a kiosk (Full Screen)"}, {"key": "using_timings", "label_th": "Using timings, if present (ใช้ เวลา ที่ กำหนด ไว้)"}, {"key": "manually", "label_th": "Manually (ด้วยตนเอง)"}]}]}'::jsonb, 'pick=setup_show', 'Set Up Slide Show ตั้งค่า Presented by a speaker (Full Screen) และ Using timings, if present ให้ สไลด์ เปลี่ยน ตาม เวลา ที่ บันทึก ไว้'),
  ('chapter-09-presentation-day', 6, 'ก่อน ประชุม ออนไลน์ ต้อง ส่ง ลิงก์ ให้ ผู้ เข้าร่วม ล่วงหน้า ควร เลือก ตัวเลือก ใด', '{"kind": "hotspot", "surface": "delivery", "headline_th": "ก่อน และ ระหว่าง ประชุม ออนไลน์", "groups": [{"key": "before_meeting", "label_th": "ก่อน ประชุม ออนไลน์", "hotspots": [{"key": "share_link", "label_th": "แชร์ ลิงก์"}, {"key": "rehearse_timer", "label_th": "ซ้อม กับ นาฬิกา จับเวลา"}, {"key": "prepare_handout", "label_th": "เตรียม เอกสาร แจก"}, {"key": "test_equipment", "label_th": "ตรวจ อุปกรณ์"}, {"key": "skip_rehearsal", "label_th": "ข้าม การ ซ้อม"}]}, {"key": "during_meeting", "label_th": "ระหว่าง ประชุม ออนไลน์", "hotspots": [{"key": "presenter_view", "label_th": "Presenter View (มุมมอง ผู้ นำเสนอ)"}, {"key": "screen_share", "label_th": "Share Screen (แชร์ หน้า จอ)"}, {"key": "close_early", "label_th": "ปิด การ ประชุม ก่อน กำหนด"}]}]}'::jsonb, 'pick=share_link', 'ก่อน ประชุม ออนไลน์ ต้อง เตรียม เอกสาร ซ้อม กับ นาฬิกา จับเวลา และ แชร์ ลิงก์ ให้ ผู้ เข้าร่วม');

commit;
