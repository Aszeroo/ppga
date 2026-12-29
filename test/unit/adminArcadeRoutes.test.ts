import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { readFileSync } from 'node:fs'

vi.mock('server-only', () => ({}))

const adminCheckGameItem = vi.fn()
const adminSubmitGame = vi.fn()
vi.mock('../../lib/sup/games', () => ({
  adminCheckGameItem: (...args: unknown[]) => adminCheckGameItem(...args),
  adminSubmitGame: (...args: unknown[]) => adminSubmitGame(...args),
}))

const callerRoleGate = vi.fn()
vi.mock('../../lib/sup/roleGate', async () => {
  const actual =
    await vi.importActual<typeof import('../../lib/sup/roleGate')>('../../lib/sup/roleGate')
  return {
    ...actual,
    callerRoleGate: (...args: unknown[]) => callerRoleGate(...args),
  }
})

import { NextRequest } from 'next/server'

import { resetGameCheckLimiter } from '../../lib/gameCheckLimit'
import { POST as checkPost } from '../../app/api/admin/arcade/check/route'
import { POST as submitPost } from '../../app/api/admin/arcade/submit/route'

const checkBody = {
  game_key: 'chapter-06-chart-match',
  order_index: 1,
  answer: 'type=line|elements=axis_titles+title',
}

const submitBody = {
  game_key: 'chapter-06-chart-match',
  answers: {
    '1': 'type=line|elements=axis_titles+title',
    '2': 'type=pie|elements=legend+title',
    '3': 'type=column|elements=data_labels+title',
    '4': 'type=scatter|elements=axis_titles+title',
    '5': 'type=line|elements=',
    '6': 'type=pie|elements=data_labels+legend+title',
  },
}

function request(path: string, body: unknown, headers: Record<string, string> = {}, raw?: string) {
  return new NextRequest(`http://127.0.0.1:3000${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: raw ?? JSON.stringify(body),
  })
}

function requestWithContentType(
  path: string,
  body: unknown,
  contentType: string | null,
  raw?: string,
) {
  const payload = raw ?? JSON.stringify(body)
  const headers: Record<string, string> =
    contentType === null ? {} : { 'content-type': contentType }
  return new NextRequest(`http://127.0.0.1:3000${path}`, {
    method: 'POST',
    headers,
    body: new TextEncoder().encode(payload),
  })
}

const CHECK_PATH = '/api/admin/arcade/check'
const SUBMIT_PATH = '/api/admin/arcade/submit'

const savedEnv = {
  max: process.env.PPGA_GAME_CHECK_MAX_CHECKS,
  window: process.env.PPGA_GAME_CHECK_WINDOW_SECONDS,
}

beforeEach(() => {
  adminCheckGameItem.mockReset()
  adminSubmitGame.mockReset()
  callerRoleGate.mockReset()
  callerRoleGate.mockResolvedValue({ kind: 'ok', role: 'admin' })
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

test('cross-origin admin check/submit are rejected before the role gate and server helper', async () => {
  for (const [path, post, body, helper] of [
    [CHECK_PATH, checkPost, checkBody, adminCheckGameItem],
    [SUBMIT_PATH, submitPost, submitBody, adminSubmitGame],
  ] as const) {
    const res = await post(request(path, body, { origin: 'https://evil.example' }))
    expect(res.status).toBe(403)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    await expect(res.json()).resolves.toEqual({ ok: false, detail: 'origin_not_allowed' })
    expect(helper).not.toHaveBeenCalled()
  }
  expect(callerRoleGate).not.toHaveBeenCalled()
})

test('admin role gate failures map to 401/403/503 before body parsing or helpers', async () => {
  for (const [path, post, body, helper] of [
    [CHECK_PATH, checkPost, checkBody, adminCheckGameItem],
    [SUBMIT_PATH, submitPost, submitBody, adminSubmitGame],
  ] as const) {
    const gates: Array<{
      gate: { kind: string; role?: string }
      status: number
      detail: string
    }> = [
      { gate: { kind: 'denied', role: 'learner' }, status: 403, detail: 'forbidden' },
      { gate: { kind: 'denied', role: 'teacher' }, status: 403, detail: 'forbidden' },
      { gate: { kind: 'unauthorized' }, status: 401, detail: 'unauthorized' },
      { gate: { kind: 'not-configured' }, status: 503, detail: 'not-configured' },
    ]
    for (const item of gates) {
      callerRoleGate.mockResolvedValueOnce(item.gate)
      const res = await post(request(path, body))
      expect(res.status, `${path} ${JSON.stringify(item.gate)}`).toBe(item.status)
      expect(res.headers.get('cache-control')).toBe('private, no-store')
      await expect(res.json()).resolves.toEqual({ ok: false, detail: item.detail })
      expect(helper).not.toHaveBeenCalled()
    }
  }
  expect(callerRoleGate).toHaveBeenCalledWith('admin')
})

test('admin check/submit require a JSON content-type before parsing the body', async () => {
  for (const [path, post, body, helper] of [
    [CHECK_PATH, checkPost, checkBody, adminCheckGameItem],
    [SUBMIT_PATH, submitPost, submitBody, adminSubmitGame],
  ] as const) {
    for (const contentType of [
      null,
      'text/plain',
      'application/x-www-form-urlencoded',
      'application/jsonp',
    ]) {
      const res = await post(requestWithContentType(path, body, contentType))
      expect(res.status, `${path} ${String(contentType)}`).toBe(415)
      expect(res.headers.get('cache-control')).toBe('private, no-store')
      await expect(res.json()).resolves.toEqual({
        ok: false,
        detail: 'unsupported_media_type',
      })
    }
    expect(helper).not.toHaveBeenCalled()

    helper.mockResolvedValueOnce(
      path === CHECK_PATH
        ? { ok: true, correct: true, correct_answer: 'pick=table', explanation_th: 'why' }
        : {
            ok: true,
            score: 1000,
            accuracy: 1,
            stars: 3,
            correct_count: 6,
            total_items: 6,
            longest_streak: 6,
            passed: true,
            feedback: [],
            best: { score: 1000, stars: 3, is_personal_best: false },
            reward: { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'preview' },
          },
    )
    const withCharset = await post(
      requestWithContentType(path, body, 'application/json; charset=utf-8'),
    )
    expect(withCharset.status).toBe(200)
    expect(helper).toHaveBeenCalledTimes(1)
  }
})

test('malformed admin check bodies return 400 invalid_input without calling the RPC helper', async () => {
  const cases: Array<{ body?: unknown; raw?: string }> = [
    { body: {} },
    { body: { game_key: 'chapter-06-chart-match', order_index: 1 } },
    { body: { game_key: 'chapter-06-chart-match', answer: 'type=line|elements=' } },
    { body: { order_index: 1, answer: 'type=line|elements=' } },
    { body: { ...checkBody, game_key: 'bad key' } },
    { body: { ...checkBody, game_key: 'ab' } },
    { body: { ...checkBody, order_index: 0 } },
    { body: { ...checkBody, order_index: -1 } },
    { body: { ...checkBody, order_index: 51 } },
    { body: { ...checkBody, order_index: 1.5 } },
    { body: { ...checkBody, order_index: '1' } },
    { body: { ...checkBody, answer: '' } },
    { body: { ...checkBody, answer: '   ' } },
    { body: { ...checkBody, answer: 'a'.repeat(513) } },
    { body: { ...checkBody, answer: 5 } },
    { body: { ...checkBody, extra: true } },
    { raw: 'not json' },
    {
      body: { ...checkBody, answer: 'type=line|elements=' + String.fromCharCode(0) },
    },
    {
      body: { ...checkBody, answer: 'type=line|elements=\t' },
    },
  ]
  for (const entry of cases) {
    const res = await checkPost(request(CHECK_PATH, entry.body, {}, entry.raw))
    expect(res.status, JSON.stringify(entry)).toBe(400)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    await expect(res.json()).resolves.toEqual({ ok: false, detail: 'invalid_input' })
  }
  expect(adminCheckGameItem).not.toHaveBeenCalled()
})

test('malformed admin submit bodies return 400 invalid_input without calling the RPC helper', async () => {
  const tooManyAnswers = Object.fromEntries(
    Array.from({ length: 51 }, (_, index) => [String(index + 1), 'a']),
  )
  const cases: Array<{ body?: unknown; raw?: string }> = [
    { body: {} },
    { body: { game_key: 'chapter-06-chart-match' } },
    { body: { game_key: 'bad key', answers: { '1': 'a' } } },
    { body: { game_key: 'chapter-06-chart-match', answers: ['a'] } },
    { body: { game_key: 'chapter-06-chart-match', answers: { '1': 1 } } },
    { body: { game_key: 'chapter-06-chart-match', answers: { '1': '' } } },
    { body: { game_key: 'chapter-06-chart-match', answers: { '1': '   ' } } },
    { body: { game_key: 'chapter-06-chart-match', answers: { '1': 'a'.repeat(513) } } },
    { body: { game_key: 'chapter-06-chart-match', answers: { x: 'a' } } },
    { body: { game_key: 'chapter-06-chart-match', answers: tooManyAnswers } },
    { body: { ...submitBody, mode: 'speedrun' } },
    { body: { ...submitBody, duration_ms: -1 } },
    { body: { ...submitBody, duration_ms: 2147483648 } },
    { body: { ...submitBody, score: 1000 } },
    { raw: 'not json' },
    {
      body: {
        ...submitBody,
        answers: { ...submitBody.answers, '1': 'a' + String.fromCharCode(1) },
      },
    },
  ]
  for (const entry of cases) {
    const res = await submitPost(request(SUBMIT_PATH, entry.body, {}, entry.raw))
    expect(res.status, JSON.stringify(entry)).toBe(400)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    await expect(res.json()).resolves.toEqual({ ok: false, detail: 'invalid_input' })
  }
  expect(adminSubmitGame).not.toHaveBeenCalled()
})

test('successful admin check returns the server result with private no-store', async () => {
  const okPayload = {
    ok: true,
    correct: false,
    correct_answer: 'type=line|elements=axis_titles+title',
    explanation_th: 'why',
  }
  adminCheckGameItem.mockResolvedValue(okPayload)
  const res = await checkPost(request(CHECK_PATH, checkBody))
  expect(res.status).toBe(200)
  expect(res.headers.get('cache-control')).toBe('private, no-store')
  await expect(res.json()).resolves.toEqual(okPayload)
  expect(adminCheckGameItem).toHaveBeenCalledWith({
    gameKey: 'chapter-06-chart-match',
    orderIndex: 1,
    answer: 'type=line|elements=axis_titles+title',
  })
})

test('successful admin submit returns the preview result with private no-store', async () => {
  const okPayload = {
    ok: true,
    score: 1000,
    accuracy: 1,
    stars: 3,
    correct_count: 1,
    total_items: 1,
    longest_streak: 1,
    passed: true,
    feedback: [
      { order_index: 1, correct: true, correct_answer: 'pick=table', explanation_th: 'why' },
    ],
    best: { score: 1000, stars: 3, is_personal_best: false },
    reward: { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'preview' },
  }
  adminSubmitGame.mockResolvedValue(okPayload)
  const res = await submitPost(
    request(SUBMIT_PATH, { ...submitBody, mode: 'practice', duration_ms: 4321 }),
  )
  expect(res.status).toBe(200)
  expect(res.headers.get('cache-control')).toBe('private, no-store')
  await expect(res.json()).resolves.toEqual(okPayload)
  expect(adminSubmitGame).toHaveBeenCalledWith({
    gameKey: 'chapter-06-chart-match',
    answers: submitBody.answers,
    mode: 'practice',
    durationMs: 4321,
  })
})

test('admin check failure statuses map to safe HTTP codes and detail tokens', async () => {
  const cases: Array<{
    result: { ok: false; status: string; detail: string }
    status: number
    detail: string
  }> = [
    { result: { ok: false, status: 'invalid_input', detail: 'invalid_item' }, status: 400, detail: 'invalid_item' },
    { result: { ok: false, status: 'invalid_input', detail: 'invalid_answer_format' }, status: 400, detail: 'invalid_answer_format' },
    { result: { ok: false, status: 'unauthorized', detail: 'unauthorized' }, status: 401, detail: 'unauthorized' },
    { result: { ok: false, status: 'denied', detail: 'forbidden' }, status: 403, detail: 'forbidden' },
    { result: { ok: false, status: 'not_found', detail: 'game_not_found' }, status: 404, detail: 'game_not_found' },
    { result: { ok: false, status: 'not_found', detail: 'invalid_item' }, status: 404, detail: 'invalid_item' },
    { result: { ok: false, status: 'not_found', detail: 'game_empty' }, status: 404, detail: 'game_empty' },
    { result: { ok: false, status: 'not-configured', detail: 'not-configured' }, status: 503, detail: 'not-configured' },
    { result: { ok: false, status: 'error', detail: 'unsupported_template' }, status: 500, detail: 'unsupported_template' },
    { result: { ok: false, status: 'error', detail: 'error' }, status: 500, detail: 'error' },
  ]
  for (const item of cases) {
    adminCheckGameItem.mockResolvedValueOnce(item.result)
    const res = await checkPost(request(CHECK_PATH, checkBody))
    expect(res.status, JSON.stringify(item.result)).toBe(item.status)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    await expect(res.json()).resolves.toEqual({ ok: false, detail: item.detail })
  }
})

test('admin submit failure statuses map to safe HTTP codes and detail tokens', async () => {
  const cases: Array<{
    result: { ok: false; status: string; detail: string }
    status: number
    detail: string
  }> = [
    { result: { ok: false, status: 'invalid_input', detail: 'incomplete_answers' }, status: 400, detail: 'incomplete_answers' },
    { result: { ok: false, status: 'invalid_input', detail: 'unknown_answers' }, status: 400, detail: 'unknown_answers' },
    { result: { ok: false, status: 'unauthorized', detail: 'unauthorized' }, status: 401, detail: 'unauthorized' },
    { result: { ok: false, status: 'denied', detail: 'forbidden' }, status: 403, detail: 'forbidden' },
    { result: { ok: false, status: 'not_found', detail: 'game_not_found' }, status: 404, detail: 'game_not_found' },
    { result: { ok: false, status: 'not_found', detail: 'game_empty' }, status: 404, detail: 'game_empty' },
    { result: { ok: false, status: 'conflict', detail: 'conflict' }, status: 409, detail: 'conflict' },
    { result: { ok: false, status: 'too_many_requests', detail: 'rate_limited' }, status: 429, detail: 'rate_limited' },
    { result: { ok: false, status: 'not-configured', detail: 'not-configured' }, status: 503, detail: 'not-configured' },
    { result: { ok: false, status: 'error', detail: 'unsupported_template' }, status: 500, detail: 'unsupported_template' },
    { result: { ok: false, status: 'error', detail: 'conflict' }, status: 409, detail: 'conflict' },
    { result: { ok: false, status: 'error', detail: 'rate_limited' }, status: 429, detail: 'rate_limited' },
    { result: { ok: false, status: 'error', detail: 'error' }, status: 500, detail: 'error' },
  ]
  for (const item of cases) {
    adminSubmitGame.mockResolvedValueOnce(item.result)
    const res = await submitPost(request(SUBMIT_PATH, submitBody))
    expect(res.status, JSON.stringify(item.result)).toBe(item.status)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    await expect(res.json()).resolves.toEqual({ ok: false, detail: item.detail })
  }
})

const checkOkPayload = {
  ok: true,
  correct: false,
  correct_answer: 'type=line|elements=axis_titles+title',
  explanation_th: 'why',
}

test('admin check limiter: 429 rate_limited with Retry-After after the per-IP budget, never calls RPC', async () => {
  process.env.PPGA_GAME_CHECK_MAX_CHECKS = '3'
  process.env.PPGA_GAME_CHECK_WINDOW_SECONDS = '45'
  resetGameCheckLimiter()
  adminCheckGameItem.mockResolvedValue(checkOkPayload)
  const ip = { 'x-forwarded-for': '203.0.113.91' }

  for (let index = 0; index < 3; index += 1) {
    const res = await checkPost(request(CHECK_PATH, checkBody, ip))
    expect(res.status, `call ${index + 1}`).toBe(200)
  }
  expect(adminCheckGameItem).toHaveBeenCalledTimes(3)

  const blocked = await checkPost(request(CHECK_PATH, checkBody, ip))
  expect(blocked.status).toBe(429)
  expect(blocked.headers.get('cache-control')).toBe('private, no-store')
  const retryAfter = Number(blocked.headers.get('retry-after'))
  expect(Number.isInteger(retryAfter)).toBe(true)
  expect(retryAfter).toBeGreaterThanOrEqual(1)
  expect(retryAfter).toBeLessThanOrEqual(45)
  await expect(blocked.json()).resolves.toEqual({ ok: false, detail: 'rate_limited' })
  expect(adminCheckGameItem).toHaveBeenCalledTimes(3)

  const blockedMalformed = await checkPost(request(CHECK_PATH, {}, ip))
  expect(blockedMalformed.status).toBe(429)
  expect(adminCheckGameItem).toHaveBeenCalledTimes(3)

  // A different IP has its own bucket.
  const otherIp = await checkPost(
    request(CHECK_PATH, checkBody, { 'x-forwarded-for': '203.0.113.92' }),
  )
  expect(otherIp.status).toBe(200)
  expect(adminCheckGameItem).toHaveBeenCalledTimes(4)

  resetGameCheckLimiter()
  const afterReset = await checkPost(request(CHECK_PATH, checkBody, ip))
  expect(afterReset.status).toBe(200)
  expect(adminCheckGameItem).toHaveBeenCalledTimes(5)
})

test('admin check limiter: gate denials and cross-origin rejections do not consume a slot', async () => {
  process.env.PPGA_GAME_CHECK_MAX_CHECKS = '1'
  resetGameCheckLimiter()
  adminCheckGameItem.mockResolvedValue(checkOkPayload)
  const ip = { 'x-forwarded-for': '198.51.100.7' }

  const foreign = await checkPost(
    request(CHECK_PATH, checkBody, { ...ip, origin: 'https://evil.example' }),
  )
  expect(foreign.status).toBe(403)

  callerRoleGate.mockResolvedValueOnce({ kind: 'denied', role: 'teacher' })
  const denied = await checkPost(request(CHECK_PATH, checkBody, ip))
  expect(denied.status).toBe(403)

  const allowed = await checkPost(request(CHECK_PATH, checkBody, ip))
  expect(allowed.status).toBe(200)
  expect(adminCheckGameItem).toHaveBeenCalledTimes(1)
  const second = await checkPost(request(CHECK_PATH, checkBody, ip))
  expect(second.status).toBe(429)
})

test('admin arcade routes stay admin-gated, no-store and write-free', () => {
  const checkRoute = readFileSync(`${process.cwd()}/app/api/admin/arcade/check/route.ts`, 'utf8')
  const submitRoute = readFileSync(`${process.cwd()}/app/api/admin/arcade/submit/route.ts`, 'utf8')
  for (const route of [checkRoute, submitRoute]) {
    expect(route).toContain("callerRoleGate('admin')")
    expect(route).toContain('gateFailureResponse')
    expect(route).toContain('rejectCrossOrigin')
    expect(route).toContain('unsupported_media_type')
    expect(route).toContain('jsonNoStore')
    expect(route).not.toMatch(/\.insert\(|\.update\(|\.delete\(|\.upsert\(/)
    expect(route).not.toContain('service_role')
    expect(route).not.toContain('createSupabase')
  }
  expect(checkRoute).toContain('adminCheckGameItem')
  expect(checkRoute).toContain("detail: 'rate_limited'")
  expect(submitRoute).toContain('adminSubmitGame')
})
