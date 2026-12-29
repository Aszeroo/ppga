import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'

vi.mock('server-only', () => ({}))

const createSupaSessionClient = vi.fn()
vi.mock('../../lib/sup/sessionClient', () => ({
  createSupaSessionClient: (...args: unknown[]) => createSupaSessionClient(...args),
}))

import {
  adminCheckGameItem,
  adminGameCatalog,
  adminGameStart,
  adminSubmitGame,
  checkGameItem,
  readGameStart,
  submitGame,
} from '../../lib/sup/games'
import type { GameAdminCatalogRow } from '../../lib/games'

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

const CHART_PAYLOAD = {
  kind: 'chart_lab',
  story_th: 'story',
  title_th: 'title',
  axis_x_th: 'x',
  axis_y_th: 'y',
  legend_th: 'legend',
  data: { labels: ['A'], values: [1] },
  chartOptions: [
    { key: 'pie', label_th: 'pie' },
    { key: 'column', label_th: 'column' },
    { key: 'line', label_th: 'line' },
    { key: 'scatter', label_th: 'scatter' },
  ],
  elementOptions: [
    { key: 'title', label_th: 'title' },
    { key: 'legend', label_th: 'legend' },
    { key: 'data_labels', label_th: 'data labels' },
    { key: 'axis_titles', label_th: 'axis titles' },
  ],
}

function startOkPayload(overrides: Record<string, unknown> = {}) {
  return {
    status: 'ok',
    game: {
      game_key: 'chapter-06-chart-match',
      chapter_key: 'chapter-06',
      template: 'chart_lab',
      title_th: 'Chart Match',
      description_th: 'Match the chart',
    },
    items: [{ order_index: 1, prompt_th: 'Pick the chart', payload: CHART_PAYLOAD }],
    best: { score: 0, stars: 0 },
    attempts: 0,
    reward: { xp_per_clear: 0, daily_cap: 50, daily_xp: 0, cleared: false },
    ...overrides,
  }
}

function previewSubmitOkPayload(overrides: Record<string, unknown> = {}) {
  return {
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
    ...overrides,
  }
}

const savedConsoleError = console.error

beforeEach(() => {
  createSupaSessionClient.mockReset()
  console.error = vi.fn()
})

afterEach(() => {
  console.error = savedConsoleError
  vi.restoreAllMocks()
})

// ---------------------------------------------------------------------------
// Pure contracts
// ---------------------------------------------------------------------------

test('GameRewardReason includes preview and admin catalog row type carries publication_state', () => {
  const row: GameAdminCatalogRow = {
    game_key: 'chapter-06-chart-match',
    chapter_key: 'chapter-06',
    template: 'chart_lab',
    title_th: 'Chart Match',
    description_th: 'Match the chart',
    publication_state: 'draft',
  }
  expect(row.publication_state).toBe('draft')
  const reason: import('../../lib/games').GameRewardReason = 'preview'
  expect(reason).toBe('preview')
})

test('the repository has 58 local migrations including the admin preview migration', () => {
  const dir = `${process.cwd()}/supabase/migrations`
  const files = readdirSync(dir).filter((name) => name.endsWith('.sql'))
  expect(files).toHaveLength(58)
  expect(files).toContain('20261229000100_arcade_admin_preview.sql')
  const sql = readFileSync(`${dir}/20261229000100_arcade_admin_preview.sql`, 'utf8')
  for (const fn of [
    'ppg_game_admin_catalog',
    'ppg_game_admin_start',
    'ppg_game_admin_check_item',
    'ppg_game_admin_submit',
  ]) {
    expect(sql).toContain(`function public.${fn}`)
  }
  expect(sql).not.toMatch(/insert into public\.ppg_game_attempts/i)
  expect(sql).not.toMatch(/insert into public\.ppg_xp_ledger/i)
})

// ---------------------------------------------------------------------------
// adminGameCatalog
// ---------------------------------------------------------------------------

test('adminGameCatalog maps missing config, missing session, rows, empty, denied and errors', async () => {
  createSupaSessionClient.mockResolvedValueOnce(null)
  await expect(adminGameCatalog()).resolves.toEqual({
    status: 'not-configured',
    detail: 'not-configured',
  })

  const noSession = fakeClient({ data: null, error: null }, false)
  createSupaSessionClient.mockResolvedValueOnce(noSession.sup)
  await expect(adminGameCatalog()).resolves.toEqual({
    status: 'unauthorized',
    detail: 'unauthorized',
  })

  const rows = [
    {
      game_key: 'chapter-06-chart-match',
      chapter_key: 'chapter-06',
      template: 'chart_lab',
      title_th: 'Chart Match',
      description_th: 'Match the chart',
      publication_state: 'draft',
    },
    {
      game_key: 'chapter-04-text-doctor',
      chapter_key: 'chapter-04',
      template: 'slide_clinic',
      title_th: 'Text Doctor',
      description_th: 'Fix the slide',
      publication_state: 'published',
    },
  ]
  const okClient = fakeClient({ data: rows, error: null })
  createSupaSessionClient.mockResolvedValueOnce(okClient.sup)
  await expect(adminGameCatalog()).resolves.toEqual({ status: 'ok', games: rows })
  expect(okClient.rpc).toHaveBeenCalledWith('ppg_game_admin_catalog', {})

  const emptyClient = fakeClient({ data: [], error: null })
  createSupaSessionClient.mockResolvedValueOnce(emptyClient.sup)
  await expect(adminGameCatalog()).resolves.toEqual({ status: 'empty', detail: 'no games' })

  const deniedClient = fakeClient({
    data: null,
    error: { message: 'permission_denied: ppg_game_admin_catalog is admin-only' },
  })
  createSupaSessionClient.mockResolvedValueOnce(deniedClient.sup)
  await expect(adminGameCatalog()).resolves.toEqual({ status: 'denied', detail: 'forbidden' })

  const errorClient = fakeClient({ data: null, error: { message: 'connection reset' } })
  createSupaSessionClient.mockResolvedValueOnce(errorClient.sup)
  await expect(adminGameCatalog()).resolves.toEqual({ status: 'error', detail: 'error' })

  const notArray = fakeClient({ data: { games: rows }, error: null })
  createSupaSessionClient.mockResolvedValueOnce(notArray.sup)
  await expect(adminGameCatalog()).resolves.toEqual({ status: 'error', detail: 'error' })
})

test('adminGameCatalog rejects archived/unknown publication states and malformed rows', async () => {
  const valid = {
    game_key: 'chapter-06-chart-match',
    chapter_key: 'chapter-06',
    template: 'chart_lab',
    title_th: 'Chart Match',
    description_th: 'Match the chart',
    publication_state: 'draft',
  }
  const archived = { ...valid, game_key: 'chapter-07-old', publication_state: 'archived' }
  const scenario = {
    ...valid,
    game_key: 'chapter-08-branch',
    template: 'scenario_branch',
    publication_state: 'published',
  }
  // scenario_branch is a valid catalog template (all draft/published rows).
  const mixedClient = fakeClient({ data: [valid, archived, scenario], error: null })
  createSupaSessionClient.mockResolvedValueOnce(mixedClient.sup)
  await expect(adminGameCatalog()).resolves.toEqual({
    status: 'ok',
    games: [valid, scenario],
  })

  const allBad = fakeClient({
    data: [{ ...valid, publication_state: 'archived' }],
    error: null,
  })
  createSupaSessionClient.mockResolvedValueOnce(allBad.sup)
  await expect(adminGameCatalog()).resolves.toEqual({ status: 'error', detail: 'error' })

  const noStats = fakeClient({
    data: [{ ...valid, best: { score: 1000, stars: 3 }, attempts: 5, cleared: true }],
    error: null,
  })
  createSupaSessionClient.mockResolvedValueOnce(noStats.sup)
  await expect(adminGameCatalog()).resolves.toEqual({ status: 'ok', games: [valid] })
})

// ---------------------------------------------------------------------------
// adminGameStart
// ---------------------------------------------------------------------------

test('adminGameStart validates the key before any client or RPC call', async () => {
  createSupaSessionClient.mockResolvedValue(null)
  for (const key of ['bad key', '', 'ab', 'UPPER', null as unknown as string]) {
    await expect(adminGameStart(key)).resolves.toEqual({
      status: 'invalid_input',
      detail: 'invalid_game_key',
    })
  }
  expect(createSupaSessionClient).not.toHaveBeenCalled()
})

test('adminGameStart maps config/session and calls ppg_game_admin_start with preview validation', async () => {
  createSupaSessionClient.mockResolvedValueOnce(null)
  await expect(adminGameStart('chapter-06-chart-match')).resolves.toEqual({
    status: 'not-configured',
    detail: 'not-configured',
  })

  const noSession = fakeClient({ data: null, error: null }, false)
  createSupaSessionClient.mockResolvedValueOnce(noSession.sup)
  await expect(adminGameStart('chapter-06-chart-match')).resolves.toEqual({
    status: 'unauthorized',
    detail: 'unauthorized',
  })

  const okPayload = startOkPayload()
  const okClient = fakeClient({ data: okPayload, error: null })
  createSupaSessionClient.mockResolvedValueOnce(okClient.sup)
  await expect(adminGameStart('chapter-06-chart-match')).resolves.toEqual(okPayload)
  expect(okClient.rpc).toHaveBeenCalledWith('ppg_game_admin_start', {
    p_game_key: 'chapter-06-chart-match',
  })

  // Preview reward must be xp_per_clear 0 / daily_xp 0 / cleared false / attempts 0.
  for (const bad of [
    startOkPayload({ reward: { xp_per_clear: 10, daily_cap: 50, daily_xp: 0, cleared: false } }),
    startOkPayload({ reward: { xp_per_clear: 0, daily_cap: 50, daily_xp: 10, cleared: false } }),
    startOkPayload({ reward: { xp_per_clear: 0, daily_cap: 50, daily_xp: 0, cleared: true } }),
    startOkPayload({ reward: { xp_per_clear: 0, daily_cap: 10, daily_xp: 0, cleared: false } }),
    startOkPayload({ attempts: 1 }),
    startOkPayload({ best: { score: 600, stars: 1 } }),
    startOkPayload({
      items: [{ order_index: 1, prompt_th: 'Pick', payload: { kind: 'chart_lab' } }],
    }),
    startOkPayload({
      items: [
        {
          order_index: 1,
          prompt_th: 'Pick',
          payload: CHART_PAYLOAD,
          check_answer_key: 'type=line|elements=title',
        },
      ],
    }),
  ]) {
    const client = fakeClient({ data: bad, error: null })
    createSupaSessionClient.mockResolvedValueOnce(client.sup)
    await expect(adminGameStart('chapter-06-chart-match')).resolves.toEqual({
      status: 'error',
      detail: 'error',
    })
  }
})

test('adminGameStart maps RPC failures and error tokens', async () => {
  const failureCases: Array<{
    data: unknown
    expected: { status: string; detail: string }
  }> = [
    {
      data: { status: 'denied', detail: 'forbidden' },
      expected: { status: 'denied', detail: 'forbidden' },
    },
    {
      data: { status: 'invalid_input', detail: 'invalid_game_key' },
      expected: { status: 'invalid_input', detail: 'invalid_game_key' },
    },
    {
      data: { status: 'not_found', detail: 'game_not_found' },
      expected: { status: 'not_found', detail: 'game_not_found' },
    },
    {
      data: { status: 'not_found', detail: 'game_empty' },
      expected: { status: 'not_found', detail: 'game_empty' },
    },
    {
      data: { status: 'error', detail: 'unsupported_template' },
      expected: { status: 'error', detail: 'unsupported_template' },
    },
    {
      data: { status: 'unauthorized', detail: 'unauthorized' },
      expected: { status: 'unauthorized', detail: 'unauthorized' },
    },
    {
      data: { status: 'error', detail: 'error' },
      expected: { status: 'error', detail: 'error' },
    },
  ]
  for (const item of failureCases) {
    const client = fakeClient({ data: item.data, error: null })
    createSupaSessionClient.mockResolvedValueOnce(client.sup)
    await expect(adminGameStart('chapter-06-chart-match')).resolves.toEqual(item.expected)
  }

  const forbiddenClient = fakeClient({
    data: null,
    error: { message: 'permission_denied: admin-only' },
  })
  createSupaSessionClient.mockResolvedValueOnce(forbiddenClient.sup)
  await expect(adminGameStart('chapter-06-chart-match')).resolves.toEqual({
    status: 'denied',
    detail: 'forbidden',
  })

  const errorClient = fakeClient({ data: null, error: { message: 'boom' } })
  createSupaSessionClient.mockResolvedValueOnce(errorClient.sup)
  await expect(adminGameStart('chapter-06-chart-match')).resolves.toEqual({
    status: 'error',
    detail: 'error',
  })

  const malformed = fakeClient({ data: { status: 'what' }, error: null })
  createSupaSessionClient.mockResolvedValueOnce(malformed.sup)
  await expect(adminGameStart('chapter-06-chart-match')).resolves.toEqual({
    status: 'error',
    detail: 'error',
  })
})

test('learner readGameStart still rejects the preview reward (xp_per_clear 0)', async () => {
  const client = fakeClient({ data: startOkPayload(), error: null })
  createSupaSessionClient.mockResolvedValueOnce(client.sup)
  await expect(readGameStart('chapter-06-chart-match')).resolves.toEqual({
    status: 'error',
    detail: 'error',
  })
})

// ---------------------------------------------------------------------------
// adminCheckGameItem
// ---------------------------------------------------------------------------

test('adminCheckGameItem validates input shape before calling Supabase', async () => {
  await expect(
    adminCheckGameItem({ gameKey: 'bad key', orderIndex: 1, answer: 'pick=table' }),
  ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_game_key' })
  for (const orderIndex of [0, -1, 51, 1.5, Number.NaN]) {
    await expect(
      adminCheckGameItem({ gameKey: 'chapter-06-chart-match', orderIndex, answer: 'pick=table' }),
    ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_item' })
  }
  for (const answer of ['', '   ', 'a'.repeat(513), 'a' + String.fromCharCode(1), 'a\tb']) {
    await expect(
      adminCheckGameItem({ gameKey: 'chapter-06-chart-match', orderIndex: 1, answer }),
    ).resolves.toEqual({
      ok: false,
      status: 'invalid_input',
      detail: 'invalid_answer_format',
    })
  }
  expect(createSupaSessionClient).not.toHaveBeenCalled()
})

test('adminCheckGameItem calls ppg_game_admin_check_item and maps success/failures/errors', async () => {
  createSupaSessionClient.mockResolvedValueOnce(null)
  await expect(
    adminCheckGameItem({ gameKey: 'chapter-06-chart-match', orderIndex: 1, answer: 'pick=table' }),
  ).resolves.toEqual({ ok: false, status: 'not-configured', detail: 'not-configured' })

  const noSession = fakeClient({ data: null, error: null }, false)
  createSupaSessionClient.mockResolvedValueOnce(noSession.sup)
  await expect(
    adminCheckGameItem({ gameKey: 'chapter-06-chart-match', orderIndex: 1, answer: 'pick=table' }),
  ).resolves.toEqual({ ok: false, status: 'unauthorized', detail: 'unauthorized' })

  const okPayload = {
    ok: true,
    correct: true,
    correct_answer: 'pick=table',
    explanation_th: 'why',
  }
  const okClient = fakeClient({ data: okPayload, error: null })
  createSupaSessionClient.mockResolvedValueOnce(okClient.sup)
  await expect(
    adminCheckGameItem({ gameKey: 'chapter-06-chart-match', orderIndex: 1, answer: 'pick=table' }),
  ).resolves.toEqual(okPayload)
  expect(okClient.rpc).toHaveBeenCalledWith('ppg_game_admin_check_item', {
    p_game_key: 'chapter-06-chart-match',
    p_order_index: 1,
    p_answer: 'pick=table',
  })

  const failureCases: Array<{
    data: unknown
    expected: { ok: false; status: string; detail: string }
  }> = [
    {
      data: { ok: false, status: 'invalid_input', detail: 'invalid_answer_format' },
      expected: { ok: false, status: 'invalid_input', detail: 'invalid_answer_format' },
    },
    {
      data: { ok: false, status: 'denied', detail: 'forbidden' },
      expected: { ok: false, status: 'denied', detail: 'forbidden' },
    },
    {
      data: { ok: false, status: 'not_found', detail: 'game_not_found' },
      expected: { ok: false, status: 'not_found', detail: 'game_not_found' },
    },
    {
      data: { ok: false, status: 'not_found', detail: 'invalid_item' },
      expected: { ok: false, status: 'not_found', detail: 'invalid_item' },
    },
    {
      data: { ok: false, status: 'error', detail: 'unsupported_template' },
      expected: { ok: false, status: 'error', detail: 'unsupported_template' },
    },
  ]
  for (const item of failureCases) {
    const client = fakeClient({ data: item.data, error: null })
    createSupaSessionClient.mockResolvedValueOnce(client.sup)
    await expect(
      adminCheckGameItem({
        gameKey: 'chapter-06-chart-match',
        orderIndex: 1,
        answer: 'pick=table',
      }),
    ).resolves.toEqual(item.expected)
  }

  const forbiddenClient = fakeClient({
    data: null,
    error: { message: 'permission_denied: admin-only' },
  })
  createSupaSessionClient.mockResolvedValueOnce(forbiddenClient.sup)
  await expect(
    adminCheckGameItem({ gameKey: 'chapter-06-chart-match', orderIndex: 1, answer: 'pick=table' }),
  ).resolves.toEqual({ ok: false, status: 'denied', detail: 'forbidden' })

  const errorClient = fakeClient({ data: null, error: { message: 'boom' } })
  createSupaSessionClient.mockResolvedValueOnce(errorClient.sup)
  await expect(
    adminCheckGameItem({ gameKey: 'chapter-06-chart-match', orderIndex: 1, answer: 'pick=table' }),
  ).resolves.toEqual({ ok: false, status: 'error', detail: 'error' })

  const malformed = fakeClient({ data: { ok: true, correct: 'yes' }, error: null })
  createSupaSessionClient.mockResolvedValueOnce(malformed.sup)
  await expect(
    adminCheckGameItem({ gameKey: 'chapter-06-chart-match', orderIndex: 1, answer: 'pick=table' }),
  ).resolves.toEqual({ ok: false, status: 'error', detail: 'error' })
})

// ---------------------------------------------------------------------------
// adminSubmitGame
// ---------------------------------------------------------------------------

test('adminSubmitGame validates input shape before calling Supabase', async () => {
  createSupaSessionClient.mockResolvedValue(null)
  await expect(
    adminSubmitGame({ gameKey: 'bad key', answers: { '1': 'pick=table' } }),
  ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_game_key' })
  await expect(
    adminSubmitGame({
      gameKey: 'chapter-06-chart-match',
      answers: ['pick=table'] as unknown as Record<string, string>,
    }),
  ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_answers' })
  await expect(
    adminSubmitGame({
      gameKey: 'chapter-06-chart-match',
      answers: { '1': 'pick=table' },
      mode: 'speedrun' as never,
    }),
  ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_mode' })
  await expect(
    adminSubmitGame({
      gameKey: 'chapter-06-chart-match',
      answers: { '1': 'pick=table' },
      durationMs: -1,
    }),
  ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_duration' })
  await expect(
    adminSubmitGame({
      gameKey: 'chapter-06-chart-match',
      answers: { '1': 'a' + String.fromCharCode(1) },
    }),
  ).resolves.toEqual({
    ok: false,
    status: 'invalid_input',
    detail: 'invalid_answer_format',
  })
  expect(createSupaSessionClient).not.toHaveBeenCalled()
})

test('adminSubmitGame accepts the preview reward, passes passed-true/false and rejects learner-style rewards', async () => {
  createSupaSessionClient.mockResolvedValueOnce(null)
  await expect(
    adminSubmitGame({ gameKey: 'chapter-06-chart-match', answers: { '1': 'pick=table' } }),
  ).resolves.toEqual({ ok: false, status: 'not-configured', detail: 'not-configured' })

  const noSession = fakeClient({ data: null, error: null }, false)
  createSupaSessionClient.mockResolvedValueOnce(noSession.sup)
  await expect(
    adminSubmitGame({ gameKey: 'chapter-06-chart-match', answers: { '1': 'pick=table' } }),
  ).resolves.toEqual({ ok: false, status: 'unauthorized', detail: 'unauthorized' })

  const okPayload = previewSubmitOkPayload()
  const okClient = fakeClient({ data: okPayload, error: null })
  createSupaSessionClient.mockResolvedValueOnce(okClient.sup)
  await expect(
    adminSubmitGame({
      gameKey: 'chapter-06-chart-match',
      answers: { '1': 'pick=table' },
      mode: 'challenge',
      durationMs: 4321,
    }),
  ).resolves.toEqual(okPayload)
  expect(okClient.rpc).toHaveBeenCalledWith('ppg_game_admin_submit', {
    p_game_key: 'chapter-06-chart-match',
    p_answers: { '1': 'pick=table' },
    p_mode: 'challenge',
    p_duration_ms: 4321,
  })

  // Preview reason is allowed regardless of passed (score still drives passed).
  const failedPreview = previewSubmitOkPayload({
    score: 200,
    accuracy: 0,
    stars: 1,
    correct_count: 0,
    longest_streak: 0,
    passed: false,
    feedback: [
      { order_index: 1, correct: false, correct_answer: 'pick=table', explanation_th: 'why' },
    ],
    best: { score: 200, stars: 1, is_personal_best: false },
  })
  const failedClient = fakeClient({ data: failedPreview, error: null })
  createSupaSessionClient.mockResolvedValueOnce(failedClient.sup)
  await expect(
    adminSubmitGame({ gameKey: 'chapter-06-chart-match', answers: { '1': 'pick=wrong' } }),
  ).resolves.toEqual(failedPreview)

  // Preview must still carry the exact zero-XP preview reward.
  for (const badReward of [
    { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'preview' },
    { xp_awarded: 0, daily_xp: 10, daily_cap: 50, reason: 'preview' },
    { xp_awarded: 0, daily_xp: 0, daily_cap: 40, reason: 'preview' },
    { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'first_clear' },
    { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'replay' },
  ]) {
    const client = fakeClient({
      data: previewSubmitOkPayload({ reward: badReward }),
      error: null,
    })
    createSupaSessionClient.mockResolvedValueOnce(client.sup)
    await expect(
      adminSubmitGame({ gameKey: 'chapter-06-chart-match', answers: { '1': 'pick=table' } }),
    ).resolves.toEqual({ ok: false, status: 'error', detail: 'error' })
  }
})

test('learner submitGame still rejects the preview reward reason (validation not loosened)', async () => {
  const client = fakeClient({ data: previewSubmitOkPayload(), error: null })
  createSupaSessionClient.mockResolvedValueOnce(client.sup)
  await expect(
    submitGame({ gameKey: 'chapter-06-chart-match', answers: { '1': 'pick=table' } }),
  ).resolves.toEqual({ ok: false, status: 'error', detail: 'error' })
})

test('adminSubmitGame maps RPC failures and errors and logs malformed payloads', async () => {
  const failureCases: Array<{
    data: unknown
    expected: { ok: false; status: string; detail: string }
  }> = [
    {
      data: { ok: false, status: 'invalid_input', detail: 'incomplete_answers' },
      expected: { ok: false, status: 'invalid_input', detail: 'incomplete_answers' },
    },
    {
      data: { ok: false, status: 'denied', detail: 'forbidden' },
      expected: { ok: false, status: 'denied', detail: 'forbidden' },
    },
    {
      data: { ok: false, status: 'not_found', detail: 'game_not_found' },
      expected: { ok: false, status: 'not_found', detail: 'game_not_found' },
    },
    {
      data: { ok: false, status: 'error', detail: 'unsupported_template' },
      expected: { ok: false, status: 'error', detail: 'unsupported_template' },
    },
  ]
  for (const item of failureCases) {
    const client = fakeClient({ data: item.data, error: null })
    createSupaSessionClient.mockResolvedValueOnce(client.sup)
    await expect(
      adminSubmitGame({ gameKey: 'chapter-06-chart-match', answers: { '1': 'pick=table' } }),
    ).resolves.toEqual(item.expected)
  }

  const forbiddenClient = fakeClient({
    data: null,
    error: { message: 'permission_denied: admin-only' },
  })
  createSupaSessionClient.mockResolvedValueOnce(forbiddenClient.sup)
  await expect(
    adminSubmitGame({ gameKey: 'chapter-06-chart-match', answers: { '1': 'pick=table' } }),
  ).resolves.toEqual({ ok: false, status: 'denied', detail: 'forbidden' })

  const errorClient = fakeClient({ data: null, error: { message: 'boom' } })
  createSupaSessionClient.mockResolvedValueOnce(errorClient.sup)
  await expect(
    adminSubmitGame({ gameKey: 'chapter-06-chart-match', answers: { '1': 'pick=table' } }),
  ).resolves.toEqual({ ok: false, status: 'error', detail: 'error' })

  const malformed = fakeClient({ data: { ok: true, score: 1000 }, error: null })
  createSupaSessionClient.mockResolvedValueOnce(malformed.sup)
  await expect(
    adminSubmitGame({ gameKey: 'chapter-06-chart-match', answers: { '1': 'pick=table' } }),
  ).resolves.toEqual({ ok: false, status: 'error', detail: 'error' })
})

test('learner checkGameItem helper remains unchanged', async () => {
  const okPayload = {
    ok: true,
    correct: false,
    correct_answer: 'pick=table',
    explanation_th: 'why',
  }
  const client = fakeClient({ data: okPayload, error: null })
  createSupaSessionClient.mockResolvedValueOnce(client.sup)
  await expect(
    checkGameItem({ gameKey: 'chapter-06-chart-match', orderIndex: 1, answer: 'pick=wrong' }),
  ).resolves.toEqual(okPayload)
  expect(client.rpc).toHaveBeenCalledWith('ppg_game_check_item', {
    p_game_key: 'chapter-06-chart-match',
    p_order_index: 1,
    p_answer: 'pick=wrong',
  })
})
