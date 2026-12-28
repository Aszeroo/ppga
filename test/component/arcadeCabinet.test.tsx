/**
 * @vit-environment jsdom
 */
import { vi } from 'vitest'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: () => undefined, refresh: () => undefined }),
  usePathname: () => undefined,
  redirect: () => undefined,
  permanentRedirect: () => undefined,
}) as never)

import { render, cleanup } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, test, expect } from 'vitest'

import {
  ArcadeCabinet,
  fillArcadeCopy,
  type ArcadeCabinetCopy,
  type ArcadeCabinetGame,
} from '../../components/games/ArcadeCabinet'
import thMessages from '../../messages/th.json'

afterEach(() => cleanup())

const copy: ArcadeCabinetCopy = {
  machineLabel: 'Machine {number}',
  screenLabel: 'Stats for {title}',
  play: 'Play',
  playAria: 'Play {title}',
  bestScore: 'Best score',
  notPlayed: 'Not played yet',
  attemptsCount: 'Played {count} times',
  clearedBadge: 'Cleared',
  starsEarned: '{count} of 3 stars',
  themeLabels: {
    slide_clinic: 'ER',
    chart_lab: 'Lab',
    stage_cue: 'Stage',
    storybook: 'Storybook',
    command_deck: 'Command deck',
    puzzle_lab: 'Puzzle lab',
    event_stage: 'Event stage',
  },
}

const baseGame: ArcadeCabinetGame = {
  game_key: 'chapter-06-chart-match',
  chapter_key: 'chapter-06',
  template: 'chart_lab',
  title_th: 'Chart Match',
  description_th: 'Pick the chart type and elements from the story.',
}

function renderCabinet(
  game: ArcadeCabinetGame,
  options: { machineNumber?: number; variant?: 'full' | 'compact'; copy?: ArcadeCabinetCopy } = {},
) {
  return render(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <ArcadeCabinet
        game={game}
        machineNumber={options.machineNumber}
        variant={options.variant}
        copy={options.copy ?? copy}
      />
    </NextIntlClientProvider>,
  )
}

test('full cabinet renders the marquee, glowing screen stats, cleared badge and game link', () => {
  const { container, getByRole } = renderCabinet(
    {
      ...baseGame,
      best: { score: 850, stars: 3 },
      attempts: 4,
      cleared: true,
    },
    { machineNumber: 2 },
  )

  const article = container.querySelector('article.ppg-cabinet')
  expect(article).toBeTruthy()
  expect(article?.getAttribute('data-ppg-cabinet')).toBe('chapter-06-chart-match')
  expect(article?.getAttribute('data-ppg-game-card')).toBe('chapter-06-chart-match')
  expect(article?.getAttribute('data-ppg-cabinet-variant')).toBe('full')
  expect(article?.getAttribute('data-ppg-cabinet-state')).toBe('cleared')
  expect(article?.getAttribute('tabindex')).toBeNull()

  // Marquee: machine label, title (the article's accessible name) and icon.
  const title = container.querySelector('.ppg-cabinet-title')
  expect(title?.textContent).toBe('Chart Match')
  expect(article?.getAttribute('aria-labelledby')).toBe(title?.getAttribute('id'))
  expect(container.querySelector('.ppg-cabinet-machine')?.textContent).toBe('Machine 02')
  expect(container.querySelector('.ppg-cabinet-icon [data-ppg-icon="chart"]')).toBeTruthy()

  // Screen: best score, earned stars (text + aria) and attempts + cleared badge.
  const screen = getByRole('group', { name: 'Stats for Chart Match' })
  expect(screen.getAttribute('data-ppg-cabinet-screen')).toBe('true')
  expect(screen.getAttribute('data-ppg-cabinet-played')).toBe('true')
  expect(screen.textContent).toContain('Best score')
  expect(screen.textContent).toContain('850')
  expect(screen.textContent).toContain('/ 1000')
  expect(screen.querySelector('[data-ppg-cabinet-best]')?.getAttribute('data-ppg-cabinet-best')).toBe('850')
  const stars = getByRole('img', { name: '3 of 3 stars' })
  expect(stars.getAttribute('data-ppg-stars')).toBe('3')
  expect(stars.querySelectorAll('.ppg-cabinet-star-on')).toHaveLength(3)
  expect(stars.querySelectorAll('.ppg-cabinet-star')).toHaveLength(3)
  expect(stars.textContent).toContain('3 of 3 stars')
  expect(screen.querySelector('[data-ppg-cabinet-attempts="4"]')?.textContent).toBe('Played 4 times')
  expect(screen.querySelector('[data-ppg-cabinet-cleared]')?.textContent).toContain('Cleared')
  expect(screen.querySelector('[data-ppg-cabinet-not-played]')).toBeNull()

  // Control deck: description and the single big game link.
  expect(container.querySelector('.ppg-cabinet-desc')?.textContent).toBe(
    'Pick the chart type and elements from the story.',
  )
  const links = container.querySelectorAll('a')
  expect(links).toHaveLength(1)
  const link = links[0]
  expect(link.getAttribute('href')).toContain('/course/chapter-06/game')
  expect(link.getAttribute('data-ppg-game-link')).toBe('chapter-06-chart-match')
  expect(link.getAttribute('aria-label')).toBe('Play Chart Match')
  expect(link.textContent).toContain('Play')
  expect(link.getAttribute('class')).toContain('ppg-cabinet-play')
})

test('partial stars and an uncleared attempt show the real score without a cleared badge', () => {
  const { container, getByRole } = renderCabinet({
    ...baseGame,
    game_key: 'chapter-04-text-doctor',
    chapter_key: 'chapter-04',
    template: 'slide_clinic',
    title_th: 'Text Doctor',
    best: { score: 620, stars: 1 },
    attempts: 2,
    cleared: false,
  })

  const article = container.querySelector('article.ppg-cabinet')
  expect(article?.getAttribute('data-ppg-cabinet-state')).toBe('played')
  expect(container.querySelector('.ppg-cabinet-machine')?.textContent).toBe('Machine 01')
  expect(container.querySelector('.ppg-cabinet-icon [data-ppg-icon="palette"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-cabinet-best]')?.textContent).toContain('620')
  const stars = getByRole('img', { name: '1 of 3 stars' })
  expect(stars.getAttribute('data-ppg-stars')).toBe('1')
  expect(stars.querySelectorAll('.ppg-cabinet-star-on')).toHaveLength(1)
  expect(stars.querySelectorAll('.ppg-cabinet-star')).toHaveLength(3)
  expect(container.querySelector('[data-ppg-cabinet-attempts="2"]')?.textContent).toBe('Played 2 times')
  expect(container.querySelector('[data-ppg-cabinet-cleared]')).toBeNull()
  expect(container.querySelector('[data-ppg-cabinet-not-played]')).toBeNull()
})

test('unplayed cabinet shows not-played copy, empty stars and a score placeholder', () => {
  const { container, getByRole } = renderCabinet({
    ...baseGame,
    best: { score: 0, stars: 0 },
    attempts: 0,
    cleared: false,
  })

  const article = container.querySelector('article.ppg-cabinet')
  expect(article?.getAttribute('data-ppg-cabinet-state')).toBe('new')
  expect(container.querySelector('[data-ppg-cabinet-played]')?.getAttribute('data-ppg-cabinet-played')).toBe('false')
  expect(container.querySelector('[data-ppg-cabinet-not-played]')?.textContent).toBe('Not played yet')
  expect(container.querySelector('[data-ppg-cabinet-attempts]')).toBeNull()
  expect(container.querySelector('[data-ppg-cabinet-cleared]')).toBeNull()
  expect(container.querySelector('[data-ppg-cabinet-best]')?.textContent).toBe('\u2014')
  expect(container.querySelector('[data-ppg-cabinet-best]')?.getAttribute('data-ppg-cabinet-best')).toBe('0')
  const stars = getByRole('img', { name: '0 of 3 stars' })
  expect(stars.getAttribute('data-ppg-stars')).toBe('0')
  expect(stars.querySelectorAll('.ppg-cabinet-star-on')).toHaveLength(0)
  expect(stars.querySelectorAll('.ppg-cabinet-star')).toHaveLength(3)
  expect(container.querySelector('[data-ppg-game-link="chapter-06-chart-match"]')).toBeTruthy()
})

test('missing stats are treated as not played and the compact variant keeps the stats and link', () => {
  const { container } = renderCabinet(
    {
      game_key: 'chapter-08-timing-director',
      chapter_key: 'chapter-08',
      template: 'stage_cue',
      title_th: 'Timing Director',
      description_th: 'Place the cue cards on the timeline.',
    },
    { machineNumber: 3, variant: 'compact' },
  )

  const article = container.querySelector('article.ppg-cabinet')
  expect(article?.getAttribute('class')).toContain('ppg-cabinet--compact')
  expect(article?.getAttribute('data-ppg-cabinet-variant')).toBe('compact')
  expect(article?.getAttribute('data-ppg-cabinet-state')).toBe('new')
  expect(container.querySelector('.ppg-cabinet-machine')?.textContent).toBe('Machine 03')
  expect(container.querySelector('.ppg-cabinet-icon [data-ppg-icon="clock"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-cabinet-not-played]')?.textContent).toBe('Not played yet')
  expect(container.querySelector('[data-ppg-cabinet-attempts]')).toBeNull()
  expect(container.querySelector('[data-ppg-cabinet-cleared]')).toBeNull()
  const link = container.querySelector('[data-ppg-game-link="chapter-08-timing-director"]')
  expect(link?.getAttribute('href')).toContain('/course/chapter-08/game')
  expect(link?.getAttribute('aria-label')).toBe('Play Timing Director')
})

test('the real Thai message templates fill every placeholder in the cabinet copy', () => {
  const g = thMessages.games as unknown as Record<string, string>
  const thCopy: ArcadeCabinetCopy = {
    machineLabel: g.machineLabel,
    screenLabel: g.cabinetScreenLabel,
    play: g.play,
    playAria: g.playAria,
    bestScore: g.bestScore,
    notPlayed: g.notPlayed,
    attemptsCount: g.attemptsCount,
    clearedBadge: g.clearedBadge,
    starsEarned: g.starsEarned,
    themeLabels: {
      slide_clinic: g.themeSlideClinic,
      chart_lab: g.themeChartLab,
      stage_cue: g.themeStageCue,
      storybook: g.themeStorybook,
      command_deck: g.themeCommandDeck,
      puzzle_lab: g.themePuzzleLab,
      event_stage: g.themeEventStage,
    },
  }
  const { container, getByRole } = renderCabinet(
    {
      ...baseGame,
      best: { score: 700, stars: 2 },
      attempts: 1,
      cleared: true,
    },
    { machineNumber: 1, copy: thCopy },
  )

  expect(container.querySelector('.ppg-cabinet-machine')?.textContent).toBe(
    fillArcadeCopy(g.machineLabel, { number: '01' }),
  )
  expect(getByRole('group', { name: fillArcadeCopy(g.cabinetScreenLabel, { title: 'Chart Match' }) })).toBeTruthy()
  expect(getByRole('img', { name: fillArcadeCopy(g.starsEarned, { count: 2 }) })).toBeTruthy()
  expect(container.querySelector('[data-ppg-cabinet-attempts="1"]')?.textContent).toBe(
    fillArcadeCopy(g.attemptsCount, { count: 1 }),
  )
  expect(container.querySelector('[data-ppg-cabinet-cleared]')?.textContent).toContain(g.clearedBadge)
  expect(container.querySelector('.ppg-cabinet-theme')?.textContent).toBe(g.themeChartLab)
  const link = container.querySelector('[data-ppg-game-link="chapter-06-chart-match"]')
  expect(link?.getAttribute('aria-label')).toBe(fillArcadeCopy(g.playAria, { title: 'Chart Match' }))
  expect(link?.textContent).toBe(g.play)
  expect(container.textContent).not.toMatch(/\{[A-Za-z0-9_]+\}/)
})

test('new chapter templates map to their own icons, themes and theme labels', () => {
  const cases = [
    {
      game: {
        game_key: 'chapter-01-slide-storyline',
        chapter_key: 'chapter-01',
        template: 'story_order',
        title_th: 'Storyline',
        description_th: 'Order the story cards',
      },
      icon: 'book',
      theme: 'storybook',
      label: 'Storybook',
    },
    {
      game: {
        game_key: 'chapter-03-ribbon-rush',
        chapter_key: 'chapter-03',
        template: 'hotspot',
        title_th: 'Ribbon Rush',
        description_th: 'Find the ribbon command',
      },
      icon: 'target',
      theme: 'command_deck',
      label: 'Command deck',
    },
    {
      game: {
        game_key: 'chapter-07-diagram-detective',
        chapter_key: 'chapter-07',
        template: 'hotspot',
        title_th: 'Diagram Detective',
        description_th: 'Pick the diagram tool',
      },
      icon: 'target',
      theme: 'puzzle_lab',
      label: 'Puzzle lab',
    },
    {
      game: {
        game_key: 'chapter-09-presentation-day',
        chapter_key: 'chapter-09',
        template: 'hotspot',
        title_th: 'Presentation Day',
        description_th: 'Prepare the delivery',
      },
      icon: 'target',
      theme: 'event_stage',
      label: 'Event stage',
    },
    {
      game: {
        game_key: 'chapter-05-object-fixer',
        chapter_key: 'chapter-05',
        template: 'slide_clinic',
        title_th: 'Object Fixer',
        description_th: 'Fix the slide objects',
      },
      icon: 'palette',
      theme: 'slide_clinic',
      label: 'ER',
    },
  ]
  for (const entry of cases) {
    const { container, unmount } = renderCabinet(entry.game as ArcadeCabinetGame, { machineNumber: 1 })
    const article = container.querySelector('article.ppg-cabinet')
    expect(article?.getAttribute('data-ppg-cabinet-template')).toBe(entry.game.template)
    expect(article?.getAttribute('data-ppg-cabinet-theme')).toBe(entry.theme)
    expect(container.querySelector(`.ppg-cabinet-icon [data-ppg-icon="${entry.icon}"]`)).toBeTruthy()
    const label = container.querySelector('.ppg-cabinet-theme')
    expect(label?.textContent).toBe(entry.label)
    expect(label?.getAttribute('data-ppg-cabinet-theme-label')).toBe(entry.theme)
    unmount()
  }
})

test('fillArcadeCopy fills known keys and leaves unknown placeholders intact', () => {
  expect(fillArcadeCopy('{a} and {b}', { a: 'x', b: 2 })).toBe('x and 2')
  expect(fillArcadeCopy('{missing} value', { a: 'x' })).toBe('{missing} value')
  expect(fillArcadeCopy('plain text', {})).toBe('plain text')
})
