import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const submitGame = vi.fn()
vi.mock('../../lib/sup/games', () => ({
  submitGame: (...args: unknown[]) => submitGame(...args),
}))

import { NextRequest } from 'next/server'

import { POST as submitPost } from '../../app/api/games/submit/route'

const validBody = {
  game_key: 'chapter-04-text-doctor',
  answers: {
    '1': 'z1=c|z2=e',
    '2': 'z1=b|z2=c',
    '3': 'z1=c|z2=e',
    '4': 'z1=b|z2=d',
    '5': 'z1=a|z2=c',
    '6': 'z1=a|z2=c',
  },
}

function request(body: unknown, headers: Record<string, string> = {}, raw?: string) {
  return new NextRequest('http://127.0.0.1:3000/api/games/submit', {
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
  return new NextRequest('http://127.0.0.1:3000/api/games/submit', {
    method: 'POST',
    headers,
    body: new TextEncoder().encode(payload),
  })
}

beforeEach(() => {
  submitGame.mockReset()
  delete process.env.PPGA_ALLOWED_ORIGINS
})

afterEach(() => {
  vi.restoreAllMocks()
})

test('cross-origin submit is rejected before the server helper', async () => {
  const res = await submitPost(request(validBody, { origin: 'https://evil.example' }))
  expect(res.status).toBe(403)
  expect(res.headers.get('cache-control')).toBe('private, no-store')
  await expect(res.json()).resolves.toEqual({ ok: false, detail: 'origin_not_allowed' })
  expect(submitGame).not.toHaveBeenCalled()
})

test('submit requires a JSON content-type before parsing the body', async () => {
  for (const contentType of [
    null,
    'text/plain',
    'application/x-www-form-urlencoded',
    'application/jsonp',
  ]) {
    const res = await submitPost(requestWithContentType(validBody, contentType))
    expect(res.status, String(contentType)).toBe(415)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    await expect(res.json()).resolves.toEqual({
      ok: false,
      detail: 'unsupported_media_type',
    })
  }
  expect(submitGame).not.toHaveBeenCalled()

  submitGame.mockResolvedValueOnce({
    ok: false,
    status: 'invalid_input',
    detail: 'incomplete_answers',
  })
  const withCharset = await submitPost(
    requestWithContentType(validBody, 'application/json; charset=utf-8'),
  )
  expect(withCharset.status).toBe(400)
  expect(submitGame).toHaveBeenCalledTimes(1)
})

test('malformed submit bodies return 400 invalid_input without calling the RPC helper', async () => {
  const tooManyAnswers = Object.fromEntries(
    Array.from({ length: 51 }, (_, index) => [String(index + 1), 'a']),
  )
  const cases: Array<{ body?: unknown; raw?: string }> = [
    { body: {} },
    { body: { game_key: 'chapter-04-text-doctor' } },
    { body: { game_key: 'bad key', answers: { '1': 'a' } } },
    { body: { game_key: 'chapter-04-text-doctor', answers: ['a'] } },
    { body: { game_key: 'chapter-04-text-doctor', answers: { '1': 1 } } },
    { body: { game_key: 'chapter-04-text-doctor', answers: { '1': '' } } },
    { body: { game_key: 'chapter-04-text-doctor', answers: { '1': '   ' } } },
    { body: { game_key: 'chapter-04-text-doctor', answers: { '1': 'a'.repeat(513) } } },
    { body: { game_key: 'chapter-04-text-doctor', answers: { x: 'a' } } },
    { body: { game_key: 'chapter-04-text-doctor', answers: tooManyAnswers } },
    { body: { game_key: 'chapter-04-text-doctor', answers: { '1': 'a' }, mode: 'speedrun' } },
    { body: { game_key: 'chapter-04-text-doctor', answers: { '1': 'a' }, duration_ms: -1 } },
    { body: { game_key: 'chapter-04-text-doctor', answers: { '1': 'a' }, duration_ms: 2147483648 } },
    { body: { ...validBody, score: 1000 } },
    { raw: 'not json' },
    {
      body: {
        ...validBody,
        answers: { ...validBody.answers, '1': 'a' + String.fromCharCode(0) },
      },
    },
    {
      body: {
        ...validBody,
        answers: { ...validBody.answers, '1': 'a' + String.fromCharCode(1) },
      },
    },
    {
      body: {
        ...validBody,
        answers: { ...validBody.answers, '1': 'a\tb' },
      },
    },
    {
      body: {
        ...validBody,
        answers: { ...validBody.answers, '1': 'a' + String.fromCharCode(127) },
      },
    },
  ]
  for (const entry of cases) {
    const res = await submitPost(request(entry.body, {}, entry.raw))
    expect(res.status, JSON.stringify(entry)).toBe(400)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    await expect(res.json()).resolves.toEqual({ ok: false, detail: 'invalid_input' })
  }
  expect(submitGame).not.toHaveBeenCalled()
})

test('NUL and control characters in raw JSON answers return 400 invalid_input', async () => {
  const nulRaw = JSON.stringify({
    game_key: 'chapter-04-text-doctor',
    answers: { '1': 'a' + String.fromCharCode(0) },
  })
  expect(nulRaw).toContain('\\u0000')
  const res = await submitPost(request(undefined, {}, nulRaw))
  expect(res.status).toBe(400)
  expect(res.headers.get('cache-control')).toBe('private, no-store')
  await expect(res.json()).resolves.toEqual({ ok: false, detail: 'invalid_input' })
  expect(submitGame).not.toHaveBeenCalled()
})

test('successful submit returns the server result with private no-store', async () => {
  const okPayload = {
    ok: true,
    score: 1000,
    accuracy: 1,
    stars: 3,
    correct_count: 6,
    total_items: 6,
    longest_streak: 6,
    passed: true,
    feedback: [
      { order_index: 1, correct: true, correct_answer: 'z1=c|z2=e', explanation_th: 'why' },
    ],
    best: { score: 1000, stars: 3, is_personal_best: true },
    reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
  }
  submitGame.mockResolvedValue(okPayload)
  const res = await submitPost(
    request({ ...validBody, mode: 'practice', duration_ms: 4321 }),
  )
  expect(res.status).toBe(200)
  expect(res.headers.get('cache-control')).toBe('private, no-store')
  await expect(res.json()).resolves.toEqual(okPayload)
  expect(submitGame).toHaveBeenCalledWith({
    gameKey: 'chapter-04-text-doctor',
    answers: validBody.answers,
    mode: 'practice',
    durationMs: 4321,
  })
})

test('failure statuses map to safe HTTP codes and detail tokens', async () => {
  const cases: Array<{
    result: { ok: false; status: string; detail: string }
    status: number
    detail: string
  }> = [
    { result: { ok: false, status: 'invalid_input', detail: 'incomplete_answers' }, status: 400, detail: 'incomplete_answers' },
    { result: { ok: false, status: 'unauthorized', detail: 'unauthorized' }, status: 401, detail: 'unauthorized' },
    { result: { ok: false, status: 'denied', detail: 'gate_closed' }, status: 403, detail: 'gate_closed' },
    { result: { ok: false, status: 'denied', detail: 'forbidden' }, status: 403, detail: 'forbidden' },
    { result: { ok: false, status: 'not_found', detail: 'game_not_found' }, status: 404, detail: 'game_not_found' },
    { result: { ok: false, status: 'conflict', detail: 'conflict' }, status: 409, detail: 'conflict' },
    { result: { ok: false, status: 'too_many_requests', detail: 'rate_limited' }, status: 429, detail: 'rate_limited' },
    { result: { ok: false, status: 'not-configured', detail: 'not-configured' }, status: 503, detail: 'not-configured' },
    { result: { ok: false, status: 'error', detail: 'error' }, status: 500, detail: 'error' },
    { result: { ok: false, status: 'error', detail: 'conflict' }, status: 409, detail: 'conflict' },
    { result: { ok: false, status: 'error', detail: 'too_many_requests' }, status: 429, detail: 'too_many_requests' },
  ]
  for (const item of cases) {
    submitGame.mockResolvedValueOnce(item.result)
    const res = await submitPost(request(validBody))
    expect(res.status, JSON.stringify(item.result)).toBe(item.status)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    await expect(res.json()).resolves.toEqual({ ok: false, detail: item.detail })
  }
})
