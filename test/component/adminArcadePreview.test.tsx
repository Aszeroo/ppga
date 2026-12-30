/**
 * @vit-environment jsdom
 */
import { vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  readAdminArcadeCatalog: vi.fn(),
  readAdminArcadeStart: vi.fn(),
  readOwnProfile: vi.fn(),
  redirect: vi.fn(),
  notFound: vi.fn(),
  getTranslations: vi.fn(),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: () => undefined, refresh: () => undefined }),
  usePathname: () => undefined,
  redirect: mocks.redirect,
  notFound: mocks.notFound,
  permanentRedirect: mocks.redirect,
}) as never)

vi.mock('next-intl/server', () => ({
  getTranslations: mocks.getTranslations,
}))

vi.mock('../../lib/sup/profile', () => ({
  readOwnProfile: mocks.readOwnProfile,
}))

vi.mock('../../lib/arcadeAdminData', () => ({
  readAdminArcadeCatalog: mocks.readAdminArcadeCatalog,
  readAdminArcadeStart: mocks.readAdminArcadeStart,
}))

import type { ReactNode } from 'react'
import { cleanup, render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, expect, test } from 'vitest'

import AdminArcadePreviewPage, {
  generateMetadata as catalogMetadata,
} from '../../app/[locale]/admin/arcade/page'
import AdminArcadeGamePage, {
  generateMetadata as gameMetadata,
} from '../../app/[locale]/admin/arcade/[gameKey]/page'
import type { GameStartOk } from '../../lib/games'
import thMessages from '../../messages/th.json'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const adminCopy = thMessages.admin.arcadePreview as unknown as Record<string, string>
const adminGate = thMessages.admin.gate as unknown as Record<string, string>
const games = thMessages.games as unknown as Record<string, string>
const metaPages = thMessages.metadata.pages as unknown as Record<
  string,
  { title: string; description: string }
>

function lookup(table: unknown, key: string): unknown {
  let current: unknown = table
  for (const part of key.split('.')) {
    current =
      current && typeof current === 'object'
        ? (current as Record<string, unknown>)[part]
        : undefined
  }
  return current
}

function setupTranslations() {
  mocks.getTranslations.mockImplementation(async (namespace: string) => {
    const table =
      namespace === 'metadata'
        ? thMessages.metadata
        : namespace === 'games'
          ? thMessages.games
          : namespace === 'admin'
            ? thMessages.admin
            : {}
    return (key: string) => {
      const value = lookup(table, key)
      return typeof value === 'string' ? value : key
    }
  })
}

function adminProfile() {
  return {
    status: 'ok',
    row: { id: 'a1', student_id: 'admin01', full_name: 'Admin', role: 'admin', locale: 'th' },
  }
}

const roster = [
  ['chapter-09-presentation-day', 'chapter-09', 'hotspot', 'Presentation Day', 'draft'],
  ['chapter-04-text-doctor', 'chapter-04', 'slide_clinic', 'Text Doctor', 'published'],
  ['chapter-01-slide-storyline', 'chapter-01', 'story_order', 'Storyline', 'draft'],
  ['chapter-06-chart-match', 'chapter-06', 'chart_lab', 'Chart Match', 'published'],
  ['chapter-02-storyboard-builder', 'chapter-02', 'story_order', 'Storyboard', 'draft'],
  ['chapter-08-timing-director', 'chapter-08', 'stage_cue', 'Timing Director', 'draft'],
  ['chapter-03-ribbon-rush', 'chapter-03', 'hotspot', 'Ribbon Rush', 'published'],
  ['chapter-07-diagram-detective', 'chapter-07', 'hotspot', 'Diagram Detective', 'draft'],
  ['chapter-05-object-fixer', 'chapter-05', 'slide_clinic', 'Object Fixer', 'published'],
].map(([game_key, chapter_key, template, title_th, publication_state]) => ({
  game_key,
  chapter_key,
  template,
  title_th,
  description_th: `Description ${game_key}`,
  publication_state,
}))

beforeEach(() => {
  setupTranslations()
  mocks.readOwnProfile.mockResolvedValue(adminProfile())
  mocks.redirect.mockImplementation((target: string) => {
    throw new Error(`REDIRECT:${target}`)
  })
  mocks.notFound.mockImplementation(() => {
    throw new Error('NOT_FOUND')
  })
})

async function renderCatalogPage() {
  const pageElement = (await AdminArcadePreviewPage()) as unknown as {
    type: (props: unknown) => Promise<unknown>
    props: unknown
  }
  const content = (await pageElement.type(pageElement.props)) as ReactNode
  return render(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      {content}
    </NextIntlClientProvider>,
  )
}

async function renderGamePage(gameKey: string) {
  const content = (await AdminArcadeGamePage({
    params: Promise.resolve({ gameKey }),
  })) as ReactNode
  return render(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      {content}
    </NextIntlClientProvider>,
  )
}

function previewStart(overrides: Partial<GameStartOk> = {}): GameStartOk {
  return {
    status: 'ok',
    game: {
      game_key: 'chapter-04-text-doctor',
      chapter_key: 'chapter-04',
      template: 'slide_clinic',
      title_th: 'Text Doctor',
      description_th: 'Find the weak slide',
    },
    items: [
      {
        order_index: 1,
        prompt_th: 'Prompt 1',
        payload: {
          kind: 'slide_clinic',
          slide: { title_th: 'Slide 1', lines: ['Line A', 'Line B'] },
          zones: [
            { key: 'z1', label_th: 'Zone 1' },
            { key: 'z2', label_th: 'Zone 2' },
          ],
          tools: [
            { key: 'a', label_th: 'Tool A' },
            { key: 'b', label_th: 'Tool B' },
            { key: 'c', label_th: 'Tool C' },
            { key: 'd', label_th: 'Tool D' },
          ],
        },
      },
    ],
    best: { score: 0, stars: 0 },
    attempts: 0,
    reward: { xp_per_clear: 0, daily_cap: 50, daily_xp: 0, cleared: false },
    ...overrides,
  }
}

test('admin preview catalog shows the Thai banner, all 9 cabinets in chapter order, preview links and DRAFT/PUBLISHED badges', async () => {
  mocks.readAdminArcadeCatalog.mockResolvedValue({ status: 'ok', games: roster })
  const { container } = await renderCatalogPage()
  expect(container.querySelector('[data-ppg-admin-arcade="ready"]')).toBeTruthy()
  expect(container.querySelector('#ppg-admin-arcade-title')?.textContent).toBe(adminCopy.title)
  expect(container.querySelector('[data-ppg-admin-arcade-note="true"]')?.textContent).toBe(
    adminCopy.note,
  )
  expect(container.querySelector('[data-ppg-admin-arcade-back-arcade="true"]')?.getAttribute('href')).toBe(
    '/arcade',
  )
  expect(container.querySelector('[data-ppg-admin-arcade-back-home="true"]')?.textContent).toBe(
    adminGate.backHome,
  )

  const cabinets = Array.from(container.querySelectorAll('[data-ppg-admin-cabinet]'))
  expect(cabinets).toHaveLength(9)
  expect(cabinets.map((el) => el.getAttribute('data-ppg-admin-cabinet'))).toEqual(
    roster
      .slice()
      .sort((a, b) => (a.chapter_key < b.chapter_key ? -1 : a.chapter_key > b.chapter_key ? 1 : 0))
      .map((game) => game.game_key),
  )
  const links = Array.from(container.querySelectorAll('[data-ppg-admin-preview-link]'))
  expect(links).toHaveLength(9)
  expect(
    links.map((link) => link.getAttribute('href')),
  ).toEqual(
    roster
      .slice()
      .sort((a, b) => (a.chapter_key < b.chapter_key ? -1 : a.chapter_key > b.chapter_key ? 1 : 0))
      .map((game) => `/admin/arcade/${game.game_key}`),
  )
  expect(links[0]?.textContent).toContain(adminCopy.play)
  expect(links[0]?.getAttribute('aria-label')).toContain('Storyline')

  const draftBadges = container.querySelectorAll('[data-ppg-admin-publication="draft"]')
  const publishedBadges = container.querySelectorAll('[data-ppg-admin-publication="published"]')
  expect(draftBadges).toHaveLength(5)
  expect(publishedBadges).toHaveLength(4)
  for (const badge of Array.from(draftBadges)) {
    expect(badge.textContent).toBe(adminCopy.badgeDraft)
  }
  for (const badge of Array.from(publishedBadges)) {
    expect(badge.textContent).toBe(adminCopy.badgePublished)
  }
  expect(container.textContent).toContain(adminCopy.notPlayed)
  expect(container.textContent).not.toContain(games.notPlayedYet)
})

test('admin preview catalog denies teachers/learners without reading the catalog', async () => {
  for (const role of ['teacher', 'learner']) {
    mocks.readOwnProfile.mockResolvedValue({
      status: 'ok',
      row: { id: 'u1', student_id: 's1', full_name: 'User', role, locale: 'th' },
    })
    const { container, unmount } = await renderCatalogPage()
    expect(container.querySelector('[data-ppg-admin-arcade="denied"]'), role).toBeTruthy()
    expect(container.textContent).toContain(adminCopy.denied)
    expect(container.querySelector('[data-ppg-arcade-grid="true"]')).toBeNull()
    expect(mocks.readAdminArcadeCatalog).not.toHaveBeenCalled()
    unmount()
  }
})

test('admin preview catalog handles empty, error, denied and not-configured catalog states with Thai copy', async () => {
  for (const [status, state, copyKey] of [
    ['empty', 'empty', 'empty'],
    ['error', 'error', 'error'],
    ['denied', 'denied', 'denied'],
    ['not-configured', 'not-configured', 'notConfigured'],
  ] as const) {
    mocks.readAdminArcadeCatalog.mockResolvedValue({ status })
    const { container, unmount } = await renderCatalogPage()
    expect(container.querySelector(`[data-ppg-admin-arcade="${state}"]`), status).toBeTruthy()
    expect(container.textContent, status).toContain(adminCopy[copyKey])
    expect(container.querySelector('[data-ppg-cabinet]')).toBeNull()
    if (status === 'error') {
      expect(container.querySelector('[data-ppg-admin-arcade-retry="true"]')).toBeTruthy()
    }
    unmount()
  }
})

test('admin preview catalog shows the Thai unauthorized state with sign-in and redirects a missing session to login', async () => {
  mocks.readAdminArcadeCatalog.mockResolvedValue({ status: 'unauthorized' })
  const { container } = await renderCatalogPage()
  expect(container.querySelector('[data-ppg-admin-arcade="unauthorized"]')).toBeTruthy()
  expect(container.textContent).toContain(adminCopy.unauthorized)
  expect(container.querySelector('[data-ppg-admin-arcade-signin="true"]')?.getAttribute('href')).toBe(
    '/login',
  )

  cleanup()
  mocks.readOwnProfile.mockResolvedValue({ status: 'unauthorized' })
  await expect(renderCatalogPage()).rejects.toThrow('REDIRECT:/login')
})

test('admin preview catalog metadata uses metadata.pages.adminArcade', async () => {
  const catalog = await catalogMetadata()
  expect(catalog.title).toBe(metaPages.adminArcade.title)
  expect(catalog.description).toBe(metaPages.adminArcade.description)
  const game = await gameMetadata()
  expect(game.title).toBe(metaPages.adminArcade.title)
  expect(game.description).toBe(metaPages.adminArcade.description)
})

test('admin preview game page starts the draft game and renders GamePlayer in preview mode with back to /admin/arcade', async () => {
  mocks.readAdminArcadeStart.mockResolvedValue(previewStart())
  const { container } = await renderGamePage('chapter-04-text-doctor')
  expect(mocks.readAdminArcadeStart).toHaveBeenCalledWith('chapter-04-text-doctor')
  expect(container.querySelector('[data-ppg-admin-arcade="game"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-game-player="chapter-04-text-doctor"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-game-preview="true"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-game-preview-back="true"]')?.getAttribute('href')).toBe(
    '/admin/arcade',
  )
  expect(container.querySelector('[data-ppg-game-back-arcade="true"]')?.getAttribute('href')).toBe(
    '/admin/arcade',
  )
  expect(container.textContent).toContain(games.previewRewardNote)
  expect(container.textContent).not.toContain(games.rewardNote.replace('{xp}', '0'))
})

test('admin preview game page validates the key and gates non-admin callers before starting', async () => {
  await expect(renderGamePage('BAD KEY')).rejects.toThrow('NOT_FOUND')
  expect(mocks.readAdminArcadeStart).not.toHaveBeenCalled()

  mocks.readOwnProfile.mockResolvedValue({
    status: 'ok',
    row: { id: 't1', student_id: 'teacher01', full_name: 'Teacher', role: 'teacher', locale: 'th' },
  })
  const { container } = await renderGamePage('chapter-04-text-doctor')
  expect(container.querySelector('[data-ppg-admin-arcade="unavailable"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-admin-arcade-reason="denied"]')).toBeTruthy()
  expect(container.textContent).toContain(adminCopy.denied)
  expect(mocks.readAdminArcadeStart).not.toHaveBeenCalled()
})

test('admin preview game page maps start failures to login, notFound and Thai unavailable surfaces', async () => {
  mocks.readAdminArcadeStart.mockResolvedValue({ status: 'not_found', detail: 'game_not_found' })
  await expect(renderGamePage('chapter-04-text-doctor')).rejects.toThrow('NOT_FOUND')

  mocks.readAdminArcadeStart.mockResolvedValue({ status: 'unauthorized', detail: 'unauthorized' })
  await expect(renderGamePage('chapter-04-text-doctor')).rejects.toThrow('REDIRECT:/login')

  for (const [status, reason, copyText] of [
    ['denied', 'denied', adminCopy.unavailableDenied],
    ['not-configured', 'not-configured', adminCopy.unavailableNotConfigured],
    ['error', 'unavailable', adminCopy.unavailableBody],
  ] as const) {
    mocks.readAdminArcadeStart.mockResolvedValue({ status, detail: status })
    const { container, unmount } = await renderGamePage('chapter-04-text-doctor')
    expect(container.querySelector('[data-ppg-admin-arcade="unavailable"]'), status).toBeTruthy()
    expect(container.querySelector(`[data-ppg-admin-arcade-reason="${reason}"]`), status).toBeTruthy()
    expect(container.textContent, status).toContain(copyText)
    expect(
      container.querySelector('[data-ppg-admin-arcade-back="true"]')?.getAttribute('href'),
    ).toBe('/admin/arcade')
    unmount()
  }
})
