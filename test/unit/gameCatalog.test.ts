import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const createSupaSessionClient = vi.fn()
vi.mock('../../lib/sup/sessionClient', () => ({
  createSupaSessionClient: (...args: unknown[]) => createSupaSessionClient(...args),
}))

import { listPublishedGames, readPublishedGameForChapter } from '../../lib/sup/gameCatalog'

beforeEach(() => {
  createSupaSessionClient.mockReset()
})

afterEach(() => {
  vi.restoreAllMocks()
})

interface QueryResult {
  data: unknown
  error: { message: string } | null
}

function fakeClient(result: QueryResult, hasSession = true) {
  const rpc = vi.fn().mockResolvedValue(result)
  const sup = {
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: hasSession ? { access_token: 'token' } : null },
      }),
    },
    rpc,
  }
  return { sup, rpc }
}

const row = {
  game_key: 'chapter-04-text-doctor',
  chapter_key: 'chapter-04',
  template: 'slide_clinic',
  title_th: 'title',
  description_th: 'desc',
}

test('readPublishedGameForChapter rejects a non-chapter key before any client call', async () => {
  createSupaSessionClient.mockResolvedValue(null)
  await expect(readPublishedGameForChapter('module-01')).resolves.toEqual({
    status: 'empty',
    detail: 'invalid_chapter_key',
  })
  await expect(readPublishedGameForChapter('chapter-4')).resolves.toEqual({
    status: 'empty',
    detail: 'invalid_chapter_key',
  })
  expect(createSupaSessionClient).not.toHaveBeenCalled()
})

test('readPublishedGameForChapter maps missing configuration, missing session and read errors', async () => {
  createSupaSessionClient.mockResolvedValueOnce(null)
  await expect(readPublishedGameForChapter('chapter-04')).resolves.toEqual({
    status: 'not-configured',
    detail: 'not-configured',
  })

  const noSession = fakeClient({ data: [], error: null }, false)
  createSupaSessionClient.mockResolvedValueOnce(noSession.sup)
  await expect(readPublishedGameForChapter('chapter-04')).resolves.toEqual({
    status: 'unauthorized',
    detail: 'unauthorized',
  })
  expect(noSession.rpc).not.toHaveBeenCalled()

  console.error = vi.fn()
  const denied = fakeClient({ data: null, error: { message: 'permission denied' } })
  createSupaSessionClient.mockResolvedValueOnce(denied.sup)
  await expect(readPublishedGameForChapter('chapter-04')).resolves.toEqual({
    status: 'denied',
    detail: 'forbidden',
  })

  const broken = fakeClient({ data: null, error: { message: 'boom' } })
  createSupaSessionClient.mockResolvedValueOnce(broken.sup)
  await expect(readPublishedGameForChapter('chapter-04')).resolves.toEqual({
    status: 'error',
    detail: 'error',
  })
})

test('readPublishedGameForChapter reads the availability-filtered catalog RPC for the chapter and maps the first valid game', async () => {
  const client = fakeClient({ data: [row], error: null })
  createSupaSessionClient.mockResolvedValueOnce(client.sup)
  await expect(readPublishedGameForChapter('chapter-04')).resolves.toEqual({
    status: 'ok',
    game: row,
  })
  expect(client.rpc).toHaveBeenCalledWith('ppg_game_catalog', {
    p_chapter_key: 'chapter-04',
  })
})

test('readPublishedGameForChapter returns empty only for an empty catalog array', async () => {
  const empty = fakeClient({ data: [], error: null })
  createSupaSessionClient.mockResolvedValueOnce(empty.sup)
  await expect(readPublishedGameForChapter('chapter-04')).resolves.toEqual({
    status: 'empty',
    detail: 'no published game for chapter',
  })
})

test('readPublishedGameForChapter logs and errors when every row in a non-empty array is malformed', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const invalid = fakeClient({
    data: [{ ...row, template: 'not-a-template' }, { ...row, title_th: 5 }],
    error: null,
  })
  createSupaSessionClient.mockResolvedValueOnce(invalid.sup)
  await expect(readPublishedGameForChapter('chapter-04')).resolves.toEqual({
    status: 'error',
    detail: 'error',
  })
  expect(log).toHaveBeenCalledWith(
    '[game catalog read]',
    'malformed catalog payload: all 2 row(s) rejected',
  )
})

test('readPublishedGameForChapter logs dropped rows and returns the valid subset', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const invalidRow = { ...row, template: 'not-a-template' }
  const secondRow = {
    ...row,
    game_key: 'chapter-04-chart-match',
    template: 'chart_lab',
  }
  const mixed = fakeClient({ data: [invalidRow, row, secondRow], error: null })
  createSupaSessionClient.mockResolvedValueOnce(mixed.sup)
  await expect(readPublishedGameForChapter('chapter-04')).resolves.toEqual({
    status: 'ok',
    game: row,
  })
  expect(log).toHaveBeenCalledWith('[game catalog read]', 'dropped 1 malformed catalog row(s)')
})

test('listPublishedGames reads the full availability-filtered catalog RPC in catalog order', async () => {
  const second = {
    ...row,
    game_key: 'chapter-06-chart-match',
    chapter_key: 'chapter-06',
    template: 'chart_lab',
  }
  const client = fakeClient({ data: [row, second], error: null })
  createSupaSessionClient.mockResolvedValueOnce(client.sup)
  await expect(listPublishedGames()).resolves.toEqual({
    status: 'ok',
    games: [row, second],
  })
  expect(client.rpc).toHaveBeenCalledWith('ppg_game_catalog', {
    p_chapter_key: null,
  })
})

test('listPublishedGames maps empty, unauthorized and error states', async () => {
  const empty = fakeClient({ data: [], error: null })
  createSupaSessionClient.mockResolvedValueOnce(empty.sup)
  await expect(listPublishedGames()).resolves.toEqual({
    status: 'empty',
    detail: 'no published games',
  })

  const noSession = fakeClient({ data: [], error: null }, false)
  createSupaSessionClient.mockResolvedValueOnce(noSession.sup)
  await expect(listPublishedGames()).resolves.toEqual({
    status: 'unauthorized',
    detail: 'unauthorized',
  })

  console.error = vi.fn()
  const broken = fakeClient({ data: null, error: { message: 'boom' } })
  createSupaSessionClient.mockResolvedValueOnce(broken.sup)
  await expect(listPublishedGames()).resolves.toEqual({
    status: 'error',
    detail: 'error',
  })
})

test('readPublishedGameForChapter rejects malformed keys, mismatched chapters, blank copy and unsupported templates', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const mismatched = fakeClient({
    data: [{ ...row, chapter_key: 'chapter-06' }],
    error: null,
  })
  createSupaSessionClient.mockResolvedValueOnce(mismatched.sup)
  await expect(readPublishedGameForChapter('chapter-04')).resolves.toEqual({
    status: 'error',
    detail: 'error',
  })

  const badRows = fakeClient({
    data: [
      { ...row, game_key: 'Bad Key' },
      { ...row, game_key: 'ab' },
      { ...row, chapter_key: 'module-01' },
      { ...row, chapter_key: 'chapter-4' },
      { ...row, chapter_key: 4 },
      { ...row, title_th: '   ' },
      { ...row, description_th: '' },
      { ...row, title_th: null },
      { ...row, template: 'scenario_branch' },
    ],
    error: null,
  })
  createSupaSessionClient.mockResolvedValueOnce(badRows.sup)
  await expect(readPublishedGameForChapter('chapter-04')).resolves.toEqual({
    status: 'error',
    detail: 'error',
  })
  expect(log).toHaveBeenCalledWith(
    '[game catalog read]',
    'malformed catalog payload: all 1 row(s) rejected',
  )
  expect(log).toHaveBeenCalledWith(
    '[game catalog read]',
    'malformed catalog payload: all 9 row(s) rejected',
  )
})

test('listPublishedGames keeps only UI-supported templates with valid keys and non-blank copy', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const chart = {
    ...row,
    game_key: 'chapter-06-chart-match',
    chapter_key: 'chapter-06',
    template: 'chart_lab',
  }
  const cue = {
    ...row,
    game_key: 'chapter-08-timing-director',
    chapter_key: 'chapter-08',
    template: 'stage_cue',
  }
  const story = {
    ...row,
    game_key: 'chapter-01-slide-storyline',
    chapter_key: 'chapter-01',
    template: 'story_order',
  }
  const hotspot = {
    ...row,
    game_key: 'chapter-03-ribbon-rush',
    chapter_key: 'chapter-03',
    template: 'hotspot',
  }
  const client = fakeClient({
    data: [
      { ...row, template: 'scenario_branch' },
      { ...row, game_key: 'Bad_Key' },
      { ...row, chapter_key: 'chapter-4' },
      { ...row, title_th: '  ' },
      chart,
      cue,
      story,
      hotspot,
    ],
    error: null,
  })
  createSupaSessionClient.mockResolvedValueOnce(client.sup)
  await expect(listPublishedGames()).resolves.toEqual({
    status: 'ok',
    games: [chart, cue, story, hotspot],
  })
  expect(log).toHaveBeenCalledWith('[game catalog read]', 'dropped 4 malformed catalog row(s)')
})

test('listPublishedGames and chapter reads accept the nine-game arcade roster across all supported templates', async () => {
  const roster = [
    ['chapter-01-slide-storyline', 'chapter-01', 'story_order'],
    ['chapter-02-storyboard-builder', 'chapter-02', 'story_order'],
    ['chapter-03-ribbon-rush', 'chapter-03', 'hotspot'],
    ['chapter-04-text-doctor', 'chapter-04', 'slide_clinic'],
    ['chapter-05-object-fixer', 'chapter-05', 'slide_clinic'],
    ['chapter-06-chart-match', 'chapter-06', 'chart_lab'],
    ['chapter-07-diagram-detective', 'chapter-07', 'hotspot'],
    ['chapter-08-timing-director', 'chapter-08', 'stage_cue'],
    ['chapter-09-presentation-day', 'chapter-09', 'hotspot'],
  ].map(([game_key, chapter_key, template]) => ({
    game_key,
    chapter_key,
    template,
    title_th: `title ${game_key}`,
    description_th: `desc ${game_key}`,
  }))

  const client = fakeClient({ data: roster, error: null })
  createSupaSessionClient.mockResolvedValueOnce(client.sup)
  await expect(listPublishedGames()).resolves.toEqual({
    status: 'ok',
    games: roster,
  })

  for (const entry of roster) {
    const chapterClient = fakeClient({ data: [entry], error: null })
    createSupaSessionClient.mockResolvedValueOnce(chapterClient.sup)
    await expect(readPublishedGameForChapter(entry.chapter_key)).resolves.toEqual({
      status: 'ok',
      game: entry,
    })
    expect(chapterClient.rpc).toHaveBeenCalledWith('ppg_game_catalog', {
      p_chapter_key: entry.chapter_key,
    })
  }
})

test('listPublishedGames logs and errors when every row in a non-empty array is malformed', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const client = fakeClient({
    data: [
      { ...row, template: 'not-a-template' },
      { ...row, game_key: 'Bad_Key' },
      { ...row, title_th: ' ' },
    ],
    error: null,
  })
  createSupaSessionClient.mockResolvedValueOnce(client.sup)
  await expect(listPublishedGames()).resolves.toEqual({
    status: 'error',
    detail: 'error',
  })
  expect(log).toHaveBeenCalledWith(
    '[game catalog read]',
    'malformed catalog payload: all 3 row(s) rejected',
  )
})

test('non-array catalog RPC payloads are logged errors, not silent empty results', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})

  for (const payload of [null, undefined, { rows: [] }, 'not-an-array']) {
    const chapterClient = fakeClient({ data: payload, error: null })
    createSupaSessionClient.mockResolvedValueOnce(chapterClient.sup)
    await expect(readPublishedGameForChapter('chapter-04')).resolves.toEqual({
      status: 'error',
      detail: 'error',
    })

    const listClient = fakeClient({ data: payload, error: null })
    createSupaSessionClient.mockResolvedValueOnce(listClient.sup)
    await expect(listPublishedGames()).resolves.toEqual({
      status: 'error',
      detail: 'error',
    })
  }
  expect(log).toHaveBeenCalledTimes(8)
  expect(log).toHaveBeenCalledWith('[game catalog read]', 'malformed catalog payload')
})

test('catalog rows carry per-caller cabinet stats alongside existing fields', async () => {
  const newGame = {
    ...row,
    best: { score: 600, stars: 1 },
    attempts: 2,
    cleared: true,
  }
  const freshGame = {
    ...row,
    game_key: 'chapter-06-chart-match',
    chapter_key: 'chapter-06',
    template: 'chart_lab',
    best: { score: 0, stars: 0 },
    attempts: 0,
    cleared: false,
  }
  const client = fakeClient({ data: [newGame, freshGame], error: null })
  createSupaSessionClient.mockResolvedValueOnce(client.sup)
  await expect(listPublishedGames()).resolves.toEqual({
    status: 'ok',
    games: [newGame, freshGame],
  })

  const chapterClient = fakeClient({ data: [newGame], error: null })
  createSupaSessionClient.mockResolvedValueOnce(chapterClient.sup)
  await expect(readPublishedGameForChapter('chapter-04')).resolves.toEqual({
    status: 'ok',
    game: newGame,
  })
})

test('catalog passes through the pass-based cleared badge independently of best score', async () => {
  const passedWithoutReward = {
    ...row,
    game_key: 'chapter-06-chart-match',
    chapter_key: 'chapter-06',
    template: 'chart_lab',
    best: { score: 600, stars: 1 },
    attempts: 1,
    cleared: true,
  }
  const passedClearedFalse = { ...passedWithoutReward, cleared: false }
  const client = fakeClient({
    data: [passedWithoutReward, passedClearedFalse],
    error: null,
  })
  createSupaSessionClient.mockResolvedValueOnce(client.sup)
  await expect(listPublishedGames()).resolves.toEqual({
    status: 'ok',
    games: [passedWithoutReward, passedClearedFalse],
  })
})

test('catalog rows reject malformed, partial or inconsistent stats', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const valid = {
    ...row,
    best: { score: 867, stars: 2 },
    attempts: 3,
    cleared: true,
  }
  const invalidRows = [
    { ...row, best: { score: 0, stars: 0 } },
    { ...row, attempts: 1 },
    { ...row, cleared: true },
    { ...valid, best: { score: 867, stars: 1 } },
    { ...valid, best: { score: 1001, stars: 3 } },
    { ...valid, best: { score: 867, stars: 0 } },
    { ...valid, best: { score: 867.5, stars: 2 } },
    { ...valid, best: 'good' },
    { ...valid, attempts: -1 },
    { ...valid, attempts: 1.5 },
    { ...valid, attempts: '2' },
    { ...valid, cleared: 'yes' },
    { ...valid, attempts: 0 },
  ]
  for (const bad of invalidRows) {
    const client = fakeClient({ data: [bad, valid], error: null })
    createSupaSessionClient.mockResolvedValueOnce(client.sup)
    await expect(listPublishedGames(), JSON.stringify(bad)).resolves.toEqual({
      status: 'ok',
      games: [valid],
    })
  }
  expect(log).toHaveBeenCalledWith('[game catalog read]', 'dropped 1 malformed catalog row(s)')
})
