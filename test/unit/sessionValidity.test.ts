import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { sessionActiveViaHttp, sessionStateViaHttp } from '../../lib/sup/auth'

const realFetch = globalThis.fetch
const jwt = (tag: string) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ sub: '11111111-1111-1111-1111-111111111111', tag })).toString('base64url')}.sig`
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

  expect(await sessionActiveViaHttp(jwt('a'))).toBe(true)
  expect(await sessionActiveViaHttp(jwt('b'))).toBe(false)
  expect(String(fetchMock.mock.calls[0][0])).toContain('/rest/v1/rpc/ppg_session_valid')
  expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({
    apikey: 'anon-key',
    Authorization: `Bearer ${jwt('a')}`,
  })
})

test('sessionActiveViaHttp stays transient (null) on HTTP or network failure', async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(new Response('no', { status: 401 }))
    .mockRejectedValueOnce(new Error('down'))
  vi.stubGlobal('fetch', fetchMock)

  expect(await sessionActiveViaHttp(jwt('expired'))).toBeNull()
  expect(await sessionActiveViaHttp(jwt('network'))).toBeNull()
})

test('sessionActiveViaHttp is null without configuration', async () => {
  delete process.env.NEXT_PUBLIC_SUP_URL
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  expect(await sessionActiveViaHttp(jwt('token'))).toBeNull()
  expect(fetchMock).not.toHaveBeenCalled()
})

test('sessionStateViaHttp parses the one-call ppg_session_state JSON', async () => {
  const state = {
    active: true,
    role: 'learner',
    must_change_password: false,
    consent: true,
    override: false,
    submitted: true,
  }
  const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify(state), { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)

  expect(await sessionStateViaHttp(jwt('a'))).toEqual(state)
  expect(String(fetchMock.mock.calls[0][0])).toContain('/rest/v1/rpc/ppg_session_state')
  expect(fetchMock.mock.calls[0][1]).toMatchObject({
    method: 'POST',
    headers: {
      apikey: 'anon-key',
      Authorization: `Bearer ${jwt('a')}`,
    },
  })
  expect(fetchMock.mock.calls[0][1]?.body).toBe('{}')
})

test('sessionStateViaHttp returns null on HTTP, network, or malformed responses', async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(new Response('{}', { status: 500 }))
    .mockRejectedValueOnce(new Error('down'))
    .mockResolvedValueOnce(new Response('{}', { status: 200 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ active: true, role: 'learner' }), { status: 200 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ ...{
      active: true,
      role: 'learner',
      must_change_password: false,
      consent: true,
      override: false,
      submitted: true,
    }, consent: 'yes' }), { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)

  expect(await sessionStateViaHttp(jwt('http-error'))).toBeNull()
  expect(await sessionStateViaHttp(jwt('network'))).toBeNull()
  expect(await sessionStateViaHttp(jwt('empty'))).toBeNull()
  expect(await sessionStateViaHttp(jwt('missing-fields'))).toBeNull()
  expect(await sessionStateViaHttp(jwt('wrong-types'))).toBeNull()
})

test('sessionStateViaHttp is null without configuration', async () => {
  delete process.env.NEXT_PUBLIC_SUP_URL
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  expect(await sessionStateViaHttp(jwt('token'))).toBeNull()
  expect(fetchMock).not.toHaveBeenCalled()
})
