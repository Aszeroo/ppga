-- ============================================================================
-- Phase 0 LEARN-01 (2026-12-22): one-call session + Pre-Test gate state.
--
-- The middleware used to trust login-time gate cookies (24h submitted cookie
-- against a 7-day session) and only a cookie/JWT role claim, so a learner was
-- re-gated after a day and an admin consent/override change waited for a
-- re-login. `ppg_session_state()` returns everything the guard needs in ONE
-- call for the caller: active session, profile role, must-change flag,
-- consent, Pre-Test override and submitted state.
--
-- `active` rides `ppg_caller_role()` (profile role + session_revoked_at), so
-- a revoked session fails closed exactly like `ppg_session_valid()`, which
-- stays intact for the existing route callers. Inactive/anonymous/service
-- callers get `active = false` and every flag false — no profile or response
-- row is ever read for them.
-- ============================================================================

set search_path = public, auth;

create or replace function public.ppg_session_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_role text := public.ppg_caller_role();
  v_active boolean;
  v_must_change boolean := false;
  v_consent boolean := false;
  v_override boolean := false;
  v_submitted boolean := false;
begin
  v_active := v_uid is not null and v_role in ('learner', 'teacher', 'admin');

  if v_active then
    select
      coalesce(p.must_change_password, false),
      coalesce(p.consent, false),
      coalesce(p.prettest_unlocked_override, false)
      into v_must_change, v_consent, v_override
      from public.ppg_profiles p
     where p.id = v_uid;

    -- SELECT INTO leaves the targets NULL when the profile vanished between
    -- the role read and this read; coalesce back to the safe false values.
    v_must_change := coalesce(v_must_change, false);
    v_consent := coalesce(v_consent, false);
    v_override := coalesce(v_override, false);

    select exists (
      select 1
        from public.ppg_pretest_responses r
       where r.learner_id = v_uid
         and r.submitted_at is not null
    ) into v_submitted;
    v_submitted := coalesce(v_submitted, false);
  end if;

  return jsonb_build_object(
    'active', v_active,
    'role', v_role,
    'must_change_password', v_must_change,
    'consent', v_consent,
    'override', v_override,
    'submitted', v_submitted
  );
end;
$$;

comment on function public.ppg_session_state() is
  'Phase 0 LEARN-01: one-call session + Pre-Test gate state for middleware (active via ppg_caller_role, role, must_change_password, consent, override, submitted). Inactive/anonymous/service callers get active=false and all flags false; no profile or response row is leaked.';

revoke execute on function public.ppg_session_state()
  from public, anon, authenticator, supabase_auth_admin;
grant execute on function public.ppg_session_state()
  to authenticated, service_role;
