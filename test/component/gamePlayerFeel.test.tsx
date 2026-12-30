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

import { GamePlayer } from '../../components/games/GamePlayer'
import { GAME_SOUND_STORAGE_KEY } from '../../components/games/useGameSound'
import { gameScoreForProgress } from '../../lib/games'
import type { GameItem, GameStartOk, GameSubmitOk } from '../../lib/games'
import thMessages from '../../messages/th.json'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  delete (window as unknown as { matchMedia?: unknown }).matchMedia
  delete (window as unknown as { AudioContext?: unknown }).AudioContext
  FakeAudioContext.instances = []
  window.localStorage.clear()
})

const games = thMessages.games as unknown as Record<string, unknown>
const text = (key: string): string => String(games[key] ?? '')
const bands = games.resultBands as Record<string, string>
const errors = games.errors as Record<string, string>

function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''))
}

const battleAttack = (enemyKey: string, hp: number) =>
  fill(text('battleLiveAttack'), { enemy: text(enemyKey), hp })

const battleEnemyAttack = (hearts: number) =>
  fill(text('battleLiveEnemyAttack'), { count: hearts })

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
    slide: { title_th: `Slide ${order}`, lines: [`Line ${order}A`, `Line ${order}B`] },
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

type MockResponse = { ok: boolean; status: number; json: () => Promise<unknown> }
type JsonBody = Record<string, unknown>
type FetchMock = ReturnType<typeof vi.fn>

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
}): FetchMock {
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

function callsFor(fetchMock: FetchMock, url: string) {
  return (
    fetchMock.mock.calls as unknown as Array<[RequestInfo | URL, RequestInit | undefined]>
  ).filter(([input]) => String(input) === url)
}

function callBody(call: [RequestInfo | URL, RequestInit | undefined]): JsonBody {
  return JSON.parse(String(call[1]?.body ?? '{}')) as JsonBody
}

function checkOk(correctAnswer: string, correct: boolean, explanation = 'Explanation for item 1') {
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

function clickStart(
  container: HTMLElement,
  mode: 'practice' | 'challenge' = 'practice',
  options: { keepReady?: boolean } = {},
) {
  fireEvent.click(container.querySelector(`[data-ppg-game-mode-option="${mode}"]`)!)
  fireEvent.click(container.querySelector('[data-ppg-game-start]')!)
  if (!options.keepReady) releaseReady(container)
}

function clickNext(container: HTMLElement) {
  fireEvent.click(container.querySelector('[data-ppg-game-feedback-next]')!)
  releaseReady(container)
}

function clickReplay(container: HTMLElement) {
  fireEvent.click(container.querySelector('[data-ppg-game-replay]')!)
  releaseReady(container)
}

function slideAssign(container: HTMLElement, toolKey: string, zoneKey: string) {
  fireEvent.click(container.querySelector<HTMLButtonElement>(`[data-ppg-slide-tool="${toolKey}"]`)!)
  fireEvent.click(container.querySelector<HTMLButtonElement>(`[data-ppg-slide-zone="${zoneKey}"]`)!)
}

function chartAnswer(container: HTMLElement, typeKey: string, elementKeys: string[] = []) {
  fireEvent.click(container.querySelector<HTMLButtonElement>(`[data-ppg-chart-type="${typeKey}"]`)!)
  for (const key of elementKeys) {
    fireEvent.click(container.querySelector<HTMLButtonElement>(`[data-ppg-chart-element="${key}"]`)!)
  }
}

function stageAssign(container: HTMLElement, cueKey: string, slotKey: string) {
  fireEvent.click(container.querySelector<HTMLButtonElement>(`[data-ppg-stage-cue="${cueKey}"]`)!)
  fireEvent.click(container.querySelector<HTMLButtonElement>(`[data-ppg-stage-slot="${slotKey}"]`)!)
}

function clickCheck(container: HTMLElement) {
  fireEvent.click(container.querySelector<HTMLButtonElement>('[data-ppg-game-check]')!)
}

async function waitForFeedback(container: HTMLElement) {
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-feedback]')).toBeTruthy()
  })
}

async function waitForPhase(container: HTMLElement, phase: string) {
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe(phase)
  })
}

async function settleMicrotasks() {
  for (let index = 0; index < 8; index += 1) {
    await act(async () => {
      await Promise.resolve()
    })
  }
}

function installReducedMotionPreference() {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query.includes('prefers-reduced-motion'),
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia
}

interface FakeOscillator {
  type: string
  frequency: { value: number }
  connect: ReturnType<typeof vi.fn>
  start: ReturnType<typeof vi.fn>
  stop: ReturnType<typeof vi.fn>
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = []
  state = 'running'
  currentTime = 1
  destination = {}
  oscillators: FakeOscillator[] = []
  resume = vi.fn(() => Promise.resolve())
  close = vi.fn(() => Promise.resolve())

  constructor() {
    FakeAudioContext.instances.push(this)
  }

  createOscillator(): FakeOscillator {
    const oscillator: FakeOscillator = {
      type: 'sine',
      frequency: { value: 0 },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    }
    this.oscillators.push(oscillator)
    return oscillator
  }

  createGain() {
    return {
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
    }
  }
}

test('practice mode: hearts can reach zero and play continues, while combo and longest streak drive the projection', async () => {
  const fetchMock = apiMock({
    check: (body) => {
      const order = Number(body.order_index)
      const correct = order === 4 && String(body.answer) === 'type=pie|elements=legend'
      return checkOk('type=pie|elements=legend', correct, `Explanation ${order}`)
    },
    submit: () =>
      jsonResponse({
        ok: true,
        score: 400,
        accuracy: 0.25,
        stars: 1,
        correct_count: 1,
        total_items: 4,
        longest_streak: 1,
        passed: false,
        feedback: [1, 2, 3, 4].map((order) => ({
          order_index: order,
          correct: order === 4,
          correct_answer: 'type=pie|elements=legend',
          explanation_th: `Explanation ${order}`,
        })),
        best: { score: 500, stars: 1, is_personal_best: false },
        reward: { xp_awarded: 0, daily_xp: 10, daily_cap: 50, reason: 'not_cleared' },
      }),
  })
  const { container } = renderPlayer(
    chartStart({
      items: [chartItem(1), chartItem(2), chartItem(3), chartItem(4)],
      best: { score: 500, stars: 1 },
      attempts: 1,
      reward: { xp_per_clear: 10, daily_cap: 50, daily_xp: 10, cleared: false },
    }),
  )
  clickStart(container)

  for (let order = 1; order <= 3; order += 1) {
    chartAnswer(container, 'line')
    clickCheck(container)
    await waitForFeedback(container)
    const hearts = 3 - order
    expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe(String(hearts))
    expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('aria-label')).toBe(
      fill(text('heartsLabel'), { count: hearts }),
    )
    expect(container.querySelector('[data-ppg-game-combo]')?.getAttribute('data-ppg-game-combo')).toBe('0')
    expect(container.querySelector('[data-ppg-game-combo]')?.getAttribute('data-active')).toBe('false')
    expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
      `${fill(text('checkLiveWrong'), { current: order, total: 4, hearts })} ${battleEnemyAttack(hearts)}`,
    )
    expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(0)
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('round')
    if (order === 3) {
      const heartsMarkup = Array.from(container.querySelectorAll('[data-ppg-heart]')).map((heart) =>
        heart.getAttribute('data-ppg-heart-state'),
      )
      expect(heartsMarkup).toEqual(['empty', 'empty', 'empty'])
      expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-feedback-next]')?.disabled).toBe(false)
    }
    clickNext(container)
    await waitFor(() => {
      expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe(String(order === 3 ? 4 : order + 1))
    })
  }

  chartAnswer(container, 'pie', ['legend'])
  clickCheck(container)
  await waitForFeedback(container)
  expect(container.querySelector('[data-ppg-game-combo]')?.getAttribute('data-ppg-game-combo')).toBe('1')
  expect(container.querySelector('[data-ppg-game-combo]')?.getAttribute('data-active')).toBe('true')
  expect(container.querySelector('[data-ppg-game-combo]')?.textContent).toContain(fill(text('comboLabel'), { count: 1 }))
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('0')
  const projection = gameScoreForProgress({ correctCount: 1, totalItems: 4, answeredCount: 4, longestStreak: 1 })
  expect(projection).toBe(400)
  expect(container.querySelector('[data-ppg-game-score-projection]')?.getAttribute('data-ppg-game-score-projection')).toBe('400')
  const dotStates = Array.from(container.querySelectorAll('[data-ppg-game-dot]')).map((dot) =>
    dot.getAttribute('data-ppg-game-dot-state'),
  )
  expect(dotStates).toEqual(['wrong', 'wrong', 'wrong', 'correct'])

  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
  await waitForPhase(container, 'result')
  const body = callBody(callsFor(fetchMock, '/api/games/submit')[0])
  expect(body).toEqual({
    game_key: 'chapter-06-chart-match',
    answers: {
      '1': 'type=line|elements=',
      '2': 'type=line|elements=',
      '3': 'type=line|elements=',
      '4': 'type=pie|elements=legend',
    },
    mode: 'practice',
    duration_ms: expect.any(Number),
  })
  expect(container.querySelector('[data-ppg-game-score]')?.getAttribute('data-ppg-game-score')).toBe('400')
  expect(container.querySelector('[data-ppg-game-band]')?.getAttribute('data-ppg-game-band')).toBe('not_cleared')
  expect(container.querySelector('[data-ppg-game-grade]')?.getAttribute('data-ppg-game-grade')).toBe('C')
  expect(container.querySelector('[data-ppg-mascot-mood="lose"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-game-confetti]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-attempts]')?.textContent).toBe(
    fill(text('attemptsLabel'), { count: 2 }),
  )
})

test('practice timer counts elapsed time forward and never auto-finishes', () => {
  vi.useFakeTimers()
  vi.setSystemTime(1_000_000)
  const fetchMock = apiMock({ check: () => checkOk('type=column|elements=', true), submit: () => ({} as never) })
  const { container, unmount } = renderPlayer(chartStart())
  clickStart(container)
  const timer = () => container.querySelector('[data-ppg-game-timer]')
  expect(timer()?.getAttribute('data-ppg-game-timer-kind')).toBe('practice')
  expect(timer()?.getAttribute('data-ppg-game-timer')).toBe('0')
  expect(timer()?.textContent).toContain('00:00')
  expect(timer()?.getAttribute('aria-label')).toBe(fill(text('timerLabelPractice'), { time: '00:00' }))

  expect(timer()?.getAttribute('data-ppg-game-timer-low')).toBeNull()
  expect(timer()?.getAttribute('data-ppg-game-hurry')).toBeNull()
  expect(container.querySelector('[data-ppg-game-timer-ring]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-hurry-label]')).toBeNull()

  act(() => {
    vi.advanceTimersByTime(5000)
  })
  expect(timer()?.getAttribute('data-ppg-game-timer')).toBe('5')
  expect(timer()?.textContent).toContain('00:05')
  expect(timer()?.getAttribute('aria-label')).toBe(fill(text('timerLabelPractice'), { time: '00:05' }))
  expect(timer()?.getAttribute('data-ppg-game-timer-low')).toBeNull()
  expect(timer()?.getAttribute('data-ppg-game-hurry')).toBeNull()

  act(() => {
    vi.advanceTimersByTime(56_000)
  })
  expect(timer()?.getAttribute('data-ppg-game-timer')).toBe('61')
  expect(timer()?.textContent).toContain('01:01')
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('round')
  expect(container.querySelector('[data-ppg-game-feedback]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-timer-ring]')).toBeNull()
  expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(0)
  expect(callsFor(fetchMock, '/api/games/check')).toHaveLength(0)

  // Unmount clears the interval: advancing time afterwards triggers nothing.
  unmount()
  act(() => {
    vi.advanceTimersByTime(10_000)
  })
  expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(0)
})

test('Arcade Rush per-mission timer: low-time danger cue, timeout marks the mission wrong, loses a heart and Next resets the clock', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(2_000_000)
  installReducedMotionPreference()
  FakeAudioContext.instances = []
  ;(window as unknown as { AudioContext?: unknown }).AudioContext = FakeAudioContext
  let submitBody: JsonBody | null = null
  const fetchMock = apiMock({
    check: (body) => {
      if (Number(body.order_index) !== 1) return jsonResponse({ ok: false, detail: 'invalid_item' }, 404)
      return checkOk('z1=b|z2=a', String(body.answer) === 'z1=b|z2=a', 'Because B and A are right')
    },
    submit: (body) => {
      submitBody = body
      return jsonResponse({
        ok: true,
        score: 600,
        accuracy: 0.5,
        stars: 1,
        correct_count: 1,
        total_items: 2,
        longest_streak: 1,
        passed: true,
        feedback: [
          { order_index: 1, correct: true, correct_answer: 'z1=b|z2=a', explanation_th: 'Because B and A are right' },
          { order_index: 2, correct: false, correct_answer: 'z1=e|z2=d', explanation_th: 'Because E and D are right' },
        ],
        best: { score: 600, stars: 1, is_personal_best: true },
        reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
      })
    },
  })
  const { container } = renderPlayer(slideStart())
  clickStart(container, 'challenge')
  const timer = () => container.querySelector('[data-ppg-game-timer]')
  const forge = (seconds: number) => fill(text('timerSecondsText'), { time: seconds })
  expect(timer()?.getAttribute('data-ppg-game-timer-kind')).toBe('challenge')
  expect(timer()?.getAttribute('data-ppg-game-timer')).toBe('15')
  expect(timer()?.textContent).toContain(forge(15))
  expect(timer()?.getAttribute('data-ppg-game-timer-low')).toBeNull()
  expect(timer()?.querySelector('[data-ppg-game-timer-ring="true"]')).toBeTruthy()
  expect(timer()?.getAttribute('aria-label')).toBe(
    fill(text('timerLabelChallenge'), { time: forge(15) }),
  )

  act(() => {
    vi.advanceTimersByTime(1000)
  })
  expect(timer()?.getAttribute('data-ppg-game-timer')).toBe('14')
  expect(timer()?.textContent).toContain(forge(14))

  // Check mission 1 correctly before the clock runs out: the clock pauses on feedback.
  slideAssign(container, 'b', 'z1')
  slideAssign(container, 'a', 'z2')
  clickCheck(container)
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-feedback]')?.getAttribute('data-ppg-game-feedback-correct')).toBe('true')
  expect(callsFor(fetchMock, '/api/games/check')).toHaveLength(1)
  act(() => {
    vi.advanceTimersByTime(5000)
  })
  expect(timer()?.getAttribute('data-ppg-game-timer')).toBe('14')

  // Next mission resets the per-mission clock to 15.
  clickNext(container)
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe('2')
  expect(timer()?.getAttribute('data-ppg-game-timer')).toBe('15')
  expect(timer()?.getAttribute('data-ppg-game-timer-low')).toBeNull()

  // Five seconds left: danger state + visible hurry copy + one hurry sound cue.
  const oscillatorCountAtMissionStart = FakeAudioContext.instances[0].oscillators.length
  act(() => {
    vi.advanceTimersByTime(10_000)
  })
  expect(timer()?.getAttribute('data-ppg-game-timer')).toBe('5')
  expect(timer()?.getAttribute('data-ppg-game-timer-low')).toBe('true')
  expect(timer()?.getAttribute('data-ppg-game-hurry')).toBe('true')
  expect(timer()?.getAttribute('aria-label')).toBe(
    fill(text('timerLabelChallengeLow'), { time: forge(5) }),
  )
  expect(container.querySelector('[data-ppg-game-hurry-label="true"]')?.textContent).toBe(text('hurry'))
  expect(FakeAudioContext.instances[0].oscillators.length).toBeGreaterThan(oscillatorCountAtMissionStart)

  // Timer reaches zero: no check was made, so the mission times out as wrong.
  act(() => {
    vi.advanceTimersByTime(5_000)
  })
  await settleMicrotasks()
  expect(callsFor(fetchMock, '/api/games/check')).toHaveLength(1)
  expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(0)
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('round')
  const feedback = container.querySelector('[data-ppg-game-feedback]')!
  expect(feedback.getAttribute('data-ppg-game-feedback-correct')).toBe('false')
  expect(feedback.getAttribute('data-ppg-game-feedback-timeout')).toBe('true')
  expect(feedback.getAttribute('data-ppg-game-heart-lost')).toBe('true')
  expect(feedback.querySelector('[data-ppg-mascot-mood="oops"]')).toBeTruthy()
  expect(feedback.querySelector('[data-ppg-mascot-bubble]')?.textContent).toBe(text('mascotCheckTimeout'))
  expect(feedback.querySelector('h2')?.textContent).toBe(text('feedbackTimeoutTitle'))
  expect(feedback.textContent).toContain(text('feedbackTimeoutBody'))
  expect(feedback.textContent).toContain(text('timeoutNote'))
  expect(feedback.textContent).toContain(text('heartLost'))
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('2')
  expect(container.querySelector('[data-ppg-game-combo]')?.getAttribute('data-ppg-game-combo')).toBe('0')
  expect(container.querySelector('[data-ppg-game-dot="2"]')?.getAttribute('data-ppg-game-dot-state')).toBe('wrong')
  expect(container.querySelector('[data-ppg-game-score-projection]')?.getAttribute('data-ppg-game-score-projection')).toBe('600')
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    `${fill(text('checkLiveTimeout'), { current: 2, total: 2, hearts: 2 })} ${battleEnemyAttack(2)}`,
  )
  // Screen feedback: timeout shake/flash layer on the round.
  expect(container.querySelector('[data-ppg-game-player]')?.getAttribute('data-ppg-game-fx')).toBe('timeout')
  expect(container.querySelector('[data-ppg-game-round]')?.getAttribute('data-ppg-game-shake')).toBe('true')
  expect(container.querySelector('[data-ppg-game-fx-layer="timeout"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-game-feedback-next]')?.textContent).toBe(text('feedbackFinish'))

  // Next (finish) submits the timeout placeholder without calling check.
  clickNext(container)
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  expect(submitBody).toEqual({
    game_key: 'chapter-04-text-doctor',
    answers: { '1': 'z1=b|z2=a', '2': 'z1=__wrong|z2=__wrong' },
    mode: 'challenge',
    duration_ms: expect.any(Number),
  })
  expect(callsFor(fetchMock, '/api/games/check')).toHaveLength(1)
  expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(1)
  expect(container.querySelector('[data-ppg-game-auto-finish]')).toBeNull()
  expect(container.querySelector('[data-ppg-mascot-mood="win"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-game-confetti]')).toBeTruthy()
  const review2 = container.querySelector('[data-ppg-review-item="2"]')!
  expect(review2.getAttribute('data-ppg-review-timed-out')).toBe('true')
  expect(review2.textContent).toContain(text('timeoutAnswer'))
  expect(review2.textContent).not.toContain(text('unknownAnswer'))
  expect(review2.textContent).not.toContain('__wrong')
  // The server correct answer and explanation still render for the timed-out mission.
  expect(review2.textContent).toContain('Tool E')
  expect(review2.textContent).toContain('Because E and D are right')
  const review1 = container.querySelector('[data-ppg-review-item="1"]')!
  expect(review1.textContent).toContain('Tool B')
})

test('challenge mode auto-finishes immediately when hearts reach zero, filling only unchecked missions', async () => {
  let submitBody: JsonBody | null = null
  const fetchMock = apiMock({
    check: (body) =>
      checkOk('type=pie|elements=legend', false, `Explanation ${Number(body.order_index)}`),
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
        feedback: [1, 2, 3, 4].map((order) => ({
          order_index: order,
          correct: false,
          correct_answer: 'type=pie|elements=legend',
          explanation_th: `Explanation ${order}`,
        })),
        best: { score: 200, stars: 1, is_personal_best: true },
        reward: { xp_awarded: 0, daily_xp: 10, daily_cap: 50, reason: 'not_cleared' },
      })
    },
  })
  const { container } = renderPlayer(
    chartStart({
      items: [chartItem(1), chartItem(2), chartItem(3), chartItem(4)],
      reward: { xp_per_clear: 10, daily_cap: 50, daily_xp: 10, cleared: false },
    }),
  )
  clickStart(container, 'challenge')

  // Mission 1 wrong: hearts drop to 2 and the run continues.
  chartAnswer(container, 'line')
  clickCheck(container)
  await waitForFeedback(container)
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('2')
  expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(0)
  clickNext(container)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe('2')
  })

  // Mission 2 wrong: hearts drop to 1 and the run continues.
  chartAnswer(container, 'line')
  clickCheck(container)
  await waitForFeedback(container)
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('1')
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    `${fill(text('checkLiveWrong'), { current: 2, total: 4, hearts: 1 })} ${battleEnemyAttack(1)}`,
  )
  expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(0)
  clickNext(container)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe('3')
  })

  // Mission 3 wrong: hearts reach zero and the run auto-finishes.
  chartAnswer(container, 'line')
  clickCheck(container)
  await waitForPhase(container, 'result')

  expect(callsFor(fetchMock, '/api/games/check')).toHaveLength(3)
  expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(1)
  expect(submitBody).toEqual({
    game_key: 'chapter-06-chart-match',
    answers: {
      '1': 'type=line|elements=',
      '2': 'type=line|elements=',
      '3': 'type=line|elements=',
      '4': 'type=__wrong|elements=',
    },
    mode: 'challenge',
    duration_ms: expect.any(Number),
  })
  expect(container.querySelector('[data-ppg-game-auto-finish]')?.getAttribute('data-ppg-game-auto-finish')).toBe('hearts')
  expect(container.querySelector('[data-ppg-mascot-mood="lose"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-game-auto-note]')?.textContent).toBe(text('resultAutoFinishHearts'))
  expect(container.querySelector('[data-ppg-game-grade]')?.getAttribute('data-ppg-game-grade')).toBe('C')
  expect(container.querySelector('[data-ppg-game-score]')?.getAttribute('data-ppg-game-score')).toBe('200')
  const review4 = container.querySelector('[data-ppg-review-item="4"]')!
  expect(review4.getAttribute('data-ppg-review-heartbreak')).toBe('true')
  expect(review4.getAttribute('data-ppg-review-timed-out')).toBeNull()
  expect(review4.textContent).toContain(text('heartbreakAnswer'))
  expect(review4.textContent).not.toContain(text('unknownAnswer'))
  expect(review4.textContent).not.toContain(text('timeoutAnswer'))
  expect(review4.textContent).not.toContain('__wrong')
  // The placeholder still went to the server for scoring; only the review copy changes.
  expect(submitBody).not.toBeNull()
})

test('hearts-zero auto-finish that still passes celebrates with win sound, confetti and the passed auto note', async () => {
  FakeAudioContext.instances = []
  ;(window as unknown as { AudioContext?: unknown }).AudioContext = FakeAudioContext
  const fetchMock = apiMock({
    check: (body) =>
      checkOk('type=pie|elements=legend', false, `Explanation ${Number(body.order_index)}`),
    submit: () =>
      jsonResponse({
        ok: true,
        score: 600,
        accuracy: 0.5,
        stars: 1,
        correct_count: 2,
        total_items: 4,
        longest_streak: 1,
        passed: true,
        feedback: [1, 2, 3, 4].map((order) => ({
          order_index: order,
          correct: order <= 2,
          correct_answer: 'type=pie|elements=legend',
          explanation_th: `Explanation ${order}`,
        })),
        best: { score: 600, stars: 1, is_personal_best: true },
        reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
      }),
  })
  const { container } = renderPlayer(
    chartStart({
      items: [chartItem(1), chartItem(2), chartItem(3), chartItem(4)],
    }),
  )
  clickStart(container, 'challenge')
  for (let order = 1; order <= 2; order += 1) {
    chartAnswer(container, 'line')
    clickCheck(container)
    await waitForFeedback(container)
    clickNext(container)
    await waitFor(() => {
      expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe(
        String(order + 1),
      )
    })
  }
  // Third wrong answer empties hearts and auto-finishes immediately.
  chartAnswer(container, 'line')
  clickCheck(container)
  await waitForPhase(container, 'result')
  expect(callsFor(fetchMock, '/api/games/check')).toHaveLength(3)
  expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(1)
  expect(container.querySelector('[data-ppg-game-auto-finish]')?.getAttribute('data-ppg-game-auto-finish')).toBe(
    'hearts',
  )
  expect(container.querySelector('[data-ppg-game-auto-note]')?.textContent).toBe(
    text('resultAutoFinishHeartsPassed'),
  )
  expect(container.querySelector('[data-ppg-mascot-mood="win"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-mascot-mood="win"] [data-ppg-mascot-bubble]')?.textContent).toBe(
    text('mascotResultWin'),
  )
  expect(container.querySelector('[data-ppg-game-confetti]')).toBeTruthy()
  const oscillators = FakeAudioContext.instances[0].oscillators
  // Win sound ends on the high 1046.5Hz tone (lose would end on 246.94Hz).
  expect(oscillators[oscillators.length - 1]?.frequency.value).toBe(1046.5)
})

test('sound toggle persists in localStorage, suppresses audio while muted and resumes after unmuting', async () => {
  FakeAudioContext.instances = []
  window.localStorage.setItem(GAME_SOUND_STORAGE_KEY, '1')
  ;(window as unknown as { AudioContext?: unknown }).AudioContext = FakeAudioContext
  const fetchMock = apiMock({
    check: (body) => {
      const order = Number(body.order_index)
      return checkOk('z1=b|z2=a', order === 1, `Explanation ${order}`)
    },
    submit: () =>
      jsonResponse({
        ok: true,
        score: 500,
        accuracy: 0.5,
        stars: 1,
        correct_count: 1,
        total_items: 2,
        longest_streak: 1,
        passed: true,
        feedback: [
          { order_index: 1, correct: true, correct_answer: 'z1=b|z2=a', explanation_th: 'Explanation 1' },
          { order_index: 2, correct: false, correct_answer: 'z1=e|z2=d', explanation_th: 'Explanation 2' },
        ],
        best: { score: 500, stars: 1, is_personal_best: true },
        reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
      }),
  })
  const { container } = renderPlayer(slideStart())
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-sound-toggle]')?.getAttribute('data-ppg-game-sound-muted')).toBe('true')
  })
  const toggle = () => container.querySelector<HTMLButtonElement>('[data-ppg-game-sound-toggle]')!
  // Static accessible label + aria-pressed = sound enabled; muted means false.
  expect(toggle().getAttribute('aria-pressed')).toBe('false')
  expect(toggle().getAttribute('aria-label')).toBe(text('soundLabel'))
  expect(toggle().textContent).toContain(text('soundOffShort'))

  clickStart(container)
  slideAssign(container, 'b', 'z1')
  slideAssign(container, 'a', 'z2')
  clickCheck(container)
  await waitForFeedback(container)
  expect(FakeAudioContext.instances).toHaveLength(0)
  expect(callsFor(fetchMock, '/api/games/check')).toHaveLength(1)

  fireEvent.click(toggle())
  expect(toggle().getAttribute('aria-pressed')).toBe('true')
  expect(toggle().getAttribute('data-ppg-game-sound-muted')).toBe('false')
  expect(toggle().getAttribute('aria-label')).toBe(text('soundLabel'))
  expect(toggle().textContent).toContain(text('soundOnShort'))
  expect(window.localStorage.getItem(GAME_SOUND_STORAGE_KEY)).toBe('0')

  clickNext(container)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe('2')
  })
  expect(FakeAudioContext.instances).toHaveLength(1)
  expect(FakeAudioContext.instances[0].oscillators.length).toBeGreaterThan(0)
  expect(window.localStorage.getItem(GAME_SOUND_STORAGE_KEY)).toBe('0')
})

test('result renders grade badge, stars, band, reward copy, mascot and confetti from the server response', async () => {
  const cases: Array<{
    score: number
    grade: 'S' | 'A' | 'B' | 'C'
    stars: number
    band: string
    reason: GameSubmitOk['reward']['reason']
    xp: number
    daily: number
    personalBest: boolean
    passed: boolean
    confetti: boolean
    mood: 'win' | 'lose'
    bestScore: number
    bestStars: number
    rewardText: string
  }> = [
    {
      score: 950,
      grade: 'S',
      stars: 3,
      band: 'three_stars',
      reason: 'first_clear',
      xp: 10,
      daily: 10,
      personalBest: true,
      passed: true,
      confetti: true,
      mood: 'win',
      bestScore: 950,
      bestStars: 3,
      rewardText: fill(text('rewardFirstClear'), { xp: 10, cap: 50 }),
    },
    {
      score: 850,
      grade: 'A',
      stars: 2,
      band: 'two_stars',
      reason: 'replay',
      xp: 0,
      daily: 20,
      personalBest: false,
      passed: true,
      confetti: true,
      mood: 'win',
      bestScore: 850,
      bestStars: 2,
      rewardText: fill(text('rewardReplay'), { xp: 0, cap: 50 }),
    },
    {
      score: 750,
      grade: 'B',
      stars: 2,
      band: 'two_stars',
      reason: 'daily_cap',
      xp: 0,
      daily: 50,
      personalBest: false,
      passed: true,
      confetti: true,
      mood: 'win',
      bestScore: 750,
      bestStars: 2,
      rewardText: fill(text('rewardDailyCap'), { xp: 0, cap: 50 }),
    },
    {
      score: 650,
      grade: 'C',
      stars: 1,
      band: 'cleared',
      reason: 'first_clear',
      xp: 10,
      daily: 20,
      personalBest: true,
      passed: true,
      confetti: true,
      mood: 'win',
      bestScore: 650,
      bestStars: 1,
      rewardText: fill(text('rewardFirstClear'), { xp: 10, cap: 50 }),
    },
    {
      score: 550,
      grade: 'C',
      stars: 1,
      band: 'not_cleared',
      reason: 'not_cleared',
      xp: 0,
      daily: 10,
      personalBest: false,
      passed: false,
      confetti: false,
      mood: 'lose',
      bestScore: 600,
      bestStars: 1,
      rewardText: fill(text('rewardNotCleared'), { xp: 0, cap: 50 }),
    },
    {
      score: 550,
      grade: 'C',
      stars: 1,
      band: 'not_cleared',
      reason: 'not_cleared',
      xp: 0,
      daily: 10,
      personalBest: true,
      passed: false,
      confetti: false,
      mood: 'lose',
      bestScore: 550,
      bestStars: 1,
      rewardText: fill(text('rewardNotCleared'), { xp: 0, cap: 50 }),
    },
  ]

  for (const entry of cases) {
    cleanup()
    apiMock({
      check: () => checkOk('type=column|elements=', true),
      submit: () =>
        jsonResponse({
          ok: true,
          score: entry.score,
          accuracy: 1,
          stars: entry.stars,
          correct_count: 1,
          total_items: 1,
          longest_streak: 1,
          passed: entry.passed,
          feedback: [
            {
              order_index: 1,
              correct: true,
              correct_answer: 'type=column|elements=',
              explanation_th: 'Explanation for item 1',
            },
          ],
          best: { score: entry.bestScore, stars: entry.bestStars, is_personal_best: entry.personalBest },
          reward: { xp_awarded: entry.xp, daily_xp: entry.daily, daily_cap: 50, reason: entry.reason },
        }),
    })
    const { container } = renderPlayer(chartStart())
    clickStart(container)
    chartAnswer(container, 'column')
    clickCheck(container)
    await waitForFeedback(container)
    fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
    await waitForPhase(container, 'result')
    expect(container.querySelector('[data-ppg-game-grade]')?.getAttribute('data-ppg-game-grade')).toBe(entry.grade)
    expect(container.querySelector('[data-ppg-game-grade]')?.getAttribute('aria-label')).toBe(
      fill(text('gradeLabel'), { grade: entry.grade }),
    )
    expect(container.querySelector('.ppg-game-grade-letter')?.textContent).toBe(entry.grade)
    expect(container.querySelector('[data-ppg-game-band]')?.getAttribute('data-ppg-game-band')).toBe(entry.band)
    expect(container.textContent).toContain(bands[entry.band])
    expect(container.querySelector(`[data-ppg-stars="${entry.stars}"]`)?.getAttribute('aria-label')).toBe(
      fill(text('starsLabel'), { count: entry.stars }),
    )
    expect(container.querySelector('[data-ppg-game-reward]')?.getAttribute('data-ppg-game-reward')).toBe(entry.reason)
    expect(container.querySelector('[data-ppg-game-reward]')?.textContent).toContain(entry.rewardText)
    expect(container.textContent).toContain(fill(text('dailyProgress'), { daily: entry.daily, cap: 50 }))
    if (entry.personalBest) {
      expect(container.querySelector('[data-ppg-game-new-best]')?.textContent).toBe(text('newBest'))
    } else {
      expect(container.querySelector('[data-ppg-game-new-best]')).toBeNull()
    }
    expect(container.querySelector('[data-ppg-mascot-mood]')?.getAttribute('data-ppg-mascot-mood')).toBe(entry.mood)
    expect(container.querySelector('[data-ppg-mascot-mood] [data-ppg-mascot-bubble]')?.textContent).toBe(
      entry.mood === 'win' ? text('mascotResultWin') : text('mascotResultLose'),
    )
    expect(Boolean(container.querySelector('[data-ppg-game-confetti]'))).toBe(entry.confetti)
    expect(container.querySelector('[data-ppg-game-attempts]')?.textContent).toBe(
      fill(text('attemptsLabel'), { count: 1 }),
    )
    vi.unstubAllGlobals()
  }
})

test('replay resets answers, check state, hearts, combo, timer, result and confetti while preserving mode', async () => {
  const nowSpy = vi.spyOn(Date, 'now')
  const fetchMock = apiMock({
    check: (body) => {
      const order = Number(body.order_index)
      const expected = order === 1 ? 'type=column|elements=' : 'type=line|elements='
      return checkOk(expected, String(body.answer) === expected, `Explanation ${order}`)
    },
    submit: () =>
      jsonResponse({
        ok: true,
        score: 1000,
        accuracy: 1,
        stars: 3,
        correct_count: 2,
        total_items: 2,
        longest_streak: 2,
        passed: true,
        feedback: [
          { order_index: 1, correct: true, correct_answer: 'type=column|elements=', explanation_th: 'Explanation 1' },
          { order_index: 2, correct: true, correct_answer: 'type=line|elements=', explanation_th: 'Explanation 2' },
        ],
        best: { score: 1000, stars: 3, is_personal_best: true },
        reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
      }),
  })
  const { container } = renderPlayer(chartStart({ items: [chartItem(1), chartItem(2)] }))
  nowSpy.mockReturnValue(1_000)
  clickStart(container, 'challenge')
  expect(container.querySelector('[data-ppg-game-player]')?.getAttribute('data-ppg-game-mode')).toBe('challenge')

  chartAnswer(container, 'column')
  clickCheck(container)
  await waitForFeedback(container)
  clickNext(container)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe('2')
  })
  nowSpy.mockReturnValue(4_000)
  chartAnswer(container, 'line')
  clickCheck(container)
  await waitForFeedback(container)
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
  await waitForPhase(container, 'result')
  const firstBody = callBody(callsFor(fetchMock, '/api/games/submit')[0])
  expect(firstBody).toEqual({
    game_key: 'chapter-06-chart-match',
    answers: { '1': 'type=column|elements=', '2': 'type=line|elements=' },
    mode: 'challenge',
    duration_ms: 3_000,
  })
  expect(container.querySelector('[data-ppg-game-grade]')?.getAttribute('data-ppg-game-grade')).toBe('S')
  expect(container.querySelector('[data-ppg-game-confetti]')).toBeTruthy()

  nowSpy.mockReturnValue(9_000)
  clickReplay(container)
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('round')
  expect(container.querySelector('[data-ppg-game-player]')?.getAttribute('data-ppg-game-mode')).toBe('challenge')
  expect(container.querySelector('[data-ppg-game-result]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-confetti]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-feedback]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-progress]')?.textContent).toBe(
    fill(text('missionProgress'), { current: 1, total: 2 }),
  )
  expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe('1')
  expect(
    Array.from(container.querySelectorAll('[data-ppg-chart-type]')).every(
      (button) => button.getAttribute('aria-pressed') === 'false',
    ),
  ).toBe(true)
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-check]')?.disabled).toBe(true)
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('3')
  expect(container.querySelector('[data-ppg-game-combo]')?.getAttribute('data-ppg-game-combo')).toBe('0')
  expect(container.querySelector('[data-ppg-game-score-projection]')?.getAttribute('data-ppg-game-score-projection')).toBe('0')
  const timer = container.querySelector('[data-ppg-game-timer]')
  expect(timer?.getAttribute('data-ppg-game-timer')).toBe('15')
  expect(timer?.textContent).toContain(fill(text('timerSecondsText'), { time: 15 }))
  expect(container.querySelector('[data-ppg-game-fever]')?.getAttribute('data-ppg-game-fever')).toBe('false')
  expect(document.activeElement?.getAttribute('data-ppg-game-question')).toBe('1')

  chartAnswer(container, 'column')
  nowSpy.mockReturnValue(11_000)
  clickCheck(container)
  await waitForFeedback(container)
  clickNext(container)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe('2')
  })
  chartAnswer(container, 'line')
  clickCheck(container)
  await waitForFeedback(container)
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
  await waitForPhase(container, 'result')
  expect(callsFor(fetchMock, '/api/games/check')).toHaveLength(4)
  expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(2)
  const secondBody = callBody(callsFor(fetchMock, '/api/games/submit')[1])
  expect(secondBody).toEqual({
    game_key: 'chapter-06-chart-match',
    answers: { '1': 'type=column|elements=', '2': 'type=line|elements=' },
    mode: 'challenge',
    duration_ms: 2_000,
  })
  expect(container.querySelector('[data-ppg-game-attempts]')?.textContent).toBe(
    fill(text('attemptsLabel'), { count: 2 }),
  )
})

test('result score counts up unless reduced motion is preferred', async () => {
  const frames: FrameRequestCallback[] = []
  const raf = vi.fn((callback: FrameRequestCallback) => {
    frames.push(callback)
    return frames.length
  })
  const caf = vi.fn()
  vi.stubGlobal('requestAnimationFrame', raf)
  vi.stubGlobal('cancelAnimationFrame', caf)
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia
  apiMock({
    check: () => checkOk('type=column|elements=', true),
    submit: () =>
      jsonResponse({
        ok: true,
        score: 850,
        accuracy: 1,
        stars: 2,
        correct_count: 1,
        total_items: 1,
        longest_streak: 1,
        passed: true,
        feedback: [
          { order_index: 1, correct: true, correct_answer: 'type=column|elements=', explanation_th: 'ok' },
        ],
        best: { score: 850, stars: 2, is_personal_best: true },
        reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
      }),
  })
  const { container } = renderPlayer(chartStart())
  clickStart(container)
  chartAnswer(container, 'column')
  clickCheck(container)
  await waitForFeedback(container)
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
  await waitForPhase(container, 'result')
  expect(container.querySelector('[data-ppg-game-score]')?.getAttribute('data-ppg-game-score')).toBe('850')
  expect(raf.mock.calls.length).toBeGreaterThan(0)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-score-value]')?.textContent).toBe('0')
  })
  await act(async () => {
    frames.shift()!(0)
  })
  expect(container.querySelector('[data-ppg-game-score-value]')?.textContent).toBe('0')
  await act(async () => {
    frames.shift()!(350)
  })
  expect(container.querySelector('[data-ppg-game-score-value]')?.textContent).toBe('744')
  await act(async () => {
    frames.shift()!(700)
  })
  expect(container.querySelector('[data-ppg-game-score-value]')?.textContent).toBe('850')

  // Reduced motion: snap to the final score with no animation frames.
  cleanup()
  vi.unstubAllGlobals()
  const rafReduced = vi.fn()
  vi.stubGlobal('requestAnimationFrame', rafReduced)
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: true,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia
  apiMock({
    check: () => checkOk('type=column|elements=', true),
    submit: () =>
      jsonResponse({
        ok: true,
        score: 850,
        accuracy: 1,
        stars: 2,
        correct_count: 1,
        total_items: 1,
        longest_streak: 1,
        passed: true,
        feedback: [
          { order_index: 1, correct: true, correct_answer: 'type=column|elements=', explanation_th: 'ok' },
        ],
        best: { score: 850, stars: 2, is_personal_best: true },
        reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
      }),
  })
  const reduced = renderPlayer(chartStart())
  clickStart(reduced.container)
  chartAnswer(reduced.container, 'column')
  clickCheck(reduced.container)
  await waitForFeedback(reduced.container)
  fireEvent.click(reduced.container.querySelector('[data-ppg-game-submit]')!)
  await waitForPhase(reduced.container, 'result')
  expect(reduced.container.querySelector('[data-ppg-game-score-value]')?.textContent).toBe('850')
  expect(rafReduced.mock.calls).toHaveLength(0)
})

test('review decoding falls back to safe Thai copy for partial or unknown server answers', async () => {
  // Stage Cue: submitted complete answer decodes, partial correct answer is safe copy.
  apiMock({
    check: () => checkOk('s1=fade_in', false, 'Partial key from server'),
    submit: () =>
      jsonResponse({
        ok: true,
        score: 500,
        accuracy: 0,
        stars: 1,
        correct_count: 0,
        total_items: 1,
        longest_streak: 0,
        passed: false,
        feedback: [
          { order_index: 1, correct: false, correct_answer: 's1=fade_in', explanation_th: 'Partial key from server' },
        ],
        best: { score: 500, stars: 1, is_personal_best: true },
        reward: { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'not_cleared' },
      }),
  })
  const stage = renderPlayer(stageStart())
  clickStart(stage.container)
  stageAssign(stage.container, 'fade_in', 's1')
  stageAssign(stage.container, 'pulse', 's2')
  stageAssign(stage.container, 'exit_zoom', 's3')
  clickCheck(stage.container)
  await waitForFeedback(stage.container)
  expect(stage.container.querySelector('[data-ppg-game-feedback]')?.textContent).toContain(text('unknownAnswer'))
  expect(stage.container.querySelector('[data-ppg-game-feedback]')?.textContent).not.toContain('s1=fade_in')
  fireEvent.click(stage.container.querySelector('[data-ppg-game-submit]')!)
  await waitForPhase(stage.container, 'result')
  const stageReview = stage.container.querySelector('[data-ppg-review-item="1"]')!
  expect(stageReview.textContent).toContain('Fade entrance')
  expect(stageReview.textContent).toContain(text('unknownAnswer'))
  expect(stageReview.textContent).not.toContain('s1=fade_in')
  cleanup()
  vi.unstubAllGlobals()

  // Chart Lab: unknown element key in the server correct answer stays safe.
  apiMock({
    check: () => checkOk('type=pie|elements=missing', false),
    submit: () =>
      jsonResponse({
        ok: true,
        score: 500,
        accuracy: 0,
        stars: 1,
        correct_count: 0,
        total_items: 1,
        longest_streak: 0,
        passed: false,
        feedback: [
          { order_index: 1, correct: false, correct_answer: 'type=pie|elements=missing', explanation_th: 'Because' },
        ],
        best: { score: 500, stars: 1, is_personal_best: false },
        reward: { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'not_cleared' },
      }),
  })
  const chart = renderPlayer(chartStart())
  clickStart(chart.container)
  chartAnswer(chart.container, 'column')
  clickCheck(chart.container)
  await waitForFeedback(chart.container)
  fireEvent.click(chart.container.querySelector('[data-ppg-game-submit]')!)
  await waitForPhase(chart.container, 'result')
  const chartReview = chart.container.querySelector('[data-ppg-review-item="1"]')!
  expect(chartReview.textContent).toContain(text('unknownAnswer'))
  expect(chartReview.textContent).not.toContain('missing')
  expect(chartReview.textContent).not.toContain('type=pie')
  cleanup()
  vi.unstubAllGlobals()

  // Slide Clinic: unknown tool keys in the server correct answer stay safe.
  apiMock({
    check: () => checkOk('z1=zz|z2=yy', false),
    submit: () =>
      jsonResponse({
        ok: true,
        score: 500,
        accuracy: 0,
        stars: 1,
        correct_count: 0,
        total_items: 1,
        longest_streak: 0,
        passed: false,
        feedback: [
          { order_index: 1, correct: false, correct_answer: 'z1=zz|z2=yy', explanation_th: 'Because' },
        ],
        best: { score: 500, stars: 1, is_personal_best: false },
        reward: { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'not_cleared' },
      }),
  })
  const slide = renderPlayer(slideStart({ items: [slideItem(1)] }))
  clickStart(slide.container)
  slideAssign(slide.container, 'a', 'z1')
  slideAssign(slide.container, 'b', 'z2')
  clickCheck(slide.container)
  await waitForFeedback(slide.container)
  fireEvent.click(slide.container.querySelector('[data-ppg-game-submit]')!)
  await waitForPhase(slide.container, 'result')
  const slideReview = slide.container.querySelector('[data-ppg-review-item="1"]')!
  expect(slideReview.textContent).toContain(text('unknownAnswer'))
  expect(slideReview.textContent).not.toContain('zz')
  expect(slideReview.textContent).not.toContain('z1=zz')
})

test('review numbering follows the feedback sequence position, not raw order_index', async () => {
  const fetchMock = apiMock({
    check: (body) => {
      const order = Number(body.order_index)
      const expected = order === 1 ? 'type=column|elements=' : 'type=line|elements='
      return checkOk(expected, true, `Explanation ${order}`)
    },
    submit: () =>
      jsonResponse({
        ok: true,
        score: 600,
        accuracy: 0.5,
        stars: 1,
        correct_count: 1,
        total_items: 2,
        longest_streak: 1,
        passed: true,
        feedback: [
          {
            order_index: 3,
            correct: true,
            correct_answer: 'type=line|elements=',
            explanation_th: 'Third item explanation',
          },
          {
            order_index: 1,
            correct: false,
            correct_answer: 'type=pie|elements=legend',
            explanation_th: 'First item explanation',
          },
        ],
        best: { score: 600, stars: 1, is_personal_best: true },
        reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
      }),
  })
  const { container } = renderPlayer(chartStart({ items: [chartItem(1), chartItem(3)] }))
  clickStart(container)
  chartAnswer(container, 'column')
  clickCheck(container)
  await waitForFeedback(container)
  clickNext(container)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe('3')
  })
  chartAnswer(container, 'line')
  clickCheck(container)
  await waitForFeedback(container)
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
  await waitForPhase(container, 'result')
  const checkCalls = callsFor(fetchMock, '/api/games/check')
  expect(checkCalls.map((call) => callBody(call).order_index)).toEqual([1, 3])
  const submitBody = callBody(callsFor(fetchMock, '/api/games/submit')[0])
  expect(submitBody.answers).toEqual({ '1': 'type=column|elements=', '3': 'type=line|elements=' })
  const reviews = Array.from(container.querySelectorAll('[data-ppg-review-item]'))
  expect(reviews.map((node) => node.getAttribute('data-ppg-review-item'))).toEqual(['1', '3'])
  expect(reviews[0].textContent).toContain(fill(text('questionOf'), { current: '1', total: '2' }))
  expect(reviews[0].textContent).toContain('Prompt 1')
  expect(reviews[0].textContent).toContain('Pie chart')
  expect(reviews[0].textContent).toContain('Legend')
  expect(reviews[1].textContent).toContain(fill(text('questionOf'), { current: '2', total: '2' }))
  expect(reviews[1].textContent).toContain('Prompt 3')
  expect(reviews[1].textContent).toContain('Line chart')
  expect(reviews[1].textContent).not.toContain(fill(text('questionOf'), { current: '3', total: '2' }))
})

test('double submit is blocked while the request is in flight', async () => {
  let resolveSubmit: (value: unknown) => void = () => undefined
  const pending = new Promise((resolve) => {
    resolveSubmit = resolve
  })
  const fetchMock = apiMock({
    check: () => checkOk('type=column|elements=', true),
    submit: () => pending,
  })
  const { container } = renderPlayer(chartStart())
  clickStart(container)
  chartAnswer(container, 'column')
  clickCheck(container)
  await waitForFeedback(container)

  const submit = container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')!
  fireEvent.click(submit)
  fireEvent.click(submit)
  expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(1)
  expect(submit.disabled).toBe(true)
  expect(submit.getAttribute('aria-busy')).toBe('true')
  expect(submit.textContent).toBe(text('submitting'))
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(text('submitting'))
  expect(
    Array.from(container.querySelectorAll<HTMLButtonElement>('[data-ppg-chart-type]')).every(
      (button) => button.disabled,
    ),
  ).toBe(true)
  expect(document.activeElement?.textContent).toBe(text('feedbackCorrectTitle'))

  resolveSubmit({
    ok: true,
    status: 200,
    json: async () => ({
      ok: true,
      score: 1000,
      accuracy: 1,
      stars: 3,
      correct_count: 1,
      total_items: 1,
      longest_streak: 1,
      passed: true,
      feedback: [
        { order_index: 1, correct: true, correct_answer: 'type=column|elements=', explanation_th: 'ok' },
      ],
      best: { score: 1000, stars: 3, is_personal_best: true },
      reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
    }),
  })
  await waitForPhase(container, 'result')
  expect(container.querySelector('[data-ppg-game-score]')?.getAttribute('data-ppg-game-score')).toBe('1000')
})

test('mode radiogroup has roving tabIndex and Arrow/Home/End keyboard selection with Arcade Rush first by default', () => {
  const { container } = renderPlayer(chartStart())
  const practice = container.querySelector<HTMLButtonElement>(
    '[data-ppg-game-mode-option="practice"]',
  )!
  const challenge = container.querySelector<HTMLButtonElement>(
    '[data-ppg-game-mode-option="challenge"]',
  )!
  const group = container.querySelector<HTMLElement>('[role="radiogroup"]')!
  expect(group.getAttribute('aria-labelledby')).toBe('ppg-game-mode-label')
  expect(group.querySelectorAll('[role="radio"]')).toHaveLength(2)
  expect(challenge.getAttribute('aria-checked')).toBe('true')
  expect(challenge.tabIndex).toBe(0)
  expect(practice.getAttribute('aria-checked')).toBe('false')
  expect(practice.tabIndex).toBe(-1)

  challenge.focus()
  fireEvent.keyDown(challenge, { key: 'ArrowRight' })
  expect(practice.getAttribute('aria-checked')).toBe('true')
  expect(challenge.getAttribute('aria-checked')).toBe('false')
  expect(practice.tabIndex).toBe(0)
  expect(challenge.tabIndex).toBe(-1)
  expect(document.activeElement).toBe(practice)
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    fill(text('modeSelectedLive'), { mode: text('modePractice') }),
  )

  fireEvent.keyDown(practice, { key: 'ArrowLeft' })
  expect(challenge.getAttribute('aria-checked')).toBe('true')
  expect(document.activeElement).toBe(challenge)

  fireEvent.keyDown(challenge, { key: 'ArrowDown' })
  expect(practice.getAttribute('aria-checked')).toBe('true')
  fireEvent.keyDown(practice, { key: 'ArrowUp' })
  expect(challenge.getAttribute('aria-checked')).toBe('true')

  fireEvent.keyDown(challenge, { key: 'End' })
  expect(practice.getAttribute('aria-checked')).toBe('true')
  expect(document.activeElement).toBe(practice)
  fireEvent.keyDown(practice, { key: 'Home' })
  expect(challenge.getAttribute('aria-checked')).toBe('true')
  expect(document.activeElement).toBe(challenge)

  // Non-navigation keys do not change the selection.
  fireEvent.keyDown(challenge, { key: 'a' })
  expect(challenge.getAttribute('aria-checked')).toBe('true')
})

test('result replay mode picker defaults to the played mode and replays in the chosen mode', async () => {
  const passedResult: GameSubmitOk = {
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
        correct_answer: 'type=column|elements=',
        explanation_th: 'Explanation for item 1',
      },
    ],
    best: { score: 1000, stars: 3, is_personal_best: true },
    reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
  }
  const fetchMock = apiMock({
    check: () => checkOk('type=column|elements=', true),
    submit: () => jsonResponse(passedResult),
  })
  const { container } = renderPlayer(chartStart())
  clickStart(container, 'challenge')
  chartAnswer(container, 'column')
  clickCheck(container)
  await waitForFeedback(container)
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
  await waitForPhase(container, 'result')

  const group = container.querySelector<HTMLElement>('[data-ppg-game-mode-group="replay"]')!
  expect(group).toBeTruthy()
  expect(group.getAttribute('aria-labelledby')).toBe('ppg-game-replay-mode-label')
  expect(container.querySelector('#ppg-game-replay-mode-label')?.textContent).toBe(
    text('replayModeLabel'),
  )
  const practice = group.querySelector<HTMLButtonElement>(
    '[data-ppg-game-replay-mode-option="practice"]',
  )!
  const challenge = group.querySelector<HTMLButtonElement>(
    '[data-ppg-game-replay-mode-option="challenge"]',
  )!
  expect(challenge.getAttribute('aria-checked')).toBe('true')
  expect(practice.getAttribute('aria-checked')).toBe('false')
  expect(challenge.tabIndex).toBe(0)
  expect(practice.tabIndex).toBe(-1)
  expect(container.querySelector('[data-ppg-game-replay]')?.getAttribute('data-ppg-game-replay-mode')).toBe(
    'challenge',
  )
  // The result label keeps describing the mode that was actually played.
  expect(container.querySelector('[data-ppg-game-result-mode]')?.getAttribute('data-ppg-game-result-mode')).toBe(
    'challenge',
  )
  expect(container.querySelector('[data-ppg-game-result-mode-label]')?.textContent).toContain(
    text('modeChallenge'),
  )

  // Selecting Practice for the replay does not rewrite the played result.
  fireEvent.click(practice)
  expect(practice.getAttribute('aria-checked')).toBe('true')
  expect(challenge.getAttribute('aria-checked')).toBe('false')
  expect(practice.tabIndex).toBe(0)
  expect(container.querySelector('[data-ppg-game-replay]')?.getAttribute('data-ppg-game-replay-mode')).toBe(
    'practice',
  )
  expect(container.querySelector('[data-ppg-game-result-mode]')?.getAttribute('data-ppg-game-result-mode')).toBe(
    'challenge',
  )
  expect(container.querySelector('[data-ppg-game-result-mode-label]')?.textContent).toContain(
    text('modeChallenge'),
  )
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    fill(text('modeSelectedLive'), { mode: text('modePractice') }),
  )

  // Keyboard on the compact replay radiogroup works the same way.
  practice.focus()
  fireEvent.keyDown(practice, { key: 'ArrowRight' })
  expect(challenge.getAttribute('aria-checked')).toBe('true')
  expect(document.activeElement).toBe(challenge)
  fireEvent.keyDown(challenge, { key: 'Home' })
  expect(challenge.getAttribute('aria-checked')).toBe('true')
  expect(document.activeElement).toBe(challenge)
  fireEvent.keyDown(challenge, { key: 'ArrowLeft' })
  expect(practice.getAttribute('aria-checked')).toBe('true')
  expect(document.activeElement).toBe(practice)

  // Replay starts immediately in the chosen practice mode.
  clickReplay(container)
  expect(container.querySelector('[data-ppg-game-player]')?.getAttribute('data-ppg-game-mode')).toBe(
    'practice',
  )
  expect(container.querySelector('[data-ppg-game-timer]')?.getAttribute('data-ppg-game-timer-kind')).toBe(
    'practice',
  )
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe(
    'round',
  )

  chartAnswer(container, 'column')
  clickCheck(container)
  await waitForFeedback(container)
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
  await waitForPhase(container, 'result')
  const bodies = callsFor(fetchMock, '/api/games/submit').map(callBody)
  expect(bodies).toHaveLength(2)
  expect(bodies[0].mode).toBe('challenge')
  expect(bodies[1].mode).toBe('practice')
})

test('Arcade Rush heartbreak by timeout auto-finishes with placeholders, announces once and retries with the same answers', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(3_000_000)
  let resolveFirst: (value: unknown) => void = () => undefined
  let resolveSecond: (value: unknown) => void = () => undefined
  const firstPending = new Promise((resolve) => {
    resolveFirst = resolve
  })
  const secondPending = new Promise((resolve) => {
    resolveSecond = resolve
  })
  const failedSlideResult: GameSubmitOk = {
    ok: true,
    score: 550,
    accuracy: 0,
    stars: 1,
    correct_count: 0,
    total_items: 4,
    longest_streak: 0,
    passed: false,
    feedback: [1, 2, 3, 4].map((order_index) => ({
      order_index,
      correct: false,
      correct_answer: order_index === 1 ? 'z1=b|z2=a' : 'z1=e|z2=d',
      explanation_th: `Explanation ${order_index}`,
    })),
    best: { score: 550, stars: 1, is_personal_best: true },
    reward: { xp_awarded: 0, daily_xp: 10, daily_cap: 50, reason: 'not_cleared' },
  }
  let submitCount = 0
  const fetchMock = apiMock({
    check: (body) => {
      const order = Number(body.order_index)
      return checkOk('z1=b|z2=a', order === 1, `Explanation ${order}`)
    },
    submit: () => {
      submitCount += 1
      return submitCount === 1 ? firstPending : secondPending
    },
  })
  const { container } = renderPlayer(
    slideStart({ items: [slideItem(1), slideItem(2), slideItem(3), slideItem(4)] }),
  )
  clickStart(container, 'challenge')

  // Mission 1 correct (hearts stay 3).
  slideAssign(container, 'b', 'z1')
  slideAssign(container, 'a', 'z2')
  clickCheck(container)
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-feedback]')?.getAttribute('data-ppg-game-feedback-correct')).toBe(
    'true',
  )
  clickNext(container)
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe('2')

  // Missions 2 and 3 wrong: hearts drop to 1, the run continues.
  for (const order of [2, 3]) {
    slideAssign(container, 'c', 'z1')
    slideAssign(container, 'd', 'z2')
    clickCheck(container)
    await settleMicrotasks()
    expect(container.querySelector('[data-ppg-game-feedback]')?.getAttribute('data-ppg-game-feedback-correct')).toBe(
      'false',
    )
    expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe(
      String(4 - order),
    )
    clickNext(container)
    await settleMicrotasks()
  }
  expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe('4')
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('1')

  // Mission 4 times out unreached: the last heart drains and the run auto-finishes.
  act(() => {
    vi.advanceTimersByTime(15_000)
  })
  await settleMicrotasks()
  expect(callsFor(fetchMock, '/api/games/check')).toHaveLength(3)
  expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(1)
  const expectedLive = `${text('autoFinishHearts')} ${text('submitting')}`
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(expectedLive)
  const expectedAnswers = {
    '1': 'z1=b|z2=a',
    '2': 'z1=c|z2=d',
    '3': 'z1=c|z2=d',
    '4': 'z1=__wrong|z2=__wrong',
  }
  expect(callBody(callsFor(fetchMock, '/api/games/submit')[0])).toEqual({
    game_key: 'chapter-04-text-doctor',
    answers: expectedAnswers,
    mode: 'challenge',
    duration_ms: 15_000,
  })
  expect(container.querySelector('[data-ppg-game-auto-finish]')?.getAttribute('data-ppg-game-auto-finish')).toBe(
    'hearts',
  )

  // First submit fails with a Thai not-configured error; retry keeps the run.
  resolveFirst({
    ok: false,
    status: 503,
    json: async () => ({ ok: false, detail: 'not-configured' }),
  })
  await settleMicrotasks()
  const alert = container.querySelector('[data-ppg-game-error]')
  expect(alert?.getAttribute('data-ppg-game-error')).toBe('notConfigured')
  expect(alert?.getAttribute('data-ppg-game-error-scope')).toBe('submit')
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe('')
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('round')

  fireEvent.click(container.querySelector('[data-ppg-game-retry]')!)
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(expectedLive)
  expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(2)
  expect(callBody(callsFor(fetchMock, '/api/games/submit')[1])).toEqual({
    game_key: 'chapter-04-text-doctor',
    answers: expectedAnswers,
    mode: 'challenge',
    duration_ms: 15_000,
  })

  resolveSecond({ ok: true, status: 200, json: async () => failedSlideResult })
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  expect(container.querySelector('[data-ppg-game-auto-finish]')?.getAttribute('data-ppg-game-auto-finish')).toBe(
    'hearts',
  )
  expect(container.querySelector('[data-ppg-game-auto-note]')?.textContent).toBe(text('resultAutoFinishHearts'))
  expect(container.querySelector('[data-ppg-mascot-mood="lose"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-game-confetti]')).toBeNull()
  const review4 = container.querySelector('[data-ppg-review-item="4"]')!
  expect(review4.getAttribute('data-ppg-review-timed-out')).toBe('true')
  expect(review4.getAttribute('data-ppg-review-heartbreak')).toBeNull()
  expect(review4.textContent).toContain(text('timeoutAnswer'))
  expect(review4.textContent).not.toContain(text('unknownAnswer'))
  expect(review4.textContent).not.toContain(text('heartbreakAnswer'))
  expect(review4.textContent).not.toContain('__wrong')
})

test('timer expiry while a check is in flight waits for the check; a correct result is kept and the next mission resets the clock', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(5_000_000)
  let resolveCheck: (value: unknown) => void = () => undefined
  const pendingCheck = new Promise((resolve) => {
    resolveCheck = resolve
  })
  let submitBody: JsonBody | null = null
  const fetchMock = apiMock({
    check: () => pendingCheck,
    submit: (body) => {
      submitBody = body
      return jsonResponse({
        ok: true,
        score: 600,
        accuracy: 0.5,
        stars: 1,
        correct_count: 1,
        total_items: 2,
        longest_streak: 1,
        passed: true,
        feedback: [
          { order_index: 1, correct: true, correct_answer: 'z1=b|z2=a', explanation_th: 'Because B and A are right' },
          { order_index: 2, correct: false, correct_answer: 'z1=e|z2=d', explanation_th: 'Because E and D are right' },
        ],
        best: { score: 600, stars: 1, is_personal_best: true },
        reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
      })
    },
  })
  const { container } = renderPlayer(slideStart())
  clickStart(container, 'challenge')
  // Start the check late enough that its 9s request ceiling is still ahead
  // when the mission clock expires (10s elapsed, 5s left).
  act(() => {
    vi.advanceTimersByTime(10_000)
  })
  slideAssign(container, 'b', 'z1')
  slideAssign(container, 'a', 'z2')
  clickCheck(container)
  expect(callsFor(fetchMock, '/api/games/check')).toHaveLength(1)

  // The 15s mission tick fires while the check is still pending: no premature
  // timeout or submit, and no timeout feedback yet (grace window is open).
  act(() => {
    vi.advanceTimersByTime(5_000)
  })
  await settleMicrotasks()
  expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(0)
  expect(container.querySelector('[data-ppg-game-feedback]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('round')

  // The in-flight check resolves correct: its server result stays authoritative.
  resolveCheck({
    ok: true,
    status: 200,
    json: async () => ({
      ok: true,
      correct: true,
      correct_answer: 'z1=b|z2=a',
      explanation_th: 'Because B and A are right',
    }),
  })
  await settleMicrotasks()
  const feedback = container.querySelector('[data-ppg-game-feedback]')!
  expect(feedback.getAttribute('data-ppg-game-feedback-correct')).toBe('true')
  expect(feedback.getAttribute('data-ppg-game-feedback-timeout')).toBeNull()
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('3')
  expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(0)
  expect(callsFor(fetchMock, '/api/games/check')).toHaveLength(1)

  // Next mission resets the clock; letting mission 2 expire times it out.
  clickNext(container)
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe('2')
  expect(container.querySelector('[data-ppg-game-timer]')?.getAttribute('data-ppg-game-timer')).toBe('15')
  act(() => {
    vi.advanceTimersByTime(15_000)
  })
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-feedback]')?.getAttribute('data-ppg-game-feedback-timeout')).toBe(
    'true',
  )
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('2')
  clickNext(container)
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  expect(submitBody).toEqual({
    game_key: 'chapter-04-text-doctor',
    answers: { '1': 'z1=b|z2=a', '2': 'z1=__wrong|z2=__wrong' },
    mode: 'challenge',
    duration_ms: 30_000,
  })
  expect(container.querySelector('[data-ppg-game-auto-finish]')).toBeNull()
  expect(container.querySelector('[data-ppg-mascot-mood="win"]')).toBeTruthy()
  const review1 = container.querySelector('[data-ppg-review-item="1"]')!
  expect(review1.textContent).toContain('Tool B')
  const review2 = container.querySelector('[data-ppg-review-item="2"]')!
  expect(review2.getAttribute('data-ppg-review-timed-out')).toBe('true')
  expect(review2.textContent).toContain(text('timeoutAnswer'))
  expect(review2.textContent).not.toContain(text('unknownAnswer'))
})

test('a wrong check resolving on the expiry tick is kept; the next mission times out separately', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(6_000_000)
  let resolveCheck: (value: unknown) => void = () => undefined
  const pendingCheck = new Promise((resolve) => {
    resolveCheck = resolve
  })
  const fetchMock = apiMock({
    check: () => pendingCheck,
    submit: () =>
      jsonResponse({
        ok: true,
        score: 200,
        accuracy: 0,
        stars: 1,
        correct_count: 0,
        total_items: 2,
        longest_streak: 0,
        passed: false,
        feedback: [
          { order_index: 1, correct: false, correct_answer: 'z1=e|z2=d', explanation_th: 'Explanation 1' },
          { order_index: 2, correct: false, correct_answer: 'z1=e|z2=d', explanation_th: 'Explanation 2' },
        ],
        best: { score: 200, stars: 1, is_personal_best: true },
        reward: { xp_awarded: 0, daily_xp: 10, daily_cap: 50, reason: 'not_cleared' },
      }),
  })
  const { container } = renderPlayer(slideStart())
  clickStart(container, 'challenge')
  // Check starts at 10s elapsed so the 9s request ceiling (19s) is past expiry.
  act(() => {
    vi.advanceTimersByTime(10_000)
  })
  slideAssign(container, 'b', 'z1')
  slideAssign(container, 'a', 'z2')
  clickCheck(container)
  act(() => {
    vi.advanceTimersByTime(4_000)
  })
  await settleMicrotasks()
  expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(0)
  expect(container.querySelector('[data-ppg-game-timer]')?.getAttribute('data-ppg-game-timer')).toBe('1')

  // Resolve the check wrong and fire the 15s tick together: the checked answer
  // must survive (no second timeout heart loss for the same mission).
  act(() => {
    resolveCheck({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        correct: false,
        correct_answer: 'z1=e|z2=d',
        explanation_th: 'Because E and D are right',
      }),
    })
    vi.advanceTimersByTime(1_000)
  })
  await settleMicrotasks()
  const feedback = container.querySelector('[data-ppg-game-feedback]')!
  expect(feedback.getAttribute('data-ppg-game-feedback-correct')).toBe('false')
  expect(feedback.getAttribute('data-ppg-game-feedback-timeout')).toBeNull()
  expect(feedback.textContent).toContain('Because E and D are right')
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('2')
  expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(0)
  expect(callsFor(fetchMock, '/api/games/check')).toHaveLength(1)

  clickNext(container)
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe('2')
  act(() => {
    vi.advanceTimersByTime(15_000)
  })
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-feedback]')?.getAttribute('data-ppg-game-feedback-timeout')).toBe(
    'true',
  )
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('1')
  clickNext(container)
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  expect(callBody(callsFor(fetchMock, '/api/games/submit')[0]).answers).toEqual({
    '1': 'z1=b|z2=a',
    '2': 'z1=__wrong|z2=__wrong',
  })
  expect(container.querySelector('[data-ppg-game-auto-finish]')).toBeNull()
  const review1 = container.querySelector('[data-ppg-review-item="1"]')!
  expect(review1.textContent).toContain('Tool B')
  expect(review1.textContent).toContain('Tool E')
  expect(review1.textContent).not.toContain('z1=b')
})

test('a check failing after the mission clock expired falls through to the timeout instead of a retry dead end', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(7_000_000)
  let rejectCheck: (reason?: unknown) => void = () => undefined
  const pendingCheck = new Promise((_, reject) => {
    rejectCheck = reject
  })
  const fetchMock = apiMock({
    check: () => pendingCheck,
    submit: () => ({} as never),
  })
  const { container } = renderPlayer(slideStart())
  clickStart(container, 'challenge')
  act(() => {
    vi.advanceTimersByTime(10_000)
  })
  slideAssign(container, 'b', 'z1')
  slideAssign(container, 'a', 'z2')
  clickCheck(container)
  act(() => {
    vi.advanceTimersByTime(5_000)
  })
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-feedback]')).toBeNull()
  expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(0)

  rejectCheck(new Error('socket hang up'))
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-error]')).toBeNull()
  const feedback = container.querySelector('[data-ppg-game-feedback]')!
  expect(feedback.getAttribute('data-ppg-game-feedback-timeout')).toBe('true')
  expect(feedback.getAttribute('data-ppg-game-feedback-correct')).toBe('false')
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('2')
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    `${fill(text('checkLiveTimeout'), { current: 1, total: 2, hearts: 2 })} ${battleEnemyAttack(2)}`,
  )
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('round')
})

test('a check response resolving after unmount is ignored and creates no audio', async () => {
  FakeAudioContext.instances = []
  ;(window as unknown as { AudioContext?: unknown }).AudioContext = FakeAudioContext
  let resolveCheck: (value: unknown) => void = () => undefined
  const pendingCheck = new Promise((resolve) => {
    resolveCheck = resolve
  })
  const fetchMock = apiMock({
    check: () => pendingCheck,
    submit: () => ({} as never),
  })
  const { container, unmount } = renderPlayer(chartStart())
  clickStart(container)
  chartAnswer(container, 'column')
  clickCheck(container)
  const checkCall = callsFor(fetchMock, '/api/games/check')[0]
  const signal = (checkCall[1] as RequestInit | undefined)?.signal
  expect(signal).toBeTruthy()
  const baseline = FakeAudioContext.instances[0].oscillators.length

  unmount()
  expect(signal?.aborted).toBe(true)
  expect(FakeAudioContext.instances[0].close).toHaveBeenCalled()
  resolveCheck({
    ok: true,
    status: 200,
    json: async () => ({
      ok: true,
      correct: true,
      correct_answer: 'type=column|elements=',
      explanation_th: 'ok',
    }),
  })
  await settleMicrotasks()
  expect(FakeAudioContext.instances).toHaveLength(1)
  expect(FakeAudioContext.instances[0].oscillators.length).toBe(baseline)
  expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(0)
})

test('a submit response resolving after unmount is ignored and creates no audio', async () => {
  FakeAudioContext.instances = []
  ;(window as unknown as { AudioContext?: unknown }).AudioContext = FakeAudioContext
  let resolveSubmit: (value: unknown) => void = () => undefined
  const pendingSubmit = new Promise((resolve) => {
    resolveSubmit = resolve
  })
  const fetchMock = apiMock({
    check: () => checkOk('type=column|elements=', true),
    submit: () => pendingSubmit,
  })
  const { container, unmount } = renderPlayer(chartStart())
  clickStart(container)
  chartAnswer(container, 'column')
  clickCheck(container)
  await waitForFeedback(container)
  const baseline = FakeAudioContext.instances[0].oscillators.length
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
  const submitCall = callsFor(fetchMock, '/api/games/submit')[0]
  const signal = (submitCall[1] as RequestInit | undefined)?.signal
  expect(signal).toBeTruthy()

  unmount()
  expect(signal?.aborted).toBe(true)
  expect(FakeAudioContext.instances[0].close).toHaveBeenCalled()
  resolveSubmit({
    ok: true,
    status: 200,
    json: async () => ({
      ok: true,
      score: 1000,
      accuracy: 1,
      stars: 3,
      correct_count: 1,
      total_items: 1,
      longest_streak: 1,
      passed: true,
      feedback: [
        { order_index: 1, correct: true, correct_answer: 'type=column|elements=', explanation_th: 'ok' },
      ],
      best: { score: 1000, stars: 3, is_personal_best: true },
      reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
    }),
  })
  await settleMicrotasks()
  expect(FakeAudioContext.instances).toHaveLength(1)
  expect(FakeAudioContext.instances[0].oscillators.length).toBe(baseline)
})

test('per-template themed screens expose theme attrs, theme labels and READY/GO wave presentation', () => {
  const cases: Array<{ start: GameStartOk; template: string; themeKey: string }> = [
    { start: slideStart(), template: 'slide_clinic', themeKey: 'themeSlideClinic' },
    { start: chartStart(), template: 'chart_lab', themeKey: 'themeChartLab' },
    { start: stageStart(), template: 'stage_cue', themeKey: 'themeStageCue' },
  ]
  for (const entry of cases) {
    const { container, unmount } = renderPlayer(entry.start)
    expect(container.querySelector('[data-ppg-game-player]')?.getAttribute('data-ppg-game-theme')).toBe(
      entry.template,
    )
    expect(container.querySelector('[data-ppg-game-template]')?.getAttribute('data-ppg-game-template')).toBe(
      entry.template,
    )
    clickStart(container, 'practice', { keepReady: true })
    const round = container.querySelector('[data-ppg-game-round]')
    expect(round?.getAttribute('data-ppg-game-theme')).toBe(entry.template)
    expect(round?.getAttribute('data-ppg-game-fever')).toBe('false')
    expect(round?.getAttribute('data-ppg-game-fx')).toBeNull()
    expect(round?.getAttribute('data-ppg-game-shake')).toBeNull()
    expect(
      container.querySelector('[data-ppg-game-theme-fx]')?.getAttribute('data-ppg-game-theme-fx'),
    ).toBe(entry.template)
    expect(container.querySelector('[data-ppg-game-theme-tag]')?.getAttribute('data-ppg-game-theme-tag')).toBe(
      entry.template,
    )
    expect(container.querySelector('[data-ppg-game-theme-tag]')?.textContent).toBe(text(entry.themeKey))
    expect(container.querySelector('[data-ppg-game-mission]')?.getAttribute('data-ppg-game-wave')).toBe('1')
    expect(container.querySelector('[data-ppg-game-wave-tag]')?.textContent).toBe(
      fill(text('missionTag'), { current: 1 }),
    )
    const ready = container.querySelector('[data-ppg-game-ready="true"]')
    expect(ready).toBeTruthy()
    expect(ready?.textContent).toContain(text('ready'))
    expect(ready?.textContent).toContain(text('go'))
    unmount()
  }
})

test('Arcade Rush Combo Fever turns on at a 3-mission streak, drives the HUD/mascot/fx, and resets with hurt feedback when the combo breaks', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(8_000_000)
  FakeAudioContext.instances = []
  ;(window as unknown as { AudioContext?: unknown }).AudioContext = FakeAudioContext
  const fetchMock = apiMock({
    check: (body) => {
      const order = Number(body.order_index)
      return checkOk('type=pie|elements=legend', order <= 3, `Explanation ${order}`)
    },
    submit: () => ({} as never),
  })
  const { container } = renderPlayer(chartStart({ items: [chartItem(1), chartItem(2), chartItem(3), chartItem(4)] }))
  clickStart(container, 'challenge')
  const root = () => container.querySelector('[data-ppg-game-player]')!
  const hud = () => container.querySelector('[data-ppg-game-hud]')!
  const runCorrect = async (order: number) => {
    chartAnswer(container, 'column')
    clickCheck(container)
    await settleMicrotasks()
    expect(container.querySelector('[data-ppg-game-feedback]')?.getAttribute('data-ppg-game-feedback-correct')).toBe(
      'true',
    )
    expect(container.querySelector('[data-ppg-game-combo]')?.getAttribute('data-ppg-game-combo')).toBe(String(order))
  }

  await runCorrect(1)
  expect(root().getAttribute('data-ppg-game-fx')).toBe('correct')
  expect(container.querySelector('[data-ppg-game-round]')?.getAttribute('data-ppg-game-fx')).toBe('correct')
  expect(container.querySelector('[data-ppg-game-round]')?.getAttribute('data-ppg-game-shake')).toBeNull()
  expect(container.querySelector('[data-ppg-game-fx-layer="correct"]')).toBeTruthy()
  expect(container.querySelectorAll('.ppg-game-spark')).toHaveLength(10)
  expect(container.querySelector('[data-ppg-game-fever]')?.getAttribute('data-ppg-game-fever')).toBe('false')
  expect(container.querySelector('[data-ppg-game-fever-badge]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-fever-banner]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    `${fill(text('checkLiveCorrect'), { current: 1, total: 4, combo: 1 })} ${battleAttack('enemyChartName', 75)}`,
  )

  // Advancing clears the previous screen feedback and resets the mission wave.
  clickNext(container)
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe('2')
  expect(root().getAttribute('data-ppg-game-fx')).toBeNull()
  expect(container.querySelector('[data-ppg-game-fx-layer]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-mission]')?.getAttribute('data-ppg-game-wave')).toBe('2')

  await runCorrect(2)
  expect(container.querySelector('[data-ppg-game-fever]')?.getAttribute('data-ppg-game-fever')).toBe('false')
  expect(container.querySelector('[data-ppg-game-fever-badge]')).toBeNull()
  clickNext(container)
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe('3')

  // Third correct in a row: FEVER.
  await runCorrect(3)
  expect(root().getAttribute('data-ppg-game-fever')).toBe('true')
  expect(hud().getAttribute('data-ppg-game-fever')).toBe('true')
  expect(container.querySelector('[data-ppg-game-combo]')?.getAttribute('data-ppg-game-combo-fever')).toBe('true')
  expect(container.querySelector('[data-ppg-game-combo]')?.getAttribute('aria-label')).toBe(
    fill(text('comboAria'), { count: 3 }),
  )
  const badge = container.querySelector('[data-ppg-game-fever-badge="true"]')
  expect(badge).toBeTruthy()
  expect(badge?.textContent).toBe(text('feverBadge'))
  expect(badge?.getAttribute('aria-label')).toBe(fill(text('feverAria'), { count: 3 }))
  const banner = container.querySelector('[data-ppg-game-fever-banner="true"]')
  expect(banner).toBeTruthy()
  expect(banner?.textContent).toContain(text('feverTitle'))
  expect(banner?.textContent).toContain(fill(text('feverDesc'), { count: 3 }))
  expect(banner?.querySelector('[data-ppg-mascot-mood="happy"]')).toBeTruthy()
  expect(banner?.querySelector('[data-ppg-mascot-bubble]')?.textContent).toBe(text('feverMascot'))
  expect(container.querySelectorAll('.ppg-game-fever-spark')).toHaveLength(10)
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    `${fill(text('checkLiveCorrect'), { current: 3, total: 4, combo: 3 })} ${text('feverStart')} ${battleAttack('enemyChartName', 25)}`,
  )
  // Fever sound is the last cue after the correct chime (ends at 1318.51Hz).
  const feverOscillators = FakeAudioContext.instances[0].oscillators
  expect(feverOscillators[feverOscillators.length - 1]?.frequency.value).toBe(1318.51)
  clickNext(container)
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe('4')
  // Fever persists into the next mission until the combo breaks.
  expect(container.querySelector('[data-ppg-game-fever-badge="true"]')).toBeTruthy()

  // Fourth wrong: combo resets, fever ends, screen shakes, a heart is lost.
  chartAnswer(container, 'line')
  clickCheck(container)
  await settleMicrotasks()
  const feedback = container.querySelector('[data-ppg-game-feedback]')!
  expect(feedback.getAttribute('data-ppg-game-feedback-correct')).toBe('false')
  expect(feedback.getAttribute('data-ppg-game-heart-lost')).toBe('true')
  expect(feedback.textContent).toContain(text('heartLost'))
  expect(container.querySelector('[data-ppg-game-combo]')?.getAttribute('data-ppg-game-combo')).toBe('0')
  expect(container.querySelector('[data-ppg-game-combo]')?.getAttribute('data-ppg-game-combo-fever')).toBe('false')
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('2')
  expect(root().getAttribute('data-ppg-game-fever')).toBe('false')
  expect(hud().getAttribute('data-ppg-game-fever')).toBe('false')
  expect(container.querySelector('[data-ppg-game-fever-badge]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-fever-banner]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-fever-spark]')).toBeNull()
  expect(root().getAttribute('data-ppg-game-fx')).toBe('wrong')
  expect(container.querySelector('[data-ppg-game-round]')?.getAttribute('data-ppg-game-shake')).toBe('true')
  expect(container.querySelector('[data-ppg-game-fx-layer="wrong"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    `${fill(text('checkLiveWrong'), { current: 4, total: 4, hearts: 2 })} ${text('feverEnd')} ${battleEnemyAttack(2)}`,
  )
  // Wrong buzzer then the hurt tone (130.81Hz) played for the lost heart.
  const wrongOscillators = FakeAudioContext.instances[0].oscillators
  expect(wrongOscillators[wrongOscillators.length - 1]?.frequency.value).toBe(130.81)
  expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(0)
})

test('result arcade replay resets fever/hearts/timer and replaying in Training runs with no mission limit', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(4_000_000)
  const passedResult: GameSubmitOk = {
    ok: true,
    score: 1000,
    accuracy: 1,
    stars: 3,
    correct_count: 3,
    total_items: 3,
    longest_streak: 3,
    passed: true,
    feedback: [1, 2, 3].map((order_index) => ({
      order_index,
      correct: true,
      correct_answer: 'type=column|elements=',
      explanation_th: `Explanation ${order_index}`,
    })),
    best: { score: 1000, stars: 3, is_personal_best: true },
    reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
  }
  const fetchMock = apiMock({
    check: (body) => checkOk('type=column|elements=', Number(body.order_index) <= 3),
    submit: () => jsonResponse(passedResult),
  })
  const { container } = renderPlayer(
    chartStart({ items: [chartItem(1), chartItem(2), chartItem(3)] }),
  )
  clickStart(container, 'challenge')
  for (let order = 1; order <= 3; order += 1) {
    chartAnswer(container, 'column')
    clickCheck(container)
    await settleMicrotasks()
    expect(container.querySelector('[data-ppg-game-feedback]')?.getAttribute('data-ppg-game-feedback-correct')).toBe(
      'true',
    )
    if (order < 3) {
      clickNext(container)
      await settleMicrotasks()
    }
  }
  expect(container.querySelector('[data-ppg-game-fever-badge="true"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toContain(text('feverStart'))
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  expect(container.querySelector('[data-ppg-game-result-marquee="true"]')?.textContent).toBe(
    text('pressStartAgain'),
  )
  expect(container.querySelector('[data-ppg-game-replay]')?.textContent).toBe(text('replayArcade'))
  expect(container.querySelector('[data-ppg-game-replay-mode-option="challenge"]')?.getAttribute('aria-checked')).toBe(
    'true',
  )
  expect(container.querySelector('[data-ppg-game-fever]')).toBeNull()

  fireEvent.click(container.querySelector('[data-ppg-game-replay-mode-option="practice"]')!)
  expect(container.querySelector('[data-ppg-game-replay]')?.textContent).toBe(text('replayTraining'))
  clickReplay(container)
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('round')
  expect(container.querySelector('[data-ppg-game-player]')?.getAttribute('data-ppg-game-mode')).toBe('practice')
  expect(container.querySelector('[data-ppg-game-round]')?.getAttribute('data-ppg-game-fever')).toBe('false')
  expect(container.querySelector('[data-ppg-game-fever-badge]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('3')
  expect(container.querySelector('[data-ppg-game-combo]')?.getAttribute('data-ppg-game-combo')).toBe('0')
  expect(container.querySelector('[data-ppg-game-fx]')).toBeNull()
  const timer = container.querySelector('[data-ppg-game-timer]')
  expect(timer?.getAttribute('data-ppg-game-timer-kind')).toBe('practice')
  expect(timer?.getAttribute('data-ppg-game-timer')).toBe('0')
  expect(timer?.querySelector('[data-ppg-game-timer-ring]')).toBeNull()

  // Training keeps counting up well past 15s with no timeout and no extra submit.
  act(() => {
    vi.advanceTimersByTime(20_000)
  })
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('round')
  expect(container.querySelector('[data-ppg-game-feedback]')).toBeNull()
  expect(timer?.getAttribute('data-ppg-game-timer')).toBe('20')
  expect(timer?.textContent).toContain('00:20')
  expect(timer?.getAttribute('data-ppg-game-timer-low')).toBeNull()
  expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(1)
  expect(callsFor(fetchMock, '/api/games/check')).toHaveLength(3)
})

test('error copy keys stay present for submit errors', () => {
  expect(errors.unauthorized.length).toBeGreaterThan(0)
  expect(errors.gateClosed.length).toBeGreaterThan(0)
})

test('READY/GO gate lasts <=400ms, locks inputs/check and starts the 15s clock after GO', () => {
  vi.useFakeTimers()
  vi.setSystemTime(10_000_000)
  const fetchMock = apiMock({
    check: () => checkOk('type=column|elements=', true),
    submit: () => ({} as never),
  })
  const { container } = renderPlayer(chartStart())
  fireEvent.click(container.querySelector('[data-ppg-game-mode-option="challenge"]')!)
  fireEvent.click(container.querySelector('[data-ppg-game-start]')!)

  const ready = () => container.querySelector('[data-ppg-game-ready="true"]')
  const timer = () => container.querySelector('[data-ppg-game-timer]')
  const round = () => container.querySelector('[data-ppg-game-round]')
  expect(ready()).toBeTruthy()
  expect(timer()?.getAttribute('data-ppg-game-timer')).toBe('15')
  expect(round()?.getAttribute('data-ppg-game-paused')).toBe('true')
  expect(
    Array.from(container.querySelectorAll<HTMLButtonElement>('[data-ppg-chart-type]')).every(
      (button) => button.disabled,
    ),
  ).toBe(true)
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-check]')?.disabled).toBe(true)

  // Clicking an answer during READY/GO is ignored (disabled + handler guard).
  fireEvent.click(container.querySelector('[data-ppg-chart-type="column"]')!)
  expect(container.querySelector('[data-ppg-chart-type="column"]')?.getAttribute('aria-pressed')).toBe(
    'false',
  )

  // The 400ms fallback is still pending at 300ms; the clock has not started.
  act(() => {
    vi.advanceTimersByTime(300)
  })
  expect(ready()).toBeTruthy()
  expect(timer()?.getAttribute('data-ppg-game-timer')).toBe('15')
  expect(container.querySelector('[data-ppg-chart-type="column"]')?.getAttribute('aria-pressed')).toBe(
    'false',
  )

  // animationend on the GO word releases the gate early; full 15s starts now.
  fireEvent.animationEnd(container.querySelector('.ppg-game-ready-word--go')!)
  expect(ready()).toBeNull()
  expect(round()?.getAttribute('data-ppg-game-paused')).toBeNull()
  chartAnswer(container, 'column')
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-check]')?.disabled).toBe(false)

  act(() => {
    vi.advanceTimersByTime(1_000)
  })
  expect(timer()?.getAttribute('data-ppg-game-timer')).toBe('14')
  act(() => {
    vi.advanceTimersByTime(13_000)
  })
  expect(timer()?.getAttribute('data-ppg-game-timer')).toBe('1')
  expect(container.querySelector('[data-ppg-game-feedback]')).toBeNull()
  act(() => {
    vi.advanceTimersByTime(1_000)
  })
  expect(container.querySelector('[data-ppg-game-feedback]')?.getAttribute('data-ppg-game-feedback-timeout')).toBe(
    'true',
  )
  expect(callsFor(fetchMock, '/api/games/check')).toHaveLength(0)
})

test('a never-resolving check is aborted after the expiry grace and the timeout applies with timeout-heading focus', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(11_000_000)
  let resolveCheck: (value: unknown) => void = () => undefined
  const pendingCheck = new Promise((resolve) => {
    resolveCheck = resolve
  })
  const fetchMock = apiMock({
    check: () => pendingCheck,
    submit: () => ({} as never),
  })
  const { container } = renderPlayer(slideStart())
  clickStart(container, 'challenge')
  act(() => {
    vi.advanceTimersByTime(10_000)
  })
  slideAssign(container, 'b', 'z1')
  slideAssign(container, 'a', 'z2')
  clickCheck(container)
  const checkCall = callsFor(fetchMock, '/api/games/check')[0]
  const signal = (checkCall[1] as RequestInit | undefined)?.signal
  expect(signal?.aborted).toBe(false)

  // Expiry opens the short grace window: still checking, no timeout yet.
  act(() => {
    vi.advanceTimersByTime(5_000)
  })
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-feedback]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-check]')?.getAttribute('aria-busy')).toBe('true')

  // Grace elapsed: abort the hung check and apply the timeout immediately.
  act(() => {
    vi.advanceTimersByTime(1_500)
  })
  await settleMicrotasks()
  expect(signal?.aborted).toBe(true)
  const feedback = container.querySelector('[data-ppg-game-feedback]')!
  expect(feedback.getAttribute('data-ppg-game-feedback-timeout')).toBe('true')
  expect(feedback.getAttribute('data-ppg-game-feedback-correct')).toBe('false')
  expect(container.querySelector('[data-ppg-game-error]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-check]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('2')
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    `${fill(text('checkLiveTimeout'), { current: 1, total: 2, hearts: 2 })} ${battleEnemyAttack(2)}`,
  )
  expect(document.activeElement?.textContent).toBe(text('feedbackTimeoutTitle'))

  // A late resolution for the aborted request is ignored.
  resolveCheck({
    ok: true,
    status: 200,
    json: async () => ({
      ok: true,
      correct: true,
      correct_answer: 'z1=b|z2=a',
      explanation_th: 'Because B and A are right',
    }),
  })
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-feedback]')?.getAttribute('data-ppg-game-feedback-timeout')).toBe(
    'true',
  )
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('2')
  expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(0)
})

test('a check hanging past the request ceiling aborts into a retryable network error', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(12_000_000)
  let checkCalls = 0
  const fetchMock = apiMock({
    check: () => {
      checkCalls += 1
      if (checkCalls === 1) return new Promise(() => undefined)
      return checkOk('type=column|elements=', true)
    },
    submit: () => ({} as never),
  })
  const { container } = renderPlayer(chartStart())
  clickStart(container, 'challenge')
  chartAnswer(container, 'column')
  clickCheck(container)
  const firstSignal = (callsFor(fetchMock, '/api/games/check')[0][1] as RequestInit | undefined)?.signal

  act(() => {
    vi.advanceTimersByTime(8_999)
  })
  expect(container.querySelector('[data-ppg-game-error]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-check]')?.getAttribute('aria-busy')).toBe('true')

  act(() => {
    vi.advanceTimersByTime(1)
  })
  await settleMicrotasks()
  expect(firstSignal?.aborted).toBe(true)
  const alert = container.querySelector('[data-ppg-game-error]')!
  expect(alert.getAttribute('data-ppg-game-error')).toBe('network')
  expect(alert.getAttribute('data-ppg-game-error-scope')).toBe('check')
  expect(container.querySelector('[data-ppg-game-check]')?.getAttribute('aria-busy')).toBeNull()
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('3')

  // Retry sends the same answer and recovers.
  fireEvent.click(container.querySelector('[data-ppg-game-retry]')!)
  await settleMicrotasks()
  expect(callsFor(fetchMock, '/api/games/check')).toHaveLength(2)
  expect(container.querySelector('[data-ppg-game-feedback]')?.getAttribute('data-ppg-game-feedback-correct')).toBe(
    'true',
  )
})

test('a complete but unchecked answer times out, focuses the timeout heading and renders timeout review copy', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(13_000_000)
  let submitBody: JsonBody | null = null
  const fetchMock = apiMock({
    check: () => ({} as never),
    submit: (body) => {
      submitBody = body
      return jsonResponse({
        ok: true,
        score: 500,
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
            correct_answer: 'type=column|elements=',
            explanation_th: 'Because column',
          },
        ],
        best: { score: 500, stars: 1, is_personal_best: true },
        reward: { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'not_cleared' },
      })
    },
  })
  const { container } = renderPlayer(chartStart())
  clickStart(container, 'challenge')
  // The answer is complete but never checked: expiry still times the mission out.
  chartAnswer(container, 'column')
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-check]')?.disabled).toBe(false)
  act(() => {
    vi.advanceTimersByTime(15_000)
  })
  await settleMicrotasks()
  expect(callsFor(fetchMock, '/api/games/check')).toHaveLength(0)
  const feedback = container.querySelector('[data-ppg-game-feedback]')!
  expect(feedback.getAttribute('data-ppg-game-feedback-timeout')).toBe('true')
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('2')
  expect(container.querySelector('[data-ppg-game-timer]')?.getAttribute('data-ppg-game-timer')).toBe('0')
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    `${fill(text('checkLiveTimeout'), { current: 1, total: 1, hearts: 2 })} ${battleEnemyAttack(2)}`,
  )
  expect(document.activeElement?.textContent).toBe(text('feedbackTimeoutTitle'))

  clickNext(container)
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  expect(submitBody).toEqual({
    game_key: 'chapter-06-chart-match',
    answers: { '1': 'type=__wrong|elements=' },
    mode: 'challenge',
    duration_ms: 15_000,
  })
  const review = container.querySelector('[data-ppg-review-item="1"]')!
  expect(review.getAttribute('data-ppg-review-timed-out')).toBe('true')
  expect(review.textContent).toContain(text('timeoutAnswer'))
  expect(review.textContent).not.toContain(text('unknownAnswer'))
  expect(review.textContent).not.toContain('__wrong')
  expect(review.textContent).toContain('Column chart')
  expect(review.textContent).toContain('Because column')
})

test('a wrong check resolving within the expiry grace keeps heart-loss precedence and preserves the checked answer', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(14_000_000)
  let resolveThird: (value: unknown) => void = () => undefined
  const thirdPending = new Promise((resolve) => {
    resolveThird = resolve
  })
  let submitBody: JsonBody | null = null
  const fetchMock = apiMock({
    check: (body) => {
      if (Number(body.order_index) === 3) return thirdPending
      return checkOk('type=pie|elements=legend', false, `Explanation ${Number(body.order_index)}`)
    },
    submit: (body) => {
      submitBody = body
      return jsonResponse({
        ok: true,
        score: 200,
        accuracy: 0,
        stars: 1,
        correct_count: 0,
        total_items: 3,
        longest_streak: 0,
        passed: false,
        feedback: [1, 2, 3].map((order) => ({
          order_index: order,
          correct: false,
          correct_answer: 'type=pie|elements=legend',
          explanation_th: `Explanation ${order}`,
        })),
        best: { score: 200, stars: 1, is_personal_best: true },
        reward: { xp_awarded: 0, daily_xp: 10, daily_cap: 50, reason: 'not_cleared' },
      })
    },
  })
  const { container } = renderPlayer(chartStart({ items: [chartItem(1), chartItem(2), chartItem(3)] }))
  clickStart(container, 'challenge')

  for (const order of [1, 2]) {
    chartAnswer(container, 'line')
    clickCheck(container)
    await settleMicrotasks()
    expect(container.querySelector('[data-ppg-game-feedback]')?.getAttribute('data-ppg-game-feedback-correct')).toBe(
      'false',
    )
    expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe(
      String(3 - order),
    )
    clickNext(container)
    await settleMicrotasks()
    expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe(
      String(order + 1),
    )
  }
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('1')

  // Third mission: check starts at 10s and is still pending when the clock expires.
  act(() => {
    vi.advanceTimersByTime(10_000)
  })
  chartAnswer(container, 'column')
  clickCheck(container)
  act(() => {
    vi.advanceTimersByTime(5_000)
  })
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-feedback]')).toBeNull()

  // Wrong resolution inside the grace window: the check stays authoritative and
  // the last heart auto-finishes with hearts (not the deferred timeout).
  resolveThird({
    ok: true,
    status: 200,
    json: async () => ({
      ok: true,
      correct: false,
      correct_answer: 'type=pie|elements=legend',
      explanation_th: 'Explanation 3',
    }),
  })
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  expect(container.querySelector('[data-ppg-game-auto-finish]')?.getAttribute('data-ppg-game-auto-finish')).toBe(
    'hearts',
  )
  expect(container.querySelector('[data-ppg-game-auto-note]')?.textContent).toBe(text('resultAutoFinishHearts'))
  expect(container.querySelector('[data-ppg-game-hearts]')).toBeNull()
  expect(callsFor(fetchMock, '/api/games/check')).toHaveLength(3)
  expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(1)
  expect(submitBody).toEqual({
    game_key: 'chapter-06-chart-match',
    answers: {
      '1': 'type=line|elements=',
      '2': 'type=line|elements=',
      '3': 'type=column|elements=',
    },
    mode: 'challenge',
    duration_ms: 15_000,
  })
  const review3 = container.querySelector('[data-ppg-review-item="3"]')!
  expect(review3.getAttribute('data-ppg-review-timed-out')).toBeNull()
  expect(review3.textContent).toContain('Column chart')
  expect(review3.textContent).toContain('Pie chart')
  expect(review3.textContent).not.toContain(text('timeoutAnswer'))
})

test('Combo Fever ends with the fever-end announcement when the next mission times out', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(15_000_000)
  const fetchMock = apiMock({
    check: (body) =>
      checkOk('type=pie|elements=legend', Number(body.order_index) <= 3, `Explanation ${Number(body.order_index)}`),
    submit: () => ({} as never),
  })
  const { container } = renderPlayer(
    chartStart({ items: [chartItem(1), chartItem(2), chartItem(3), chartItem(4)] }),
  )
  clickStart(container, 'challenge')
  for (const order of [1, 2, 3]) {
    chartAnswer(container, 'column')
    clickCheck(container)
    await settleMicrotasks()
    expect(container.querySelector('[data-ppg-game-combo]')?.getAttribute('data-ppg-game-combo')).toBe(
      String(order),
    )
    if (order < 3) {
      clickNext(container)
      await settleMicrotasks()
      expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe(
        String(order + 1),
      )
    }
  }
  expect(container.querySelector('[data-ppg-game-fever-badge="true"]')).toBeTruthy()
  clickNext(container)
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe('4')
  expect(container.querySelector('[data-ppg-game-fever-badge="true"]')).toBeTruthy()

  act(() => {
    vi.advanceTimersByTime(15_000)
  })
  await settleMicrotasks()
  expect(callsFor(fetchMock, '/api/games/check')).toHaveLength(3)
  expect(container.querySelector('[data-ppg-game-feedback]')?.getAttribute('data-ppg-game-feedback-timeout')).toBe(
    'true',
  )
  expect(container.querySelector('[data-ppg-game-combo]')?.getAttribute('data-ppg-game-combo')).toBe('0')
  expect(container.querySelector('[data-ppg-game-combo]')?.getAttribute('data-ppg-game-combo-fever')).toBe('false')
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('2')
  expect(container.querySelector('[data-ppg-game-fever-badge]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-fever-banner]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-round]')?.getAttribute('data-ppg-game-fever')).toBe('false')
  expect(container.querySelector('[data-ppg-game-hud]')?.getAttribute('data-ppg-game-fever')).toBe('false')
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    `${fill(text('checkLiveTimeout'), { current: 4, total: 4, hearts: 2 })} ${text('feverEnd')} ${battleEnemyAttack(2)}`,
  )
})

test('low-time hurry cue and live announcement fire once per mission and reset on the next mission', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(16_000_000)
  FakeAudioContext.instances = []
  ;(window as unknown as { AudioContext?: unknown }).AudioContext = FakeAudioContext
  apiMock({
    check: (body) =>
      checkOk('z1=b|z2=a', Number(body.order_index) === 1, `Explanation ${Number(body.order_index)}`),
    submit: () => ({} as never),
  })
  const { container } = renderPlayer(slideStart())
  clickStart(container, 'challenge')
  const oscillators = () => FakeAudioContext.instances[0].oscillators.length
  const baseline = oscillators()
  act(() => {
    vi.advanceTimersByTime(10_000)
  })
  expect(container.querySelector('[data-ppg-game-timer]')?.getAttribute('data-ppg-game-timer')).toBe('5')
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    fill(text('timerLowLive'), { time: 5 }),
  )
  const afterHurry = oscillators()
  expect(afterHurry).toBeGreaterThan(baseline)

  // Further low-time ticks do not re-announce or replay the hurry cue.
  act(() => {
    vi.advanceTimersByTime(2_000)
  })
  expect(container.querySelector('[data-ppg-game-timer]')?.getAttribute('data-ppg-game-timer')).toBe('3')
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    fill(text('timerLowLive'), { time: 5 }),
  )
  expect(oscillators()).toBe(afterHurry)

  // Finish mission 1 before zero; mission 2 gets a fresh one-time hurry cue.
  slideAssign(container, 'b', 'z1')
  slideAssign(container, 'a', 'z2')
  clickCheck(container)
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-feedback]')?.getAttribute('data-ppg-game-feedback-correct')).toBe(
    'true',
  )
  clickNext(container)
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe('2')
  const beforeSecondLow = oscillators()
  act(() => {
    vi.advanceTimersByTime(10_000)
  })
  expect(container.querySelector('[data-ppg-game-timer]')?.getAttribute('data-ppg-game-timer')).toBe('5')
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    fill(text('timerLowLive'), { time: 5 }),
  )
  expect(oscillators()).toBeGreaterThan(beforeSecondLow)
})

test('muted low-time still announces through the live region without creating audio', () => {
  vi.useFakeTimers()
  vi.setSystemTime(17_000_000)
  window.localStorage.setItem(GAME_SOUND_STORAGE_KEY, '1')
  FakeAudioContext.instances = []
  ;(window as unknown as { AudioContext?: unknown }).AudioContext = FakeAudioContext
  apiMock({
    check: () => checkOk('z1=b|z2=a', true),
    submit: () => ({} as never),
  })
  const { container } = renderPlayer(slideStart())
  clickStart(container, 'challenge')
  act(() => {
    vi.advanceTimersByTime(10_000)
  })
  expect(container.querySelector('[data-ppg-game-timer]')?.getAttribute('data-ppg-game-timer-low')).toBe('true')
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    fill(text('timerLowLive'), { time: 5 }),
  )
  expect(FakeAudioContext.instances).toHaveLength(0)
})

test('replay from Training to Arcade Rush resets the clock and auto-finishes on hearts', async () => {
  let challengeRun = false
  const passedResult: GameSubmitOk = {
    ok: true,
    score: 1000,
    accuracy: 1,
    stars: 3,
    correct_count: 3,
    total_items: 3,
    longest_streak: 3,
    passed: true,
    feedback: [1, 2, 3].map((order_index) => ({
      order_index,
      correct: true,
      correct_answer: 'type=column|elements=',
      explanation_th: `Explanation ${order_index}`,
    })),
    best: { score: 1000, stars: 3, is_personal_best: true },
    reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
  }
  const failedResult: GameSubmitOk = {
    ok: true,
    score: 200,
    accuracy: 0,
    stars: 1,
    correct_count: 0,
    total_items: 3,
    longest_streak: 0,
    passed: false,
    feedback: [1, 2, 3].map((order_index) => ({
      order_index,
      correct: false,
      correct_answer: 'type=pie|elements=legend',
      explanation_th: `Explanation ${order_index}`,
    })),
    best: { score: 200, stars: 1, is_personal_best: true },
    reward: { xp_awarded: 0, daily_xp: 10, daily_cap: 50, reason: 'not_cleared' },
  }
  const fetchMock = apiMock({
    check: (body) =>
      checkOk('type=column|elements=', challengeRun ? false : true, `Explanation ${Number(body.order_index)}`),
    submit: (body) => jsonResponse(body.mode === 'practice' ? passedResult : failedResult),
  })
  const { container } = renderPlayer(chartStart({ items: [chartItem(1), chartItem(2), chartItem(3)] }))
  clickStart(container, 'practice')
  for (const order of [1, 2, 3]) {
    chartAnswer(container, 'column')
    clickCheck(container)
    await settleMicrotasks()
    expect(container.querySelector('[data-ppg-game-feedback]')?.getAttribute('data-ppg-game-feedback-correct')).toBe(
      'true',
    )
    if (order < 3) {
      clickNext(container)
      await settleMicrotasks()
    }
  }
  clickNext(container)
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  expect(container.querySelector('[data-ppg-game-result-mode]')?.getAttribute('data-ppg-game-result-mode')).toBe(
    'practice',
  )
  expect(container.querySelector('[data-ppg-game-replay-mode-option="practice"]')?.getAttribute('aria-checked')).toBe(
    'true',
  )

  fireEvent.click(container.querySelector('[data-ppg-game-replay-mode-option="challenge"]')!)
  expect(container.querySelector('[data-ppg-game-replay]')?.getAttribute('data-ppg-game-replay-mode')).toBe(
    'challenge',
  )
  challengeRun = true
  clickReplay(container)
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('round')
  expect(container.querySelector('[data-ppg-game-player]')?.getAttribute('data-ppg-game-mode')).toBe('challenge')
  expect(container.querySelector('[data-ppg-game-timer]')?.getAttribute('data-ppg-game-timer-kind')).toBe('challenge')
  expect(container.querySelector('[data-ppg-game-timer]')?.getAttribute('data-ppg-game-timer')).toBe('15')
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('3')
  expect(container.querySelector('[data-ppg-game-fever-badge]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-ready]')).toBeNull()

  for (const order of [1, 2]) {
    chartAnswer(container, 'column')
    clickCheck(container)
    await waitForFeedback(container)
    expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe(
      String(3 - order),
    )
    clickNext(container)
    await waitFor(() => {
      expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe(
        String(order + 1),
      )
    })
  }
  chartAnswer(container, 'column')
  clickCheck(container)
  await waitForPhase(container, 'result')
  expect(container.querySelector('[data-ppg-game-auto-finish]')?.getAttribute('data-ppg-game-auto-finish')).toBe(
    'hearts',
  )
  expect(container.querySelector('[data-ppg-game-auto-note]')?.textContent).toBe(text('resultAutoFinishHearts'))
  const bodies = callsFor(fetchMock, '/api/games/submit').map(callBody)
  expect(bodies).toHaveLength(2)
  expect(bodies[0].mode).toBe('practice')
  expect(bodies[1]).toEqual({
    game_key: 'chapter-06-chart-match',
    answers: {
      '1': 'type=column|elements=',
      '2': 'type=column|elements=',
      '3': 'type=column|elements=',
    },
    mode: 'challenge',
    duration_ms: expect.any(Number),
  })
})
