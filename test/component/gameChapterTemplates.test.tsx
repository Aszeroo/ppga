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

import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, test } from 'vitest'

import { BattleStage } from '../../components/games/BattleStage'
import { GameEnemy } from '../../components/games/GameEnemy'
import { GamePlayer } from '../../components/games/GamePlayer'
import {
  GAME_THEME_LABEL_KEYS,
  gameEnemyForGame,
  gameEnemyForTemplate,
  gameThemeFor,
} from '../../components/games/gameIdentity'
import type { GameItem, GameStartOk, GameSubmitOk, HotspotPayload } from '../../lib/games'
import thMessages from '../../messages/th.json'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  delete (window as unknown as { matchMedia?: unknown }).matchMedia
  delete (window as unknown as { AudioContext?: unknown }).AudioContext
  window.localStorage.clear()
})

const games = thMessages.games as unknown as Record<string, unknown>
const text = (key: string): string => String(games[key] ?? '')

type JsonBody = Record<string, unknown>
type MockResponse = { ok: boolean; status: number; json: () => Promise<unknown> }

function jsonResponse(body: unknown, status = 200): Promise<MockResponse> {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  })
}

function apiMock(handlers: {
  check?: (body: JsonBody) => unknown
  submit?: (body: JsonBody) => unknown
}) {
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const body = init?.body ? (JSON.parse(String(init.body)) as JsonBody) : {}
    const handler =
      url === '/api/games/check'
        ? handlers.check
        : url === '/api/games/submit'
          ? handlers.submit
          : undefined
    if (!handler) return Promise.reject(new Error(`unexpected fetch ${url}`))
    const result = handler(body)
    if (result && typeof (result as { then?: unknown }).then === 'function') return result
    return jsonResponse(result)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function checkOk(correctAnswer: string, correct: boolean, explanation = 'Explanation') {
  return jsonResponse({
    ok: true,
    correct,
    correct_answer: correctAnswer,
    explanation_th: explanation,
  })
}

function renderPlayer(start: GameStartOk) {
  return render(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <GamePlayer start={start} />
    </NextIntlClientProvider>,
  )
}

function releaseReady(container: HTMLElement) {
  const go = container.querySelector('.ppg-game-ready-word--go')
  if (go) fireEvent.animationEnd(go)
}

function clickStart(container: HTMLElement, mode: 'practice' | 'challenge' = 'practice') {
  fireEvent.click(container.querySelector(`[data-ppg-game-mode-option="${mode}"]`)!)
  fireEvent.click(container.querySelector('[data-ppg-game-start]')!)
  releaseReady(container)
}

function clickNext(container: HTMLElement) {
  fireEvent.click(container.querySelector('[data-ppg-game-feedback-next]')!)
  releaseReady(container)
}

function clickCheck(container: HTMLElement) {
  fireEvent.click(container.querySelector<HTMLButtonElement>('[data-ppg-game-check]')!)
}

async function settleMicrotasks() {
  for (let index = 0; index < 8; index += 1) {
    await act(async () => {
      await Promise.resolve()
    })
  }
}

function storyItem(order = 1): GameItem {
  return {
    order_index: order,
    prompt_th: 'Order the story cards',
    payload: {
      kind: 'story_order',
      scene_title_th: 'Story scene',
      slots: [
        { key: 's1', label_th: 'Opening' },
        { key: 's2', label_th: 'Problem' },
        { key: 's3', label_th: 'Evidence' },
        { key: 's4', label_th: 'Closing' },
      ],
      cards: [
        { key: 'a', text_th: 'Card A' },
        { key: 'b', text_th: 'Card B' },
        { key: 'c', text_th: 'Card C' },
        { key: 'd', text_th: 'Card D' },
      ],
    },
  }
}

function hotspotItem(
  order = 1,
  surface: HotspotPayload['surface'] = 'ribbon',
): GameItem {
  return {
    order_index: order,
    prompt_th: 'Pick the right command',
    payload: {
      kind: 'hotspot',
      surface,
      headline_th: 'Insert tab and Home tab',
      groups: [
        {
          key: 'insert',
          label_th: 'Insert tab',
          hotspots: [
            { key: 'pictures', label_th: 'Pictures (image)' },
            { key: 'table', label_th: 'Table (grid)' },
            { key: 'smartart', label_th: 'SmartArt' },
            { key: 'chart', label_th: 'Chart' },
          ],
        },
        {
          key: 'home',
          label_th: 'Home tab',
          hotspots: [
            { key: 'new_slide', label_th: 'New Slide' },
            { key: 'layout', label_th: 'Layout' },
          ],
        },
      ],
    },
  }
}

function baseStart(overrides: Partial<GameStartOk> = {}): GameStartOk {
  return {
    status: 'ok',
    game: {
      game_key: 'chapter-02-storyboard-builder',
      chapter_key: 'chapter-02',
      template: 'story_order',
      title_th: 'Storyboard Builder',
      description_th: 'Order the storyboard cards',
    },
    items: [storyItem(1)],
    best: { score: 0, stars: 0 },
    attempts: 0,
    reward: { xp_per_clear: 10, daily_cap: 50, daily_xp: 0, cleared: false },
    ...overrides,
  }
}

function storyStart(overrides: Partial<GameStartOk> = {}): GameStartOk {
  return baseStart(overrides)
}

function hotspotStart(overrides: Partial<GameStartOk> = {}): GameStartOk {
  return baseStart({
    game: {
      game_key: 'chapter-03-ribbon-rush',
      chapter_key: 'chapter-03',
      template: 'hotspot',
      title_th: 'Ribbon Rush',
      description_th: 'Find the ribbon command',
    },
    items: [hotspotItem(1, 'ribbon')],
    ...overrides,
  })
}

function slideItem(order = 1): GameItem {
  return {
    order_index: order,
    prompt_th: 'Fix the slide zones',
    payload: {
      kind: 'slide_clinic',
      slide: { title_th: 'Slide', lines: ['Line A', 'Line B'] },
      zones: [
        { key: 'z1', label_th: 'Zone one' },
        { key: 'z2', label_th: 'Zone two' },
      ],
      tools: [
        { key: 'a', label_th: 'Tool A' },
        { key: 'b', label_th: 'Tool B' },
        { key: 'c', label_th: 'Tool C' },
        { key: 'd', label_th: 'Tool D' },
      ],
    },
  }
}

function chartItem(order = 1): GameItem {
  return {
    order_index: order,
    prompt_th: 'Pick the chart',
    payload: {
      kind: 'chart_lab',
      story_th: 'Story',
      title_th: 'Title',
      axis_x_th: 'X',
      axis_y_th: 'Y',
      legend_th: 'Legend',
      data: { labels: ['A', 'B'], values: [1, 2] },
      chartOptions: [
        { key: 'pie', label_th: 'Pie' },
        { key: 'column', label_th: 'Column' },
        { key: 'line', label_th: 'Line' },
        { key: 'scatter', label_th: 'Scatter' },
      ],
      elementOptions: [
        { key: 'title', label_th: 'Title' },
        { key: 'legend', label_th: 'Legend' },
        { key: 'data_labels', label_th: 'Data labels' },
        { key: 'axis_titles', label_th: 'Axis titles' },
      ],
    },
  }
}

function passedResult(overrides: Partial<GameSubmitOk> = {}): GameSubmitOk {
  return {
    ok: true,
    score: 1000,
    accuracy: 1,
    stars: 3,
    correct_count: 1,
    total_items: 1,
    longest_streak: 1,
    passed: true,
    feedback: [
      {
        order_index: 1,
        correct: true,
        correct_answer: 'pick=table',
        explanation_th: 'Table inserts a grid.',
      },
    ],
    best: { score: 1000, stars: 3, is_personal_best: true },
    reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
    ...overrides,
  }
}

test('game identity maps all nine chapters to distinct bosses and themes', () => {
  const cases = [
    ['chapter-01-slide-storyline', 'chapter-01', 'story_order', 'plot', 'enemyPlotName', 'enemyPlotTaunt', 'storybook'],
    ['chapter-02-storyboard-builder', 'chapter-02', 'story_order', 'plot', 'enemyPlotName', 'enemyPlotTaunt', 'storybook'],
    ['chapter-03-ribbon-rush', 'chapter-03', 'hotspot', 'cursor', 'enemyCursorName', 'enemyCursorTaunt', 'command_deck'],
    ['chapter-04-text-doctor', 'chapter-04', 'slide_clinic', 'bug', 'enemyBugName', 'enemyBugTaunt', 'slide_clinic'],
    ['chapter-05-object-fixer', 'chapter-05', 'slide_clinic', 'clutter', 'enemyClutterName', 'enemyClutterTaunt', 'slide_clinic'],
    ['chapter-06-chart-match', 'chapter-06', 'chart_lab', 'glitch', 'enemyChartName', 'enemyChartTaunt', 'chart_lab'],
    ['chapter-07-diagram-detective', 'chapter-07', 'hotspot', 'diagram', 'enemyDiagramName', 'enemyDiagramTaunt', 'puzzle_lab'],
    ['chapter-08-timing-director', 'chapter-08', 'stage_cue', 'phantom', 'enemyStageName', 'enemyStageTaunt', 'stage_cue'],
    ['chapter-09-presentation-day', 'chapter-09', 'hotspot', 'fright', 'enemyFrightName', 'enemyFrightTaunt', 'event_stage'],
  ] as const
  for (const [gameKey, chapterKey, template, slug, nameKey, tauntKey, theme] of cases) {
    const meta = gameEnemyForGame({ template, gameKey, chapterKey })
    expect(meta.slug).toBe(slug)
    expect(meta.nameKey).toBe(nameKey)
    expect(meta.tauntKey).toBe(tauntKey)
    expect(text(meta.nameKey)).not.toBe('')
    expect(text(meta.tauntKey)).not.toBe('')
    expect(gameThemeFor({ template, gameKey, chapterKey })).toBe(theme)
    expect(GAME_THEME_LABEL_KEYS[theme]).toBeTruthy()
  }
  // Template + surface fallbacks when only the template is known.
  expect(gameEnemyForTemplate('story_order').slug).toBe('plot')
  expect(gameEnemyForTemplate('hotspot', { surface: 'ribbon' }).slug).toBe('cursor')
  expect(gameEnemyForTemplate('hotspot', { surface: 'smartart' }).slug).toBe('diagram')
  expect(gameEnemyForTemplate('hotspot', { surface: 'table' }).slug).toBe('diagram')
  expect(gameEnemyForTemplate('hotspot', { surface: 'delivery' }).slug).toBe('fright')
  expect(gameEnemyForTemplate('scenario_branch').slug).toBe('bug')
  expect(gameThemeFor({ template: 'hotspot', surface: 'ribbon' })).toBe('command_deck')
  expect(gameThemeFor({ template: 'hotspot', surface: 'smartart' })).toBe('puzzle_lab')
  expect(gameThemeFor({ template: 'hotspot', surface: 'table' })).toBe('puzzle_lab')
  expect(gameThemeFor({ template: 'hotspot', surface: 'delivery' })).toBe('event_stage')
  // Chapter wins over the template fallback (chapter-05 slide_clinic uses clutter).
  expect(gameEnemyForGame({ template: 'slide_clinic', chapterKey: 'chapter-05' }).slug).toBe('clutter')
})

test('GameEnemy and BattleStage render each new boss with its own chapter gameKey meta', () => {
  const cases = [
    {
      slug: 'plot',
      template: 'story_order',
      gameKey: 'chapter-01-slide-storyline',
      chapterKey: 'chapter-01',
      surface: undefined,
    },
    {
      slug: 'cursor',
      template: 'hotspot',
      gameKey: 'chapter-03-ribbon-rush',
      chapterKey: 'chapter-03',
      surface: 'ribbon',
    },
    {
      slug: 'clutter',
      template: 'slide_clinic',
      gameKey: 'chapter-05-object-fixer',
      chapterKey: 'chapter-05',
      surface: undefined,
    },
    {
      slug: 'diagram',
      template: 'hotspot',
      gameKey: 'chapter-07-diagram-detective',
      chapterKey: 'chapter-07',
      surface: 'smartart',
    },
    {
      slug: 'fright',
      template: 'hotspot',
      gameKey: 'chapter-09-presentation-day',
      chapterKey: 'chapter-09',
      surface: 'delivery',
    },
  ] as const
  for (const entry of cases) {
    const meta = gameEnemyForGame({
      template: entry.template,
      gameKey: entry.gameKey,
      chapterKey: entry.chapterKey,
      surface: entry.surface,
    })
    expect(meta.slug).toBe(entry.slug)
    expect(text(meta.nameKey)).not.toBe('')
    expect(text(meta.tauntKey)).not.toBe('')
    for (const mood of ['idle', 'attack', 'hit', 'defeated'] as const) {
      const { container, unmount } = render(
        <NextIntlClientProvider locale="th" messages={thMessages}>
          <GameEnemy
            template={entry.template}
            enemy={meta}
            mood={mood}
            label={`enemy ${entry.slug} ${mood}`}
          />
        </NextIntlClientProvider>,
      )
      const enemy = container.querySelector('[data-ppg-enemy]')
      expect(enemy?.getAttribute('data-ppg-enemy')).toBe(entry.slug)
      expect(enemy?.getAttribute('data-ppg-enemy-mood')).toBe(mood)
      expect(enemy?.getAttribute('aria-label')).toBe(`enemy ${entry.slug} ${mood}`)
      expect(enemy?.querySelectorAll('.ppg-game-enemy-art rect, .ppg-game-enemy-art g').length).toBeGreaterThan(0)
      unmount()
    }
    // BattleStage resolves the same slug from its own chapter/gameKey props.
    const battleView = render(
      <NextIntlClientProvider locale="th" messages={thMessages}>
        <BattleStage
          template={entry.template}
          gameKey={entry.gameKey}
          chapterKey={entry.chapterKey}
          surface={entry.surface}
          enemyHp={100}
          hearts={3}
        />
      </NextIntlClientProvider>,
    )
    expect(battleView.container.querySelector('[data-ppg-game-battle="true"]')?.getAttribute('data-ppg-battle-enemy')).toBe(
      entry.slug,
    )
    expect(battleView.container.querySelector('[data-ppg-battle-enemy-name]')?.textContent).toBe(
      text(meta.nameKey),
    )
    expect(battleView.container.querySelector('[data-ppg-enemy]')?.getAttribute('data-ppg-enemy')).toBe(
      entry.slug,
    )
    battleView.unmount()
  }
})

test('story_order GamePlayer flow: intro boss, theme, check, feedback, submit and review decode real Thai labels', async () => {
  const calls: Array<{ url: string; body: JsonBody }> = []
  apiMock({
    check: (body) => {
      calls.push({ url: 'check', body })
      return checkOk('s1=a|s2=b|s3=c|s4=d', true, 'Order matters')
    },
    submit: (body) => {
      calls.push({ url: 'submit', body })
      return jsonResponse(
        passedResult({
          feedback: [
            {
              order_index: 1,
              correct: true,
              correct_answer: 's1=a|s2=b|s3=c|s4=d',
              explanation_th: 'Order matters',
            },
          ],
        }),
      )
    },
  })
  const { container } = renderPlayer(storyStart())
  // Intro: storybook theme + plot boss with name/taunt.
  expect(container.querySelector('[data-ppg-game-player]')?.getAttribute('data-ppg-game-theme')).toBe('storybook')
  expect(container.querySelector('[data-ppg-game-intro]')?.getAttribute('data-ppg-game-theme')).toBe('storybook')
  const preview = container.querySelector('[data-ppg-game-boss]')
  expect(preview?.getAttribute('data-ppg-game-boss')).toBe('plot')
  expect(preview?.textContent).toContain(text('enemyPlotName'))
  expect(container.querySelector('[data-ppg-game-boss-taunt]')?.textContent).toBe(text('enemyPlotTaunt'))
  expect(preview?.querySelector('[data-ppg-enemy]')?.getAttribute('data-ppg-enemy')).toBe('plot')
  expect(container.querySelector('[data-ppg-game-start]')).toBeTruthy()

  clickStart(container, 'practice')
  const round = container.querySelector('[data-ppg-game-round]')
  expect(round?.getAttribute('data-ppg-game-theme')).toBe('storybook')
  expect(
    container.querySelector('[data-ppg-game-theme-fx]')?.getAttribute('data-ppg-game-theme-fx'),
  ).toBe('storybook')
  expect(container.querySelector('[data-ppg-game-theme-tag]')?.textContent).toBe(text('themeStorybook'))
  expect(container.querySelector('[data-ppg-game-battle="true"]')?.getAttribute('data-ppg-battle-enemy')).toBe('plot')
  expect(container.querySelector('[data-ppg-battle-enemy-name]')?.textContent).toBe(text('enemyPlotName'))

  const assign = (card: string, slot: string) => {
    fireEvent.click(container.querySelector<HTMLButtonElement>(`[data-ppg-story-card="${card}"]`)!)
    fireEvent.click(container.querySelector<HTMLButtonElement>(`[data-ppg-story-slot="${slot}"]`)!)
  }
  assign('a', 's1')
  assign('b', 's2')
  assign('c', 's3')
  assign('d', 's4')
  const checkButton = container.querySelector<HTMLButtonElement>('[data-ppg-game-check]')!
  expect(checkButton.disabled).toBe(false)
  clickCheck(container)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-feedback]')).toBeTruthy()
  })
  expect(calls[0]).toEqual({
    url: 'check',
    body: { game_key: 'chapter-02-storyboard-builder', order_index: 1, answer: 's1=a|s2=b|s3=c|s4=d' },
  })
  expect(container.querySelector('[data-ppg-game-feedback]')?.getAttribute('data-ppg-game-feedback-correct')).toBe('true')
  const feedbackText = container.querySelector('[data-ppg-game-feedback]')?.textContent ?? ''
  expect(feedbackText).toContain('Opening')
  expect(feedbackText).toContain('Card A')
  expect(feedbackText).not.toContain('s1=a')

  clickNext(container)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  })
  expect(calls[1]).toEqual({
    url: 'submit',
    body: {
      game_key: 'chapter-02-storyboard-builder',
      answers: { '1': 's1=a|s2=b|s3=c|s4=d' },
      mode: 'practice',
      duration_ms: expect.any(Number),
    },
  })
  expect(container.querySelector('[data-ppg-game-battle="true"]')?.getAttribute('data-ppg-battle-enemy')).toBe('plot')
  const review = container.querySelector('[data-ppg-review-item="1"]')!
  expect(review.textContent).toContain('Opening')
  expect(review.textContent).toContain('Card A')
  expect(review.textContent).toContain('Closing')
  expect(review.textContent).toContain('Card D')
  expect(review.textContent).not.toContain('s1=')
  expect(review.textContent).not.toContain('__wrong')
})

test('hotspot GamePlayer flow: command-deck intro, selection, check, feedback and review decode Thai labels', async () => {
  const calls: Array<{ url: string; body: JsonBody }> = []
  apiMock({
    check: (body) => {
      calls.push({ url: 'check', body })
      return checkOk('pick=table', true, 'Table inserts a grid.')
    },
    submit: (body) => {
      calls.push({ url: 'submit', body })
      return jsonResponse(passedResult())
    },
  })
  const { container } = renderPlayer(hotspotStart())
  expect(container.querySelector('[data-ppg-game-player]')?.getAttribute('data-ppg-game-theme')).toBe(
    'command_deck',
  )
  const preview = container.querySelector('[data-ppg-game-boss]')
  expect(preview?.getAttribute('data-ppg-game-boss')).toBe('cursor')
  expect(preview?.textContent).toContain(text('enemyCursorName'))
  expect(container.querySelector('[data-ppg-game-boss-taunt]')?.textContent).toBe(
    text('enemyCursorTaunt'),
  )

  clickStart(container, 'practice')
  expect(container.querySelector('[data-ppg-game-round]')?.getAttribute('data-ppg-game-theme')).toBe(
    'command_deck',
  )
  expect(container.querySelector('[data-ppg-game-theme-tag]')?.textContent).toBe(
    text('themeCommandDeck'),
  )
  expect(container.querySelector('[data-ppg-game-battle="true"]')?.getAttribute('data-ppg-battle-enemy')).toBe(
    'cursor',
  )
  expect(container.querySelector('[data-ppg-battle-enemy-name]')?.textContent).toBe(
    text('enemyCursorName'),
  )

  const table = container.querySelector<HTMLButtonElement>('[data-ppg-hotspot="table"]')!
  fireEvent.click(table)
  expect(table.getAttribute('aria-pressed')).toBe('true')
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-check]')?.disabled).toBe(false)
  // Changing the pick before checking keeps the last selection.
  fireEvent.click(container.querySelector<HTMLButtonElement>('[data-ppg-hotspot="layout"]')!)
  expect(table.getAttribute('aria-pressed')).toBe('false')
  expect(
    container.querySelector<HTMLButtonElement>('[data-ppg-hotspot="layout"]')?.getAttribute('aria-pressed'),
  ).toBe('true')
  fireEvent.click(table)
  clickCheck(container)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-feedback]')).toBeTruthy()
  })
  expect(calls[0]).toEqual({
    url: 'check',
    body: { game_key: 'chapter-03-ribbon-rush', order_index: 1, answer: 'pick=table' },
  })
  const feedbackText = container.querySelector('[data-ppg-game-feedback]')?.textContent ?? ''
  expect(feedbackText).toContain('Insert tab')
  expect(feedbackText).toContain('Table (grid)')
  expect(feedbackText).not.toContain('pick=table')

  clickNext(container)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  })
  expect(calls[1].body.answers).toEqual({ '1': 'pick=table' })
  const review = container.querySelector('[data-ppg-review-item="1"]')!
  expect(review.textContent).toContain('Insert tab')
  expect(review.textContent).toContain('Table (grid)')
  expect(review.textContent).not.toContain('pick=')
})

test('hotspot timeout in Arcade Rush submits the placeholder and shows timeoutAnswer, not a raw code', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(2_000_000)
  let submitBody: JsonBody | null = null
  apiMock({
    submit: (body) => {
      submitBody = body
      return jsonResponse({
        ok: true,
        score: 200,
        accuracy: 0,
        stars: 1,
        correct_count: 0,
        total_items: 1,
        longest_streak: 0,
        passed: false,
        feedback: [
          {
            order_index: 1,
            correct: false,
            correct_answer: 'pick=table',
            explanation_th: 'Table inserts a grid.',
          },
        ],
        best: { score: 200, stars: 1, is_personal_best: true },
        reward: { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'not_cleared' },
      })
    },
  })
  const { container } = renderPlayer(hotspotStart())
  clickStart(container, 'challenge')
  expect(container.querySelector('[data-ppg-game-timer]')?.getAttribute('data-ppg-game-timer')).toBe('15')
  // Select a hotspot before the timeout; the placeholder replacement must
  // clear the stale pressed state and status line.
  const preTimeoutPick = container.querySelector<HTMLButtonElement>('[data-ppg-hotspot="table"]')!
  fireEvent.click(preTimeoutPick)
  expect(preTimeoutPick.getAttribute('aria-pressed')).toBe('true')
  act(() => {
    vi.advanceTimersByTime(15_000)
  })
  await settleMicrotasks()
  const feedback = container.querySelector('[data-ppg-game-feedback]')!
  expect(feedback.getAttribute('data-ppg-game-feedback-timeout')).toBe('true')
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('round')
  expect(preTimeoutPick.getAttribute('aria-pressed')).toBe('false')
  expect(
    Array.from(container.querySelectorAll('[data-ppg-hotspot]')).every(
      (button) => button.getAttribute('aria-pressed') === 'false',
    ),
  ).toBe(true)
  expect(container.querySelector('[data-ppg-hotspot-status="true"]')?.textContent).toBe(
    text('hotspotNoneSelected'),
  )
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-hotspot-clear]')?.disabled).toBe(true)
  clickNext(container)
  await settleMicrotasks()
  expect(submitBody).toEqual({
    game_key: 'chapter-03-ribbon-rush',
    answers: { '1': 'pick=__wrong' },
    mode: 'challenge',
    duration_ms: expect.any(Number),
  })
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  const review = container.querySelector('[data-ppg-review-item="1"]')!
  expect(review.getAttribute('data-ppg-review-timed-out')).toBe('true')
  expect(review.textContent).toContain(text('timeoutAnswer'))
  expect(review.textContent).not.toContain('__wrong')
  // The server's correct answer still decodes into Thai labels.
  expect(review.textContent).toContain('Insert tab')
  expect(review.textContent).toContain('Table (grid)')
})

test('story_order timeout clears stale assignments and card selection in the mission item', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(2_500_000)
  apiMock({})
  const { container } = renderPlayer(storyStart())
  clickStart(container, 'challenge')
  fireEvent.click(container.querySelector<HTMLButtonElement>('[data-ppg-story-card="a"]')!)
  fireEvent.click(container.querySelector<HTMLButtonElement>('[data-ppg-story-slot="s1"]')!)
  expect(container.querySelector('[data-ppg-story-slot="s1"]')?.getAttribute('data-ppg-story-slot-state')).toBe(
    'assigned',
  )
  const pendingCard = container.querySelector<HTMLButtonElement>('[data-ppg-story-card="b"]')!
  fireEvent.click(pendingCard)
  expect(pendingCard.getAttribute('aria-pressed')).toBe('true')

  act(() => {
    vi.advanceTimersByTime(15_000)
  })
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-feedback]')?.getAttribute('data-ppg-game-feedback-timeout')).toBe(
    'true',
  )
  expect(
    Array.from(container.querySelectorAll('[data-ppg-story-slot]')).every(
      (slot) => slot.getAttribute('data-ppg-story-slot-state') === 'empty',
    ),
  ).toBe(true)
  expect(container.querySelector('[data-ppg-story-chip]')).toBeNull()
  expect(
    Array.from(container.querySelectorAll('[data-ppg-story-card]')).every(
      (card) =>
        card.getAttribute('data-ppg-story-card-state') === 'available' &&
        card.getAttribute('aria-pressed') === 'false',
    ),
  ).toBe(true)
  expect(container.querySelector('.ppg-game-story-card-badge')).toBeNull()
})

test('chapter-02 story_order timeout heartbreak: timed-out missions show timeoutAnswer, untouched auto-filled missions show heartbreakAnswer', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(4_000_000)
  let submitBody: JsonBody | null = null
  apiMock({
    submit: (body) => {
      submitBody = body
      return jsonResponse({
        ok: true,
        score: 200,
        accuracy: 0,
        stars: 1,
        correct_count: 0,
        total_items: 4,
        longest_streak: 0,
        passed: false,
        feedback: [1, 2, 3, 4].map((order_index) => ({
          order_index,
          correct: false,
          correct_answer: 's1=a|s2=b|s3=c|s4=d',
          explanation_th: `Explanation ${order_index}`,
        })),
        best: { score: 200, stars: 1, is_personal_best: true },
        reward: { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'not_cleared' },
      })
    },
  })
  const items = [1, 2, 3, 4].map((order) => ({
    ...storyItem(order),
    prompt_th: `Story prompt ${order}`,
  }))
  const { container } = renderPlayer(storyStart({ items }))
  clickStart(container, 'challenge')

  for (let order = 1; order <= 2; order += 1) {
    act(() => {
      vi.advanceTimersByTime(15_000)
    })
    await settleMicrotasks()
    const feedback = container.querySelector('[data-ppg-game-feedback]')!
    expect(feedback.getAttribute('data-ppg-game-feedback-timeout')).toBe('true')
    expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe(
      String(3 - order),
    )
    clickNext(container)
    await settleMicrotasks()
  }

  // Third timeout drains the last heart and auto-finishes; mission 4 was never
  // reached and is auto-filled with a placeholder.
  act(() => {
    vi.advanceTimersByTime(15_000)
  })
  await settleMicrotasks()
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  expect(submitBody).toEqual({
    game_key: 'chapter-02-storyboard-builder',
    answers: {
      '1': 's1=__wrong|s2=__wrong|s3=__wrong|s4=__wrong',
      '2': 's1=__wrong|s2=__wrong|s3=__wrong|s4=__wrong',
      '3': 's1=__wrong|s2=__wrong|s3=__wrong|s4=__wrong',
      '4': 's1=__wrong|s2=__wrong|s3=__wrong|s4=__wrong',
    },
    mode: 'challenge',
    duration_ms: expect.any(Number),
  })
  // The server score is still rendered authoritative.
  expect(container.querySelector('[data-ppg-game-score]')?.getAttribute('data-ppg-game-score')).toBe('200')
  expect(container.querySelector('[data-ppg-game-auto-finish]')?.getAttribute('data-ppg-game-auto-finish')).toBe('hearts')

  for (const order of [1, 2, 3]) {
    const review = container.querySelector(`[data-ppg-review-item="${order}"]`)!
    expect(review.getAttribute('data-ppg-review-timed-out')).toBe('true')
    expect(review.getAttribute('data-ppg-review-heartbreak')).toBeNull()
    expect(review.textContent).toContain(text('timeoutAnswer'))
    expect(review.textContent).not.toContain(text('heartbreakAnswer'))
  }
  const untouched = container.querySelector('[data-ppg-review-item="4"]')!
  expect(untouched.getAttribute('data-ppg-review-timed-out')).toBeNull()
  expect(untouched.getAttribute('data-ppg-review-heartbreak')).toBe('true')
  expect(untouched.textContent).toContain(text('heartbreakAnswer'))
  expect(untouched.textContent).not.toContain(text('unknownAnswer'))
  expect(untouched.textContent).not.toContain(text('timeoutAnswer'))
  expect(untouched.textContent).not.toContain('__wrong')
  // The correct answer still decodes real story labels.
  expect(untouched.textContent).toContain('Opening')
  expect(untouched.textContent).toContain('Card A')
})

test('chapter intro previews use each chapter boss and theme', () => {
  const cases = [
    ['chapter-05-object-fixer', 'chapter-05', 'slide_clinic', slideItem(), 'clutter', 'enemyClutterName', 'slide_clinic'],
    ['chapter-07-diagram-detective', 'chapter-07', 'hotspot', hotspotItem(1, 'smartart'), 'diagram', 'enemyDiagramName', 'puzzle_lab'],
    ['chapter-09-presentation-day', 'chapter-09', 'hotspot', hotspotItem(1, 'delivery'), 'fright', 'enemyFrightName', 'event_stage'],
    ['chapter-06-chart-match', 'chapter-06', 'chart_lab', chartItem(), 'glitch', 'enemyChartName', 'chart_lab'],
  ] as const
  for (const [gameKey, chapterKey, template, item, slug, nameKey, theme] of cases) {
    const { container, unmount } = renderPlayer(
      baseStart({
        game: {
          game_key: gameKey,
          chapter_key: chapterKey,
          template,
          title_th: gameKey,
          description_th: 'desc',
        },
        items: [item],
      }),
    )
    expect(container.querySelector('[data-ppg-game-boss]')?.getAttribute('data-ppg-game-boss')).toBe(
      slug,
    )
    expect(container.querySelector('[data-ppg-game-boss]')?.textContent).toContain(text(nameKey))
    expect(container.querySelector('[data-ppg-game-player]')?.getAttribute('data-ppg-game-theme')).toBe(
      theme,
    )
    expect(container.querySelector('[data-ppg-game-intro]')?.getAttribute('data-ppg-game-theme')).toBe(
      theme,
    )
    unmount()
  }
})
