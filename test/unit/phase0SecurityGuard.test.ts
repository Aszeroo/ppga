import { test, expect } from 'vitest'

import { readFileSync } from 'node:fs'

const base = process.cwd()
const read = (file: string) => readFileSync(`${base}/${file}`, 'utf8')

test('role/session migration defines the profile-role authority and fail-closed sentinel', () => {
  const m = read('supabase/migrations/20261221000100_role_session_authority.sql')
  expect(m).toContain('add column if not exists session_revoked_at timestamptz')
  expect(m).toContain('create or replace function public.ppg_caller_role()')
  expect(m).toContain("then 'none'")
  expect(m).toContain("public.ppg_caller_role() in ('learner', 'teacher', 'admin')")
  expect(m).toContain('self_change_denied')
  expect(m).toContain("set role = p_new_role::text")
  expect(m).toContain("delete from auth.refresh_tokens where user_id = p_target_id::text")
  expect(m).toContain("set session_revoked_at = date_trunc('second', now())")
  expect(m).toContain('ppg_clear_must_change_password')
  // every generated policy/function replacement uses the helper.
  expect(m).toContain('public.ppg_caller_role()')
})

test('write-hardening migration drops direct client writes and keeps autosave definer-only', () => {
  const m = read('supabase/migrations/20261221000200_rls_write_hardening.sql')
  for (const policy of [
    'ppg_profiles_update',
    'ppg_audit_events_insert',
    'ppg_pretest_responses_insert',
    'ppg_pretest_responses_update',
    'ppg_posttest_responses_insert',
    'ppg_posttest_responses_update',
    'ppg_posttest_retry_update',
    'ppg_survey_responses_insert',
    'ppg_survey_responses_update',
  ]) {
    expect(m.includes(`drop policy if exists ${policy}`)).toBe(true)
  }
  expect(m).toContain('create or replace function public.ppg_prettest_upsert')
  expect(m).toContain('create or replace function public.ppg_posttest_upsert')
  expect(m).toContain('create or replace function public.ppg_survey_upsert')
  expect(m.match(/security definer/g)?.length).toBeGreaterThanOrEqual(3)
})

test('app wiring: middleware uses canonical paths, includes dotted routes, and checks session validity', () => {
  const mw = read('middleware.ts')
  expect(mw).toContain("import { canonicalPath, isPublicAssetPath, legacyLocaleRedirect } from './lib/routePath'")
  expect(mw).toContain('sessionActiveViaHttp(accessToken)')
  expect(mw).toContain('clearAllCookies')
  expect(mw).toContain('session_revoked')
  expect(mw).toContain('publicApiPaths')
  expect(mw).toContain("matcher: '/((?!_next(?:/|$)|trfc(?:/|$)).*)'")
  expect(mw).not.toContain('.*\\\\.')

  const layout = read('app/[locale]/layout.tsx')
  expect(layout).toContain('notFound()')
  expect(layout).toContain('routeLocale')

  const change = read('app/api/auth/change-password/route.ts')
  expect(change).toContain("sup.rpc('ppg_session_valid')")
  expect(change).toContain("ppg_clear_must_change_password")
  expect(change).toContain('createSupabaseServerClient')
  expect(change).not.toContain("update({ must_change_password: false })")

  const login = read('app/api/auth/login/route.ts')
  expect(login).toContain("select('role, must_change_password, consent, prettest_unlocked_override')")
  expect(login).toContain('const profileRole = gateRows?.[0]?.role')

  const provision = read('lib/sup/provision.ts')
  expect(provision).toContain('provisionGate')
  expect(provision).not.toContain("claims?.role")
})
