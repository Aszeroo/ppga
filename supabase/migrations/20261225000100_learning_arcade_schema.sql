-- ============================================================================
-- Learning Arcade MVP schema (GAME-02 backend): catalog, server-only items,
-- append-only attempts, XP reward event, RLS lockdown, and the two
-- security-definer RPCs that own game presentation and scoring.
--
-- Provisional D8/D9 defaults (owner sign-off pending; see
-- docs/plans/2026-12-21-learning-arcade-mvp.md):
--   * game templates: slide_doctor | quick_match | order_up | scenario_branch
--   * practice/challenge mode; scoring has no speed term in the MVP
--   * score = round(1000 * (0.7*accuracy + 0.2*completion + 0.1*streak_ratio))
--     with completion = 1 because submit requires every item answered
--   * stars: 3 at >=900, 2 at >=700, else 1; passed/cleared at >=600
--   * reward: +10 XP on first clear of each game, 50 XP daily cap per
--     learner on the Asia/Bangkok calendar day, event_type = 'game_clear',
--     event_ref = game_key; replays and not-cleared attempts award nothing.
--
-- Security posture:
--   * Answer keys and explanations live in ppg_game_items. Learner/anon
--     table privileges are revoked and RLS has no policies; only the
--     security-definer RPCs and service_role can read them.
--   * ppg_game_attempts is append-only from the server: no client write
--     policy and direct INSERT/UPDATE/DELETE is revoked. Learners select
--     only their own rows; teacher/admin may select for future summaries.
--   * The RPCs require an active learner session (ppg_caller_role) AND the
--     learner content gate (ppg_learner_gated). Teacher/admin, revoked
--     sessions, and ungated learners are denied the playable RPCs. The
--     availability helper also applies the caller role/gate so it cannot be
--     used as an availability oracle by ungated/revoked/unprovisioned
--     callers; teacher/admin may still evaluate it for catalog/RLS reads.
--   * Execute grants on the learner-gated RPCs (ppg_game_catalog_available,
--     ppg_game_catalog, ppg_game_start, ppg_game_submit) are for
--     authenticated only. service_role has no execute grant: it would not
--     satisfy the caller-role/gate predicates anyway (auth.uid() is null), so
--     keeping a misleading grant is avoided. Internal definer helpers remain
--     service_role-only where noted.
--   * A game is playable only while the game is published, its chapter
--     module is published, and the chapter's course is active. This mirrors
--     ppg_chapter_test_state but is independent of chapter unlock: practice
--     games do not require the chapter to be unlocked. Any unavailable game
--     (draft/archived/missing chapter/course inactive) is indistinguishable
--     from a missing game (not_found / game_not_found).
--   * The catalog RLS policy and the catalog RPC apply the same availability
--     rule plus the caller role/gate; ppg_games rows seeded by migrations stay
--     draft until a separate owner-approved publication step after D7 review.
-- ============================================================================

set search_path = public, auth;

-- ----------------------------------------------------------------------------
-- 1. Catalog.
-- ----------------------------------------------------------------------------
create table public.ppg_games (
  game_key text primary key,
  chapter_key text not null,
  template text not null,
  title_th text not null,
  description_th text not null,
  publication_state text not null default 'draft',
  order_index integer not null default 0,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ppg_games_key_check check (game_key ~ '^[a-z0-9][a-z0-9-]{2,63}$'),
  constraint ppg_games_chapter_key_check check (chapter_key ~ '^chapter-[0-9]{2}$'),
  constraint ppg_games_template_check check (template in ('slide_doctor', 'quick_match', 'order_up', 'scenario_branch')),
  constraint ppg_games_publication_state_check check (publication_state in ('draft', 'published', 'archived')),
  constraint ppg_games_order_index_check check (order_index >= 0),
  constraint ppg_games_config_object_check check (jsonb_typeof(config) = 'object'),
  constraint ppg_games_title_check check (length(btrim(title_th)) > 0),
  constraint ppg_games_description_check check (length(btrim(description_th)) > 0)
);

create index ppg_games_publication_order_idx
  on public.ppg_games (publication_state, order_index, game_key);
create index ppg_games_chapter_idx on public.ppg_games (chapter_key);

comment on table public.ppg_games is
  'Learning Arcade catalog: game_key -> chapter, reusable template, Thai title/description, publication state, order and presentation config. No client write policy; content is seeded by migrations or managed with service_role.';
comment on column public.ppg_games.template is
  'Reusable game template: slide_doctor | quick_match | order_up | scenario_branch. The server scorer validates answers against each item payload shape.';
comment on column public.ppg_games.publication_state is
  'draft | published | archived. Only published games whose chapter is published and course active are visible/playable; migrations seed draft rows until an owner-approved publication step after D7 review. Draft/archived/unavailable games answer as not_found.';

-- ----------------------------------------------------------------------------
-- 2. Server-only items (answer keys + explanations).
-- ----------------------------------------------------------------------------
create table public.ppg_game_items (
  game_key text not null references public.ppg_games (game_key) on delete cascade,
  order_index integer not null,
  prompt_th text not null,
  payload jsonb not null,
  check_answer_key text not null,
  explanation_th text not null,
  created_at timestamptz not null default now(),
  primary key (game_key, order_index),
  constraint ppg_game_items_order_index_check check (order_index between 1 and 50),
  constraint ppg_game_items_payload_object_check check (jsonb_typeof(payload) = 'object'),
  constraint ppg_game_items_prompt_check check (length(btrim(prompt_th)) > 0),
  constraint ppg_game_items_answer_check check (length(btrim(check_answer_key)) > 0),
  constraint ppg_game_items_explanation_check check (length(btrim(explanation_th)) > 0)
);

comment on table public.ppg_game_items is
  'Learning Arcade items: prompt, client-safe payload (slide/options/cards), server-only check_answer_key, and explanation_th. Answer keys/explanations are NEVER selected by a client role; ppg_game_start projects only order_index, prompt_th and payload, while ppg_game_submit returns feedback after scoring.';
comment on column public.ppg_game_items.check_answer_key is
  'Server-only answer key. Choice templates store the correct option key; order_up stores the canonical comma-joined card key order (e.g. a,b,c,d). Never projected before submit.';
comment on column public.ppg_game_items.payload is
  'Client-safe template payload. slide_doctor: {slide:{title_th,lines[]}, options:[{key,text_th}]}; quick_match: {options:[{key,text_th}]}; order_up: {cards:[{key,text_th}]} in non-answer presentation order; scenario_branch: {options:[{key,text_th}]}.';

-- ----------------------------------------------------------------------------
-- 3. Append-only attempts.
-- ----------------------------------------------------------------------------
create table public.ppg_game_attempts (
  id uuid primary key default gen_random_uuid(),
  learner_id uuid not null references auth.users (id) on delete cascade,
  game_key text not null references public.ppg_games (game_key) on delete cascade,
  mode text not null default 'practice',
  score integer not null,
  accuracy numeric not null,
  correct_count integer not null,
  total_items integer not null,
  longest_streak integer not null,
  stars integer not null,
  duration_ms integer,
  created_at timestamptz not null default now(),
  constraint ppg_game_attempts_mode_check check (mode in ('practice', 'challenge')),
  constraint ppg_game_attempts_score_check check (score between 0 and 1000),
  constraint ppg_game_attempts_accuracy_check check (accuracy >= 0 and accuracy <= 1),
  constraint ppg_game_attempts_counts_check check (
    total_items > 0 and total_items <= 50
    and correct_count >= 0 and correct_count <= total_items
    and longest_streak >= 0 and longest_streak <= total_items
  ),
  constraint ppg_game_attempts_stars_check check (stars between 1 and 3),
  constraint ppg_game_attempts_duration_check check (duration_ms is null or duration_ms >= 0)
);

create index ppg_game_attempts_learner_game_idx
  on public.ppg_game_attempts (learner_id, game_key, created_at desc);
create index ppg_game_attempts_learner_recent_idx
  on public.ppg_game_attempts (learner_id, created_at desc);
create index ppg_game_attempts_game_idx
  on public.ppg_game_attempts (game_key, created_at desc);

comment on table public.ppg_game_attempts is
  'Learning Arcade attempts: append-only, server-computed scores. No client INSERT/UPDATE/DELETE policy; only ppg_game_submit (security definer) inserts. Learners may select their own rows; teacher/admin may select for future summaries.';
comment on column public.ppg_game_attempts.accuracy is
  'Correct answers / total items (0..1), computed server-side from the answer key and stored rounded to 4 decimals.';
comment on column public.ppg_game_attempts.duration_ms is
  'Optional client-measured round duration for practice/challenge display; never used for MVP scoring and never trusted for rewards.';

-- ----------------------------------------------------------------------------
-- 4. Extend the XP ledger event type with game_clear.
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
      'early_submission',
      'game_clear'
    )
  );

comment on column public.ppg_xp_ledger.event_type is
  'PPGA #10/#76/#141 + teacher request + Phase 3 D8 provisional: the awardable events — self_check_pass (+50, legacy content), knowledge_mission_pass (+100), practical_approval (+150, legacy), final_project (+300, legacy), chapter_posttest_pass (+200), final_test_pass (+400), lesson_read (+20 once per lesson), attendance_present (+10 per attended session), attendance_early (+5 when present and early), behavior_award (+5/+10 per session), early_submission (+5 when present and work submitted early), game_clear (+10 once per arcade game, 50 XP daily cap). Research instruments award nothing.';

-- ----------------------------------------------------------------------------
-- 5. Availability rule, catalog read, RLS + table privileges.
-- ----------------------------------------------------------------------------
-- Shared availability rule: published game + published chapter module +
-- active course. Independent of chapter unlock (practice games are optional
-- and stay open even when the chapter itself is locked). Security definer so
-- the RLS policy and the RPCs do not depend on the chapter-unlock/lesson RLS
-- policies of ppg_modules/ppg_courses.
create or replace function public.ppg_game_catalog_available(p_game_key text)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1
      from public.ppg_games g
      join public.ppg_modules m on m.module_key = g.chapter_key
      join public.ppg_courses c on c.course_key = m.course_key
     where g.game_key = p_game_key
       and g.publication_state = 'published'
       and m.publication_state = 'published'
       and c.is_active
       and (
         public.ppg_caller_role() in ('teacher', 'admin')
         or (
           public.ppg_caller_role() = 'learner'
           and public.ppg_learner_gated(auth.uid())
         )
       )
  );
$$;

revoke execute on function public.ppg_game_catalog_available(text)
  from public, anon, authenticated, authenticator, supabase_auth_admin, service_role;
grant execute on function public.ppg_game_catalog_available(text)
  to authenticated;

comment on function public.ppg_game_catalog_available(text) is
  'Learning Arcade availability rule: the game row is published, its chapter module is published, the chapter''s course is active, AND the caller is an active gated learner or teacher/admin. Independent of chapter unlock. Ungated/revoked/unprovisioned/anon/service_role callers get false; the RLS policy and RPCs share this predicate.';

-- Catalog read for the learner/staff UI: the same availability rule as RLS,
-- returning catalog columns only (never items/answer keys). p_chapter_key is
-- null for the full catalog or chapter-NN for one chapter.
create or replace function public.ppg_game_catalog(p_chapter_key text default null)
returns table (
  game_key text,
  chapter_key text,
  template text,
  title_th text,
  description_th text
)
language sql
stable
security definer
set search_path = public, auth
as $$
  select g.game_key, g.chapter_key, g.template, g.title_th, g.description_th
    from public.ppg_games g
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
  'Learning Arcade catalog read: published games whose chapter is published and course active, for an active learner (gated) or teacher/admin (same predicate as ppg_game_catalog_available). Optional p_chapter_key filters to chapter-NN; rows are ordered by order_index, game_key. service_role has no execute grant because it cannot satisfy the caller predicate.';

alter table public.ppg_games enable row level security;
alter table public.ppg_game_items enable row level security;
alter table public.ppg_game_attempts enable row level security;

revoke all on table public.ppg_games from public, anon, authenticated, authenticator, supabase_auth_admin;
grant select on table public.ppg_games to authenticated;
grant all on table public.ppg_games to service_role;

revoke all on table public.ppg_game_items from public, anon, authenticated, authenticator, supabase_auth_admin;
grant all on table public.ppg_game_items to service_role;

revoke all on table public.ppg_game_attempts from public, anon, authenticated, authenticator, supabase_auth_admin;
grant select on table public.ppg_game_attempts to authenticated;
grant all on table public.ppg_game_attempts to service_role;

-- Catalog: visible only when the game is playable (published game + published
-- chapter + active course) and the caller is an active gated learner or staff.
-- A revoked session resolves ppg_caller_role() = 'none' and matches nothing.
drop policy if exists ppg_games_select on public.ppg_games;
create policy ppg_games_select on public.ppg_games
  for select
  to authenticated
  using (
    publication_state = 'published'
    and public.ppg_game_catalog_available(game_key)
  );

-- No policies on ppg_game_items: RLS denies every row; the table is only
-- read by the security-definer RPCs and service_role.
drop policy if exists ppg_game_items_select on public.ppg_game_items;

-- Attempts: own learner rows + staff read for future summaries. No write
-- policies exist; direct writes are also revoked at the privilege layer.
drop policy if exists ppg_game_attempts_select on public.ppg_game_attempts;
create policy ppg_game_attempts_select on public.ppg_game_attempts
  for select
  to authenticated
  using (
    (public.ppg_caller_role() = 'learner' and learner_id = auth.uid())
    or public.ppg_caller_role() in ('teacher', 'admin')
  );

-- ----------------------------------------------------------------------------
-- 6. Reward/read helpers shared by both RPCs (definer-internal only).
-- ----------------------------------------------------------------------------
create or replace function public.ppg_game_daily_xp(p_learner uuid)
returns integer
language sql
stable
security definer
set search_path = public, auth
as $$
  select coalesce(sum(x.amount)::int, 0)
    from public.ppg_xp_ledger x
   where x.learner_id = p_learner
     and x.event_type = 'game_clear'
     and (x.created_at at time zone 'Asia/Bangkok')::date
       = (now() at time zone 'Asia/Bangkok')::date;
$$;

revoke execute on function public.ppg_game_daily_xp(uuid)
  from public, anon, authenticated, authenticator, supabase_auth_admin;
grant execute on function public.ppg_game_daily_xp(uuid)
  to service_role;

comment on function public.ppg_game_daily_xp(uuid) is
  'Phase 3 D8 provisional: sum of game_clear XP already granted to a learner today on the Asia/Bangkok calendar day. Internal helper used by the arcade RPCs; not callable by client roles.';

-- ----------------------------------------------------------------------------
-- 7. ppg_game_start: gated learner read of a published game (no answer keys).
-- ----------------------------------------------------------------------------
create or replace function public.ppg_game_start(p_game_key text)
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
  v_best_score integer := 0;
  v_best_stars integer := 0;
  v_attempts integer := 0;
  v_daily_xp integer := 0;
  v_cleared boolean := false;
begin
  if v_uid is null then
    return jsonb_build_object('status', 'unauthorized', 'detail', 'unauthorized');
  end if;

  if v_role <> 'learner' then
    return jsonb_build_object('status', 'denied', 'detail', 'forbidden');
  end if;

  if not public.ppg_learner_gated(v_uid) then
    return jsonb_build_object('status', 'denied', 'detail', 'gate_closed');
  end if;

  if p_game_key is null or btrim(p_game_key) = '' or p_game_key !~ '^[a-z0-9][a-z0-9-]{2,63}$' then
    return jsonb_build_object('status', 'invalid_input', 'detail', 'invalid_game_key');
  end if;

  if not public.ppg_game_catalog_available(p_game_key) then
    return jsonb_build_object('status', 'not_found', 'detail', 'game_not_found');
  end if;

  select g.*
    into v_game
    from public.ppg_games g
   where g.game_key = p_game_key
     and g.publication_state = 'published';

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

  select count(*), coalesce(max(a.score), 0)
    into v_attempts, v_best_score
    from public.ppg_game_attempts a
   where a.learner_id = v_uid
     and a.game_key = p_game_key;

  if v_attempts > 0 then
    select a.stars
      into v_best_stars
      from public.ppg_game_attempts a
     where a.learner_id = v_uid
       and a.game_key = p_game_key
     order by a.score desc, a.created_at asc, a.id asc
     limit 1;
    v_best_stars := coalesce(v_best_stars, 0);
  end if;

  v_daily_xp := public.ppg_game_daily_xp(v_uid);

  select exists (
    select 1
      from public.ppg_xp_ledger x
     where x.learner_id = v_uid
       and x.event_type = 'game_clear'
       and x.event_ref = p_game_key
  ) into v_cleared;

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
    'best', jsonb_build_object('score', v_best_score, 'stars', v_best_stars),
    'attempts', v_attempts,
    'reward', jsonb_build_object(
      'xp_per_clear', 10,
      'daily_cap', 50,
      'daily_xp', v_daily_xp,
      'cleared', coalesce(v_cleared, false)
    )
  );
end;
$$;

revoke execute on function public.ppg_game_start(text)
  from public, anon, authenticator, supabase_auth_admin, service_role;
grant execute on function public.ppg_game_start(text)
  to authenticated;

comment on function public.ppg_game_start(text) is
  'Phase 3 GAME-02: gated learner start payload for a playable arcade game (published game + published chapter + active course, independent of chapter unlock). Returns the catalog row, items with client-safe payloads only (NO check_answer_key and NO explanation_th), personal best, attempt count and reward state. Teacher/admin, revoked sessions and ungated learners are denied; draft/archived games, draft/archived chapters and inactive courses answer not_found. Execute is granted to authenticated only (not service_role).';

-- ----------------------------------------------------------------------------
-- 8. ppg_game_submit: server-authoritative scoring + idempotent reward.
-- ----------------------------------------------------------------------------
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
  v_tokens text[];
  v_card_keys text[];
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
  v_choice_templates text[] := array['slide_doctor', 'quick_match', 'scenario_branch'];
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

    if v_game.template = any(v_choice_templates) then
      if not exists (
        select 1
          from jsonb_array_elements(
            case when jsonb_typeof(v_item.payload -> 'options') = 'array'
                 then v_item.payload -> 'options'
                 else '[]'::jsonb end
          ) o
         where o ->> 'key' = v_answer
      ) then
        return jsonb_build_object('ok', false, 'status', 'invalid_input', 'detail', 'invalid_answer_format');
      end if;

      v_correct_answer := v_item.check_answer_key;
      v_is_correct := (v_answer = v_correct_answer);

    elsif v_game.template = 'order_up' then
      select coalesce(array_agg(o ->> 'key'), array[]::text[])
        into v_card_keys
        from jsonb_array_elements(
          case when jsonb_typeof(v_item.payload -> 'cards') = 'array'
               then v_item.payload -> 'cards'
               else '[]'::jsonb end
        ) o;

      v_tokens := array(
        select btrim(t)
          from unnest(regexp_split_to_array(v_answer, ',')) t
      );

      if coalesce(cardinality(v_card_keys), 0) = 0
         or cardinality(v_tokens) <> cardinality(v_card_keys)
         or exists (select 1 from unnest(v_tokens) t where t = '')
         or (select count(distinct t) from unnest(v_tokens) t) <> cardinality(v_tokens)
         or exists (select 1 from unnest(v_tokens) t where not (t = any(v_card_keys)))
      then
        return jsonb_build_object('ok', false, 'status', 'invalid_input', 'detail', 'invalid_answer_format');
      end if;

      v_correct_answer := v_item.check_answer_key;
      v_is_correct := (array_to_string(v_tokens, ',') = v_correct_answer);

    else
      return jsonb_build_object('ok', false, 'status', 'error', 'detail', 'unsupported_template');
    end if;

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

comment on function public.ppg_game_submit(text, jsonb, text, integer) is
  'Phase 3 GAME-02: server-authoritative arcade scoring + idempotent reward. Requires an active gated learner and a playable game (published game + published chapter + active course, independent of chapter unlock); bounds answers to <=50 keys and <=512-char values and rejects control characters before scanning, throttles to 30 accepted attempts per learner per rolling 60s (too_many_requests/rate_limited), validates the answers object (all items, exact item keys, string values, template answer format), ignores any client score, and serializes per learner with a transaction advisory lock before reading the daily cap or writing attempts/rewards. Inserts one ppg_game_attempts row and grants +10 XP only on the first passing (>=600) clear of each game while under the 50 XP/day Asia/Bangkok cap (ledger event_type game_clear, event_ref game_key). Feedback with explanations is returned only in this post-submit response. Execute is granted to authenticated only (not service_role).';
