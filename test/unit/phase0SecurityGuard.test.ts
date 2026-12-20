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
  expect(mw).toContain('sessionStateViaHttp(accessToken)')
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

test('LEARN-01: gate-state RPC, middleware state read, submit redirect, login lifetimes and page links', () => {
  const m = read('supabase/migrations/20261222000100_pretest_gate_state.sql')
  expect(m).toContain('create or replace function public.ppg_session_state()')
  expect(m).toContain('returns jsonb')
  expect(m).toContain('security definer')
  expect(m).toContain('public.ppg_caller_role()')
  expect(m).toContain("'active'")
  expect(m).toContain("'must_change_password'")
  expect(m).toContain("'consent'")
  expect(m).toContain("'override'")
  expect(m).toContain("'submitted'")
  expect(m).toContain('revoke execute on function public.ppg_session_state()')
  expect(m).toContain('grant execute on function public.ppg_session_state()')
  expect(m).toContain('to authenticated, service_role')

  const auth = read('lib/sup/auth.ts')
  expect(auth).toContain('export async function sessionStateViaHttp(accessToken: string)')
  expect(auth).toContain('/rest/v1/rpc/ppg_session_state')
  expect(auth).toContain('export async function sessionActiveViaHttp(accessToken: string)')

  const mw = read('middleware.ts')
  expect(mw).toContain('sessionStateViaHttp(accessToken)')
  expect(mw).toContain('sessionState.consent')
  expect(mw).toContain('sessionState.override')
  expect(mw).toContain('sessionState.submitted')

  const submit = read('app/api/prettest/submit/route.ts')
  expect(submit).toContain("Location: '/course'")
  expect(submit).toContain("Location: '/pre-test'")
  expect(submit).toContain("res.cookies.set('ppga_pretest_submitted', '1'")
  expect(submit).toContain("res.cookies.set('ppga_consent', '1'")
  expect(submit).toContain('maxAge: 60 * 60 * 24 * 7')
  expect(submit).toContain('NextResponse.json(result)')

  const login = read('app/api/auth/login/route.ts')
  const submittedIdx = login.indexOf("res.cookies.set('ppga_pretest_submitted', '1'")
  expect(submittedIdx).toBeGreaterThan(-1)
  const submittedBlock = login.slice(submittedIdx, submittedIdx + 260)
  expect(submittedBlock).toContain('maxAge: 60 * 60 * 24 * 7')
  expect(submittedBlock).not.toContain('maxAge: 60 * 60 * 24,')

  const preTest = read('app/[locale]/pre-test/page.tsx')
  expect(preTest).toContain('gateOpen')
  expect(preTest).toContain("t('linkCourse')")
  expect(preTest).toContain('gate.submitted || gate.override')
})
