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

import { render, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, test, expect } from 'vitest'

import { GamePlayer, gameSubmitErrorKey } from '../../components/games/GamePlayer'
import type { GameItem, GameStartOk, GameSubmitOk } from '../../lib/games'
import thMessages from '../../messages/th.json'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const tGames = thMessages.games as unknown as Record<string, unknown> & {
  progress: string
  questionOf: string
  starsLabel: string
  correctCount: string
  rewardFirstClear: string
  rewardReplay: string
  rewardDailyCap: string
  rewardNotCleared: string
  dailyProgress: string
  resultBands: Record<string, string>
  errors: Record<string, string>
  submitting: string
  emptyGame: string
  unknownAnswer: string
  chartElementsNone: string
}

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? '')
}

const slideTools = [
  { key: 'a', label_th: 'Tool A' },
  { key: 'b', label_th: 'Tool B' },
  { key: 'c', label_th: 'Tool C' },
  { key: 'd', label_th: 'Tool D' },
  { key: 'e', label_th: 'Tool E' },
]

const slideItem = (order: number): GameItem => ({
  order_index: order,
  prompt_th: `Prompt ${order}`,
  payload: {
    kind: 'slide_clinic',
    slide: {
      title_th: `Slide ${order}`,
      lines: [`Line ${order}A`, `Line ${order}B`],
    },
    zones: [
      { key: 'z1', label_th: `Zone 1-${order}` },
      { key: 'z2', label_th: `Zone 2-${order}` },
    ],
    tools: slideTools,
  },
})

function slideStart(overrides: Partial<GameStartOk> = {}): GameStartOk {
  return {
    status: 'ok',
    game: {
      game_key: 'chapter-04-text-doctor',
      chapter_key: 'chapter-04',
      template: 'slide_clinic',
      title_th: 'Slide Clinic',
      description_th: 'Find the weak slide',
    },
    items: [slideItem(1), slideItem(2)],
    best: { score: 0, stars: 0 },
    attempts: 0,
    reward: { xp_per_clear: 10, daily_cap: 50, daily_xp: 0, cleared: false },
    ...overrides,
  }
}

const chartOptions = [
  { key: 'pie', label_th: 'Pie chart' },
  { key: 'column', label_th: 'Column chart' },
  { key: 'line', label_th: 'Line chart' },
  { key: 'scatter', label_th: 'Scatter plot' },
]

const elementOptions = [
  { key: 'title', label_th: 'Chart title' },
  { key: 'legend', label_th: 'Legend' },
  { key: 'data_labels', label_th: 'Data labels' },
  { key: 'axis_titles', label_th: 'Axis titles' },
]

const chartItem = (order = 1): GameItem => ({
  order_index: order,
  prompt_th: `Prompt ${order}`,
  payload: {
    kind: 'chart_lab',
    story_th: `Story ${order}`,
    title_th: `Monthly visitors ${order}`,
    axis_x_th: 'Month',
    axis_y_th: 'Visits',
    legend_th: 'Visitors',
    data: { labels: ['One', 'Two', 'Three'], values: [10, 20, 30] },
    chartOptions,
    elementOptions,
  },
})

function chartStart(overrides: Partial<GameStartOk> = {}): GameStartOk {
  return {
    status: 'ok',
    game: {
      game_key: 'chapter-06-chart-match',
      chapter_key: 'chapter-06',
      template: 'chart_lab',
      title_th: 'Chart Lab',
      description_th: 'Match charts',
    },
    items: [chartItem(1)],
    best: { score: 0, stars: 0 },
    attempts: 0,
    reward: { xp_per_clear: 10, daily_cap: 50, daily_xp: 0, cleared: false },
    ...overrides,
  }
}

const stageItem = (order = 1): GameItem => ({
  order_index: order,
  prompt_th: `Prompt ${order}`,
  payload: {
    kind: 'stage_cue',
    scene: {
      title_th: `Scene ${order}`,
      objects: [
        { key: 'obj1', label_th: 'Team photo' },
        { key: 'obj2', label_th: 'Title card' },
        { key: 'obj3', label_th: 'Credits' },
      ],
    },
    slots: [
      { key: 's1', label_th: 'Start beat', object_key: 'obj1' },
      { key: 's2', label_th: 'Middle beat', object_key: 'obj2' },
      { key: 's3', label_th: 'End beat', object_key: 'obj3' },
    ],
    cueOptions: [
      { key: 'fade_in', label_th: 'Fade entrance', effect: 'fade' },
      { key: 'slide_in', label_th: 'Wipe entrance', effect: 'slide' },
      { key: 'pulse', label_th: 'Pulse emphasis', effect: 'pulse' },
      { key: 'exit_zoom', label_th: 'Zoom exit', effect: 'exit' },
      { key: 'pop_in', label_th: 'Pop entrance', effect: 'pop' },
    ],
  },
})

function stageStart(overrides: Partial<GameStartOk> = {}): GameStartOk {
  return {
    status: 'ok',
    game: {
      game_key: 'chapter-08-timing-director',
      chapter_key: 'chapter-08',
      template: 'stage_cue',
      title_th: 'Stage Cue',
      description_th: 'Place the cue cards',
    },
    items: [stageItem(1)],
    best: { score: 0, stars: 0 },
    attempts: 0,
    reward: { xp_per_clear: 10, daily_cap: 50, daily_xp: 0, cleared: false },
    ...overrides,
  }
}

function slideSubmitOk(): GameSubmitOk {
  return {
    ok: true,
    score: 867,
    accuracy: 0.5,
    stars: 2,
    correct_count: 1,
    total_items: 2,
    longest_streak: 1,
    passed: true,
    feedback: [
      {
        order_index: 1,
        correct: true,
        correct_answer: 'z1=b|z2=a',
        explanation_th: 'Because B and A are right',
      },
      {
        order_index: 2,
        correct: false,
        correct_answer: 'z1=e|z2=d',
        explanation_th: 'Because E and D are right',
      },
    ],
    best: { score: 867, stars: 2, is_personal_best: true },
    reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
  }
}

function submitOk(overrides: Partial<GameSubmitOk> = {}): GameSubmitOk {
  return { ...slideSubmitOk(), ...overrides }
}

function oneItemFeedback(correctAnswer = 'type=line|elements=title', correct = true): GameSubmitOk['feedback'] {
  return [
    {
      order_index: 1,
      correct,
      correct_answer: correctAnswer,
      explanation_th: 'Explanation for item 1',
    },
  ]
}

function oneItemSubmit(overrides: Partial<GameSubmitOk> = {}): GameSubmitOk {
  return submitOk({
    score: 1000,
    accuracy: 1,
    stars: 3,
    correct_count: 1,
    total_items: 1,
    longest_streak: 1,
    feedback: oneItemFeedback(),
    best: { score: 1000, stars: 3, is_personal_best: true },
    reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
    ...overrides,
  })
}

function jsonResponse(body: unknown, status = 200) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  })
}

function renderPlayer(start: GameStartOk) {
  return render(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <GamePlayer start={start} />
    </NextIntlClientProvider>,
  )
}

function clickStart(container: HTMLElement) {
  fireEvent.click(container.querySelector('[data-ppg-game-start]')!)
}

function slideAssign(container: HTMLElement, toolKey: string, zoneKey: string) {
  fireEvent.click(
    container.querySelector<HTMLButtonElement>(`[data-ppg-slide-tool="${toolKey}"]`)!,
  )
  fireEvent.click(
    container.querySelector<HTMLButtonElement>(`[data-ppg-slide-zone="${zoneKey}"]`)!,
  )
}

function chartAnswer(container: HTMLElement, typeKey: string, elementKeys: string[] = []) {
  fireEvent.click(
    container.querySelector<HTMLButtonElement>(`[data-ppg-chart-type="${typeKey}"]`)!,
  )
  for (const key of elementKeys) {
    fireEvent.click(
      container.querySelector<HTMLButtonElement>(`[data-ppg-chart-element="${key}"]`)!,
    )
  }
}

function stageAssign(container: HTMLElement, cueKey: string, slotKey: string) {
  fireEvent.click(
    container.querySelector<HTMLButtonElement>(`[data-ppg-stage-cue="${cueKey}"]`)!,
  )
  fireEvent.click(
    container.querySelector<HTMLButtonElement>(`[data-ppg-stage-slot="${slotKey}"]`)!,
  )
}

test('intro shows the game, best state, practice note and reward note, then starts the round with focus and a live announcement', () => {
  const { container, getByText } = renderPlayer(slideStart())
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('intro')
  expect(getByText('Slide Clinic')).toBeTruthy()
  expect(getByText('Find the weak slide')).toBeTruthy()
  expect(container.textContent).toContain(tGames.practiceNote as string)
  expect(container.textContent).toContain(fill(tGames.rewardNote as string, { xp: '10', cap: '50' }))
  expect(container.textContent).toContain(fill(tGames.dailyProgress, { daily: '0', cap: '50' }))
  expect(container.textContent).toContain(tGames.notPlayedYet as string)
  expect(container.querySelector('[data-ppg-game-progress]')).toBeNull()

  const startButton = container.querySelector<HTMLButtonElement>('[data-ppg-game-start]')
  expect(startButton?.textContent).toBe(tGames.start as string)
  fireEvent.click(startButton!)

  expect(container.querySelector('[data-ppg-game-player]')?.getAttribute('data-ppg-game-phase')).toBe('round')
  const progress = container.querySelector('[data-ppg-game-progress]')
  expect(progress?.textContent).toBe(fill(tGames.progress, { current: '1', total: '2' }))
  const live = container.querySelector('[data-ppg-game-live]')
  expect(live?.getAttribute('aria-live')).toBe('polite')
  expect(live?.textContent).toBe(fill(tGames.roundStarted as string, { current: '1', total: '2' }))
  // Focus lands on the question surface and its accessible name carries the prompt context.
  expect(document.activeElement?.getAttribute('data-ppg-game-question')).toBe('1')
  expect(document.activeElement?.getAttribute('aria-label')).toContain('Prompt 1')

  const prev = container.querySelector<HTMLButtonElement>('[data-ppg-game-prev]')
  const next = container.querySelector<HTMLButtonElement>('[data-ppg-game-next]')
  const submit = container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')
  expect(prev?.disabled).toBe(true)
  expect(next?.disabled).toBe(false)
  expect(submit?.disabled).toBe(true)
  expect(container.textContent).toContain(tGames.submitHint as string)
})

test('intro shows personal best and attempts when the learner has played before', () => {
  const { container } = renderPlayer(
    slideStart({
      best: { score: 900, stars: 3 },
      attempts: 2,
      reward: { xp_per_clear: 10, daily_cap: 50, daily_xp: 10, cleared: true },
    }),
  )
  expect(container.textContent).toContain(`${tGames.bestLabel}: 900 / 1000`)
  expect(container.querySelector('[data-ppg-stars="3"]')?.getAttribute('aria-label')).toBe(
    fill(tGames.starsLabel, { count: '3' }),
  )
  expect(container.textContent).toContain(fill(tGames.attemptsLabel as string, { count: '2' }))
  expect(container.textContent).toContain(tGames.alreadyCleared as string)
  expect(container.textContent).toContain(fill(tGames.dailyProgress, { daily: '10', cap: '50' }))
})

test('Slide Clinic round: assign tools to zones, navigate between items, keep answers, submit the server-scored payload and decode the review', async () => {
  const fetchMock = vi.fn().mockReturnValueOnce(jsonResponse(slideSubmitOk()))
  vi.stubGlobal('fetch', fetchMock)
  const { container } = renderPlayer(slideStart())

  clickStart(container)
  // Slide Clinic renders the mock slide frame, its pulsing zones and the tool palette.
  const frame = container.querySelector('[data-ppg-slide-frame]')
  expect(frame?.textContent).toContain('Slide 1')
  expect(frame?.textContent).toContain('Line 1A')
  expect(container.querySelectorAll('[data-ppg-slide-zone]')).toHaveLength(2)
  expect(container.querySelectorAll('[data-ppg-slide-tool]')).toHaveLength(5)
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(true)

  slideAssign(container, 'b', 'z1')
  // Only one zone assigned: the answer is incomplete and submit stays disabled.
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(true)
  slideAssign(container, 'a', 'z2')
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(true)

  fireEvent.click(container.querySelector('[data-ppg-game-next]')!)
  expect(container.querySelector('[data-ppg-game-progress]')?.textContent).toBe(
    fill(tGames.progress, { current: '2', total: '2' }),
  )
  expect(document.activeElement?.getAttribute('data-ppg-game-question')).toBe('2')
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    fill(tGames.progress, { current: '2', total: '2' }),
  )
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-next]')?.disabled).toBe(true)
  slideAssign(container, 'c', 'z1')
  slideAssign(container, 'd', 'z2')

  // Going back keeps the earlier assignment rendered from the stored canonical answer.
  fireEvent.click(container.querySelector('[data-ppg-game-prev]')!)
  expect(container.querySelector('[data-ppg-slide-zone="z1"]')?.textContent).toContain('Tool B')
  expect(container.querySelector('[data-ppg-slide-zone="z2"]')?.textContent).toContain('Tool A')
  fireEvent.click(container.querySelector('[data-ppg-game-next]')!)
  expect(container.querySelector('[data-ppg-slide-zone="z1"]')?.textContent).toContain('Tool C')

  const submit = container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')!
  expect(submit.disabled).toBe(false)
  fireEvent.click(submit)

  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  })
  expect(fetchMock).toHaveBeenCalledTimes(1)
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
  expect(url).toBe('/api/games/submit')
  expect(init.method).toBe('POST')
  const body = JSON.parse(String(init.body))
  expect(body.game_key).toBe('chapter-04-text-doctor')
  expect(body.mode).toBe('practice')
  expect(body.answers).toEqual({ '1': 'z1=b|z2=a', '2': 'z1=c|z2=d' })
  expect(typeof body.duration_ms).toBe('number')
  expect(body.duration_ms).toBeGreaterThanOrEqual(0)
  expect(body).not.toHaveProperty('score')

  // Result renders only the server response: score, stars, band, best, reward.
  expect(container.querySelector('[data-ppg-game-score]')?.getAttribute('data-ppg-game-score')).toBe('867')
  expect(container.querySelector('[data-ppg-game-score]')?.textContent).toContain('867')
  expect(container.querySelector('[data-ppg-game-band]')?.getAttribute('data-ppg-game-band')).toBe('two_stars')
  expect(container.textContent).toContain(tGames.resultBands.two_stars)
  expect(container.querySelector('[data-ppg-stars="2"]')?.getAttribute('aria-label')).toBe(
    fill(tGames.starsLabel, { count: '2' }),
  )
  expect(container.textContent).toContain(fill(tGames.correctCount, { correct: '1', total: '2' }))
  expect(container.querySelector('[data-ppg-game-new-best]')?.textContent).toBe(tGames.newBest)
  expect(container.querySelector('[data-ppg-game-reward]')?.getAttribute('data-ppg-game-reward')).toBe('first_clear')
  expect(container.textContent).toContain(fill(tGames.rewardFirstClear, { xp: '10', cap: '50' }))
  expect(container.textContent).toContain(fill(tGames.dailyProgress, { daily: '10', cap: '50' }))

  // Per-item review decodes canonical answers into the payload's Thai labels.
  expect(container.querySelector('ol.ppg-game-review-list')?.getAttribute('role')).toBe('list')
  const reviews = container.querySelectorAll('[data-ppg-review-item]')
  expect(reviews).toHaveLength(2)
  expect(reviews[0].getAttribute('data-ppg-review-correct')).toBe('true')
  expect(reviews[0].textContent).toContain('Prompt 1')
  expect(reviews[0].textContent).toContain('Zone 1-1')
  expect(reviews[0].textContent).toContain('Zone 2-1')
  expect(reviews[0].textContent).toContain('Tool B')
  expect(reviews[0].textContent).toContain('Tool A')
  expect(reviews[0].textContent).not.toContain('z1=b')
  expect(reviews[0].textContent).toContain(tGames.reviewCorrect)
  expect(reviews[0].textContent).toContain('Because B and A are right')
  expect(reviews[1].getAttribute('data-ppg-review-correct')).toBe('false')
  expect(reviews[1].textContent).toContain('Tool C')
  expect(reviews[1].textContent).toContain('Tool E')
  expect(reviews[1].textContent).toContain('Zone 1-2')
  expect(reviews[1].textContent).not.toContain('z1=c')
  expect(reviews[1].textContent).not.toContain('z1=e')
  expect(reviews[1].textContent).toContain(tGames.reviewIncorrect)
  expect(reviews[1].textContent).toContain('Because E and D are right')

  // Result heading gets focus and the live region announces the server result.
  await waitFor(() => {
    expect(document.activeElement?.tagName.toLowerCase()).toBe('h2')
  })
  expect(document.activeElement?.textContent).toBe(tGames.resultTitle)
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    fill(tGames.resultLive as string, { score: '867', stars: '2' }),
  )
  expect(container.querySelector('[data-ppg-game-back]')?.getAttribute('href')).toContain('/course/chapter-04')
})

test('Chart Lab renders the story, table and live preview, submits the canonical chart answer and decodes the review', async () => {
  const fetchMock = vi.fn().mockReturnValueOnce(
    jsonResponse(
      oneItemSubmit({
        feedback: oneItemFeedback('type=column|elements=title', true),
      }),
    ),
  )
  vi.stubGlobal('fetch', fetchMock)
  const { container } = renderPlayer(chartStart())
  clickStart(container)

  expect(container.querySelector('[data-ppg-chart-story]')?.textContent).toContain('Story 1')
  expect(container.querySelector('[data-ppg-chart-table]')?.textContent).toContain('One')
  expect(container.querySelectorAll('[data-ppg-chart-type]')).toHaveLength(4)
  expect(container.querySelectorAll('[data-ppg-chart-element]')).toHaveLength(4)
  expect(container.querySelector('svg[role="img"]')).toBeTruthy()
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(true)

  chartAnswer(container, 'column', ['title'])
  expect(container.querySelector('[data-ppg-chart-preview]')?.getAttribute('data-ppg-chart-preview-type')).toBe('column')
  // Preview title is the payload's Thai preview label, not the chart-type name.
  expect(container.querySelector('[data-ppg-chart-el="title"]')?.textContent).toBe('Monthly visitors 1')
  expect(container.querySelectorAll('[data-ppg-chart-bar]')).toHaveLength(3)
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(false)

  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  })
  const body = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))
  expect(body.answers).toEqual({ '1': 'type=column|elements=title' })
  expect(container.querySelector('[data-ppg-game-band]')?.getAttribute('data-ppg-game-band')).toBe('three_stars')
  const review = container.querySelector('[data-ppg-review-item="1"]')!
  expect(review.textContent).toContain('Column chart')
  expect(review.textContent).toContain('Chart title')
  expect(review.textContent).not.toContain('type=column')
  expect(review.textContent).not.toContain('elements=title')
  expect(review.textContent).toContain('Explanation for item 1')
  // Chart elements render as their own bulleted list entries.
  const elementItems = review.querySelectorAll(
    '.ppg-game-review-answers > div:first-child .ppg-game-review-chart-elements li',
  )
  expect(elementItems).toHaveLength(1)
  expect(elementItems[0].textContent).toBe('Chart title')
})

test('Stage Cue places cues on timeline slots, submits the canonical answer and decodes the review', async () => {
  const fetchMock = vi.fn().mockReturnValueOnce(
    jsonResponse(
      oneItemSubmit({
        feedback: oneItemFeedback('s1=fade_in|s2=pulse|s3=exit_zoom', true),
      }),
    ),
  )
  vi.stubGlobal('fetch', fetchMock)
  const { container } = renderPlayer(stageStart())
  clickStart(container)

  expect(container.querySelector('[data-ppg-stage-preview]')?.textContent).toContain('Scene 1')
  expect(container.querySelectorAll('[data-ppg-stage-slot]')).toHaveLength(3)
  expect(container.querySelectorAll('[data-ppg-stage-cue]')).toHaveLength(5)
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(true)

  stageAssign(container, 'fade_in', 's1')
  stageAssign(container, 'pulse', 's2')
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(true)
  stageAssign(container, 'exit_zoom', 's3')
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(false)

  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  })
  const body = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))
  expect(body.answers).toEqual({ '1': 's1=fade_in|s2=pulse|s3=exit_zoom' })
  const review = container.querySelector('[data-ppg-review-item="1"]')!
  expect(review.textContent).toContain('Start beat')
  expect(review.textContent).toContain('Fade entrance')
  expect(review.textContent).toContain('Pulse emphasis')
  expect(review.textContent).toContain('Zoom exit')
  expect(review.textContent).not.toContain('s1=fade_in')
  expect(review.textContent).not.toContain('exit_zoom')
  expect(review.textContent).toContain('Explanation for item 1')
  // Stage Cue pairs render as separate list bullets, one per beat.
  const pairs = review.querySelectorAll(
    '.ppg-game-review-answers > div:first-child .ppg-game-review-pairs li',
  )
  expect(pairs).toHaveLength(3)
  expect(pairs[0].textContent).toContain('Start beat')
  expect(pairs[0].textContent).toContain('Fade entrance')
  expect(pairs[1].textContent).toContain('Middle beat')
  expect(pairs[2].textContent).toContain('End beat')
})

test('chart_lab review with no elements uses the Thai empty-elements copy instead of raw syntax', async () => {
  const fetchMock = vi.fn().mockReturnValueOnce(
    jsonResponse(oneItemSubmit({ feedback: oneItemFeedback('type=line|elements=', true) })),
  )
  vi.stubGlobal('fetch', fetchMock)
  const { container } = renderPlayer(chartStart())
  clickStart(container)
  chartAnswer(container, 'line')
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  })
  const review = container.querySelector('[data-ppg-review-item="1"]')!
  expect(review.textContent).toContain('Line chart')
  expect(review.textContent).toContain(tGames.chartElementsNone)
  expect(review.textContent).not.toContain('type=line')
})

test('Slide Clinic keeps partial drafts when navigating away and back and waits for completion before submit', () => {
  const { container } = renderPlayer(slideStart())
  clickStart(container)
  slideAssign(container, 'b', 'z1')
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(true)
  fireEvent.click(container.querySelector('[data-ppg-game-next]')!)
  expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe('2')
  expect(container.querySelector('[data-ppg-slide-zone="z1"]')?.getAttribute('data-ppg-zone-state')).toBe('empty')
  fireEvent.click(container.querySelector('[data-ppg-game-prev]')!)
  expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe('1')
  expect(container.querySelector('[data-ppg-slide-zone="z1"]')?.getAttribute('data-ppg-zone-state')).toBe('assigned')
  expect(container.querySelector('[data-ppg-slide-zone="z1"]')?.textContent).toContain('Tool B')
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(true)
  slideAssign(container, 'a', 'z2')
  // Item 1 is complete now, but item 2 is still unanswered.
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(true)
  fireEvent.click(container.querySelector('[data-ppg-game-next]')!)
  slideAssign(container, 'c', 'z1')
  slideAssign(container, 'd', 'z2')
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(false)
  fireEvent.click(container.querySelector('[data-ppg-game-prev]')!)
  expect(container.querySelector('[data-ppg-slide-zone="z1"]')?.textContent).toContain('Tool B')
  expect(container.querySelector('[data-ppg-slide-zone="z2"]')?.textContent).toContain('Tool A')
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(false)
})

test('Chart Lab keeps partial drafts (types and elements) across navigation and toggles the selected type off', () => {
  const { container } = renderPlayer(chartStart({ items: [chartItem(1), chartItem(2)] }))
  clickStart(container)
  fireEvent.click(container.querySelector<HTMLButtonElement>('[data-ppg-chart-element="title"]')!)
  expect(
    container.querySelector('[data-ppg-chart-element="title"]')?.getAttribute('aria-pressed'),
  ).toBe('true')
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(true)
  fireEvent.click(container.querySelector('[data-ppg-game-next]')!)
  expect(container.querySelector('[data-ppg-chart-element="title"]')?.getAttribute('aria-pressed')).toBe('false')
  fireEvent.click(container.querySelector('[data-ppg-game-prev]')!)
  expect(
    container.querySelector('[data-ppg-chart-element="title"]')?.getAttribute('aria-pressed'),
  ).toBe('true')
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(true)
  chartAnswer(container, 'column')
  expect(
    container.querySelector('[data-ppg-chart-element="title"]')?.getAttribute('aria-pressed'),
  ).toBe('true')
  // Item 1 is complete now, but item 2 is still unanswered.
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(true)
  // Clicking the selected chart type clears it while preserving the element draft.
  fireEvent.click(container.querySelector<HTMLButtonElement>('[data-ppg-chart-type="column"]')!)
  expect(
    container.querySelector('[data-ppg-chart-type="column"]')?.getAttribute('aria-pressed'),
  ).toBe('false')
  expect(
    container.querySelector('[data-ppg-chart-element="title"]')?.getAttribute('aria-pressed'),
  ).toBe('true')
  chartAnswer(container, 'column')
  fireEvent.click(container.querySelector('[data-ppg-game-next]')!)
  chartAnswer(container, 'line')
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(false)
  fireEvent.click(container.querySelector('[data-ppg-game-prev]')!)
  expect(
    container.querySelector('[data-ppg-chart-type="column"]')?.getAttribute('aria-pressed'),
  ).toBe('true')
  expect(
    container.querySelector('[data-ppg-chart-element="title"]')?.getAttribute('aria-pressed'),
  ).toBe('true')
  // Clicking selected type off leaves the round incomplete.
  fireEvent.click(container.querySelector<HTMLButtonElement>('[data-ppg-chart-type="column"]')!)
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(true)
})

test('Stage Cue keeps partial drafts when navigating away and back and waits for completion before submit', () => {
  const { container } = renderPlayer(stageStart({ items: [stageItem(1), stageItem(2)] }))
  clickStart(container)
  stageAssign(container, 'fade_in', 's1')
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(true)
  fireEvent.click(container.querySelector('[data-ppg-game-next]')!)
  expect(container.querySelector('[data-ppg-stage-slot="s1"]')?.getAttribute('data-ppg-stage-slot-state')).toBe('empty')
  fireEvent.click(container.querySelector('[data-ppg-game-prev]')!)
  expect(container.querySelector('[data-ppg-stage-slot="s1"]')?.getAttribute('data-ppg-stage-slot-state')).toBe('assigned')
  expect(container.querySelector('[data-ppg-stage-slot="s1"]')?.textContent).toContain('Fade entrance')
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(true)
  stageAssign(container, 'pulse', 's2')
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(true)
  stageAssign(container, 'exit_zoom', 's3')
  // Item 1 is complete now, but item 2 is still unanswered.
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(true)
  fireEvent.click(container.querySelector('[data-ppg-game-next]')!)
  stageAssign(container, 'fade_in', 's1')
  stageAssign(container, 'pulse', 's2')
  stageAssign(container, 'exit_zoom', 's3')
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(false)
  fireEvent.click(container.querySelector('[data-ppg-game-prev]')!)
  expect(container.querySelector('[data-ppg-stage-slot="s1"]')?.textContent).toContain('Fade entrance')
  expect(container.querySelector('[data-ppg-stage-slot="s2"]')?.textContent).toContain('Pulse emphasis')
  expect(container.querySelector('[data-ppg-stage-slot="s3"]')?.textContent).toContain('Zoom exit')
})

test('review decoding ignores partial answers and shows the safe Thai unknown copy', async () => {
  const fetchMock = vi.fn().mockReturnValueOnce(
    jsonResponse(
      oneItemSubmit({
        correct_count: 0,
        accuracy: 0,
        score: 5,
        stars: 1,
        passed: false,
        feedback: [
          {
            order_index: 1,
            correct: false,
            correct_answer: 's1=fade_in',
            explanation_th: 'Partial key from server',
          },
        ],
        best: { score: 5, stars: 1, is_personal_best: true },
        reward: { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'not_cleared' },
      }),
    ),
  )
  vi.stubGlobal('fetch', fetchMock)
  const { container } = renderPlayer(stageStart())
  clickStart(container)
  stageAssign(container, 'fade_in', 's1')
  stageAssign(container, 'pulse', 's2')
  stageAssign(container, 'exit_zoom', 's3')
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  })
  const review = container.querySelector('[data-ppg-review-item="1"]')!
  // The learner's complete answer decodes, but the partial correct answer falls to unknown.
  expect(review.textContent).toContain('Fade entrance')
  expect(review.textContent).toContain(tGames.unknownAnswer)
  expect(review.textContent).not.toContain('s1=fade_in')
})

test('double submit is blocked while the request is in flight', async () => {
  let resolveFetch: (value: unknown) => void = () => undefined
  const pending = new Promise((resolve) => {
    resolveFetch = resolve
  })
  const fetchMock = vi.fn().mockReturnValue(pending)
  vi.stubGlobal('fetch', fetchMock)
  const { container } = renderPlayer(chartStart())
  clickStart(container)
  chartAnswer(container, 'column')

  const submit = container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')!
  fireEvent.click(submit)
  fireEvent.click(submit)
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(submit.disabled).toBe(true)
  expect(submit.getAttribute('aria-busy')).toBe('true')
  expect(submit.textContent).toBe(tGames.submitting)
  // Every other control is disabled while the request is in flight.
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-prev]')?.disabled).toBe(true)
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-next]')?.disabled).toBe(true)
  expect(
    Array.from(container.querySelectorAll<HTMLButtonElement>('[data-ppg-chart-type]')).every(
      (button) => button.disabled,
    ),
  ).toBe(true)
  expect(
    Array.from(container.querySelectorAll<HTMLButtonElement>('[data-ppg-chart-element]')).every(
      (button) => button.disabled,
    ),
  ).toBe(true)
  // The in-flight state is announced and focus moves off the disabled submit
  // button to the question surface instead of being dropped.
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(tGames.submitting)
  expect(container.querySelector('[data-ppg-game-live]')?.getAttribute('aria-live')).toBe('polite')
  expect(document.activeElement?.getAttribute('data-ppg-game-question')).toBe('1')

  resolveFetch({
    ok: true,
    status: 200,
    json: async () => oneItemSubmit({ score: 600, stars: 1 }),
  })
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  })
})

test('error copy is mapped from status/detail, never rendered raw, live region clears and retry resubmits', async () => {
  let resolveSecond: (value: unknown) => void = () => undefined
  const secondPending = new Promise((resolve) => {
    resolveSecond = resolve
  })
  const fetchMock = vi
    .fn()
    .mockReturnValueOnce(jsonResponse({ ok: false, detail: 'gate_closed' }, 403))
    .mockReturnValueOnce(secondPending)
  vi.stubGlobal('fetch', fetchMock)
  const { container, getByRole } = renderPlayer(chartStart())
  clickStart(container)
  chartAnswer(container, 'column')
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)

  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-error]')).toBeTruthy()
  })
  const alert = getByRole('alert')
  expect(alert.getAttribute('data-ppg-game-error')).toBe('gateClosed')
  expect(alert.textContent).toContain(tGames.errors.gateClosed)
  expect(alert.textContent).not.toContain('gate_closed')
  await waitFor(() => {
    expect(document.activeElement).toBe(alert)
  })
  // The polite live region no longer sits on the stale "submitting" text.
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe('')
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).not.toBe(tGames.submitting)

  const retry = container.querySelector<HTMLButtonElement>('[data-ppg-game-retry]')!
  expect(retry.textContent).toBe(tGames.retry)
  fireEvent.click(retry)
  // Retrying announces the submitting state again as a fresh live-region change.
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(tGames.submitting)
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(true)
  resolveSecond({
    ok: true,
    status: 200,
    json: async () => oneItemSubmit({ score: 600, stars: 1 }),
  })
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  })
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    fill(tGames.resultLive as string, { score: '600', stars: '1' }),
  )
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

test('415 unsupported media type maps to the Thai invalid copy without exposing the raw detail', async () => {
  const fetchMock = vi
    .fn()
    .mockReturnValueOnce(jsonResponse({ ok: false, detail: 'unsupported_media_type' }, 415))
  vi.stubGlobal('fetch', fetchMock)
  const { container, getByRole } = renderPlayer(chartStart())
  clickStart(container)
  chartAnswer(container, 'column')
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)

  await waitFor(() => {
    expect(getByRole('alert').getAttribute('data-ppg-game-error')).toBe('invalid')
  })
  const alert = getByRole('alert')
  expect(alert.textContent).toContain(tGames.errors.invalid)
  expect(alert.textContent).not.toContain('unsupported_media_type')
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('round')
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe('')
  expect(container.querySelector('[data-ppg-game-retry]')).toBeTruthy()
})

test('network failure maps to the Thai network copy, clears the live region and offers retry', async () => {
  const fetchMock = vi.fn().mockRejectedValueOnce(new Error('socket hang up'))
  vi.stubGlobal('fetch', fetchMock)
  const { container, getByRole } = renderPlayer(chartStart())
  clickStart(container)
  chartAnswer(container, 'column')
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)

  await waitFor(() => {
    expect(getByRole('alert').getAttribute('data-ppg-game-error')).toBe('network')
  })
  expect(getByRole('alert').textContent).toContain(tGames.errors.network)
  expect(getByRole('alert').textContent).not.toContain('socket hang up')
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe('')
  expect(container.querySelector('[data-ppg-game-retry]')).toBeTruthy()
})

test('gameSubmitErrorKey maps every HTTP status/token without exposing detail', () => {
  expect(gameSubmitErrorKey(401, 'unauthorized')).toBe('unauthorized')
  expect(gameSubmitErrorKey(403, 'gate_closed')).toBe('gateClosed')
  expect(gameSubmitErrorKey(403, 'forbidden')).toBe('denied')
  expect(gameSubmitErrorKey(400, 'incomplete_answers')).toBe('invalid')
  expect(gameSubmitErrorKey(400, 'invalid_answer_format')).toBe('invalid')
  expect(gameSubmitErrorKey(415, 'unsupported_media_type')).toBe('invalid')
  expect(gameSubmitErrorKey(415, null)).toBe('invalid')
  expect(gameSubmitErrorKey(404, 'game_not_found')).toBe('notFound')
  expect(gameSubmitErrorKey(409, 'conflict')).toBe('conflict')
  expect(gameSubmitErrorKey(429, 'rate_limited')).toBe('rateLimited')
  expect(gameSubmitErrorKey(503, 'not-configured')).toBe('notConfigured')
  expect(gameSubmitErrorKey(500, 'secret_internal_token')).toBe('generic')
  expect(gameSubmitErrorKey(200, null)).toBe('generic')
})

test('reward reasons, daily progress and result bands render from the server response', async () => {
  const cases: Array<{
    score: number
    stars: number
    reason: GameSubmitOk['reward']['reason']
    xp: number
    daily: number
    band: string
    rewardText: string
  }> = [
    {
      score: 500,
      stars: 1,
      reason: 'not_cleared',
      xp: 0,
      daily: 10,
      band: 'not_cleared',
      rewardText: fill(tGames.rewardNotCleared as string, { xp: '0', cap: '50' }),
    },
    {
      score: 600,
      stars: 1,
      reason: 'first_clear',
      xp: 10,
      daily: 20,
      band: 'cleared',
      rewardText: fill(tGames.rewardFirstClear as string, { xp: '10', cap: '50' }),
    },
    {
      score: 700,
      stars: 2,
      reason: 'replay',
      xp: 0,
      daily: 20,
      band: 'two_stars',
      rewardText: fill(tGames.rewardReplay as string, { xp: '0', cap: '50' }),
    },
    {
      score: 900,
      stars: 3,
      reason: 'daily_cap',
      xp: 0,
      daily: 50,
      band: 'three_stars',
      rewardText: fill(tGames.rewardDailyCap as string, { xp: '0', cap: '50' }),
    },
  ]

  for (const entry of cases) {
    cleanup()
    const fetchMock = vi.fn().mockReturnValueOnce(
      jsonResponse(
        submitOk({
          score: entry.score,
          accuracy: 1,
          stars: entry.stars,
          correct_count: 1,
          total_items: 1,
          passed: entry.score >= 600,
          feedback: oneItemFeedback(),
          best: { score: entry.score, stars: entry.stars, is_personal_best: false },
          reward: { xp_awarded: entry.xp, daily_xp: entry.daily, daily_cap: 50, reason: entry.reason },
        }),
      ),
    )
    vi.stubGlobal('fetch', fetchMock)
    const { container } = renderPlayer(chartStart())
    clickStart(container)
    chartAnswer(container, 'column')
    fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
    await waitFor(() => {
      expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
    })
    expect(container.querySelector('[data-ppg-game-band]')?.getAttribute('data-ppg-game-band')).toBe(entry.band)
    expect(container.textContent).toContain(tGames.resultBands[entry.band])
    expect(container.querySelector('[data-ppg-game-reward]')?.getAttribute('data-ppg-game-reward')).toBe(entry.reason)
    expect(container.querySelector('[data-ppg-game-reward]')?.textContent).toContain(entry.rewardText)
    expect(container.textContent).toContain(
      fill(tGames.dailyProgress, { daily: String(entry.daily), cap: '50' }),
    )
    expect(container.querySelector('[data-ppg-game-new-best]')).toBeNull()
  }
})

test('replay resets answers, index and duration and starts a fresh round in place', async () => {
  const nowSpy = vi.spyOn(Date, 'now')
  const fetchMock = vi
    .fn()
    .mockReturnValueOnce(jsonResponse(oneItemSubmit({ score: 600, stars: 1 })))
    .mockReturnValueOnce(
      jsonResponse(
        oneItemSubmit({
          score: 900,
          stars: 3,
          best: { score: 900, stars: 3, is_personal_best: true },
        }),
      ),
    )
  vi.stubGlobal('fetch', fetchMock)
  const { container } = renderPlayer(chartStart())
  nowSpy.mockReturnValue(1_000)
  clickStart(container)
  chartAnswer(container, 'column')
  nowSpy.mockReturnValue(4_000)
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  })
  const firstBody = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))
  expect(firstBody.duration_ms).toBe(3_000)

  nowSpy.mockReturnValue(9_000)
  fireEvent.click(container.querySelector('[data-ppg-game-replay]')!)
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('round')
  expect(container.querySelector('[data-ppg-game-result]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-progress]')?.textContent).toBe(
    fill(tGames.progress, { current: '1', total: '1' }),
  )
  expect(
    Array.from(container.querySelectorAll('[data-ppg-chart-type]')).every(
      (button) => button.getAttribute('aria-pressed') === 'false',
    ),
  ).toBe(true)
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(true)
  expect(document.activeElement?.getAttribute('data-ppg-game-question')).toBe('1')

  chartAnswer(container, 'line')
  nowSpy.mockReturnValue(11_000)
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-score]')?.getAttribute('data-ppg-game-score')).toBe('900')
  })
  expect(fetchMock).toHaveBeenCalledTimes(2)
  const secondBody = JSON.parse(String((fetchMock.mock.calls[1] as [string, RequestInit])[1].body))
  expect(secondBody.answers).toEqual({ '1': 'type=line|elements=' })
  // The replay timer starts fresh: 2s, not the cumulative 10s since the first round.
  expect(secondBody.duration_ms).toBe(2_000)
})

test('an unsupported template renders a Thai unavailable message with back links instead of crashing', () => {
  const start = slideStart({
    game: {
      game_key: 'chapter-01-story',
      chapter_key: 'chapter-01',
      template: 'scenario_branch',
      title_th: 'Scenario',
      description_th: 'Branch',
    },
  })
  const { container, getByRole } = renderPlayer(start)
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('unavailable')
  expect(getByRole('alert').textContent).toBe(tGames.unsupportedTemplate)
  expect(container.querySelector('[data-ppg-game-start]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-back]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-unavailable-chapter]')?.getAttribute('href')).toContain('/course/chapter-01')
  expect(container.querySelector('[data-ppg-game-unavailable-map]')?.getAttribute('href')).toBe('/course')
})

test('old quiz templates are unsupported and show the Thai unavailable state', () => {
  for (const template of ['slide_doctor', 'quick_match', 'order_up']) {
    const start = slideStart({
      game: {
        ...slideStart().game,
        template: template as never,
      },
    })
    const { container, unmount } = renderPlayer(start)
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('unavailable')
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(tGames.unsupportedTemplate)
    unmount()
  }
})

test('a malformed item payload renders the whole-game Thai unavailable state with back links, not a half round', () => {
  const start = chartStart()
  start.items[0].payload = {} as never
  const { container, getByRole } = renderPlayer(start)
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('unavailable')
  const alert = getByRole('alert')
  expect(alert.textContent).toBe(tGames.itemUnavailable)
  expect(container.querySelector('[data-ppg-game-start]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-progress]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-unavailable-chapter]')?.getAttribute('href')).toContain('/course/chapter-06')
  expect(container.querySelector('[data-ppg-game-unavailable-map]')?.getAttribute('href')).toBe('/course')
})

test('empty or non-array items render the distinct Thai empty-game state with back links', () => {
  for (const items of [[], null] as unknown[]) {
    const start = slideStart({ items: items as never })
    const { container, unmount } = renderPlayer(start)
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('unavailable')
    expect(container.querySelector('[data-ppg-game-unavailable]')?.getAttribute('data-ppg-game-unavailable')).toBe('empty')
    const alert = container.querySelector('[role="alert"]')
    expect(alert?.textContent).toBe(tGames.emptyGame)
    expect(alert?.textContent).not.toBe(tGames.itemUnavailable)
    expect(container.querySelector('[data-ppg-game-start]')).toBeNull()
    expect(container.querySelector('[data-ppg-game-unavailable-chapter]')?.getAttribute('href')).toContain('/course/chapter-04')
    expect(container.querySelector('[data-ppg-game-unavailable-map]')?.getAttribute('href')).toBe('/course')
    unmount()
  }
})

test('one malformed item in a mixed valid/invalid list rejects the whole game', () => {
  const start = chartStart()
  start.items = [
    start.items[0],
    { order_index: 2, prompt_th: 'Broken item', payload: { options: 'not-an-array' } } as never,
  ]
  start.best = { score: 0, stars: 0 }
  const { container } = renderPlayer(start)
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('unavailable')
  expect(container.querySelector('[role="alert"]')?.textContent).toBe(tGames.itemUnavailable)
  expect(container.querySelector('[data-ppg-game-start]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-round]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-unavailable-chapter]')?.getAttribute('href')).toContain('/course/chapter-06')
})

test('a malformed success payload falls to the generic Thai error path and clears the live region', async () => {
  const base = oneItemSubmit()
  const without = (key: keyof GameSubmitOk) => {
    const payload: Record<string, unknown> = { ...base }
    delete payload[key]
    return payload
  }
  const feedbackBase = base.feedback[0]
  const malformed: unknown[] = [
    without('score'),
    without('accuracy'),
    without('stars'),
    without('correct_count'),
    without('total_items'),
    without('longest_streak'),
    without('passed'),
    without('feedback'),
    without('best'),
    without('reward'),
    { ...base, ok: false },
    { ...base, score: -1 },
    { ...base, score: 1001 },
    { ...base, score: 900.5 },
    { ...base, accuracy: 1.2 },
    { ...base, accuracy: -0.1 },
    { ...base, stars: 0 },
    { ...base, stars: 4 },
    { ...base, stars: 2.5 },
    { ...base, total_items: 0 },
    { ...base, total_items: 51 },
    { ...base, total_items: 2 }, // feedback length no longer matches
    { ...base, correct_count: 2 },
    { ...base, correct_count: 0.5 },
    { ...base, longest_streak: 2 },
    { ...base, longest_streak: 1.5 },
    { ...base, passed: 'yes' },
    { ...base, feedback: 'not-an-array' },
    { ...base, feedback: [{ ...feedbackBase, correct: 'yes' }] },
    { ...base, feedback: [{ ...feedbackBase, correct_answer: '' }] },
    { ...base, feedback: [{ ...feedbackBase, correct_answer: '   ' }] },
    { ...base, feedback: [{ ...feedbackBase, explanation_th: '' }] },
    { ...base, feedback: [{ ...feedbackBase, explanation_th: '   ' }] },
    { ...base, feedback: [{ ...feedbackBase, order_index: 0 }] },
    { ...base, feedback: [{ ...feedbackBase, order_index: 51 }] },
    { ...base, feedback: [{ ...feedbackBase, order_index: 1.5 }] },
    {
      ...base,
      total_items: 2,
      feedback: [feedbackBase, { ...feedbackBase }],
    },
    { ...base, best: { score: 800, stars: 2 } },
    { ...base, best: { score: 1001, stars: 2, is_personal_best: false } },
    { ...base, best: { score: -1, stars: 2, is_personal_best: false } },
    { ...base, best: { score: 800.5, stars: 2, is_personal_best: false } },
    { ...base, best: { score: 800, stars: 0, is_personal_best: false } },
    { ...base, best: { score: 800, stars: 4, is_personal_best: false } },
    { ...base, best: { score: 800, stars: 2.5, is_personal_best: false } },
    { ...base, reward: { ...base.reward, reason: 'mystery' } },
    { ...base, reward: { ...base.reward, xp_awarded: -1 } },
    { ...base, reward: { ...base.reward, xp_awarded: 100001 } },
    { ...base, reward: { ...base.reward, xp_awarded: 1.5 } },
    { ...base, reward: { ...base.reward, daily_xp: -1 } },
    { ...base, reward: { ...base.reward, daily_cap: 100001 } },
    { ...base, reward: { ...base.reward, daily_cap: 2.5 } },
  ]
  for (const payload of malformed) {
    cleanup()
    const fetchMock = vi.fn().mockReturnValueOnce(jsonResponse(payload, 200))
    vi.stubGlobal('fetch', fetchMock)
    const { container, getByRole } = renderPlayer(chartStart())
    clickStart(container)
    chartAnswer(container, 'column')
    fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
    await waitFor(() => {
      const errorBox = container.querySelector('[data-ppg-game-error]')
      expect(errorBox?.getAttribute('data-ppg-game-error'), JSON.stringify(payload)).toBe('generic')
      expect(document.activeElement).toBe(errorBox)
    })
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('round')
    expect(container.querySelector('[data-ppg-game-result]')).toBeNull()
    const alert = getByRole('alert')
    expect(alert.textContent).toContain(tGames.errors.generic)
    expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe('')
    expect(container.querySelector('[data-ppg-game-retry]')).toBeTruthy()
    vi.unstubAllGlobals()
  }
})

test('feedback that does not cover the round items falls to the generic Thai error path', async () => {
  const mismatchedItem = oneItemSubmit({
    feedback: [{ order_index: 2, correct: true, correct_answer: 'type=line|elements=', explanation_th: 'Wrong item' }],
  })
  const fetchMock = vi.fn().mockReturnValueOnce(jsonResponse(mismatchedItem, 200))
  vi.stubGlobal('fetch', fetchMock)
  const { container } = renderPlayer(chartStart())
  clickStart(container)
  chartAnswer(container, 'column')
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-error]')?.getAttribute('data-ppg-game-error')).toBe('generic')
  })
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('round')
  expect(container.querySelector('[data-ppg-game-result]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe('')
  expect(container.querySelector('[data-ppg-game-retry]')).toBeTruthy()
})

test('a non-JSON 500 response maps to the generic Thai error path', async () => {
  const fetchMock = vi.fn().mockReturnValueOnce(
    Promise.resolve({
      ok: false,
      status: 500,
      json: async () => {
        throw new SyntaxError('unexpected token')
      },
    }),
  )
  vi.stubGlobal('fetch', fetchMock)
  const { container, getByRole } = renderPlayer(chartStart())
  clickStart(container)
  chartAnswer(container, 'column')
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
  await waitFor(() => {
    const errorBox = container.querySelector('[data-ppg-game-error]')
    expect(errorBox?.getAttribute('data-ppg-game-error')).toBe('generic')
    expect(document.activeElement).toBe(errorBox)
  })
  const alert = getByRole('alert')
  expect(alert.textContent).toContain(tGames.errors.generic)
  expect(alert.textContent).not.toContain('unexpected token')
  expect(container.querySelector('[data-ppg-game-result]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe('')
  expect(container.querySelector('[data-ppg-game-retry]')).toBeTruthy()
})

test('rerendering with a different game_key resets phase, answers and result', async () => {
  const fetchMock = vi.fn().mockReturnValueOnce(
    jsonResponse(
      oneItemSubmit({
        score: 600,
        stars: 1,
        best: { score: 600, stars: 1, is_personal_best: false },
      }),
    ),
  )
  vi.stubGlobal('fetch', fetchMock)
  const tree = (start: GameStartOk) => (
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <GamePlayer start={start} />
    </NextIntlClientProvider>
  )
  const view = render(tree(chartStart()))
  const { container } = view
  clickStart(container)
  chartAnswer(container, 'column')
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  })
  expect(container.querySelector('[data-ppg-game-result]')).toBeTruthy()

  view.rerender(tree(stageStart()))
  expect(container.querySelector('[data-ppg-game-player]')?.getAttribute('data-ppg-game-player')).toBe('chapter-08-timing-director')
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('intro')
  expect(container.querySelector('[data-ppg-game-result]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-progress]')).toBeNull()

  clickStart(container)
  expect(container.querySelectorAll('[data-ppg-stage-object]')).toHaveLength(3)
  expect(
    Array.from(container.querySelectorAll('[data-ppg-stage-cue]')).every(
      (button) => button.getAttribute('aria-pressed') === 'false',
    ),
  ).toBe(true)
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(true)
})

test('review numbering follows the feedback sequence position, not raw order_index', async () => {
  const start = chartStart({ items: [chartItem(1), chartItem(3)] })
  const fetchMock = vi.fn().mockReturnValueOnce(
    jsonResponse(
      submitOk({
        score: 500,
        stars: 1,
        correct_count: 1,
        total_items: 2,
        passed: false,
        feedback: [
          {
            order_index: 3,
            correct: true,
            correct_answer: 'type=line|elements=title',
            explanation_th: 'Third item explanation',
          },
          {
            order_index: 1,
            correct: false,
            correct_answer: 'type=pie|elements=legend',
            explanation_th: 'First item explanation',
          },
        ],
        best: { score: 500, stars: 1, is_personal_best: true },
        reward: { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'not_cleared' },
      }),
    ),
  )
  vi.stubGlobal('fetch', fetchMock)
  const { container } = renderPlayer(start)
  clickStart(container)
  chartAnswer(container, 'column')
  fireEvent.click(container.querySelector('[data-ppg-game-next]')!)
  chartAnswer(container, 'line')
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  })
  const reviews = Array.from(container.querySelectorAll('[data-ppg-review-item]'))
  expect(reviews.map((node) => node.getAttribute('data-ppg-review-item'))).toEqual(['1', '3'])
  expect(reviews[0].textContent).toContain(fill(tGames.questionOf, { current: '1', total: '2' }))
  expect(reviews[0].textContent).toContain('Prompt 1')
  expect(reviews[0].textContent).toContain('Pie chart')
  expect(reviews[0].textContent).toContain('Legend')
  expect(reviews[1].textContent).toContain(fill(tGames.questionOf, { current: '2', total: '2' }))
  expect(reviews[1].textContent).toContain('Prompt 3')
  expect(reviews[1].textContent).toContain('Line chart')
  expect(reviews[1].textContent).not.toContain(fill(tGames.questionOf, { current: '3', total: '2' }))
})

test('unknown feedback keys map to safe Thai copy instead of raw keys or codes', async () => {
  const chartFetch = vi.fn().mockReturnValueOnce(
    jsonResponse(
      submitOk({
        score: 500,
        accuracy: 0,
        stars: 1,
        correct_count: 0,
        total_items: 1,
        passed: false,
        feedback: [
          {
            order_index: 1,
            correct: false,
            correct_answer: 'type=pie|elements=missing',
            explanation_th: 'Because',
          },
        ],
        best: { score: 500, stars: 1, is_personal_best: false },
        reward: { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'not_cleared' },
      }),
    ),
  )
  vi.stubGlobal('fetch', chartFetch)
  const chartView = renderPlayer(chartStart())
  clickStart(chartView.container)
  chartAnswer(chartView.container, 'column')
  fireEvent.click(chartView.container.querySelector('[data-ppg-game-submit]')!)
  await waitFor(() => {
    expect(chartView.container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  })
  const chartReview = chartView.container.querySelector('[data-ppg-review-item="1"]')!
  expect(chartReview.textContent).toContain(tGames.unknownAnswer)
  expect(chartReview.textContent).not.toContain('missing')
  expect(chartReview.textContent).not.toContain('type=pie')
  cleanup()

  const slideFetch = vi.fn().mockReturnValueOnce(
    jsonResponse(
      submitOk({
        score: 500,
        accuracy: 0,
        stars: 1,
        correct_count: 0,
        total_items: 1,
        passed: false,
        feedback: [
          {
            order_index: 1,
            correct: false,
            correct_answer: 'z1=zz|z2=yy',
            explanation_th: 'Because',
          },
        ],
        best: { score: 500, stars: 1, is_personal_best: false },
        reward: { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'not_cleared' },
      }),
    ),
  )
  vi.stubGlobal('fetch', slideFetch)
  const slideView = renderPlayer(slideStart({ items: [slideItem(1)] }))
  clickStart(slideView.container)
  slideAssign(slideView.container, 'a', 'z1')
  slideAssign(slideView.container, 'b', 'z2')
  fireEvent.click(slideView.container.querySelector('[data-ppg-game-submit]')!)
  await waitFor(() => {
    expect(slideView.container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  })
  const slideReview = slideView.container.querySelector('[data-ppg-review-item="1"]')!
  expect(slideReview.textContent).toContain(tGames.unknownAnswer)
  expect(slideReview.textContent).not.toContain('zz')
  expect(slideReview.textContent).not.toContain('z1=zz')
})
