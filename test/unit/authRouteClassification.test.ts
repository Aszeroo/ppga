import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const mocks = vi.hoisted(() => ({
  signIn: vi.fn(),
  changePassword: vi.fn(),
  audit: vi.fn(),
  sessionClient: vi.fn(),
}))

vi.mock('../../lib/sup/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/sup/auth')>()
  return {
    ...actual,
    createSupaSessionClientForRoute: (...args: unknown[]) => mocks.sessionClient(...args),
    changePasswordViaSupaHttp: (...args: unknown[]) => mocks.changePassword(...args),
  }
})

vi.mock('../../lib/authGuard', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/authGuard')>()
  return {
    ...actual,
    auditAuthEvent: (...args: unknown[]) => mocks.audit(...args),
  }
})

import { NextRequest } from 'next/server'

import { POST as loginPost } from '../../app/api/auth/login/route'
import { POST as changePasswordPost } from '../../app/api/auth/change-password/route'

function postJson(path: string, body: unknown) {
  return new NextRequest(`http://127.0.0.1:3000${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

function tokenFor(sub: string): string {
  const payload = Buffer.from(JSON.stringify({ sub })).toString('base64url')
  return `eyJhbGciOiJIUzI1NiJ9.${payload}.sig`
}

function mockChangeSession(sub: string) {
  mocks.sessionClient.mockResolvedValue({
    auth: {
      getSession: async () => ({
        data: {
          session: {
            access_token: tokenFor(sub),
            user: { email: '64110001@ppga.local' },
          },
        },
      }),
    },
    rpc: async (name: string) =>
      name === 'ppg_session_valid' ? { data: true, error: null } : { data: null, error: null },
  })
}

beforeEach(() => {
  delete process.env.PPGA_ALLOWED_ORIGINS
  mocks.signIn.mockReset()
  mocks.changePassword.mockReset()
  mocks.audit.mockReset()
  mocks.sessionClient.mockReset()
  mocks.sessionClient.mockResolvedValue({ auth: { signInWithPassword: mocks.signIn } })
})

afterEach(() => {
  vi.restoreAllMocks()
})

test('login credential errors return 401 invalid_credentials and audit/record the failure', async () => {
  mocks.signIn.mockResolvedValue({
    data: null,
    error: { status: 400, code: 'invalid_credentials', message: 'Invalid login credentials' },
  })
  const res = await loginPost(
    postJson('/api/auth/login', { identifier: 'learner01', password: 'wrong-password-1' }),
  )
  expect(res.status).toBe(401)
  expect(res.headers.get('cache-control')).toBe('private, no-store')
  await expect(res.json()).resolves.toEqual({ ok: false, detail: 'invalid_credentials' })
  expect(mocks.audit).toHaveBeenCalledWith(
    'login_failed',
    expect.anything(),
    { identifier: 'learner01', reason: 'invalid_credentials' },
  )
})

test('login upstream/network failures return 503 auth_unavailable without lockout or audit', async () => {
  const errors = [
    { status: 500, message: 'upstream exploded' },
    { status: 503, message: 'service unavailable' },
    { status: 429, message: 'rate limited upstream' },
    { status: 0, message: 'Failed to fetch' },
    { message: 'network error without status' },
    null,
  ]
  for (const error of errors) {
    mocks.signIn.mockResolvedValue({ data: null, error })
    for (let i = 0; i < 6; i += 1) {
      const res = await loginPost(
        postJson('/api/auth/login', {
          identifier: 'upstream01',
          password: 'password-123',
        }),
      )
      expect(res.status, JSON.stringify(error)).toBe(503)
      expect(res.headers.get('cache-control')).toBe('private, no-store')
      await expect(res.json()).resolves.toEqual({ ok: false, detail: 'auth_unavailable' })
    }
  }
  expect(mocks.audit).not.toHaveBeenCalled()
})

test('login credential code with a missing status still counts as invalid credentials', async () => {
  mocks.signIn.mockResolvedValue({
    data: null,
    error: { code: 'invalid_grant', message: 'Invalid login credentials' },
  })
  const res = await loginPost(
    postJson('/api/auth/login', { identifier: 'learner02', password: 'wrong-password-1' }),
  )
  expect(res.status).toBe(401)
  await expect(res.json()).resolves.toEqual({ ok: false, detail: 'invalid_credentials' })
  expect(mocks.audit).toHaveBeenCalled()
})

test('change-password weak_password / same_password / verify_failed do not count toward lockout or audit', async () => {
  const cases = [
    { detail: 'weak_password', status: 400 },
    { detail: 'same_password', status: 409 },
    { detail: 'verify_failed', status: 503 },
    { detail: 'update_failed', status: 503 },
  ]
  let n = 0
  for (const c of cases) {
    n += 1
    const sub = `11111111-1111-1111-1111-11111111111${n}`
    mockChangeSession(sub)
    mocks.changePassword.mockResolvedValue({ ok: false, detail: c.detail })
    for (let i = 0; i < 7; i += 1) {
      const res = await changePasswordPost(
        postJson('/api/auth/change-password', {
          currentPassword: 'current-password-1',
          newPassword: 'new-password-123',
        }),
      )
      expect(res.status, c.detail).toBe(c.status)
      expect(res.headers.get('cache-control')).toBe('private, no-store')
      await expect(res.json()).resolves.toEqual({ ok: false, detail: c.detail })
    }
  }
  expect(mocks.audit).not.toHaveBeenCalled()
})

test('change-password current_password_invalid records failures and audits the credential failure', async () => {
  mockChangeSession('22222222-2222-2222-2222-222222222222')
  mocks.changePassword.mockResolvedValue({ ok: false, detail: 'current_password_invalid' })
  for (let i = 0; i < 4; i += 1) {
    const res = await changePasswordPost(
      postJson('/api/auth/change-password', {
        currentPassword: 'wrong-password-1',
        newPassword: 'new-password-123',
      }),
    )
    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ ok: false, detail: 'current_password_invalid' })
  }
  expect(mocks.audit).toHaveBeenCalledWith(
    'change_password_failed',
    expect.anything(),
    { reason: 'invalid_credentials' },
  )
  // The fifth failure crosses the account window and returns the throttle.
  const fifth = await changePasswordPost(
    postJson('/api/auth/change-password', {
      currentPassword: 'wrong-password-1',
      newPassword: 'new-password-123',
    }),
  )
  expect(fifth.status).toBe(429)
})
