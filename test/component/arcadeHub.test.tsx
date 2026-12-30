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

import { ArcadeHubSection } from '../../components/games/ArcadeHubSection'
import thMessages from '../../messages/th.json'

afterEach(() => cleanup())

const games = [
  {
    game_key: 'chapter-04-text-doctor',
    chapter_key: 'chapter-04',
    template: 'slide_clinic',
    title_th: 'Text Doctor',
    description_th: 'Find the weak slide',
    best: { score: 850, stars: 3 },
    attempts: 4,
    cleared: true,
  },
  {
    game_key: 'chapter-06-chart-match',
    chapter_key: 'chapter-06',
    template: 'chart_lab',
    title_th: 'Chart Match',
    description_th: 'Match the chart',
    best: { score: 720, stars: 2 },
    attempts: 2,
    cleared: true,
  },
  {
    game_key: 'chapter-08-timing-director',
    chapter_key: 'chapter-08',
    template: 'stage_cue',
    title_th: 'Timing Director',
    description_th: 'Cue the timeline',
  },
]

const copy = {
  heading: 'Arcade lobby',
  intro: 'Practice games',
  enterLabel: 'Enter Arcade',
  practiceNote: 'Practice only, not graded',
  cabinet: {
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
  },
}

function renderHub(
  gate: { status: string; consent?: boolean; submitted?: boolean; override?: boolean },
  role: string | undefined,
  list: typeof games | [] = games,
) {
  return render(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <ArcadeHubSection gate={gate} role={role} games={list} copy={copy} />
    </NextIntlClientProvider>,
  )
}

test('unconsented learner sees no arcade hub links', () => {
  const { container } = renderHub({ status: 'ok', consent: false, submitted: false, override: false }, 'learner')
  expect(container.querySelector('[data-ppg-hub="games"]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-link]')).toBeNull()
  expect(container.querySelector('[data-ppg-arcade-link]')).toBeNull()
})

test('consented learner with the Pre-Test still pending sees no arcade hub links', () => {
  const { container } = renderHub({ status: 'ok', consent: true, submitted: false, override: false }, 'learner')
  expect(container.querySelector('[data-ppg-hub="games"]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-link]')).toBeNull()
  expect(container.querySelector('[data-ppg-arcade-link]')).toBeNull()
})

test('unconsented learner never sees the hub even with a submitted Pre-Test or override', () => {
  for (const gate of [
    { status: 'ok', consent: false, submitted: true, override: false },
    { status: 'ok', consent: false, submitted: false, override: true },
    { status: 'ok', consent: false, submitted: true, override: true },
    { status: 'ok', submitted: true, override: true },
  ]) {
    const { container, unmount } = renderHub(gate, 'learner')
    expect(container.querySelector('[data-ppg-hub="games"]'), JSON.stringify(gate)).toBeNull()
    expect(container.querySelector('[data-ppg-game-link]'), JSON.stringify(gate)).toBeNull()
    expect(container.querySelector('[data-ppg-arcade-link]'), JSON.stringify(gate)).toBeNull()
    unmount()
  }
})

test('closed/error gate read and staff roles never render the arcade hub', () => {
  for (const status of ['error', 'denied', 'unauthorized', 'not-configured']) {
    const { container, unmount } = renderHub({ status, consent: true, submitted: true, override: true }, 'learner')
    expect(container.querySelector('[data-ppg-hub="games"]'), status).toBeNull()
    unmount()
  }
  for (const role of ['teacher', 'admin', undefined]) {
    const { container, unmount } = renderHub({ status: 'ok', consent: true, submitted: true, override: true }, role)
    expect(container.querySelector('[data-ppg-hub="games"]'), String(role)).toBeNull()
    unmount()
  }
})

test('open gate renders the arcade lobby preview with three compact cabinets and stats', () => {
  for (const gate of [
    { status: 'ok', consent: true, submitted: true },
    { status: 'ok', consent: true, override: true },
  ]) {
    const { container, unmount } = renderHub(gate, 'learner')
    const section = container.querySelector('[data-ppg-hub="games"]')
    expect(section).toBeTruthy()
    expect(section?.textContent).toContain('Arcade lobby')
    expect(section?.textContent).toContain('Practice games')
    expect(section?.textContent).toContain('Practice only, not graded')

    // Prominent entry link into the full lobby.
    const enter = container.querySelector('[data-ppg-arcade-link="true"]')
    expect(enter).toBeTruthy()
    expect(enter?.getAttribute('href')).toBe('/arcade')
    expect(enter?.textContent).toContain('Enter Arcade')

    // The compact cabinet list keeps list semantics for assistive tech.
    const list = section?.querySelector('ul.ppg-arcade-grid.ppg-arcade-grid--compact')
    expect(list?.getAttribute('role')).toBe('list')
    expect(list?.querySelectorAll('li')).toHaveLength(3)
    const cabinets = section?.querySelectorAll('[data-ppg-cabinet]')
    expect(cabinets).toHaveLength(3)
    for (const cabinet of cabinets ?? []) {
      expect(cabinet.getAttribute('data-ppg-cabinet-variant')).toBe('compact')
    }

    const links = section?.querySelectorAll('[data-ppg-game-link]')
    expect(links).toHaveLength(3)
    expect(links?.[0].getAttribute('href')).toContain('/course/chapter-04/game')
    expect(links?.[1].getAttribute('href')).toContain('/course/chapter-06/game')
    expect(links?.[2].getAttribute('href')).toContain('/course/chapter-08/game')
    expect(links?.[0].textContent).toContain('Play')
    expect(links?.[0].getAttribute('aria-label')).toContain('Text Doctor')

    // Played + cleared cabinet shows the real best score, stars and attempts.
    const first = section?.querySelector('[data-ppg-cabinet="chapter-04-text-doctor"]')
    expect(first?.textContent).toContain('Text Doctor')
    expect(first?.textContent).toContain('850')
    expect(first?.textContent).toContain('3 of 3 stars')
    expect(first?.textContent).toContain('Played 4 times')
    expect(first?.textContent).toContain('Cleared')
    expect(first?.querySelectorAll('.ppg-cabinet-star-on')).toHaveLength(3)
    expect(first?.getAttribute('data-ppg-game-card')).toBe('chapter-04-text-doctor')

    const second = section?.querySelector('[data-ppg-cabinet="chapter-06-chart-match"]')
    expect(second?.textContent).toContain('720')
    expect(second?.textContent).toContain('2 of 3 stars')
    expect(second?.textContent).toContain('Played 2 times')
    expect(second?.querySelectorAll('.ppg-cabinet-star-on')).toHaveLength(2)

    // A never-played cabinet shows the not-played copy and empty stars.
    const third = section?.querySelector('[data-ppg-cabinet="chapter-08-timing-director"]')
    expect(third?.textContent).toContain('Not played yet')
    expect(third?.textContent).not.toContain('Played ')
    expect(third?.querySelector('[data-ppg-cabinet-cleared]')).toBeNull()
    expect(third?.querySelectorAll('.ppg-cabinet-star-on')).toHaveLength(0)
    expect(third?.querySelectorAll('.ppg-cabinet-star')).toHaveLength(3)
    unmount()
  }
})

test('the dashboard preview renders every published game (no three-game cap)', () => {
  const four = [
    ...games,
    {
      game_key: 'chapter-09-extra-game',
      chapter_key: 'chapter-09',
      template: 'hotspot',
      title_th: 'Extra Game',
      description_th: 'Extra',
    },
  ]
  const { container } = renderHub({ status: 'ok', consent: true, submitted: true }, 'learner', four)
  expect(container.querySelectorAll('[data-ppg-cabinet]')).toHaveLength(4)
  expect(container.querySelectorAll('[data-ppg-game-link]')).toHaveLength(4)
  expect(container.querySelector('[data-ppg-cabinet="chapter-09-extra-game"]')).toBeTruthy()
})

test('the dashboard preview shows all nine chapter cabinets in catalog order with distinct machine numbers', () => {
  const roster = [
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
    description_th: `Desc ${game_key}`,
  }))
  const { container } = renderHub(
    { status: 'ok', consent: true, submitted: true },
    'learner',
    roster as never,
  )
  const reversed = roster.slice().reverse()
  const { container: reversedContainer, unmount } = renderHub(
    { status: 'ok', consent: true, submitted: true },
    'learner',
    reversed as never,
  )
  expect(
    Array.from(reversedContainer.querySelectorAll('[data-ppg-cabinet]')).map((cabinet) =>
      cabinet.getAttribute('data-ppg-cabinet'),
    ),
  ).toEqual(roster.map((game) => game.game_key))
  unmount()
  const cabinets = Array.from(container.querySelectorAll('[data-ppg-cabinet]'))
  expect(cabinets).toHaveLength(9)
  expect(cabinets.map((cabinet) => cabinet.getAttribute('data-ppg-cabinet'))).toEqual(
    roster.map((game) => game.game_key),
  )
  expect(cabinets.map((cabinet) => cabinet.querySelector('.ppg-cabinet-machine')?.textContent)).toEqual(
    Array.from({ length: 9 }, (_, index) => `Machine ${String(index + 1).padStart(2, '0')}`),
  )
  expect(container.querySelectorAll('[data-ppg-game-link]')).toHaveLength(9)
  expect(container.querySelector('[data-ppg-cabinet="chapter-01-slide-storyline"] .ppg-cabinet-icon [data-ppg-icon="book"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-cabinet="chapter-03-ribbon-rush"] .ppg-cabinet-icon [data-ppg-icon="target"]')).toBeTruthy()
  expect(
    container
      .querySelector('[data-ppg-cabinet="chapter-03-ribbon-rush"]')
      ?.getAttribute('data-ppg-cabinet-theme'),
  ).toBe('command_deck')
})

test('an open gate with no published games renders nothing (no empty section)', () => {
  const { container } = renderHub({ status: 'ok', consent: true, submitted: true }, 'learner', [])
  expect(container.querySelector('[data-ppg-hub="games"]')).toBeNull()
  expect(container.querySelector('[data-ppg-arcade-link]')).toBeNull()
})
