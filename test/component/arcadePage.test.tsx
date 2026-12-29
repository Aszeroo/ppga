/**
 * @vit-environment jsdom
 */
import { vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  listPublishedGames: vi.fn(),
  readOwnProfile: vi.fn(),
  readGateViaTable: vi.fn(),
  redirect: vi.fn(),
  getTranslations: vi.fn(),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: () => undefined, refresh: () => undefined }),
  usePathname: () => undefined,
  redirect: mocks.redirect,
  permanentRedirect: mocks.redirect,
}) as never)

vi.mock('next-intl/server', () => ({
  getTranslations: mocks.getTranslations,
}))

vi.mock('../../lib/sup/gameCatalog', () => ({
  listPublishedGames: mocks.listPublishedGames,
}))

vi.mock('../../lib/sup/profile', () => ({
  readOwnProfile: mocks.readOwnProfile,
}))

vi.mock('../../lib/sup/prettest', () => ({
  readGateViaTable: mocks.readGateViaTable,
}))

import type { ReactNode } from 'react'
import { cleanup, render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, expect, test } from 'vitest'

import ArcadePage, { generateMetadata } from '../../app/[locale]/arcade/page'
import thMessages from '../../messages/th.json'

afterEach(() => cleanup())

const g = thMessages.games as unknown as Record<string, string>
const metaPages = thMessages.metadata.pages as unknown as Record<
  string,
  { title: string; description: string }
>

function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''))
}

interface CatalogFixture {
  game_key: string
  chapter_key: string
  template: string
  title_th: string
  description_th: string
  best?: { score: number; stars: number }
  attempts?: number
  cleared?: boolean
}

const roster: CatalogFixture[] = [
  ['chapter-01-slide-storyline', 'chapter-01', 'story_order', 'Storyline'],
  ['chapter-02-storyboard-builder', 'chapter-02', 'story_order', 'Storyboard'],
  ['chapter-03-ribbon-rush', 'chapter-03', 'hotspot', 'Ribbon Rush'],
  ['chapter-04-text-doctor', 'chapter-04', 'slide_clinic', 'Text Doctor'],
  ['chapter-05-object-fixer', 'chapter-05', 'slide_clinic', 'Object Fixer'],
  ['chapter-06-chart-match', 'chapter-06', 'chart_lab', 'Chart Match'],
  ['chapter-07-diagram-detective', 'chapter-07', 'hotspot', 'Diagram Detective'],
  ['chapter-08-timing-director', 'chapter-08', 'stage_cue', 'Timing Director'],
  ['chapter-09-presentation-day', 'chapter-09', 'hotspot', 'Presentation Day'],
].map(([game_key, chapter_key, template, title_th]) => ({
  game_key,
  chapter_key,
  template,
  title_th,
  description_th: `Description ${game_key}`,
}))

const threeGames: CatalogFixture[] = [
  {
    ...roster[0],
    best: { score: 900, stars: 3 },
    attempts: 2,
    cleared: true,
  },
  roster[2],
  {
    ...roster[5],
    best: { score: 600, stars: 1 },
    attempts: 1,
    cleared: false,
  },
]

function setupLobbyTranslations() {
  mocks.getTranslations.mockImplementation(async (namespace: string) => {
    const table = (
      namespace === 'metadata'
        ? thMessages.metadata
        : namespace === 'games'
          ? thMessages.games
          : {}
    ) as unknown as Record<string, unknown>
    return (key: string, values?: Record<string, string | number>) => {
      let current: unknown = table
      for (const part of key.split('.')) {
        current =
          current && typeof current === 'object'
            ? (current as Record<string, unknown>)[part]
            : undefined
      }
      if (typeof current !== 'string') return key
      return values
        ? fill(current, values)
        : current
    }
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  setupLobbyTranslations()
  mocks.readOwnProfile.mockResolvedValue({
    status: 'ok',
    row: { id: 'u1', student_id: 's1', full_name: 'Learner', role: 'learner', locale: 'th' },
  })
  mocks.readGateViaTable.mockResolvedValue({
    status: 'ok',
    consent: true,
    submitted: true,
    override: false,
  })
})

async function renderLobby(games: CatalogFixture[]) {
  mocks.listPublishedGames.mockResolvedValue({ status: 'ok', games })
  const pageElement = (await ArcadePage()) as unknown as {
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

test('arcade copy and metadata are neutral and never hardcode nine chapters', async () => {
  const expectedHeading = '\u0e15\u0e39\u0e49\u0e40\u0e01\u0e21\u0e17\u0e31\u0e49\u0e07\u0e2b\u0e21\u0e14'
  expect(g.arcadeCabinetsHeading).toBe(expectedHeading)
  expect(g.arcadeCabinetsHeading).not.toMatch(/9/)
  expect(g.arcadeIntro).not.toMatch(/9/)
  expect(g.arcadeIntro).not.toContain('\u0e17\u0e31\u0e49\u0e07 9')
  const metadata = await generateMetadata()
  expect(metadata.title).toBe(g.arcadeTitle)
  expect(typeof metadata.description).toBe('string')
  expect(metadata.description).not.toMatch(/9/)
  expect(metadata.description).not.toContain('\u0e17\u0e31\u0e49\u0e07 9')
  expect(metaPages.arcade.title).toBe(metadata.title)
  expect(metaPages.arcade.description).toBe(metadata.description)
})

test('partial publication lobby shows the published three cabinets with dynamic totals and neutral copy', async () => {
  const { container } = await renderLobby(threeGames)
  expect(container.querySelector('[data-ppg-arcade="lobby"]')).toBeTruthy()
  expect(container.querySelectorAll('[data-ppg-cabinet]')).toHaveLength(3)
  expect(container.querySelectorAll('[data-ppg-game-link]')).toHaveLength(3)
  expect(
    container.querySelector('#ppg-arcade-cabinets-title')?.textContent,
  ).toBe('\u0e15\u0e39\u0e49\u0e40\u0e01\u0e21\u0e17\u0e31\u0e49\u0e07\u0e2b\u0e21\u0e14')
  expect(container.querySelector('.ppg-arcade-intro')?.textContent).toBe(g.arcadeIntro)
  expect(container.querySelector('.ppg-arcade-intro')?.textContent).not.toMatch(/9/)
  expect(container.querySelector('[data-ppg-arcade-summary="total"]')?.textContent).toBe(
    fill(g.arcadeSummaryTotal, { total: 3 }),
  )
  expect(container.querySelector('[data-ppg-arcade-summary="played"]')?.textContent).toBe(
    fill(g.arcadeSummaryPlayed, { played: 2, total: 3 }),
  )
  expect(container.querySelector('[data-ppg-arcade-summary="cleared"]')?.textContent).toBe(
    fill(g.arcadeSummaryCleared, { cleared: 1 }),
  )
  expect(container.querySelector('[data-ppg-arcade-summary="stars"]')?.textContent).toBe(
    fill(g.arcadeSummaryStars, { stars: 4, maxStars: 9 }),
  )
  expect(container.querySelector('[data-ppg-cabinet="chapter-01-slide-storyline"]')?.textContent).toContain(
    g.themeStorybook,
  )
  expect(container.querySelector('[data-ppg-cabinet="chapter-03-ribbon-rush"]')?.textContent).toContain(
    g.themeCommandDeck,
  )
  expect(container.querySelector('[data-ppg-cabinet="chapter-06-chart-match"]')?.textContent).toContain(
    g.themeChartLab,
  )
  expect(container.textContent).not.toContain('\u0e15\u0e39\u0e49\u0e40\u0e01\u0e21\u0e17\u0e31\u0e49\u0e07\u0e2b\u0e21\u0e14 9')
})

test('full publication lobby shows all nine cabinets and computes the dynamic summary', async () => {
  const { container } = await renderLobby(
    roster.map((game, index) =>
      index === 0
        ? { ...game, best: { score: 1000, stars: 3 }, attempts: 1, cleared: true }
        : game,
    ),
  )
  expect(container.querySelectorAll('[data-ppg-cabinet]')).toHaveLength(9)
  expect(container.querySelectorAll('[data-ppg-game-link]')).toHaveLength(9)
  expect(container.querySelector('#ppg-arcade-cabinets-title')?.textContent).toBe(
    g.arcadeCabinetsHeading,
  )
  expect(container.querySelector('[data-ppg-arcade-summary="total"]')?.textContent).toBe(
    fill(g.arcadeSummaryTotal, { total: 9 }),
  )
  expect(container.querySelector('[data-ppg-arcade-summary="played"]')?.textContent).toBe(
    fill(g.arcadeSummaryPlayed, { played: 1, total: 9 }),
  )
  expect(container.querySelector('[data-ppg-arcade-summary="cleared"]')?.textContent).toBe(
    fill(g.arcadeSummaryCleared, { cleared: 1 }),
  )
  expect(container.querySelector('[data-ppg-arcade-summary="stars"]')?.textContent).toBe(
    fill(g.arcadeSummaryStars, { stars: 3, maxStars: 27 }),
  )
  expect(container.textContent).not.toContain('9 \u0e1a\u0e17')
  expect(container.textContent).not.toContain('\u0e17\u0e31\u0e49\u0e07 9')
})

async function renderStaffSurface(role: 'admin' | 'teacher') {
  mocks.readOwnProfile.mockResolvedValue({
    status: 'ok',
    row: { id: 'u1', student_id: 'staff01', full_name: 'Staff', role, locale: 'th' },
  })
  const pageElement = (await ArcadePage()) as unknown as {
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

test('admin staff surface shows the admin-only preview entry linking to /admin/arcade', async () => {
  const { container } = await renderStaffSurface('admin')
  expect(container.querySelector('[data-ppg-arcade="staff"]')).toBeTruthy()
  const entry = container.querySelector('[data-ppg-admin-preview-entry="true"]')
  expect(entry).toBeTruthy()
  expect(entry?.getAttribute('href')).toBe('/admin/arcade')
  expect(entry?.textContent).toContain(g.adminPreviewEntry)
  expect(container.querySelector('[data-ppg-admin-preview-entry-box="true"]')?.textContent).toContain(
    g.adminPreviewEntryNote,
  )
  expect(mocks.listPublishedGames).not.toHaveBeenCalled()
})

test('teacher staff surface never shows the admin preview entry', async () => {
  const { container } = await renderStaffSurface('teacher')
  expect(container.querySelector('[data-ppg-arcade="staff"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-admin-preview-entry="true"]')).toBeNull()
  expect(container.querySelector('[data-ppg-admin-preview-entry-box="true"]')).toBeNull()
  expect(container.textContent).not.toContain(g.adminPreviewEntry)
  expect(mocks.listPublishedGames).not.toHaveBeenCalled()
})

test('learner arcade lobby is unaffected and carries no admin preview entry', async () => {
  const { container } = await renderLobby(threeGames)
  expect(container.querySelector('[data-ppg-arcade="lobby"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-admin-preview-entry="true"]')).toBeNull()
  expect(container.textContent).not.toContain(g.adminPreviewEntry)
})
