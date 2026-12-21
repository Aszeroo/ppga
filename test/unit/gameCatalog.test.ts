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
  const calls: Array<[string, ...unknown[]]> = []
  const query: Record<string, unknown> = {}
  for (const method of ['select', 'eq', 'order', 'limit']) {
    query[method] = (...args: unknown[]) => {
      calls.push([method, ...args])
      return query
    }
  }
  query.then = (resolve: (value: QueryResult) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject)
  const from = vi.fn(() => query)
  const sup = {
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: hasSession ? { access_token: 'token' } : null },
      }),
    },
    from,
  }
  return { sup, calls, from }
}

const row = {
  game_key: 'chapter-04-text-doctor',
  chapter_key: 'chapter-04',
  template: 'slide_doctor',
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
  expect(noSession.from).not.toHaveBeenCalled()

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

test('readPublishedGameForChapter selects published RLS rows for the chapter and maps the first valid game', async () => {
  const client = fakeClient({ data: [row], error: null })
  createSupaSessionClient.mockResolvedValueOnce(client.sup)
  await expect(readPublishedGameForChapter('chapter-04')).resolves.toEqual({
    status: 'ok',
    game: row,
  })
  expect(client.from).toHaveBeenCalledWith('ppg_games')
  expect(client.calls).toContainEqual([
    'select',
    'game_key, chapter_key, template, title_th, description_th',
  ])
  expect(client.calls).toContainEqual(['eq', 'publication_state', 'published'])
  expect(client.calls).toContainEqual(['eq', 'chapter_key', 'chapter-04'])
  expect(client.calls).toContainEqual(['order', 'order_index', { ascending: true }])
  expect(client.calls).toContainEqual(['limit', 1])
})

test('readPublishedGameForChapter returns empty when there is no valid published game', async () => {
  const empty = fakeClient({ data: [], error: null })
  createSupaSessionClient.mockResolvedValueOnce(empty.sup)
  await expect(readPublishedGameForChapter('chapter-04')).resolves.toEqual({
    status: 'empty',
    detail: 'no published game for chapter',
  })

  const invalid = fakeClient({
    data: [{ ...row, template: 'not-a-template' }, { ...row, title_th: 5 }],
    error: null,
  })
  createSupaSessionClient.mockResolvedValueOnce(invalid.sup)
  await expect(readPublishedGameForChapter('chapter-04')).resolves.toEqual({
    status: 'empty',
    detail: 'no published game for chapter',
  })
})

test('listPublishedGames returns every published valid game in catalog order', async () => {
  const second = {
    ...row,
    game_key: 'chapter-06-chart-match',
    chapter_key: 'chapter-06',
    template: 'quick_match',
  }
  const client = fakeClient({ data: [row, second], error: null })
  createSupaSessionClient.mockResolvedValueOnce(client.sup)
  await expect(listPublishedGames()).resolves.toEqual({
    status: 'ok',
    games: [row, second],
  })
  expect(client.from).toHaveBeenCalledWith('ppg_games')
  expect(client.calls).toContainEqual(['eq', 'publication_state', 'published'])
  expect(client.calls).toContainEqual(['order', 'order_index', { ascending: true }])
  expect(client.calls).toContainEqual(['order', 'game_key', { ascending: true }])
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
