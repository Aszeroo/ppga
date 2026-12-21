import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const mocks = vi.hoisted(() => ({
  sessionClient: vi.fn(),
  signOut: vi.fn(),
}))

vi.mock('../../lib/sup/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/sup/auth')>()
  return {
    ...actual,
    createSupaSessionClientForRoute: (...args: unknown[]) => mocks.sessionClient(...args),
    signOutViaSupaHttp: (...args: unknown[]) => mocks.signOut(...args),
  }
})

import { NextRequest } from 'next/server'

import { POST as logoutPost } from '../../app/api/auth/logout/route'

const COOKIE_NAMES = [
  'ppga_session',
  'ppga_refresh',
  'supabasejs',
  'ppga_must_change_password',
  'ppga_consent',
  'ppga_pretest_unlocked',
  'ppga_pretest_submitted',
]

function logoutRequest() {
  return new NextRequest('http://127.0.0.1:3000/api/auth/logout', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ confirm: true }),
  })
}

beforeEach(() => {
  delete process.env.PPGA_ALLOWED_ORIGINS
  mocks.sessionClient.mockReset()
  mocks.signOut.mockReset()
  mocks.sessionClient.mockResolvedValue({
    auth: {
      getSession: async () => ({
        data: { session: { access_token: 'token', user: { id: 'user-1' } } },
      }),
    },
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

test('logout clears every cookie even when signOutViaSupaHttp rejects', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  mocks.signOut.mockRejectedValue(new Error('network down'))
  const res = await logoutPost(logoutRequest())
  expect(res.status).toBe(200)
  expect(res.headers.get('cache-control')).toBe('private, no-store')
  await expect(res.json()).resolves.toEqual({
    ok: true,
    detail: 'revoke_failed',
    redirect: '/',
  })
  const setCookie = res.headers.get('set-cookie') ?? ''
  for (const name of COOKIE_NAMES) {
    expect(setCookie, name).toContain(`${name}=;`)
  }
  expect(errorSpy).toHaveBeenCalled()
})

test('logout clears every cookie when the session read itself throws', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  mocks.sessionClient.mockResolvedValue({
    auth: {
      getSession: async () => {
        throw new Error('session read failed')
      },
    },
  })
  const res = await logoutPost(logoutRequest())
  expect(res.status).toBe(200)
  await expect(res.json()).resolves.toEqual({
    ok: true,
    detail: 'revoke_failed',
    redirect: '/',
  })
  const setCookie = res.headers.get('set-cookie') ?? ''
  for (const name of COOKIE_NAMES) {
    expect(setCookie, name).toContain(`${name}=;`)
  }
  expect(errorSpy).toHaveBeenCalled()
})
