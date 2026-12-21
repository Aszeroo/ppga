import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { NextResponse } from 'next/server'

import {
  changePasswordViaSupaHttp,
  isCredentialAuthFailure,
  newSessionCookieJar,
  refreshSessionViaSupaHttp,
  signOutViaSupaHttp,
} from '../../lib/sup/auth'

const realFetch = globalThis.fetch
beforeEach(() => {
  process.env.NEXT_PUBLIC_SUP_URL = 'https://example.supabase.co'
  process.env.NEXT_PUBLIC_SUP_ANON_KEY = 'anon-key'
})
afterEach(() => {
  vi.unstubAllGlobals()
  globalThis.fetch = realFetch
})

test('wrong current password never reaches the password update', async () => {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(
      JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid login credentials' }),
      { status: 400 },
    ),
  )
  vi.stubGlobal('fetch', fetchMock)
  const result = await changePasswordViaSupaHttp('token', 'new-password-123', 'wrong-password-123', '64110001@ppga.local')
  expect(result.ok).toBe(false)
  expect(result.detail).toBe('current_password_invalid')
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(String(fetchMock.mock.calls[0][0])).toContain('/auth/v1/token?grant_type=password')
  expect(fetchMock.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal)
})

test('correct current password verifies then updates', async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(new Response('{}', { status: 200 }))
    .mockResolvedValueOnce(new Response('{}', { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)
  const result = await changePasswordViaSupaHttp('token', 'new-password-123', 'right-password-123', '64110001@ppga.local')
  expect(result.ok).toBe(true)
  expect(fetchMock).toHaveBeenCalledTimes(2)
  expect(String(fetchMock.mock.calls[0][0])).toContain('/auth/v1/token?grant_type=password')
  expect(String(fetchMock.mock.calls[1][0])).toContain('/auth/v1/user')
  expect(fetchMock.mock.calls[1][1]?.method).toBe('PUT')
  expect(fetchMock.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal)
  expect(fetchMock.mock.calls[1][1]?.signal).toBeInstanceOf(AbortSignal)
})

test('missing email fails closed', async () => {
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  const result = await changePasswordViaSupaHttp('token', 'new-password-123', 'right-password-123')
  expect(result.ok).toBe(false)
  expect(result.detail).toBe('no-session-email')
  expect(fetchMock).not.toHaveBeenCalled()
})

test('missing configuration returns the stable not-configured token', async () => {
  delete process.env.NEXT_PUBLIC_SUP_URL
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  const result = await changePasswordViaSupaHttp(
    'token',
    'new-password-123',
    'right-password-123',
    '64110001@ppga.local',
  )
  expect(result.ok).toBe(false)
  expect(result.detail).toBe('not-configured')
  expect(fetchMock).not.toHaveBeenCalled()
})

test('upstream verify failure is sanitized and logged server-side', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response('raw upstream verify detail', { status: 500 })),
  )
  const result = await changePasswordViaSupaHttp(
    'token',
    'new-password-123',
    'right-password-123',
    '64110001@ppga.local',
  )
  expect(result).toEqual({ ok: false, detail: 'verify_failed' })
  expect(JSON.stringify(result)).not.toContain('raw upstream')
  expect(errorSpy.mock.calls.map((args) => args.join(' ')).join(' ')).toContain('raw upstream')
  errorSpy.mockRestore()
})

test('verify gateway 401 and generic 400/422 bodies are upstream errors, not wrong credentials', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  const cases: Array<{ status: number; body: string }> = [
    { status: 401, body: JSON.stringify({ message: 'Unauthorized', hint: 'bad apikey' }) },
    { status: 400, body: JSON.stringify({ error: 'validation_failed', message: 'invalid request' }) },
    { status: 422, body: JSON.stringify({ message: 'Unprocessable Entity' }) },
  ]
  for (const c of cases) {
    const fetchMock = vi.fn().mockResolvedValue(new Response(c.body, { status: c.status }))
    vi.stubGlobal('fetch', fetchMock)
    const result = await changePasswordViaSupaHttp(
      'token',
      'new-password-123',
      'right-password-123',
      '64110001@ppga.local',
    )
    expect(result, String(c.status)).toEqual({ ok: false, detail: 'verify_failed' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  }
  const logged = errorSpy.mock.calls.map((args) => args.join(' ')).join(' ')
  expect(logged).toContain('Unauthorized')
  errorSpy.mockRestore()
})

test('upstream verify body read failure falls back to verify_failed without throwing', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  const broken = {
    ok: false,
    status: 400,
    text: async () => {
      throw new Error('stream broken')
    },
  } as unknown as Response
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(broken))
  const result = await changePasswordViaSupaHttp(
    'token',
    'new-password-123',
    'right-password-123',
    '64110001@ppga.local',
  )
  expect(result).toEqual({ ok: false, detail: 'verify_failed' })
  errorSpy.mockRestore()
})

test('upstream update failure is sanitized and logged server-side', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(new Response('{}', { status: 200 }))
    .mockResolvedValueOnce(new Response('raw update failure body', { status: 422 }))
  vi.stubGlobal('fetch', fetchMock)
  const result = await changePasswordViaSupaHttp(
    'token',
    'new-password-123',
    'right-password-123',
    '64110001@ppga.local',
  )
  expect(result).toEqual({ ok: false, detail: 'update_failed' })
  expect(JSON.stringify(result)).not.toContain('raw update')
  expect(errorSpy.mock.calls.map((args) => args.join(' ')).join(' ')).toContain('raw update failure')
  errorSpy.mockRestore()
})

test('update body read failure falls back to update_failed without throwing', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(new Response('{}', { status: 200 }))
    .mockResolvedValueOnce({
      ok: false,
      status: 422,
      text: async () => {
        throw new Error('stream broken')
      },
    })
  vi.stubGlobal('fetch', fetchMock)
  const result = await changePasswordViaSupaHttp(
    'token',
    'new-password-123',
    'right-password-123',
    '64110001@ppga.local',
  )
  expect(result).toEqual({ ok: false, detail: 'update_failed' })
  errorSpy.mockRestore()
})

test('logout revoke failure keeps a stable token and logs raw upstream text', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  const failingFetch = vi.fn().mockResolvedValue(new Response('raw logout upstream detail', { status: 500 }))
  vi.stubGlobal('fetch', failingFetch)
  const failed = await signOutViaSupaHttp('token')
  expect(failed).toEqual({ ok: false, detail: 'revoke_failed' })
  expect(JSON.stringify(failed)).not.toContain('raw logout')
  expect(errorSpy.mock.calls.map((args) => args.join(' ')).join(' ')).toContain('raw logout upstream')
  expect(failingFetch.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal)
  errorSpy.mockRestore()

  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })))
  const ok = await signOutViaSupaHttp('token')
  expect(ok.ok).toBe(true)
  expect(ok.redirect).toBe('/')
})

test('logout body read failure falls back to revoke_failed without throwing', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => {
        throw new Error('stream broken')
      },
    }),
  )
  const result = await signOutViaSupaHttp('token')
  expect(result).toEqual({ ok: false, detail: 'revoke_failed' })
  errorSpy.mockRestore()
})

test('session refresh carries an AbortSignal timeout and survives a broken error body', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  const fetchMock = vi.fn().mockResolvedValue({
    ok: false,
    status: 400,
    text: async () => {
      throw new Error('stream broken')
    },
  })
  vi.stubGlobal('fetch', fetchMock)
  const result = await refreshSessionViaSupaHttp('refresh-token-broken-body')
  expect(result).toMatchObject({ ok: false, invalidated: true, detail: 'refresh_invalidated' })
  expect(fetchMock.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal)
  errorSpy.mockRestore()
})

test('the session cookie jar merges only session cookies and preserves attributes', () => {
  const jar = newSessionCookieJar()
  jar.res.cookies.set('ppga_session', 'rotated-bundle', {
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    maxAge: 600,
  })
  jar.res.cookies.set('ppga_refresh', 'rotated-refresh', {
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    maxAge: 600,
  })
  jar.res.cookies.set('ppga_must_change_password', '1')
  const target = NextResponse.json({ ok: true })
  jar.mergeInto(target)
  const names = target.cookies.getAll().map((cookie) => cookie.name)
  expect(names).toContain('ppga_session')
  expect(names).toContain('ppga_refresh')
  expect(names).not.toContain('ppga_must_change_password')
  expect(target.cookies.get('ppga_session')).toMatchObject({
    value: 'rotated-bundle',
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    maxAge: 600,
  })
})

test('weak_password 422 body maps to the stable weak_password token', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(new Response('{}', { status: 200 }))
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: 422,
          error_code: 'weak_password',
          msg: 'Password should be at least 8 characters',
        }),
        { status: 422 },
      ),
    )
  vi.stubGlobal('fetch', fetchMock)
  const result = await changePasswordViaSupaHttp(
    'token',
    'new-password-123',
    'right-password-123',
    '64110001@ppga.local',
  )
  expect(result).toEqual({ ok: false, detail: 'weak_password' })
  expect(errorSpy.mock.calls.map((args) => args.join(' ')).join(' ')).toContain('weak_password')
  errorSpy.mockRestore()
})

test('same_password 422 body maps to the stable same_password token', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(new Response('{}', { status: 200 }))
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({ code: 422, error_code: 'same_password', msg: 'Same password' }),
        { status: 422 },
      ),
    )
  vi.stubGlobal('fetch', fetchMock)
  const result = await changePasswordViaSupaHttp(
    'token',
    'right-password-123',
    'right-password-123',
    '64110001@ppga.local',
  )
  expect(result).toEqual({ ok: false, detail: 'same_password' })
  errorSpy.mockRestore()
})

test('reauthentication_needed maps to the distinct reauthentication_needed token', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(new Response('{}', { status: 200 }))
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: 422,
          error_code: 'reauthentication_needed',
          msg: 'A reauthentication challenge is required',
        }),
        { status: 422 },
      ),
    )
  vi.stubGlobal('fetch', fetchMock)
  const result = await changePasswordViaSupaHttp(
    'token',
    'new-password-123',
    'right-password-123',
    '64110001@ppga.local',
  )
  expect(result).toEqual({ ok: false, detail: 'reauthentication_needed' })
  errorSpy.mockRestore()
})

test('upstream update 5xx maps to update_failed (never leaks the raw body)', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(new Response('{}', { status: 200 }))
    .mockResolvedValueOnce(new Response('upstream exploded', { status: 503 }))
  vi.stubGlobal('fetch', fetchMock)
  const result = await changePasswordViaSupaHttp(
    'token',
    'new-password-123',
    'right-password-123',
    '64110001@ppga.local',
  )
  expect(result).toEqual({ ok: false, detail: 'update_failed' })
  errorSpy.mockRestore()
})

test('credential failure classification requires credential-specific signals', () => {
  expect(isCredentialAuthFailure({ status: 400, message: 'Invalid login credentials' })).toBe(true)
  expect(isCredentialAuthFailure({ status: 400, code: 'invalid_credentials' })).toBe(true)
  expect(isCredentialAuthFailure({ status: 401, code: 'invalid_grant' })).toBe(true)
  expect(isCredentialAuthFailure({ status: 422, message: 'Invalid login credentials' })).toBe(true)
  expect(isCredentialAuthFailure({ code: 'invalid_credentials', message: 'nope' })).toBe(true)
  expect(isCredentialAuthFailure({ code: 'invalid_grant', message: 'nope' })).toBe(true)
  // Gateway/origin status codes without credential signals are upstream errors.
  expect(isCredentialAuthFailure({ status: 401, message: 'Unauthorized' })).toBe(false)
  expect(isCredentialAuthFailure({ status: 401, message: 'Invalid API key' })).toBe(false)
  expect(isCredentialAuthFailure({ status: 422, message: 'Unprocessable' })).toBe(false)
  expect(isCredentialAuthFailure({ status: 422, message: 'validation failed' })).toBe(false)
  expect(isCredentialAuthFailure({ status: 400, message: 'Bad Request' })).toBe(false)
  expect(isCredentialAuthFailure({ status: 429, message: 'rate limited' })).toBe(false)
  expect(isCredentialAuthFailure({ status: 500, message: 'boom' })).toBe(false)
  expect(isCredentialAuthFailure({ status: 503, message: 'unavailable' })).toBe(false)
  expect(isCredentialAuthFailure({ status: 0, message: 'Failed to fetch' })).toBe(false)
  expect(isCredentialAuthFailure(new Error('network down'))).toBe(false)
  expect(isCredentialAuthFailure(null)).toBe(false)
  expect(isCredentialAuthFailure(undefined)).toBe(false)
})
