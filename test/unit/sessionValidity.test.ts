import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { sessionActiveViaHttp } from '../../lib/sup/auth'

const realFetch = globalThis.fetch
beforeEach(() => {
  process.env.NEXT_PUBLIC_SUP_URL = 'https://example.supabase.co'
  process.env.NEXT_PUBLIC_SUP_ANON_KEY = 'anon-key'
})
afterEach(() => {
  vi.unstubAllGlobals()
  globalThis.fetch = realFetch
})

test('sessionActiveViaHttp returns the boolean from ppg_session_valid', async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(new Response('true', { status: 200 }))
    .mockResolvedValueOnce(new Response('false', { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)

  expect(await sessionActiveViaHttp('token-a')).toBe(true)
  expect(await sessionActiveViaHttp('token-b')).toBe(false)
  expect(String(fetchMock.mock.calls[0][0])).toContain('/rest/v1/rpc/ppg_session_valid')
  expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({
    apikey: 'anon-key',
    Authorization: 'Bearer token-a',
  })
})

test('sessionActiveViaHttp stays transient (null) on HTTP or network failure', async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(new Response('no', { status: 401 }))
    .mockRejectedValueOnce(new Error('down'))
  vi.stubGlobal('fetch', fetchMock)

  expect(await sessionActiveViaHttp('expired')).toBeNull()
  expect(await sessionActiveViaHttp('network')).toBeNull()
})

test('sessionActiveViaHttp is null without configuration', async () => {
  delete process.env.NEXT_PUBLIC_SUP_URL
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  expect(await sessionActiveViaHttp('token')).toBeNull()
  expect(fetchMock).not.toHaveBeenCalled()
})
