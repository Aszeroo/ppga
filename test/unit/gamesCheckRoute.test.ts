import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { readFileSync } from 'node:fs'

vi.mock('server-only', () => ({}))

const checkGameItem = vi.fn()
vi.mock('../../lib/sup/games', () => ({
  checkGameItem: (...args: unknown[]) => checkGameItem(...args),
}))

import { NextRequest } from 'next/server'

import { resetGameCheckLimiter } from '../../lib/gameCheckLimit'
import { POST as checkPost } from '../../app/api/games/check/route'

const validBody = {
  game_key: 'chapter-06-chart-match',
  order_index: 1,
  answer: 'type=line|elements=axis_titles+title',
}

function request(body: unknown, headers: Record<string, string> = {}, raw?: string) {
  return new NextRequest('http://127.0.0.1:3000/api/games/check', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: raw ?? JSON.stringify(body),
  })
}

function requestWithContentType(
  body: unknown,
  contentType: string | null,
  raw?: string,
) {
  const payload = raw ?? JSON.stringify(body)
  const headers: Record<string, string> =
    contentType === null ? {} : { 'content-type': contentType }
  // A byte body prevents undici from synthesising `text/plain` when the
  // caller explicitly omits the content-type header.
  return new NextRequest('http://127.0.0.1:3000/api/games/check', {
    method: 'POST',
    headers,
    body: new TextEncoder().encode(payload),
  })
}

const savedEnv = {
  max: process.env.PPGA_GAME_CHECK_MAX_CHECKS,
  window: process.env.PPGA_GAME_CHECK_WINDOW_SECONDS,
}

beforeEach(() => {
  checkGameItem.mockReset()
  delete process.env.PPGA_ALLOWED_ORIGINS
  delete process.env.PPGA_GAME_CHECK_MAX_CHECKS
  delete process.env.PPGA_GAME_CHECK_WINDOW_SECONDS
  resetGameCheckLimiter()
})

afterEach(() => {
  resetGameCheckLimiter()
  if (savedEnv.max === undefined) delete process.env.PPGA_GAME_CHECK_MAX_CHECKS
  else process.env.PPGA_GAME_CHECK_MAX_CHECKS = savedEnv.max
  if (savedEnv.window === undefined) delete process.env.PPGA_GAME_CHECK_WINDOW_SECONDS
  else process.env.PPGA_GAME_CHECK_WINDOW_SECONDS = savedEnv.window
  vi.restoreAllMocks()
})

test('cross-origin check is rejected before the server helper', async () => {
  const res = await checkPost(request(validBody, { origin: 'https://evil.example' }))
  expect(res.status).toBe(403)
  expect(res.headers.get('cache-control')).toBe('private, no-store')
  await expect(res.json()).resolves.toEqual({ ok: false, detail: 'origin_not_allowed' })
  expect(checkGameItem).not.toHaveBeenCalled()
})

test('check requires a JSON content-type before parsing the body', async () => {
  for (const contentType of [
    null,
    'text/plain',
    'application/x-www-form-urlencoded',
    'application/jsonp',
  ]) {
    const res = await checkPost(requestWithContentType(validBody, contentType))
    expect(res.status, String(contentType)).toBe(415)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    await expect(res.json()).resolves.toEqual({
      ok: false,
      detail: 'unsupported_media_type',
    })
  }
  expect(checkGameItem).not.toHaveBeenCalled()

  checkGameItem.mockResolvedValueOnce({
    ok: false,
    status: 'not_found',
    detail: 'invalid_item',
  })
  const withCharset = await checkPost(
    requestWithContentType(validBody, 'application/json; charset=utf-8'),
  )
  expect(withCharset.status).toBe(404)
  expect(checkGameItem).toHaveBeenCalledTimes(1)
})

test('malformed check bodies return 400 invalid_input without calling the RPC helper', async () => {
  const cases: Array<{ body?: unknown; raw?: string }> = [
    { body: {} },
    { body: { game_key: 'chapter-06-chart-match', order_index: 1 } },
    { body: { game_key: 'chapter-06-chart-match', answer: 'type=line|elements=' } },
    { body: { order_index: 1, answer: 'type=line|elements=' } },
    { body: { ...validBody, game_key: 'bad key' } },
    { body: { ...validBody, game_key: 'ab' } },
    { body: { ...validBody, order_index: 0 } },
    { body: { ...validBody, order_index: -1 } },
    { body: { ...validBody, order_index: 51 } },
    { body: { ...validBody, order_index: 1.5 } },
    { body: { ...validBody, order_index: '1' } },
    { body: { ...validBody, order_index: null } },
    { body: { ...validBody, answer: '' } },
    { body: { ...validBody, answer: '   ' } },
    { body: { ...validBody, answer: 'a'.repeat(513) } },
    { body: { ...validBody, answer: 5 } },
    { body: { ...validBody, extra: true } },
    { raw: 'not json' },
    {
      body: {
        ...validBody,
        answer: 'type=line|elements=' + String.fromCharCode(0),
      },
    },
    {
      body: {
        ...validBody,
        answer: 'type=line|elements=' + String.fromCharCode(1),
      },
    },
    {
      body: {
        ...validBody,
        answer: 'type=line|elements=\t',
      },
    },
    {
      body: {
        ...validBody,
        answer: 'type=line|elements=' + String.fromCharCode(127),
      },
    },
  ]
  for (const entry of cases) {
    const res = await checkPost(request(entry.body, {}, entry.raw))
    expect(res.status, JSON.stringify(entry)).toBe(400)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    await expect(res.json()).resolves.toEqual({ ok: false, detail: 'invalid_input' })
  }
  expect(checkGameItem).not.toHaveBeenCalled()
})

test('NUL and control characters in raw JSON answers return 400 invalid_input', async () => {
  const nulRaw = JSON.stringify({
    ...validBody,
    answer: 'type=line|elements=' + String.fromCharCode(0),
  })
  expect(nulRaw).toContain('\\u0000')
  const res = await checkPost(request(undefined, {}, nulRaw))
  expect(res.status).toBe(400)
  expect(res.headers.get('cache-control')).toBe('private, no-store')
  await expect(res.json()).resolves.toEqual({ ok: false, detail: 'invalid_input' })
  expect(checkGameItem).not.toHaveBeenCalled()
})

test('successful check returns the server result with private no-store', async () => {
  const okPayload = {
    ok: true,
    correct: false,
    correct_answer: 'type=line|elements=axis_titles+title',
    explanation_th: 'why',
  }
  checkGameItem.mockResolvedValue(okPayload)
  const res = await checkPost(request(validBody))
  expect(res.status).toBe(200)
  expect(res.headers.get('cache-control')).toBe('private, no-store')
  await expect(res.json()).resolves.toEqual(okPayload)
  expect(checkGameItem).toHaveBeenCalledWith({
    gameKey: 'chapter-06-chart-match',
    orderIndex: 1,
    answer: 'type=line|elements=axis_titles+title',
  })
})

const okPayload = {
  ok: true,
  correct: false,
  correct_answer: 'type=line|elements=axis_titles+title',
  explanation_th: 'why',
}

test('default per-IP budget allows a 35-call rapid check burst', async () => {
  checkGameItem.mockResolvedValue(okPayload)
  const ip = { 'x-forwarded-for': '203.0.113.35' }
  for (let index = 0; index < 35; index += 1) {
    const res = await checkPost(request(validBody, ip))
    expect(res.status, `call ${index + 1}`).toBe(200)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
  }
  expect(checkGameItem).toHaveBeenCalledTimes(35)
})

test('over-limit checks return 429 rate_limited with Retry-After and never call the RPC', async () => {
  process.env.PPGA_GAME_CHECK_MAX_CHECKS = '3'
  process.env.PPGA_GAME_CHECK_WINDOW_SECONDS = '45'
  resetGameCheckLimiter()
  checkGameItem.mockResolvedValue(okPayload)
  const ip = { 'x-forwarded-for': '203.0.113.9' }

  for (let index = 0; index < 3; index += 1) {
    const res = await checkPost(request(validBody, ip))
    expect(res.status, `call ${index + 1}`).toBe(200)
  }
  expect(checkGameItem).toHaveBeenCalledTimes(3)

  const blocked = await checkPost(request(validBody, ip))
  expect(blocked.status).toBe(429)
  expect(blocked.headers.get('cache-control')).toBe('private, no-store')
  const retryAfter = Number(blocked.headers.get('retry-after'))
  expect(Number.isInteger(retryAfter)).toBe(true)
  expect(retryAfter).toBeGreaterThanOrEqual(1)
  expect(retryAfter).toBeLessThanOrEqual(45)
  await expect(blocked.json()).resolves.toEqual({ ok: false, detail: 'rate_limited' })

  // The blocked request stops before the database helper; even a malformed
  // body from the same IP is rejected by the limiter first.
  expect(checkGameItem).toHaveBeenCalledTimes(3)
  const blockedMalformed = await checkPost(request({}, ip))
  expect(blockedMalformed.status).toBe(429)
  await expect(blockedMalformed.json()).resolves.toEqual({
    ok: false,
    detail: 'rate_limited',
  })
  expect(checkGameItem).toHaveBeenCalledTimes(3)
})

test('resetting the limiter bucket allows the IP to check again', async () => {
  process.env.PPGA_GAME_CHECK_MAX_CHECKS = '1'
  resetGameCheckLimiter()
  checkGameItem.mockResolvedValue(okPayload)
  const ip = { 'x-forwarded-for': '203.0.113.10' }

  expect((await checkPost(request(validBody, ip))).status).toBe(200)
  expect((await checkPost(request(validBody, ip))).status).toBe(429)
  expect(checkGameItem).toHaveBeenCalledTimes(1)

  resetGameCheckLimiter()
  const afterReset = await checkPost(request(validBody, ip))
  expect(afterReset.status).toBe(200)
  expect(checkGameItem).toHaveBeenCalledTimes(2)
})

test('per-IP buckets are independent and cross-origin rejections do not consume a slot', async () => {
  process.env.PPGA_GAME_CHECK_MAX_CHECKS = '1'
  resetGameCheckLimiter()
  checkGameItem.mockResolvedValue(okPayload)
  const firstIp = { 'x-forwarded-for': '198.51.100.1' }
  const secondIp = { 'x-forwarded-for': '198.51.100.2' }

  // A foreign Origin is rejected before the limiter, so the first IP still has
  // its one slot.
  const foreign = await checkPost(
    request(validBody, { ...firstIp, origin: 'https://evil.example' }),
  )
  expect(foreign.status).toBe(403)
  expect(checkGameItem).not.toHaveBeenCalled()

  expect((await checkPost(request(validBody, firstIp))).status).toBe(200)
  expect((await checkPost(request(validBody, firstIp))).status).toBe(429)
  expect((await checkPost(request(validBody, secondIp))).status).toBe(200)
  expect(checkGameItem).toHaveBeenCalledTimes(2)
})

test('check route keeps throttling in memory with no database write path', () => {
  const route = readFileSync(
    `${process.cwd()}/app/api/games/check/route.ts`,
    'utf8',
  )
  expect(route).not.toMatch(/\.insert\(|\.update\(|\.delete\(|\.upsert\(/)
  expect(route).not.toContain('service_role')
  expect(route).not.toContain('createSupabase')
  expect(route).toContain('checkGameItem')
  expect(route).toContain("detail: 'rate_limited'")
})

test('failure statuses map to safe HTTP codes and detail tokens', async () => {
  const cases: Array<{
    result: { ok: false; status: string; detail: string }
    status: number
    detail: string
  }> = [
    { result: { ok: false, status: 'invalid_input', detail: 'invalid_item' }, status: 400, detail: 'invalid_item' },
    { result: { ok: false, status: 'invalid_input', detail: 'invalid_answer_format' }, status: 400, detail: 'invalid_answer_format' },
    { result: { ok: false, status: 'unauthorized', detail: 'unauthorized' }, status: 401, detail: 'unauthorized' },
    { result: { ok: false, status: 'denied', detail: 'gate_closed' }, status: 403, detail: 'gate_closed' },
    { result: { ok: false, status: 'denied', detail: 'forbidden' }, status: 403, detail: 'forbidden' },
    { result: { ok: false, status: 'not_found', detail: 'game_not_found' }, status: 404, detail: 'game_not_found' },
    { result: { ok: false, status: 'not_found', detail: 'invalid_item' }, status: 404, detail: 'invalid_item' },
    { result: { ok: false, status: 'not_found', detail: 'game_empty' }, status: 404, detail: 'game_empty' },
    { result: { ok: false, status: 'not-configured', detail: 'not-configured' }, status: 503, detail: 'not-configured' },
    { result: { ok: false, status: 'error', detail: 'unsupported_template' }, status: 500, detail: 'unsupported_template' },
    { result: { ok: false, status: 'error', detail: 'error' }, status: 500, detail: 'error' },
  ]
  for (const item of cases) {
    checkGameItem.mockResolvedValueOnce(item.result)
    const res = await checkPost(request(validBody))
    expect(res.status, JSON.stringify(item.result)).toBe(item.status)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    await expect(res.json()).resolves.toEqual({ ok: false, detail: item.detail })
  }
})
