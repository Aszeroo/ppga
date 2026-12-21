import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import {
  changePasswordViaSupaHttp,
  isCredentialAuthFailure,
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
  const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 400 }))
  vi.stubGlobal('fetch', fetchMock)
  const result = await changePasswordViaSupaHttp('token', 'new-password-123', 'wrong-password-123', '64110001@ppga.local')
  expect(result.ok).toBe(false)
  expect(result.detail).toBe('current_password_invalid')
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(String(fetchMock.mock.calls[0][0])).toContain('/auth/v1/token?grant_type=password')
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

test('logout revoke failure keeps a stable token and logs raw upstream text', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response('raw logout upstream detail', { status: 500 })),
  )
  const failed = await signOutViaSupaHttp('token')
  expect(failed).toEqual({ ok: false, detail: 'revoke_failed' })
  expect(JSON.stringify(failed)).not.toContain('raw logout')
  expect(errorSpy.mock.calls.map((args) => args.join(' ')).join(' ')).toContain('raw logout upstream')
  errorSpy.mockRestore()

  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })))
  const ok = await signOutViaSupaHttp('token')
  expect(ok.ok).toBe(true)
  expect(ok.redirect).toBe('/')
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

test('reauthentication_needed maps to current_password_invalid', async () => {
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
  expect(result).toEqual({ ok: false, detail: 'current_password_invalid' })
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

test('credential failure classification only accepts credential errors', () => {
  expect(isCredentialAuthFailure({ status: 400, message: 'Invalid login credentials' })).toBe(true)
  expect(isCredentialAuthFailure({ status: 401, message: 'Unauthorized' })).toBe(true)
  expect(isCredentialAuthFailure({ status: 422, message: 'Unprocessable' })).toBe(true)
  expect(isCredentialAuthFailure({ code: 'invalid_credentials', message: 'nope' })).toBe(true)
  expect(isCredentialAuthFailure({ code: 'invalid_grant', message: 'nope' })).toBe(true)
  expect(isCredentialAuthFailure({ status: 429, message: 'rate limited' })).toBe(false)
  expect(isCredentialAuthFailure({ status: 500, message: 'boom' })).toBe(false)
  expect(isCredentialAuthFailure({ status: 503, message: 'unavailable' })).toBe(false)
  expect(isCredentialAuthFailure({ status: 0, message: 'Failed to fetch' })).toBe(false)
  expect(isCredentialAuthFailure(new Error('network down'))).toBe(false)
  expect(isCredentialAuthFailure(null)).toBe(false)
  expect(isCredentialAuthFailure(undefined)).toBe(false)
})
