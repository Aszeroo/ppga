-- ============================================================================
-- Phase 0 security batch B (2026-12-21): lock down direct client writes.
--
-- 1. SEC-02: remove `ppg_profiles_update` - no client role may UPDATE profiles
--    directly (learners could rewrite consent, override, student_id,
--    must_change_password). Legitimate writes are security-definer RPCs
--    (`ppg_set_consent`, `ppg_prettest_unlock_override`, `ppg_student_edit_with_audit`,
--    `ppg_change_role`, `ppg_clear_must_change_password`) or the service role.
-- 2. SEC-03: remove the learner INSERT policy on `ppg_audit_events` (forged
--    audit trail) and the learner INSERT/UPDATE policies on Pre-Test,
--    Post-Test, retry-attempt and Survey responses (forged score/submitted_at).
--    Rows are created only by the gated `ppg_*_start` RPCs, autosaved only
--    through the definer upserts below, and submitted only by the scoring
--    definer RPCs. No DELETE policy exists anywhere.
-- 3. Rewrite `ppg_prettest_upsert`, `ppg_posttest_upsert`, `ppg_survey_upsert`
--    as security definer (learner-only, own-row, pre-submit) so removing the
--    direct UPDATE policies keeps the legitimate autosave path working.
-- ============================================================================

set search_path = public, auth;

-- ----------------------------------------------------------------------------
-- Drop direct-write policies.
-- ----------------------------------------------------------------------------
drop policy if exists ppg_profiles_update on public.ppg_profiles;
drop policy if exists ppg_audit_events_insert on public.ppg_audit_events;
drop policy if exists ppg_pretest_responses_insert on public.ppg_pretest_responses;
drop policy if exists ppg_pretest_responses_update on public.ppg_pretest_responses;
drop policy if exists ppg_posttest_responses_insert on public.ppg_posttest_responses;
drop policy if exists ppg_posttest_responses_update on public.ppg_posttest_responses;
drop policy if exists ppg_posttest_retry_update on public.ppg_posttest_retry_attempts;
drop policy if exists ppg_survey_responses_insert on public.ppg_survey_responses;
drop policy if exists ppg_survey_responses_update on public.ppg_survey_responses;

comment on table public.ppg_audit_events is
  'Phase 0 security: append-only audit stream; client INSERT/UPDATE/DELETE have no policy. Only security-definer RPCs and the service role write rows.';

-- ----------------------------------------------------------------------------
-- Autosave RPCs: security definer, learner-only, own row, pre-submit only.
-- ----------------------------------------------------------------------------
create or replace function public.ppg_prettest_upsert(p_autosave jsonb)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if public.ppg_caller_role() is distinct from 'learner' then
    raise exception 'permission_denied: ppg_prettest_upsert is learner-only';
  end if;

  update public.ppg_pretest_responses
     set autosave_state = coalesce(p_autosave, '{}'::jsonb)
   where learner_id = auth.uid()
     and submitted_at IS NULL;
end;
$$;

revoke execute on function public.ppg_prettest_upsert(jsonb)
  from public, anon, authenticator, supabase_auth_admin;
grant execute on function public.ppg_prettest_upsert(jsonb)
  to service_role, authenticated;

comment on function public.ppg_prettest_upsert(jsonb) is
  'Phase 0 security: learner-only definer autosave for the caller''s own Pre-Test row while submitted_at IS NULL; direct response writes are denied by RLS.';

create or replace function public.ppg_posttest_upsert(p_autosave jsonb)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if public.ppg_caller_role() is distinct from 'learner' then
    raise exception 'permission_denied: ppg_posttest_upsert is learner-only';
  end if;

  update public.ppg_posttest_responses
     set autosave_state = coalesce(p_autosave, '{}'::jsonb)
   where learner_id = auth.uid()
     and submitted_at IS NULL;

  if not found then
    update public.ppg_posttest_retry_attempts
       set autosave_state = coalesce(p_autosave, '{}'::jsonb)
     where learner_id = auth.uid()
       and submitted_at IS NULL
       and attempt_no = (
         select max(attempt_no) from public.ppg_posttest_retry_attempts
          where learner_id = auth.uid() and submitted_at IS NULL
       );
  end if;
end;
$$;

revoke execute on function public.ppg_posttest_upsert(jsonb)
  from public, anon, authenticator, supabase_auth_admin;
grant execute on function public.ppg_posttest_upsert(jsonb)
  to service_role, authenticated;

comment on function public.ppg_posttest_upsert(jsonb) is
  'Phase 0 security: learner-only definer autosave for the caller''s own open Final Test attempt (research row or latest open retry); direct response writes are denied by RLS.';

create or replace function public.ppg_survey_upsert(p_autosave jsonb)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if public.ppg_caller_role() is distinct from 'learner' then
    raise exception 'permission_denied: ppg_survey_upsert is learner-only';
  end if;

  update public.ppg_survey_responses
     set autosave_state = coalesce(p_autosave, '{}'::jsonb)
   where learner_id = auth.uid()
     and submitted_at IS NULL;
end;
$$;

revoke execute on function public.ppg_survey_upsert(jsonb)
  from public, anon, authenticator, supabase_auth_admin;
grant execute on function public.ppg_survey_upsert(jsonb)
  to service_role, authenticated;

comment on function public.ppg_survey_upsert(jsonb) is
  'Phase 0 security: learner-only definer autosave for the caller''s own Survey row while submitted_at IS NULL; direct response writes are denied by RLS.';
