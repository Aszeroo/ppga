import { test, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'

import thMessages from '../../messages/th.json'

/**
 * GAME-03/GAME-04 static guards: the arcade route, both learner entry points,
 * the client message namespace, the Thai copy contract and the token-only
 * components/CSS. Pure source inspection, no database required.
 */
const base = process.cwd()
const read = (file: string) => readFileSync(`${base}/${file}`, 'utf8')

function hasThai(value: string): boolean {
  return [...value].some((ch) => {
    const code = ch.codePointAt(0) ?? 0
    return code >= 0x0e00 && code <= 0x0e7f
  })
}

test('routing registers the chapter game pathname', () => {
  const routing = read('lib/i18n/routing.ts')
  expect(routing).toContain("'/course/[moduleKey]/game': '/course/[moduleKey]/game'")
})

test('the game route page validates the chapter, reads catalog + start, renders GamePlayer and maps every state to Thai copy', () => {
  const page = read('app/[locale]/course/[moduleKey]/game/page.tsx')
  expect(page).toContain("export const dynamic = 'force-dynamic'")
  expect(page).toContain('isChapterKey(moduleKey)')
  expect(page).toContain('notFound()')
  expect(page).toContain('readPublishedGameForChapter(moduleKey)')
  expect(page).toContain('readGameStart(catalog.game.game_key)')
  expect(page).toContain('<GamePlayer start={start} chapterKey={moduleKey} />')
  expect(page).toContain("t('pages.game.title')")
  expect(page).toContain("t('pages.game.description')")
  expect(page).toContain('unavailableGateBody')
  expect(page).toContain('unavailableUnauthorizedBody')
  expect(page).toContain('unavailableNotFoundBody')
  expect(page).toContain('unavailableNotConfiguredBody')
  expect(page).toContain('unavailableBack')
  expect(page).toContain("pathname: '/course/[moduleKey]'")
  expect(page).toContain('data-ppg-game-page={start.game.game_key}')
  // Raw backend detail is only compared for state mapping, never rendered.
  expect(page).not.toMatch(/\{\s*(?:start|catalog)\.detail\s*\}/)
  expect(page).not.toContain('detail={')
  expect(page).toContain("start.detail === 'gate_closed'")
})

test('chapter overview renders the published game card with routing link and data markers', () => {
  const page = read('app/[locale]/course/[moduleKey]/page.tsx')
  expect(page).toContain('readPublishedGameForChapter(chapterKey)')
  expect(page).toContain('data-ppg-game-card={gameState.game.game_key}')
  expect(page).toContain('data-ppg-game-link="true"')
  expect(page).toContain("pathname: '/course/[moduleKey]/game'")
  expect(page).toContain("tG('entryTitle')")
  expect(page).toContain("tG('entryCta')")
  expect(page).toContain("tG('entryPracticeNote')")
  // The card only renders for a present published game; the existing mission/test
  // sections stay intact.
  expect(page).toContain('data-ppg-chapter-mission')
  expect(page).toContain('data-ppg-lesson-card')
})

test('learner dashboard lists published games for learners only and adds no nav item', () => {
  const page = read('app/[locale]/page.tsx')
  expect(page).toContain('listPublishedGames()')
  expect(page).toContain('data-ppg-hub="games"')
  expect(page).toContain('data-ppg-game-link={game.game_key}')
  expect(page).toContain("pathname: '/course/[moduleKey]/game'")
  expect(page).toContain("tG('dashboardHeading')")
  expect(page).toContain("tG('dashboardCta')")
  expect(page).toContain("tG('dashboardIntro')")
  // The games section lives inside LearnerHub, before the StaffHome component.
  const learnerStart = page.indexOf('async function LearnerHub()')
  const staffStart = page.indexOf('async function StaffHome(')
  const gamesAt = page.indexOf('data-ppg-hub="games"')
  expect(learnerStart).toBeGreaterThan(-1)
  expect(staffStart).toBeGreaterThan(learnerStart)
  expect(gamesAt).toBeGreaterThan(learnerStart)
  expect(gamesAt).toBeLessThan(staffStart)
  // The single primary CTA marker is untouched.
  expect(page.match(/data-ppg-cta="primary"/g)?.length).toBe(1)

  // No new navigation entry was added for the arcade.
  const nav = read('components/Nav.tsx')
  expect(nav).not.toContain('/game')
})

test('the games namespace is in the client message subset and carries Thai copy for every UI state', () => {
  const layout = read('app/[locale]/layout.tsx')
  expect(layout).toContain("'games',")

  const games = thMessages.games as unknown as Record<string, unknown>
  const required = [
    'title',
    'pageLabel',
    'playerLabel',
    'intro',
    'practiceNote',
    'start',
    'previous',
    'next',
    'submit',
    'submitting',
    'submitHint',
    'retry',
    'progress',
    'questionOf',
    'chooseOne',
    'orderHint',
    'orderMoved',
    'moveUp',
    'moveDown',
    'positionLabel',
    'mockSlideLabel',
    'unsupportedTemplate',
    'itemUnavailable',
    'resultTitle',
    'scoreLabel',
    'starsLabel',
    'correctCount',
    'bestLabel',
    'newBest',
    'attemptsLabel',
    'notPlayedYet',
    'replay',
    'backToChapter',
    'rewardNote',
    'rewardFirstClear',
    'rewardReplay',
    'rewardDailyCap',
    'rewardNotCleared',
    'dailyProgress',
    'alreadyCleared',
    'reviewHeading',
    'reviewCorrect',
    'reviewIncorrect',
    'yourAnswer',
    'correctAnswer',
    'noAnswer',
    'explanation',
    'resultLive',
    'roundStarted',
    'entryTitle',
    'entryCta',
    'entryPracticeNote',
    'dashboardHeading',
    'dashboardCta',
    'dashboardIntro',
    'unavailableTitle',
    'unavailableBody',
    'unavailableGateBody',
    'unavailableUnauthorizedBody',
    'unavailableNotFoundBody',
    'unavailableNotConfiguredBody',
    'unavailableBack',
    'backToMap',
    'breadcrumbCourse',
    'breadcrumbChapter',
  ]
  for (const key of required) {
    const value = games[key]
    expect(typeof value, `games.${key}`).toBe('string')
    expect(hasThai(String(value)), `games.${key} is Thai`).toBe(true)
    expect(String(value)).not.toContain('...')
  }
  const bands = games.resultBands as Record<string, string>
  for (const band of ['not_cleared', 'cleared', 'two_stars', 'three_stars']) {
    expect(typeof bands[band], `resultBands.${band}`).toBe('string')
    expect(hasThai(bands[band])).toBe(true)
  }
  const errors = games.errors as Record<string, string>
  for (const key of [
    'unauthorized',
    'gateClosed',
    'denied',
    'invalid',
    'notFound',
    'conflict',
    'rateLimited',
    'notConfigured',
    'network',
    'generic',
  ]) {
    expect(typeof errors[key], `errors.${key}`).toBe('string')
    expect(hasThai(errors[key]), `errors.${key} is Thai`).toBe(true)
    expect(errors[key]).not.toContain('gate_closed')
    expect(errors[key]).not.toContain('not-configured')
  }
  const meta = games.metadata as { title: string; description: string }
  expect(hasThai(meta.title)).toBe(true)
  expect(hasThai(meta.description)).toBe(true)
  const pages = thMessages.metadata.pages as Record<string, { title: string; description: string }>
  expect(pages.game?.title).toBe(meta.title)
  expect(pages.game?.description).toBe(meta.description)
})

test('game components are client components with token-only colours and no score computation', () => {
  const files = readdirSync(`${base}/components/games`).filter((name) => name.endsWith('.tsx'))
  expect(files).toEqual(
    expect.arrayContaining(['GamePlayer.tsx', 'SlideDoctorItem.tsx', 'QuickMatchItem.tsx', 'OrderUpItem.tsx']),
  )
  for (const file of files) {
    const src = read(`components/games/${file}`)
    expect(src, file).toMatch(/^\s*['"]use client['"]/)
    expect(src, file).not.toMatch(/#[0-9a-fA-F]{6}/)
  }
  const player = read('components/games/GamePlayer.tsx')
  expect(player).toContain("fetch('/api/games/submit'")
  expect(player).toContain("mode: 'practice'")
  expect(player).toContain('duration_ms')
  expect(player).toContain('formatOrderAnswer')
  expect(player).toContain('parseOrderAnswer')
  expect(player).toContain('gameResultBand')
  // The client never imports the server scorer or computes a score locally.
  expect(player).not.toContain('lib/sup/')
  expect(player).not.toContain('ppg_game_submit')
  expect(player).not.toContain('0.7 *')
  expect(player).not.toContain('0.1 *')
  const guard = read('lib/sup/gameCatalog.ts')
  expect(guard.startsWith("import 'server-only'")).toBe(true)
  expect(guard).toContain("from('ppg_games')")
  expect(guard).toContain("eq('publication_state', 'published')")
})

test('game CSS is token-only, 44px targets, focus-visible, reduced motion and responsive', () => {
  const css = read('app/styles/components.css')
  const start = css.indexOf('Learning Arcade (GAME-03/GAME-04)')
  expect(start).toBeGreaterThan(-1)
  const block = css.slice(start)
  expect(block).not.toMatch(/#[0-9a-fA-F]{3,6}\b/)
  for (const selector of [
    '.ppg-game-card',
    '.ppg-game-list-link',
    '.ppg-game-btn',
    '.ppg-game-option',
    '.ppg-game-order-btn',
    '.ppg-game-order-card',
    '.ppg-game-error',
    '.ppg-game-review-item',
  ]) {
    expect(block, selector).toContain(selector)
  }
  expect(block).toMatch(/\.ppg-game-option\s*\{[^}]*min-height:\s*44px/)
  expect(block).toMatch(/\.ppg-game-btn\s*\{[^}]*min-height:\s*44px/)
  expect(block).toMatch(/\.ppg-game-order-btn\s*\{[^}]*min-height:\s*44px/)
  expect(block).toContain(':focus-visible')
  expect(block).toContain('prefers-reduced-motion')
  expect(block).toContain('var(--ppg-')
  expect(block).toMatch(/@media \(min-width: 700px\)/)
  expect(block).toMatch(/@media \(max-width: 480px\)/)
})
