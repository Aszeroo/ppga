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

test('listPublishedGames reads the full availability-filtered catalog RPC in catalog order', async () => {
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
