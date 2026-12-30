import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { NextRequest } from 'next/server'

import middleware from '../../middleware'
import type { SessionState } from '../../lib/sup/auth'

const realFetch = globalThis.fetch

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUP_URL = 'https://example.supabase.co'
  process.env.NEXT_PUBLIC_SUP_ANON_KEY = 'anon-key'
})

afterEach(() => {
  vi.unstubAllGlobals()
  globalThis.fetch = realFetch
})

/** A raw JWT-shaped session cookie with a far-future exp (so the refresh guard
 * never trades it); carries only the UI-only role claim, like a real login. */
function sessionToken(role = 'learner'): string {
  const payload = Buffer.from(
    JSON.stringify({ role, exp: 4102444800, iat: 4102444700 }),
  ).toString('base64url')
  return `eyJhbGciOiJIUzI1NiJ9.${payload}.sig`
}

function makeRequest(pathname: string, cookies: Record<string, string> = {}): NextRequest {
  const cookie = Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join('; ')
  return new NextRequest(`http://127.0.0.1:3000${pathname}`, {
    headers: cookie ? { cookie } : {},
  })
}

const learnerState = (overrides: Partial<SessionState> = {}): SessionState => ({
  active: true,
  role: 'learner',
  must_change_password: false,
  consent: true,
  override: false,
  submitted: false,
  ...overrides,
})

function mockState(state: SessionState | null) {
  const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
    if (String(input).includes('/rest/v1/rpc/ppg_session_state')) {
      if (state === null) return new Response('down', { status: 500 })
      return new Response(JSON.stringify(state), { status: 200 })
    }
    return new Response('unexpected', { status: 500 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const locationPath = (res: Response) => {
  const location = res.headers.get('location')
  return location ? new URL(location).pathname : null
}

const rewrittenPath = (res: Response) => {
  const rewrite = res.headers.get('x-middleware-rewrite')
  return rewrite ? new URL(rewrite).pathname : null
}

test('LEARN-01: DB submitted state opens /course with no gate cookies (expired cookie cannot re-gate)', async () => {
  const fetchMock = mockState(learnerState({ submitted: true }))
  const res = await middleware(
    makeRequest('/course', { ppga_session: sessionToken() }),
  )
  expect(res.status).toBe(200)
  expect(locationPath(res)).toBeNull()
  expect(rewrittenPath(res)).toBe('/th/course')
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(String(fetchMock.mock.calls[0][0])).toContain('/rest/v1/rpc/ppg_session_state')
})

test('LEARN-01: a stale submitted cookie cannot override the DB (unsubmitted redirects to /pre-test)', async () => {
  mockState(learnerState({ submitted: false }))
  const res = await middleware(
    makeRequest('/course', {
      ppga_session: sessionToken(),
      ppga_consent: '1',
      ppga_pretest_submitted: '1',
    }),
  )
  expect(locationPath(res)).toBe('/pre-test')
})

test('LEARN-01: DB admin override opens /course on the next request without cookie flags', async () => {
  mockState(learnerState({ override: true, submitted: false }))
  const res = await middleware(
    makeRequest('/course', { ppga_session: sessionToken() }),
  )
  expect(locationPath(res)).toBeNull()
  expect(rewrittenPath(res)).toBe('/th/course')
})

test('LEARN-01: DB consent revocation wins over a stale consent cookie on /pre-test', async () => {
  mockState(learnerState({ consent: false }))
  const res = await middleware(
    makeRequest('/pre-test', {
      ppga_session: sessionToken(),
      ppga_consent: '1',
    }),
  )
  expect(locationPath(res)).toBe('/')
})

test('LEARN-01: DB must-change flag wins over a stale cookie in both directions', async () => {
  mockState(learnerState({ must_change_password: true, submitted: true }))
  const forced = await middleware(
    makeRequest('/course', { ppga_session: sessionToken() }),
  )
  expect(locationPath(forced)).toBe('/change-password')

  mockState(learnerState({ must_change_password: false, submitted: true }))
  const cleared = await middleware(
    makeRequest('/course', {
      ppga_session: sessionToken(),
      ppga_must_change_password: '1',
    }),
  )
  expect(locationPath(cleared)).toBeNull()
  expect(rewrittenPath(cleared)).toBe('/th/course')
})

test('LEARN-01: revoked session (active=false) redirects pages and 401s APIs', async () => {
  mockState({ ...learnerState({ submitted: true }), active: false, role: 'none' })
  const pageRes = await middleware(
    makeRequest('/course', { ppga_session: sessionToken() }),
  )
  expect(locationPath(pageRes)).toBe('/login')
  expect(pageRes.headers.get('set-cookie') ?? '').toContain('ppga_session=;')

  mockState({ ...learnerState({ submitted: true }), active: false, role: 'none' })
  const apiRes = await middleware(
    makeRequest('/api/submissions', { ppga_session: sessionToken() }),
  )
  expect(apiRes.status).toBe(401)
  await expect(apiRes.json()).resolves.toMatchObject({ ok: false, detail: 'session_revoked' })
})

test('LEARN-01: transient RPC failure falls back to the cookie flags', async () => {
  mockState(null)
  const open = await middleware(
    makeRequest('/course', {
      ppga_session: sessionToken(),
      ppga_consent: '1',
      ppga_pretest_submitted: '1',
    }),
  )
  expect(locationPath(open)).toBeNull()
  expect(rewrittenPath(open)).toBe('/th/course')

  mockState(null)
  const gated = await middleware(
    makeRequest('/course', {
      ppga_session: sessionToken(),
      ppga_consent: '1',
    }),
  )
  expect(locationPath(gated)).toBe('/pre-test')
})

test('QA: stale must-change cookies and a missing cookie follow the fresh DB must-change state', async () => {
  // Stale cookie says 1, DB says false: the consent gate still runs.
  mockState(learnerState({ must_change_password: false, consent: false, submitted: false }))
  const course = await middleware(
    makeRequest('/course', {
      ppga_session: sessionToken(),
      ppga_must_change_password: '1',
    }),
  )
  expect(locationPath(course)).toBe('/')

  // DB says true (unconsented learner) with no must-change cookie:
  // /course goes to /change-password, and /change-password itself renders
  // (the consent gate must not redirect it to / in a loop).
  mockState(learnerState({ must_change_password: true, consent: false, submitted: false }))
  const forced = await middleware(
    makeRequest('/change-password', { ppga_session: sessionToken() }),
  )
  expect(locationPath(forced)).toBeNull()
  expect(rewrittenPath(forced)).toBe('/th/change-password')

  mockState(learnerState({ must_change_password: true, consent: false, submitted: false }))
  const redirected = await middleware(
    makeRequest('/course', { ppga_session: sessionToken() }),
  )
  expect(locationPath(redirected)).toBe('/change-password')
})

test('QA: admin paths enforce the DB role before rendering (admin only users/audit/publication; staff export/provisioning)', async () => {
  mockState(learnerState({ role: 'teacher', consent: true, submitted: true }))
  const teacherUsers = await middleware(
    makeRequest('/admin/users', { ppga_session: sessionToken('teacher') }),
  )
  expect(locationPath(teacherUsers)).toBe('/')

  mockState(learnerState({ role: 'teacher', consent: true, submitted: true }))
  const teacherExport = await middleware(
    makeRequest('/admin/export', { ppga_session: sessionToken('teacher') }),
  )
  expect(locationPath(teacherExport)).toBeNull()
  expect(rewrittenPath(teacherExport)).toBe('/th/admin/export')

  mockState(learnerState({ role: 'learner', consent: true, submitted: true }))
  const learnerExport = await middleware(
    makeRequest('/admin/export', { ppga_session: sessionToken('learner') }),
  )
  expect(locationPath(learnerExport)).toBe('/')

  mockState(learnerState({ role: 'admin', consent: false, submitted: false }))
  const adminUsers = await middleware(
    makeRequest('/admin/users', { ppga_session: sessionToken('admin') }),
  )
  expect(locationPath(adminUsers)).toBeNull()
  expect(rewrittenPath(adminUsers)).toBe('/th/admin/users')
})

test('admin preview paths are admin-only: teacher/learner redirect home, anonymous goes to login, admin renders', async () => {
  const anon = await middleware(makeRequest('/admin/arcade'))
  expect(locationPath(anon)).toBe('/login')

  mockState(learnerState({ role: 'teacher', consent: true, submitted: true }))
  const teacher = await middleware(
    makeRequest('/admin/arcade', { ppga_session: sessionToken('teacher') }),
  )
  expect(locationPath(teacher)).toBe('/')

  mockState(learnerState({ role: 'learner', consent: true, submitted: true }))
  const learner = await middleware(
    makeRequest('/admin/arcade/chapter-04-text-doctor', { ppga_session: sessionToken('learner') }),
  )
  expect(locationPath(learner)).toBe('/')

  mockState(learnerState({ role: 'admin', consent: false, submitted: false }))
  const admin = await middleware(
    makeRequest('/admin/arcade', { ppga_session: sessionToken('admin') }),
  )
  expect(locationPath(admin)).toBeNull()
  expect(rewrittenPath(admin)).toBe('/th/admin/arcade')

  mockState(learnerState({ role: 'admin', consent: false, submitted: false }))
  const adminGame = await middleware(
    makeRequest('/admin/arcade/chapter-04-text-doctor', { ppga_session: sessionToken('admin') }),
  )
  expect(locationPath(adminGame)).toBeNull()
  expect(rewrittenPath(adminGame)).toBe('/th/admin/arcade/chapter-04-text-doctor')
})

test('ADMIN-06 D3: /health requires a session for anonymous callers and renders for a signed-in learner', async () => {
  const anon = await middleware(makeRequest('/health'))
  expect(locationPath(anon)).toBe('/login')

  mockState(learnerState({ consent: true, submitted: true }))
  const signedIn = await middleware(
    makeRequest('/health', { ppga_session: sessionToken() }),
  )
  expect(locationPath(signedIn)).toBeNull()
  expect(rewrittenPath(signedIn)).toBe('/th/health')
})

test('QA: stale-invalidated refresh clears every gate/session cookie with a no-store redirect', async () => {
  const payload = Buffer.from(
    JSON.stringify({ role: 'learner', exp: 4102444800, iat: 4102444700, sub: '11111111-1111-1111-1111-111111111111' }),
  ).toString('base64url')
  const accessToken = `eyJhbGciOiJIUzI1NiJ9.${payload}.sig`
  const bundle = JSON.stringify({
    current_version: '1',
    access_token: accessToken,
    refresh_token: 'spent-refresh',
    expires_at: 1,
  })
  const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/rest/v1/rpc/ppg_session_state')) {
      return new Response(JSON.stringify(learnerState({ submitted: true })), { status: 200 })
    }
    if (url.includes('/auth/v1/token?grant_type=refresh_token')) {
      return new Response('invalid_grant', { status: 400 })
    }
    return new Response('unexpected', { status: 500 })
  })
  vi.stubGlobal('fetch', fetchMock)

  const res = await middleware(
    makeRequest('/course', {
      ppga_session: encodeURIComponent(bundle),
      ppga_refresh: 'spent-refresh',
      ppga_consent: '1',
      ppga_pretest_unlocked: '1',
      ppga_pretest_submitted: '1',
      ppga_must_change_password: '1',
    }),
  )
  expect(locationPath(res)).toBe('/login')
  expect(res.status).toBe(307)
  expect(res.headers.get('cache-control')).toBe('private, no-store')
  const setCookie = res.headers.get('set-cookie') ?? ''
  for (const name of [
    'ppga_session',
    'ppga_refresh',
    'ppga_consent',
    'ppga_pretest_unlocked',
    'ppga_pretest_submitted',
    'ppga_must_change_password',
  ]) {
    expect(setCookie, name).toContain(`${name}=;`)
  }
})

test('QA: stale-session rotation on a non-canonical page path returns the canonical 308 with rotated cookies', async () => {
  const payload = Buffer.from(
    JSON.stringify({ role: 'learner', exp: 1, iat: 1 }),
  ).toString('base64url')
  const staleAccess = `eyJhbGciOiJIUzI1NiJ9.${payload}.sig`
  const bundle = JSON.stringify({
    current_version: '1',
    access_token: staleAccess,
    refresh_token: 'old-refresh',
    expires_at: 1,
  })
  const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/rest/v1/rpc/ppg_session_state')) {
      return new Response(JSON.stringify(learnerState({ submitted: true })), { status: 200 })
    }
    if (url.includes('/auth/v1/token?grant_type=refresh_token')) {
      return new Response(
        JSON.stringify({
          access_token: 'new-access-token',
          refresh_token: 'new-refresh',
          expires_at: 4102444800,
          user: { id: 'user-1' },
        }),
        { status: 200 },
      )
    }
    return new Response('unexpected', { status: 500 })
  })
  vi.stubGlobal('fetch', fetchMock)

  const res = await middleware(
    makeRequest('/Course/', {
      ppga_session: encodeURIComponent(bundle),
      ppga_refresh: 'old-refresh',
    }),
  )
  expect(res.status).toBe(308)
  expect(locationPath(res)).toBe('/course')
  expect(rewrittenPath(res)).toBeNull()
  expect(res.headers.get('cache-control')).toBe('private, no-store')
  expect(res.headers.get('content-security-policy')).toContain("default-src 'self'")
  const setCookie = res.headers.get('set-cookie') ?? ''
  expect(setCookie).toContain('ppga_refresh=new-refresh')
  expect(setCookie).toContain('ppga_session=')
  expect(setCookie).toContain('new-access-token')
})

test('QA: non-canonical API paths redirect 308 to canonical with security headers and private no-store', async () => {
  const cases: Array<[string, string]> = [
    ['/API/health', '/api/health'],
    ['/API/admin/users', '/api/admin/users'],
    ['/API/submissions', '/api/submissions'],
    ['/api/health/', '/api/health'],
  ]
  for (const [path, target] of cases) {
    const res = await middleware(makeRequest(path))
    expect(res.status, path).toBe(308)
    expect(locationPath(res), path).toBe(target)
    expect(rewrittenPath(res), path).toBeNull()
    expect(res.headers.get('cache-control'), path).toBe('private, no-store')
    expect(res.headers.get('content-security-policy'), path).toContain("default-src 'self'")
    expect(res.headers.get('x-content-type-options'), path).toBe('nosniff')
    expect(res.headers.get('x-frame-options'), path).toBe('DENY')
  }
})

test('QA: trailing slash on a signed-in page path gets the canonical 308 with headers', async () => {
  mockState(learnerState({ submitted: true }))
  const res = await middleware(
    makeRequest('/Course/', { ppga_session: sessionToken() }),
  )
  expect(res.status).toBe(308)
  expect(locationPath(res)).toBe('/course')
  expect(rewrittenPath(res)).toBeNull()
  expect(res.headers.get('cache-control')).toBe('private, no-store')
  expect(res.headers.get('content-security-policy')).toContain("default-src 'self'")
})

test('Learning Arcade lobby /arcade: anon -> /login, learner gates, open gate and staff passes', async () => {
  // Anonymous callers never reach the lobby.
  const anon = await middleware(makeRequest('/arcade'))
  expect(locationPath(anon)).toBe('/login')

  // Unconsented learner: back to the dashboard explanation.
  mockState(learnerState({ consent: false, submitted: false, override: false }))
  const noConsent = await middleware(
    makeRequest('/arcade', { ppga_session: sessionToken() }),
  )
  expect(locationPath(noConsent)).toBe('/')

  // Consented but Pre-Test still pending: the Pre-Test gate.
  mockState(learnerState({ consent: true, submitted: false, override: false }))
  const pretestPending = await middleware(
    makeRequest('/arcade', { ppga_session: sessionToken() }),
  )
  expect(locationPath(pretestPending)).toBe('/pre-test')

  // A stale submitted cookie cannot bypass the fresh DB state.
  mockState(learnerState({ consent: true, submitted: false, override: false }))
  const staleCookie = await middleware(
    makeRequest('/arcade', {
      ppga_session: sessionToken(),
      ppga_consent: '1',
      ppga_pretest_submitted: '1',
    }),
  )
  expect(locationPath(staleCookie)).toBe('/pre-test')

  // Submitted Pre-Test opens the lobby.
  mockState(learnerState({ consent: true, submitted: true }))
  const submitted = await middleware(
    makeRequest('/arcade', { ppga_session: sessionToken() }),
  )
  expect(locationPath(submitted)).toBeNull()
  expect(rewrittenPath(submitted)).toBe('/th/arcade')

  // Audited override opens the lobby too.
  mockState(learnerState({ consent: true, override: true, submitted: false }))
  const override = await middleware(
    makeRequest('/arcade', { ppga_session: sessionToken() }),
  )
  expect(locationPath(override)).toBeNull()
  expect(rewrittenPath(override)).toBe('/th/arcade')

  // Staff pass the learner gate and reach the page (which renders the Thai
  // staff surface).
  mockState(learnerState({ role: 'teacher', consent: false, submitted: false }))
  const teacher = await middleware(
    makeRequest('/arcade', { ppga_session: sessionToken('teacher') }),
  )
  expect(locationPath(teacher)).toBeNull()
  expect(rewrittenPath(teacher)).toBe('/th/arcade')

  mockState(learnerState({ role: 'admin', consent: false, submitted: false }))
  const admin = await middleware(
    makeRequest('/arcade', { ppga_session: sessionToken('admin') }),
  )
  expect(locationPath(admin)).toBeNull()
  expect(rewrittenPath(admin)).toBe('/th/arcade')
})
