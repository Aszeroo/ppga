import { test, expect } from 'vitest'
import { readFileSync } from 'node:fs'

import thMessages from '../../messages/th.json'
import {
  arcadeLobbyCatalogState,
  orderArcadeGames,
  resolveArcadeLobbyAccess,
  summarizeArcadeLobby,
} from '../../components/games/arcadeLobby'

/**
 * Phase 3 Arcade Cabinet lobby unit + source guards (no database):
 * the pure gate/catalog/summary decisions, the `/arcade` route registration,
 * middleware gates, the page states and metadata source, the dashboard/game
 * back links, the new Thai copy and the cabinet CSS vocabulary.
 */
const read = (file: string) => readFileSync(`${process.cwd()}/${file}`, 'utf8')

function hasThai(value: unknown): boolean {
  if (typeof value !== 'string') return false
  return [...value].some((ch) => {
    const code = ch.codePointAt(0) ?? 0
    return code >= 0x0e00 && code <= 0x0e7f
  })
}

test('resolveArcadeLobbyAccess: staff/closed profiles, expired sessions and upstream errors are split', () => {
  const openGate = { status: 'ok', consent: true, submitted: true, override: false }
  for (const role of ['teacher', 'admin', undefined, null]) {
    expect(resolveArcadeLobbyAccess({ profileStatus: 'ok', role, gate: openGate }), String(role)).toBe('staff')
  }
  // A missing/empty profile row is still a non-learner staff/unavailable surface.
  expect(
    resolveArcadeLobbyAccess({ profileStatus: 'empty', role: 'learner', gate: openGate }),
  ).toBe('staff')
  // Expired/missing session goes to login; upstream read failures use the
  // Thai error/retry surface instead of misleading staff copy.
  expect(
    resolveArcadeLobbyAccess({ profileStatus: 'unauthorized', role: 'learner', gate: openGate }),
  ).toBe('unauthorized')
  for (const profileStatus of ['error', 'not-configured']) {
    expect(
      resolveArcadeLobbyAccess({ profileStatus, role: 'learner', gate: openGate }),
      profileStatus,
    ).toBe('gate-error')
  }

  // A learner with an unreadable gate read gets the honest error surface,
  // while an expired gate session goes to login.
  for (const gate of [null, undefined, { status: 'error' }, { status: 'denied' }, { status: 'not-configured' }]) {
    expect(
      resolveArcadeLobbyAccess({ profileStatus: 'ok', role: 'learner', gate: gate as never }),
    ).toBe('gate-error')
  }
  expect(
    resolveArcadeLobbyAccess({
      profileStatus: 'ok',
      role: 'learner',
      gate: { status: 'unauthorized' },
    }),
  ).toBe('unauthorized')

  // Consent is required even with a submitted Pre-Test or an audited override.
  expect(
    resolveArcadeLobbyAccess({
      profileStatus: 'ok',
      role: 'learner',
      gate: { status: 'ok', consent: false, submitted: true, override: true },
    }),
  ).toBe('home')
  expect(
    resolveArcadeLobbyAccess({
      profileStatus: 'ok',
      role: 'learner',
      gate: { status: 'ok', consent: true, submitted: false, override: false },
    }),
  ).toBe('pretest')
  expect(
    resolveArcadeLobbyAccess({
      profileStatus: 'ok',
      role: 'learner',
      gate: { status: 'ok', consent: true, submitted: true, override: false },
    }),
  ).toBe('ok')
  expect(
    resolveArcadeLobbyAccess({
      profileStatus: 'ok',
      role: 'learner',
      gate: { status: 'ok', consent: true, submitted: false, override: true },
    }),
  ).toBe('ok')
})

test('orderArcadeGames orders cabinets by chapter then game key', () => {
  const input = [
    { game_key: 'chapter-08-timing-director', chapter_key: 'chapter-08' },
    { game_key: 'chapter-04-text-doctor', chapter_key: 'chapter-04' },
    { game_key: 'chapter-06-chart-match', chapter_key: 'chapter-06' },
    { game_key: 'chapter-03-ribbon-rush', chapter_key: 'chapter-03' },
    { game_key: 'chapter-01-slide-storyline', chapter_key: 'chapter-01' },
    { game_key: 'chapter-09-presentation-day', chapter_key: 'chapter-09' },
    { game_key: 'chapter-02-storyboard-builder', chapter_key: 'chapter-02' },
    { game_key: 'chapter-07-diagram-detective', chapter_key: 'chapter-07' },
    { game_key: 'chapter-05-object-fixer', chapter_key: 'chapter-05' },
  ]
  const ordered = orderArcadeGames(input)
  expect(ordered.map((game) => game.chapter_key)).toEqual([
    'chapter-01', 'chapter-02', 'chapter-03', 'chapter-04', 'chapter-05',
    'chapter-06', 'chapter-07', 'chapter-08', 'chapter-09',
  ])
  // The input array is not mutated.
  expect(input[0].chapter_key).toBe('chapter-08')
  expect(
    orderArcadeGames([
      { game_key: 'b', chapter_key: 'chapter-01' },
      { game_key: 'a', chapter_key: 'chapter-01' },
    ]).map((game) => game.game_key),
  ).toEqual(['a', 'b'])
})

test('arcadeLobbyCatalogState maps ready, empty and error reads', () => {
  expect(arcadeLobbyCatalogState('ok', [{ game_key: 'a' }])).toBe('ready')
  expect(arcadeLobbyCatalogState('ok', [])).toBe('empty')
  expect(arcadeLobbyCatalogState('ok', null)).toBe('empty')
  expect(arcadeLobbyCatalogState('empty', undefined)).toBe('empty')
  for (const status of ['error', 'denied', 'unauthorized', 'not-configured']) {
    expect(arcadeLobbyCatalogState(status, []), status).toBe('error')
    expect(arcadeLobbyCatalogState(status, [{ game_key: 'a' }]), status).toBe('error')
  }
})

test('summarizeArcadeLobby counts played/cleared cabinets and earned stars only', () => {
  expect(summarizeArcadeLobby([])).toEqual({
    total: 0,
    played: 0,
    cleared: 0,
    stars: 0,
    maxStars: 0,
  })
  expect(
    summarizeArcadeLobby([
      { best: { score: 920, stars: 3 }, attempts: 4, cleared: true },
      { best: { score: 740, stars: 2 }, attempts: 2, cleared: true },
      { best: { score: 0, stars: 0 }, attempts: 0, cleared: false },
      { best: { score: 610, stars: 1 }, attempts: 1, cleared: false },
    ]),
  ).toEqual({ total: 4, played: 3, cleared: 2, stars: 6, maxStars: 12 })
  // Unplayed rows never contribute stars even if a malformed row carries some.
  expect(
    summarizeArcadeLobby([
      { best: { score: 900, stars: 3 }, attempts: 0, cleared: true },
      { best: { score: 200, stars: 9 }, attempts: 1, cleared: false },
    ]),
  ).toEqual({ total: 2, played: 1, cleared: 0, stars: 3, maxStars: 6 })
})

test('routing and middleware register /arcade and enforce the session/consent/pretest gates', () => {
  const routing = read('lib/i18n/routing.ts')
  expect(routing).toContain("'/arcade': '/arcade'")

  const middleware = read('middleware.ts')
  expect(middleware).toContain("'/arcade'")
  expect(middleware).toContain("pathname === '/arcade'")
  expect(middleware).toContain("pathname.startsWith('/arcade/')")
  const protectedLine = middleware
    .split('\n')
    .find((line) => line.startsWith('const protectedRoutes ='))
  expect(protectedLine).toContain("'/arcade'")
})

test('the /arcade page is a dynamic server page with gate redirects, staff/empty/error states, hero and full cabinets', () => {
  const page = read('app/[locale]/arcade/page.tsx')
  expect(page).toContain("export const dynamic = 'force-dynamic'")
  expect(page).toContain('readOwnProfile()')
  expect(page).toContain('readGateViaTable()')
  expect(page).toContain('listPublishedGames()')
  expect(page).toContain('resolveArcadeLobbyAccess(')
  expect(page).toContain('arcadeLobbyCatalogState(')
  expect(page).toContain('summarizeArcadeLobby(')
  expect(page).toContain('orderArcadeGames(')
  expect(page).toContain('orderedGames.map((game, index) =>')
  expect(page).toContain("redirect('/login')")
  expect(page).toContain("redirect('/')")
  expect(page).toContain("redirect('/pre-test')")

  // Metadata source.
  expect(page).toContain('export async function generateMetadata')
  expect(page).toContain("t('pages.arcade.title')")
  expect(page).toContain("t('pages.arcade.description')")

  // States: staff / gate error / catalog empty / catalog error.
  expect(page).toContain('state="staff"')
  expect(page).toContain('state="empty"')
  expect(page).toContain('state="error"')
  expect(page).toContain("t('arcadeStaffTitle')")
  expect(page).toContain("t('arcadeStaffBody')")
  expect(page).toContain("t('arcadeEmpty')")
  expect(page).toContain("t('arcadeError')")
  expect(page).toContain("t('arcadeRetry')")
  expect(page).toContain('data-ppg-arcade={state}')
  expect(page).toContain('data-ppg-arcade-retry="true"')
  expect(page).toContain('data-ppg-arcade-back-home="true"')
  expect(page).toContain('data-ppg-arcade-back-course="true"')

  // Lobby hero: mascot, title/intro, practice note, summary and back links.
  expect(page).toContain('data-ppg-arcade="lobby"')
  expect(page).toContain('data-ppg-arcade-hero="true"')
  expect(page).toContain('/assets/v3-illustrations/mascot-power.png')
  expect(page).toContain("t('arcadeTitle')")
  expect(page).toContain("t('arcadeIntro')")
  expect(page).toContain("t('arcadePracticeNote')")
  // Lobby cabinets sit under an h2 section heading (page h1 -> h2 -> cabinet h3).
  expect(page).toContain('data-ppg-arcade-cabinets="true"')
  expect(page).toContain('aria-labelledby="ppg-arcade-cabinets-title"')
  expect(page).toContain('<h2')
  expect(page).toContain('id="ppg-arcade-cabinets-title"')
  expect(page).toContain("t('arcadeCabinetsHeading')")
  expect(page).toContain("t('arcadeSummaryLabel')")
  expect(page).toContain('data-ppg-arcade-summary="total"')
  expect(page).toContain("t('arcadeSummaryTotal'")
  expect(page).toContain('data-ppg-arcade-summary="played"')
  expect(page).toContain("t('arcadeSummaryPlayed'")
  expect(page).toContain("t('arcadeSummaryCleared'")
  expect(page).toContain("t('arcadeSummaryStars'")
  expect(page).toContain('href="/"')
  expect(page).toContain('href="/course"')
  expect(page).toContain('data-ppg-arcade-practice-note="true"')
  expect(page).toContain('data-ppg-arcade-grid="true"')

  // One full cabinet per published game.
  expect(page).toContain('<ArcadeCabinet')
  expect(page).toContain('variant="full"')
  expect(page).toContain('machineNumber={index + 1}')
  expect(page).toContain("t('machineLabel')")
  expect(page).toContain("t('cabinetScreenLabel')")
  expect(page).toContain("t('playAria')")
  expect(page).toContain("t('starsEarned')")
  expect(page).toContain("t('themeStorybook')")
  expect(page).toContain("t('themeCommandDeck')")
  expect(page).toContain("t('themePuzzleLab')")
  expect(page).toContain("t('themeEventStage')")

  // Raw backend detail never renders; the catalog is the only list source.
  expect(page).not.toMatch(/\.detail\b/)
})

test('game pages offer the back-to-Arcade link in GamePlayer intro and result actions (preview returns to /admin/arcade)', () => {
  const player = read('components/games/GamePlayer.tsx')
  const backArcade = player.match(/data-ppg-game-back-arcade="true"/g) ?? []
  expect(backArcade).toHaveLength(2)
  expect(player).toContain("'/arcade'")
  expect(player).toContain("t('backToArcade')")
  expect(player).toContain("previewBackHref")
  expect(player).toContain("'/admin/arcade'")
  expect(player).toContain("t('previewBackLink')")
  expect(player).toContain('data-ppg-game-preview="true"')
})

test('new Thai arcade lobby copy and metadata exist and the retired dashboard copy is gone', () => {
  const games = thMessages.games as unknown as Record<string, unknown>
  const required = [
    'arcadeTitle',
    'arcadeIntro',
    'arcadePracticeNote',
    'play',
    'playAria',
    'machineLabel',
    'cabinetScreenLabel',
    'bestScore',
    'notPlayed',
    'attemptsCount',
    'clearedBadge',
    'starsEarned',
    'enterArcade',
    'backToArcade',
    'arcadeEmpty',
    'arcadeError',
    'arcadeRetry',
    'arcadeBackHome',
    'arcadeBackCourse',
    'arcadeStaffTitle',
    'arcadeStaffBody',
    'arcadeSummaryLabel',
    'arcadeSummaryPlayed',
    'arcadeSummaryCleared',
    'arcadeSummaryStars',
    'arcadeBackLabel',
    'arcadeCabinetsHeading',
    'arcadeSummaryTotal',
    'themeStorybook',
    'themeCommandDeck',
    'themePuzzleLab',
    'themeEventStage',
    'enemyPlotName',
    'enemyPlotTaunt',
    'enemyCursorName',
    'enemyCursorTaunt',
    'enemyClutterName',
    'enemyClutterTaunt',
    'enemyDiagramName',
    'enemyDiagramTaunt',
    'enemyFrightName',
    'enemyFrightTaunt',
    'storySceneLabel',
    'storySlotsLabel',
    'storyCardsLabel',
    'storyHint',
    'storyClearAll',
    'hotspotRootLabel',
    'hotspotHint',
    'hotspotClear',
    'hotspotSurfaceRibbon',
    'hotspotSurfaceSmartart',
    'hotspotSurfaceTable',
    'hotspotSurfaceDelivery',
    'hotspotSurfaceFallback',
  ]
  for (const key of required) {
    expect(hasThai(games[key]), `games.${key}`).toBe(true)
    expect(String(games[key])).not.toContain('...')
  }
  expect(games.dashboardHeading).toBeUndefined()
  expect(games.dashboardCta).toBeUndefined()
  expect(games.dashboardIntro).toBeUndefined()

  const pages = thMessages.metadata.pages as Record<string, { title: string; description: string }>
  expect(hasThai(pages.arcade?.title)).toBe(true)
  expect(hasThai(pages.arcade?.description)).toBe(true)
  expect(pages.arcade.title).not.toBe(pages.home.title)
  expect(pages.arcade.description).not.toBe(pages.game.description)
})

test('cabinet CSS covers marquee, screen, deck, compact variant, hero/grid, reduced motion, forced colors and print', () => {
  const css = read('app/styles/components.css')
  const start = css.indexOf('Learning Arcade (GAME-03/GAME-04)')
  expect(start).toBeGreaterThan(-1)
  const block = css.slice(start)
  for (const selector of [
    '.ppg-cabinet',
    '.ppg-cabinet-marquee',
    '.ppg-cabinet-machine',
    '.ppg-cabinet-screen',
    '.ppg-cabinet-deck',
    '.ppg-cabinet-play',
    '.ppg-cabinet--compact',
    '.ppg-arcade-hero',
    '.ppg-arcade-grid',
    '.ppg-arcade-enter',
    '.ppg-arcade-preview-head',
    '.ppg-arcade-cabinets',
    '.ppg-arcade-cabinets-title',
    '.ppg-cabinet-theme',
    '.ppg-game-story',
    '.ppg-game-story-slot',
    '.ppg-game-story-card',
    '.ppg-game-hotspot',
    '.ppg-game-hotspot-button',
    '.ppg-game-hotspot-ribbon',
    '.ppg-game-hotspot-table',
  ]) {
    expect(block, selector).toContain(selector)
  }
  expect(block).toContain('@keyframes ppg-arcade-screen-glow')
  expect(block).toMatch(/\.ppg-cabinet-play\s*\{[^}]*min-height:\s*44px/)
  expect(block).toMatch(/\.ppg-arcade-enter\s*\{[^}]*min-height:\s*44px/)
  expect(block).toMatch(/\.ppg-game-story-slot\s*\{[^}]*min-height:\s*44px/)
  expect(block).toMatch(/\.ppg-game-story-card\s*\{[^}]*min-height:\s*44px/)
  expect(block).toMatch(/\.ppg-game-hotspot-button\s*\{[^}]*min-height:\s*44px/)
  expect(block).toContain('prefers-reduced-motion')
  expect(block).toContain('@media (forced-colors: active)')
  expect(block).toContain('@media print')
  expect(block).toMatch(/@media \(min-width: 720px\)/)
  expect(block).toMatch(/@media \(min-width: 1120px\)/)
  expect(block).toMatch(/@media \(max-width: 480px\)/)
})
