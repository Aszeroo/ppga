-- ============================================================================
-- Phase 0 QA hardening (2026-12-21): follow-up fixes from the pre-production
-- specialist QA round.
--
-- 1. Signup hardening: ppg_profile_for_user() no longer trusts user-writable
--    raw_user_meta_data for role/consent/override/must_change_password. Role
--    comes from auth.users.role when it is one of learner|teacher|admin
--    (seeds), otherwise learner; flags default false. Provisioning finalize
--    sets the learner role + one-time flag on the profile.
-- 2. ppg_caller_role(): anon/service_role only fallback for subject-less
--    tokens, and strict same-second revocation (iat <= session_revoked_at).
-- 3. Revoked sessions fail closed on learner content reads: ppg_learner_gated
--    requires an active learner caller, and ppg_final_test_state gates on an
--    active session. Legacy read RPCs (XP summary, leaderboard, badge gallery,
--    rubric criteria) also require an active role.
-- 4. Reward helpers (ppg_grant_*) revoke execute from authenticated/anon so
--    only definer RPCs and service_role can call them.
-- 5. Answer-key columns are revoked from client SELECT on knowledge mission
--    and self-check questions; safe display columns are granted.
-- 6. ppg_submissions_insert direct-write policy dropped; private submission
--    storage policies move to ppg_caller_role() with active learner checks.
-- ============================================================================

set search_path = public, auth;

-- ----------------------------------------------------------------------------
-- 1. Signup trigger hardening + provisioning finalize profile flag.
-- ----------------------------------------------------------------------------
create or replace function public.ppg_profile_for_user()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_role public.ppg_role;
begin
  v_role := case
    when new.role in ('learner', 'teacher', 'admin') then new.role::public.ppg_role
    else 'learner'::public.ppg_role
  end;

  insert into public.ppg_profiles
    (id, student_id, full_name, role, created_at, must_change_password, consent, prettest_unlocked_override)
  select
    new.id,
    coalesce(new.raw_user_meta_data ->> 'student_id',
             split_part(new.email, '@', 1),
             new.id::text),
    coalesce(new.raw_user_meta_data ->> 'full_name', new.email),
    v_role,
    now(),
    false,
    false,
    false
  on conflict (id) do nothing;
  return new;
end;
$$;

comment on function public.ppg_profile_for_user() is
  'Phase 0 QA: materialise a profile on auth.users insert; role comes from auth.users.role (seed/bootstrap) or defaults to learner; all user-writable metadata flags are ignored (consent/override/must_change_password default false).';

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

    -- The signup trigger now ignores user-writable metadata flags; the
    -- service-role provisioning path sets the one-time flag on the profile.
    UPDATE public.ppg_profiles t
       set role = 'learner'::public.ppg_role,
           must_change_password = true
     WHERE t.id = p_target_id;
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

-- ----------------------------------------------------------------------------
-- 2. Caller role helper: strict revocation + anon/service role fallback only.
-- ----------------------------------------------------------------------------
create or replace function public.ppg_caller_role()
returns text
language sql
stable
security definer
set search_path = public, auth
as $$
  select case
    when auth.uid() is null then
      case when auth.role() in ('anon', 'service_role') then auth.role() else 'none' end
    else coalesce(
      (
        select case
          when p.session_revoked_at is not null
           and to_timestamp(coalesce(nullif(auth.jwt() ->> 'iat', '')::bigint, 0)) <= p.session_revoked_at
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
  'Phase 0 QA: profile role authority; returns none when the profile is missing, the session is revoked (JWT iat <= session_revoked_at), or a subject-less token claims a non-service/anon role.';

grant execute on function public.ppg_caller_role() to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. Active-session gates on learner content and legacy read RPCs.
-- ----------------------------------------------------------------------------
create or replace function public.ppg_learner_gated(p_learner uuid)
returns boolean
language sql
security definer
set search_path = public, auth
as $$
  select exists (
    select 1
      from public.ppg_profiles p
    where p.id = p_learner
      and public.ppg_caller_role() = 'learner'
      and (p.consent
          and (
            exists (
              select 1
                from public.ppg_pretest_responses r
               where r.learner_id = p_learner
                 and r.submitted_at is not null
            )
            or p.prettest_unlocked_override
          )
    )
  );
$$;

comment on function public.ppg_learner_gated(uuid) is
  'Phase 0 QA: gate authority - an active learner session (ppg_caller_role = learner) AND consent AND (Pre-Test submitted OR audited override). Revoked/other-role sessions fail closed.';

revoke execute on function public.ppg_learner_gated(uuid)
  from public, anon, authenticator, supabase_auth_admin;
grant execute on function public.ppg_learner_gated(uuid)
  to service_role, authenticated;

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
  if public.ppg_caller_role() not in ('learner', 'teacher', 'admin') then
    raise exception 'permission_denied: ppg_final_test_state needs an active session';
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

CREATE OR REPLACE FUNCTION public.ppg_xp_summary()
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  with v_total as (
    select coalesce(sum(x.amount)::int, 0::int) AS t
      from public.ppg_xp_ledger x
    where x.learner_id = auth.uid()
  ),
  v_level as (
    select floor(v_total.t / 100::float)::int + 1 AS level
      from v_total
  ),
  v_state as (
    select
      v_total.t,
      v_level.level,
      (v_level.level * 100 - v_total.t)::int AS xp_to_next,
      (
        (v_total.t - floor(v_total.t / 100::float)::int * 100)::int
        / 100::float * 100
      )::numeric AS progress_pct,
      coalesce(
        (select jsonb_agg(
          jsonb_build_object(
            'badge_key', b.badge_key,
            'label_th', t.label_th,
            'label_en', t.label_en,
            'event_ref', b.event_ref,
            'award_event', b.award_event
          ) ORDER BY b.awarded_at
        )::jsonb
          from public.ppg_badge_awards b
          JOIN public.ppg_badge_types t ON b.badge_key = t.badge_key
        WHERE b.learner_id = auth.uid()
        ),
        '[]'::jsonb
      ) AS badges
      from v_total, v_level
  )
  select jsonb_build_object(
    'total_xp', v_state.t,
    'level', v_state.level,
    'xp_to_next', v_state.xp_to_next,
    'progress_pct', v_state.progress_pct,
    'badges', v_state.badges
  )
  FROM v_state
  WHERE public.ppg_caller_role() IN ('learner', 'teacher', 'admin');
$function$;

CREATE OR REPLACE FUNCTION public.ppg_xp_leaderboard()
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  -- The ledger's SUM for every LEARNER (no XP yet → LEFT JOIN's COALESCE 0;
  -- the leaderboard shows ALL Learners, a not-yet-active Learner is 0 XP,
  -- Level 1, never a missing row). A teacher/admin profile is NOT a Learner
  -- row (the role filter — their XP never appears on the board either).
  with v_ledger as (
    select
      p.id AS learner_id,
      coalesce(sum(x.amount)::int, 0::int) AS total_xp
      from public.ppg_profiles p
      left join public.ppg_xp_ledger x on x.learner_id = p.id
      where p.role = 'learner'::public.ppg_role
      group by p.id
  ),
  -- The deterministic rank: XP desc, full_name asc, learner_id asc — a
  -- tie at XP breaks by name then the stable uuid (no ever flip-flip-
  -- flip-ordering). `row_number()` (the unique rank, the tie-break makes
  -- deterministic — not `dense_rank()` (the would re-tie ranks and re-
  -- introduce the flip the ticket denies).
  v_ranked as (
    select
      row_number() over (
        order by v_ledger.total_xp desc,
        p.full_name asc,
        v_ledger.learner_id asc
      ) AS rank,
      v_ledger.learner_id,
      p.full_name,
      floor(v_ledger.total_xp / 100::float)::int + 1 AS level,
      v_ledger.total_xp
      from v_ledger
      join public.ppg_profiles p on p.id = v_ledger.learner_id
  ),
  -- The CALLER's own row + the XP-to-next-rank (the rank above — the row
  -- with rank = own rank - 1 — minus own). The top learner (rank 1) gets
  -- NULL (the design choice: no one above them to overtake; the UI shows
  -- "no one above you", never a 0 XP fake gap). A CALLER not on the board
  -- (role not learner) reaches the NULLs (their own_rank/own_* never ride
  -- out). The LEFT JOIN (the would keep the row even at the top where no
  -- above row joins).
  v_own as (
    select
      r.rank,
      r.level,
      r.full_name,
      r.total_xp,
      (ab.total_xp - r.total_xp)::int AS xp_to_next_rank
      from v_ranked r
      left join v_ranked ab on ab.rank = r.rank - 1
      where r.learner_id = auth.uid()
  ),
  -- The learner-visible shape (the aggregate + the CALLER's scalars): the
  -- scalar subqueries are 0-or-1-row (v_own is at most one row — the uuid
  -- is unique) so the NULLs ride out for an off-board CALLER. The JSON
  -- keys ONLY: rows (rank, full_name, level, total_xp), own_rank,
  -- own_total_xp, own_level, own_full_name, xp_to_next_rank — no score/
  -- rubric/knowledge/pretest/posttest/winner/prize fields ever built.
  v_shape as (
    select
      (
        select coalesce(
          jsonb_agg(
            jsonb_build_object(
              'rank', r.rank,
              'full_name', r.full_name,
              'level', r.level,
              'total_xp', r.total_xp
            ) ORDER BY r.rank
          )::jsonb,
          '[]'::jsonb
        )
        from v_ranked r
      ) AS rows,
      (select rank from v_own) AS own_rank,
      (select total_xp from v_own) AS own_total_xp,
      (select level from v_own) AS own_level,
      (select full_name from v_own) AS own_full_name,
      (select xp_to_next_rank from v_own) AS xp_to_next_rank
  )
  select jsonb_build_object(
    'rows', v_shape.rows,
    'own_rank', v_shape.own_rank,
    'own_total_xp', v_shape.own_total_xp,
    'own_level', v_shape.own_level,
    'own_full_name', v_shape.own_full_name,
    'xp_to_next_rank', v_shape.xp_to_next_rank
  )
  from v_shape
  where public.ppg_caller_role() in ('learner', 'teacher', 'admin');
$function$;

CREATE OR REPLACE FUNCTION public.ppg_badge_gallery()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'badge_key', t.badge_key,
        'label_th', t.label_th,
        'label_en', t.label_en,
        'criteria_th', t.award_rule_th,
        'criteria_en', t.award_rule_en,
        'award_event', t.award_event,
        'earned', coalesce(b.earned, false),
        'event_ref', b.event_ref
      ) ORDER BY t.badge_key
    )::jsonb,
    '[]'::jsonb
  )
  FROM public.ppg_badge_types t
  LEFT JOIN LATERAL (
    select true earned, a.event_ref
    FROM public.ppg_badge_awards a
    WHERE a.learner_id = auth.uid()
      AND a.badge_key = t.badge_key
  ) b ON TRUE
  WHERE public.ppg_caller_role() IN ('learner', 'teacher', 'admin');
$function$;

CREATE OR REPLACE FUNCTION public.ppg_read_rubric_criteria()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when public.ppg_caller_role() in ('learner', 'teacher', 'admin') then jsonb_build_object(
    'criteria', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'criterion_key', c.criterion_key,
            'ordinal', c.ordinal,
            'label_th', c.label_th,
            'label_en', c.label_en
          ) ORDER BY c.ordinal asc
        )::jsonb,
        '[]'::jsonb
      )
      from public.ppg_rubric_criteria c
    ),
    'descriptors', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'criterion_key', d.criterion_key,
            'score_band', d.score_band,
            'descriptor_th', d.descriptor_th,
            'descriptor_en', d.descriptor_en
          ) ORDER BY d.criterion_key asc, d.score_band asc
        )::jsonb,
        '[]'::jsonb
      )
      from public.ppg_rub_descriptors d
    )
  ) else null end;
$function$;

-- ----------------------------------------------------------------------------
-- 4. Reward helpers are definer/service-only.
-- ----------------------------------------------------------------------------
revoke execute on function public.ppg_grant_xp(uuid, text, text, integer) from public, anon, authenticated, authenticator, supabase_auth_admin;
grant execute on function public.ppg_grant_xp(uuid, text, text, integer) to service_role;
revoke execute on function public.ppg_grant_badge(uuid, text, text, text) from public, anon, authenticated, authenticator, supabase_auth_admin;
grant execute on function public.ppg_grant_badge(uuid, text, text, text) to service_role;
revoke execute on function public.ppg_grant_chapter_rewards(uuid, text, integer, integer) from public, anon, authenticated, authenticator, supabase_auth_admin;
grant execute on function public.ppg_grant_chapter_rewards(uuid, text, integer, integer) to service_role;
revoke execute on function public.ppg_grant_final_test_reward(uuid, text) from public, anon, authenticated, authenticator, supabase_auth_admin;
grant execute on function public.ppg_grant_final_test_reward(uuid, text) to service_role;
revoke execute on function public.ppg_practical_award_xp(uuid, text) from public, anon, authenticated, authenticator, supabase_auth_admin;
grant execute on function public.ppg_practical_award_xp(uuid, text) to service_role;

-- ----------------------------------------------------------------------------
-- 5. Answer-key columns revoked from client SELECT.
-- ----------------------------------------------------------------------------
revoke select on public.ppg_knowledge_mission_questions from anon, authenticated;
grant select (module_key, order_index, option_key, prompt_th, prompt_en, option_th, option_en)
  on public.ppg_knowledge_mission_questions to authenticated;

revoke select on public.ppg_self_check_questions from anon, authenticated;
grant select (lesson_key, order_index, option_key, prompt_th, prompt_en, option_th, option_en)
  on public.ppg_self_check_questions to authenticated;

-- ----------------------------------------------------------------------------
-- 6. Direct submission writes + storage policy hardening.
-- ----------------------------------------------------------------------------
drop policy if exists ppg_submissions_insert on public.ppg_submissions;

drop policy if exists ppg_submissions_read on storage.objects;
create policy ppg_submissions_read on storage.objects
  for select
  using (
    bucket_id = 'ppg-submissions'
    and (
      (public.ppg_caller_role() = 'learner' and split_part(name, '/', 2) = auth.uid()::text)
      or public.ppg_caller_role() in ('teacher', 'admin')
    )
  );

drop policy if exists ppg_submissions_write_own_prefix on storage.objects;
create policy ppg_submissions_write_own_prefix on storage.objects
  for insert
  with check (
    bucket_id = 'ppg-submissions'
    and public.ppg_caller_role() = 'learner'
    and split_part(name, '/', 2) = auth.uid()::text
  );
