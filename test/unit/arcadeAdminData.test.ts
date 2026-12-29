import { beforeEach, expect, test, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const mocks = vi.hoisted(() => ({
  adminGameCatalog: vi.fn(),
  adminGameStart: vi.fn(),
}))

vi.mock('../../lib/sup/gameCatalog', () => ({}))

vi.mock('../../lib/sup/games', () => ({
  adminGameCatalog: mocks.adminGameCatalog,
  adminGameStart: mocks.adminGameStart,
}))

import { readAdminArcadeCatalog, readAdminArcadeStart } from '../../lib/arcadeAdminData'

beforeEach(() => {
  vi.clearAllMocks()
})

const row = (overrides: Record<string, unknown> = {}) => ({
  game_key: 'chapter-04-text-doctor',
  chapter_key: 'chapter-04',
  template: 'slide_clinic',
  title_th: 'Text Doctor',
  description_th: 'Find the weak slide',
  publication_state: 'draft',
  ...overrides,
})

test('admin catalog adapter calls adminGameCatalog and normalizes status rows', async () => {
  mocks.adminGameCatalog.mockResolvedValue({
    status: 'ok',
    games: [row(), row({ game_key: 'chapter-06-chart-match', chapter_key: 'chapter-06', publication_state: 'published' })],
  })
  const state = await readAdminArcadeCatalog()
  expect(mocks.adminGameCatalog).toHaveBeenCalledTimes(1)
  expect(state.status).toBe('ok')
  expect(state.games?.map((game) => [game.game_key, game.publication_state])).toEqual([
    ['chapter-04-text-doctor', 'draft'],
    ['chapter-06-chart-match', 'published'],
  ])

  // An array-shaped helper response is normalized too, dropping malformed rows.
  mocks.adminGameCatalog.mockResolvedValue([row(), { game_key: 'bad key' }])
  const arrayState = await readAdminArcadeCatalog()
  expect(arrayState.status).toBe('ok')
  expect(arrayState.games).toHaveLength(1)

  mocks.adminGameCatalog.mockResolvedValue({ status: 'empty' })
  expect((await readAdminArcadeCatalog()).status).toBe('empty')

  mocks.adminGameCatalog.mockResolvedValue({ status: 'denied', detail: 'forbidden' })
  expect((await readAdminArcadeCatalog()).status).toBe('denied')

  mocks.adminGameCatalog.mockResolvedValue('not a payload')
  expect((await readAdminArcadeCatalog()).status).toBe('error')

  mocks.adminGameCatalog.mockRejectedValue(new Error('boom'))
  expect((await readAdminArcadeCatalog()).status).toBe('error')
})

test('admin start adapter validates the key, calls adminGameStart and fails closed', async () => {
  mocks.adminGameStart.mockResolvedValue({ status: 'not_found', detail: 'game_not_found' })
  const missing = await readAdminArcadeStart('chapter-04-text-doctor')
  expect(mocks.adminGameStart).toHaveBeenCalledWith('chapter-04-text-doctor')
  expect(missing.status).toBe('not_found')

  expect((await readAdminArcadeStart('BAD KEY')).status).toBe('invalid_input')
  expect(mocks.adminGameStart).toHaveBeenCalledTimes(1)

  mocks.adminGameStart.mockResolvedValue({ bogus: true })
  expect((await readAdminArcadeStart('chapter-04-text-doctor')).status).toBe('error')

  mocks.adminGameStart.mockRejectedValue(new Error('boom'))
  expect((await readAdminArcadeStart('chapter-04-text-doctor')).status).toBe('error')
})
