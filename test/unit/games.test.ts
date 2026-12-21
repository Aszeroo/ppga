import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const createSupaSessionClient = vi.fn()
vi.mock('../../lib/sup/sessionClient', () => ({
  createSupaSessionClient: (...args: unknown[]) => createSupaSessionClient(...args),
}))

import {
  GAME_DAILY_XP_CAP,
  GAME_PASS_SCORE,
  GAME_REWARD_CONTRACT,
  GAME_TEMPLATES,
  GAME_XP_PER_CLEAR,
  MVP_GAME_KEYS,
  formatOrderAnswer,
  gameChoiceOptions,
  gameOrderCards,
  gamePassed,
  gameResultBand,
  gameStarsForScore,
  isGameKey,
  parseOrderAnswer,
  type GameItemPayload,
} from '../../lib/games'
import { readGameStart, submitGame } from '../../lib/sup/games'

beforeEach(() => {
  createSupaSessionClient.mockReset()
})

afterEach(() => {
  vi.restoreAllMocks()
})

test('pure contract constants match the provisional D8/D9 defaults', () => {
  expect(GAME_TEMPLATES).toEqual(['slide_doctor', 'quick_match', 'order_up', 'scenario_branch'])
  expect(MVP_GAME_KEYS).toEqual({
    textDoctor: 'chapter-04-text-doctor',
    chartMatch: 'chapter-06-chart-match',
    timingDirector: 'chapter-08-timing-director',
  })
  expect(GAME_REWARD_CONTRACT).toEqual({
    xpPerClear: 10,
    dailyCap: 50,
    passScore: 600,
    starTwoScore: 700,
    starThreeScore: 900,
  })
  expect(GAME_XP_PER_CLEAR).toBe(10)
  expect(GAME_DAILY_XP_CAP).toBe(50)
  expect(GAME_PASS_SCORE).toBe(600)
})

test('stars, pass state, and result band follow the score thresholds', () => {
  expect(gameStarsForScore(0)).toBe(1)
  expect(gameStarsForScore(699)).toBe(1)
  expect(gameStarsForScore(700)).toBe(2)
  expect(gameStarsForScore(899)).toBe(2)
  expect(gameStarsForScore(900)).toBe(3)
  expect(gameStarsForScore(1000)).toBe(3)

  expect(gamePassed(599)).toBe(false)
  expect(gamePassed(600)).toBe(true)

  expect(gameResultBand(599)).toBe('not_cleared')
  expect(gameResultBand(600)).toBe('cleared')
  expect(gameResultBand(700)).toBe('two_stars')
  expect(gameResultBand(900)).toBe('three_stars')
})

test('order_up answer helpers use the canonical comma-joined key list', () => {
  expect(formatOrderAnswer([' c ', 'a', '', 'd', 'b'])).toBe('c,a,d,b')
  expect(parseOrderAnswer('c, a,,d,b')).toEqual(['c', 'a', 'd', 'b'])
  expect(parseOrderAnswer('a,b,c')).toEqual(['a', 'b', 'c'])
  expect(formatOrderAnswer([])).toBe('')
})

test('game key and payload extractors are strict', () => {
  expect(isGameKey('chapter-04-text-doctor')).toBe(true)
  expect(isGameKey('ab')).toBe(false)
  expect(isGameKey('Chapter-04')).toBe(false)
  expect(isGameKey(null)).toBe(false)

  const choicePayload: GameItemPayload = {
    options: [
      { key: 'a', text_th: 'one' },
      { key: 'b', text_th: 'two' },
    ],
  }
  expect(gameChoiceOptions(choicePayload)).toHaveLength(2)
  expect(gameChoiceOptions({})).toEqual([])

  const orderPayload: GameItemPayload = {
    cards: [
      { key: 'c', text_th: 'three' },
      { key: 'a', text_th: 'one' },
    ],
  }
  expect(gameOrderCards(orderPayload).map((card) => card.key)).toEqual(['c', 'a'])
  expect(gameOrderCards({})).toEqual([])
})

function fakeClient(rpcResult: unknown, hasSession = true) {
  const rpc = vi.fn().mockResolvedValue(rpcResult)
  return {
    rpc,
    sup: {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: hasSession ? { access_token: 'token' } : null },
        }),
      },
      rpc,
    },
  }
}

test('readGameStart validates the key before any client or RPC call', async () => {
  createSupaSessionClient.mockResolvedValue(null)
  await expect(readGameStart('bad key')).resolves.toEqual({
    status: 'invalid_input',
    detail: 'invalid_game_key',
  })
  expect(createSupaSessionClient).not.toHaveBeenCalled()
})

test('readGameStart maps missing configuration, missing session, success and failures', async () => {
  createSupaSessionClient.mockResolvedValueOnce(null)
  await expect(readGameStart('chapter-04-text-doctor')).resolves.toEqual({
    status: 'not-configured',
    detail: 'not-configured',
  })

  const noSession = fakeClient({ data: null, error: null }, false)
  createSupaSessionClient.mockResolvedValueOnce(noSession.sup)
  await expect(readGameStart('chapter-04-text-doctor')).resolves.toEqual({
    status: 'unauthorized',
    detail: 'unauthorized',
  })

  const okPayload = {
    status: 'ok',
    game: {
      game_key: 'chapter-04-text-doctor',
      chapter_key: 'chapter-04',
      template: 'slide_doctor',
      title_th: 'title',
      description_th: 'desc',
    },
    items: [
      {
        order_index: 1,
        prompt_th: 'prompt',
        payload: {
          slide: { title_th: 'title', lines: ['line'] },
          options: [
            { key: 'a', text_th: 'one' },
            { key: 'b', text_th: 'two' },
          ],
        },
      },
    ],
    best: { score: 0, stars: 0 },
    attempts: 0,
    reward: { xp_per_clear: 10, daily_cap: 50, daily_xp: 0, cleared: false },
  }
  const okClient = fakeClient({ data: okPayload, error: null })
  createSupaSessionClient.mockResolvedValueOnce(okClient.sup)
  await expect(readGameStart('chapter-04-text-doctor')).resolves.toEqual(okPayload)
  expect(okClient.rpc).toHaveBeenCalledWith('ppg_game_start', {
    p_game_key: 'chapter-04-text-doctor',
  })

  console.error = vi.fn()
  const deniedClient = fakeClient({ data: null, error: { message: 'permission_denied' } })
  createSupaSessionClient.mockResolvedValueOnce(deniedClient.sup)
  await expect(readGameStart('chapter-04-text-doctor')).resolves.toEqual({
    status: 'denied',
    detail: 'forbidden',
  })

  const gateClient = fakeClient({ data: null, error: { message: 'gate_closed: no' } })
  createSupaSessionClient.mockResolvedValueOnce(gateClient.sup)
  await expect(readGameStart('chapter-04-text-doctor')).resolves.toEqual({
    status: 'denied',
    detail: 'gate_closed',
  })

  const notFoundClient = fakeClient({
    data: { status: 'not_found', detail: 'game_not_found' },
    error: null,
  })
  createSupaSessionClient.mockResolvedValueOnce(notFoundClient.sup)
  await expect(readGameStart('chapter-04-text-doctor')).resolves.toEqual({
    status: 'not_found',
    detail: 'game_not_found',
  })

  const malformed = fakeClient({ data: { status: 'ok', items: 'not-an-array' }, error: null })
  createSupaSessionClient.mockResolvedValueOnce(malformed.sup)
  await expect(readGameStart('chapter-04-text-doctor')).resolves.toEqual({
    status: 'error',
    detail: 'error',
  })
})

test('readGameStart logs malformed ok/unknown start statuses instead of mapping them', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  for (const payload of [
    { status: 'ok' },
    { status: 'ok', detail: 'ok' },
    { status: 'unexpected', detail: 'ok' },
  ]) {
    const client = fakeClient({ data: payload, error: null })
    createSupaSessionClient.mockResolvedValueOnce(client.sup)
    await expect(readGameStart('chapter-04-text-doctor')).resolves.toEqual({
      status: 'error',
      detail: 'error',
    })
  }
  expect(log).toHaveBeenCalledTimes(3)
  expect(log).toHaveBeenCalledWith('[games start]', 'malformed start payload')
})

test('readGameStart deep-validates game metadata, item payload shape and mismatched keys', async () => {
  createSupaSessionClient.mockResolvedValue(null)
  const base = {
    status: 'ok',
    game: {
      game_key: 'chapter-04-text-doctor',
      chapter_key: 'chapter-04',
      template: 'slide_doctor',
      title_th: 'title',
      description_th: 'desc',
    },
    items: [
      {
        order_index: 1,
        prompt_th: 'prompt',
        payload: {
          slide: { title_th: 'title', lines: ['line'] },
          options: [
            { key: 'a', text_th: 'one' },
            { key: 'b', text_th: 'two' },
          ],
        },
      },
    ],
    best: { score: 0, stars: 0 },
    attempts: 0,
    reward: { xp_per_clear: 10, daily_cap: 50, daily_xp: 0, cleared: false },
  }
  const variants = [
    { ...base, game: { ...base.game, game_key: 'chapter-06-chart-match' } },
    { ...base, game: { ...base.game, template: 'unknown-template' } },
    {
      ...base,
      items: [
        {
          ...base.items[0],
          payload: { ...base.items[0].payload, options: [] },
        },
      ],
    },
    {
      ...base,
      items: [
        {
          ...base.items[0],
          payload: {
            ...base.items[0].payload,
            options: [
              { key: 'a', text_th: 'one' },
              { key: 'a', text_th: 'duplicate' },
            ],
          },
        },
      ],
    },
    {
      ...base,
      items: [
        {
          ...base.items[0],
          payload: { slide: { title_th: 'title', lines: [] }, options: base.items[0].payload.options },
        },
      ],
    },
    { ...base, reward: { ...base.reward, cleared: 'no' } },
  ]
  console.error = vi.fn()
  for (const variant of variants) {
    const client = fakeClient({ data: variant, error: null })
    createSupaSessionClient.mockResolvedValueOnce(client.sup)
    await expect(readGameStart('chapter-04-text-doctor')).resolves.toEqual({
      status: 'error',
      detail: 'error',
    })
  }
})

test('submitGame validates input shape before calling Supabase', async () => {
  createSupaSessionClient.mockResolvedValue(null)

  await expect(
    submitGame({ gameKey: 'bad key', answers: { '1': 'a' } }),
  ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_game_key' })
  await expect(
    submitGame({
      gameKey: 'chapter-04-text-doctor',
      answers: ['a'] as unknown as Record<string, string>,
    }),
  ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_answers' })
  await expect(
    submitGame({
      gameKey: 'chapter-04-text-doctor',
      answers: { '1': 5 } as unknown as Record<string, string>,
    }),
  ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_answer_format' })
  await expect(
    submitGame({ gameKey: 'chapter-04-text-doctor', answers: { '1': '' } }),
  ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_answer_format' })
  await expect(
    submitGame({ gameKey: 'chapter-04-text-doctor', answers: { '1': '   ' } }),
  ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_answer_format' })
  await expect(
    submitGame({ gameKey: 'chapter-04-text-doctor', answers: { '1': 'a'.repeat(513) } }),
  ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_answer_format' })
  for (const badValue of [
    'a' + String.fromCharCode(0),
    'a' + String.fromCharCode(1) + 'b',
    'a\tb',
    'a' + String.fromCharCode(127),
  ]) {
    await expect(
      submitGame({ gameKey: 'chapter-04-text-doctor', answers: { '1': badValue } }),
    ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_answer_format' })
  }
  await expect(
    submitGame({ gameKey: 'chapter-04-text-doctor', answers: { x: 'a' } }),
  ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_answer_format' })
  await expect(
    submitGame({
      gameKey: 'chapter-04-text-doctor',
      answers: Object.fromEntries(
        Array.from({ length: 51 }, (_, index) => [String(index + 1), 'a']),
      ),
    }),
  ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_answers' })
  await expect(
    submitGame({
      gameKey: 'chapter-04-text-doctor',
      answers: { '1': 'a' },
      mode: 'speedrun' as never,
    }),
  ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_mode' })
  await expect(
    submitGame({
      gameKey: 'chapter-04-text-doctor',
      answers: { '1': 'a' },
      durationMs: -1,
    }),
  ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_duration' })
  expect(createSupaSessionClient).not.toHaveBeenCalled()
})

test('submitGame uses a plain jsonb answers object and maps success/failure/error', async () => {
  createSupaSessionClient.mockResolvedValueOnce(null)
  await expect(
    submitGame({
      gameKey: 'chapter-04-text-doctor',
      answers: { '1': 'b' },
    }),
  ).resolves.toEqual({ ok: false, status: 'not-configured', detail: 'not-configured' })

  const noSession = fakeClient({ data: null, error: null }, false)
  createSupaSessionClient.mockResolvedValueOnce(noSession.sup)
  await expect(
    submitGame({
      gameKey: 'chapter-04-text-doctor',
      answers: { '1': 'b' },
    }),
  ).resolves.toEqual({ ok: false, status: 'unauthorized', detail: 'unauthorized' })

  const okPayload = {
    ok: true,
    score: 1000,
    accuracy: 1,
    stars: 3,
    correct_count: 6,
    total_items: 6,
    longest_streak: 6,
    passed: true,
    feedback: Array.from({ length: 6 }, (_, index) => ({
      order_index: index + 1,
      correct: true,
      correct_answer: 'b',
      explanation_th: 'why',
    })),
    best: { score: 1000, stars: 3, is_personal_best: true },
    reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
  }
  const okClient = fakeClient({ data: okPayload, error: null })
  createSupaSessionClient.mockResolvedValueOnce(okClient.sup)
  await expect(
    submitGame({
      gameKey: 'chapter-04-text-doctor',
      answers: { '1': 'b' },
      mode: 'practice',
      durationMs: 1234,
    }),
  ).resolves.toEqual(okPayload)
  expect(okClient.rpc).toHaveBeenCalledWith('ppg_game_submit', {
    p_game_key: 'chapter-04-text-doctor',
    p_answers: { '1': 'b' },
    p_mode: 'practice',
    p_duration_ms: 1234,
  })
  expect(typeof okClient.rpc.mock.calls[0][1].p_answers).toBe('object')

  console.error = vi.fn()
  const invalidClient = fakeClient({
    data: { ok: false, status: 'invalid_input', detail: 'incomplete_answers' },
    error: null,
  })
  createSupaSessionClient.mockResolvedValueOnce(invalidClient.sup)
  await expect(
    submitGame({ gameKey: 'chapter-04-text-doctor', answers: { '1': 'b' } }),
  ).resolves.toEqual({
    ok: false,
    status: 'invalid_input',
    detail: 'incomplete_answers',
  })

  const gateClient = fakeClient({
    data: null,
    error: { message: 'gate_closed: gate must pass' },
  })
  createSupaSessionClient.mockResolvedValueOnce(gateClient.sup)
  await expect(
    submitGame({ gameKey: 'chapter-04-text-doctor', answers: { '1': 'b' } }),
  ).resolves.toEqual({ ok: false, status: 'denied', detail: 'gate_closed' })

  const malformed = fakeClient({ data: { ok: true, score: '1000' }, error: null })
  createSupaSessionClient.mockResolvedValueOnce(malformed.sup)
  await expect(
    submitGame({ gameKey: 'chapter-04-text-doctor', answers: { '1': 'b' } }),
  ).resolves.toEqual({ ok: false, status: 'error', detail: 'error' })

  const malformedVariants = [
    { ...okPayload, feedback: okPayload.feedback.slice(0, 1) },
    {
      ...okPayload,
      feedback: okPayload.feedback.map((entry, index) =>
        index === 0 ? { ...entry, explanation_th: '' } : entry,
      ),
    },
    { ...okPayload, best: { ...okPayload.best, stars: 0 } },
    { ...okPayload, reward: { ...okPayload.reward, reason: 'something_else' } },
    { ...okPayload, reward: { ...okPayload.reward, xp_awarded: 10.5 } },
    { ...okPayload, accuracy: 2 },
  ]
  for (const variant of malformedVariants) {
    const client = fakeClient({ data: variant, error: null })
    createSupaSessionClient.mockResolvedValueOnce(client.sup)
    await expect(
      submitGame({ gameKey: 'chapter-04-text-doctor', answers: { '1': 'b' } }),
    ).resolves.toEqual({ ok: false, status: 'error', detail: 'error' })
  }
})
