/**
 * @vit-environment jsdom
 */
import { vi } from 'vitest'

const refreshMock = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: () => undefined, refresh: refreshMock }),
  usePathname: () => undefined,
  redirect: () => undefined,
  permanentRedirect: () => undefined,
}) as never)

import { cleanup, configure, fireEvent, render, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, test, expect } from 'vitest'

import { GamePlayer, gameSubmitErrorKey } from '../../components/games/GamePlayer'
import { gameGradeForScore, gameScoreForProgress } from '../../lib/games'
import type { GameItem, GameStartOk, GameSubmitOk } from '../../lib/games'
import thMessages from '../../messages/th.json'

configure({ asyncUtilTimeout: 5000 })

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  refreshMock.mockClear()
  delete (window as unknown as { matchMedia?: unknown }).matchMedia
  window.localStorage.clear()
})

const tGames = thMessages.games as unknown as Record<string, unknown> & {
  progress: string
  missionProgress: string
  questionOf: string
  starsLabel: string
  correctCount: string
  attemptsLabel: string
  rewardFirstClear: string
  rewardReplay: string
  rewardDailyCap: string
  rewardNotCleared: string
  dailyProgress: string
  resultBands: Record<string, string>
  errors: Record<string, string>
  checkErrors: Record<string, string>
  submitting: string
  checking: string
  emptyGame: string
  unknownAnswer: string
  chartElementsNone: string
  modePractice: string
  modeChallenge: string
  modeSelectedLive: string
  dotsLabel: string
  dotCurrent: string
  dotUpcoming: string
  dotCorrect: string
  dotWrong: string
  scoreProjection: string
  comboLabel: string
  comboAria: string
  heartsLabel: string
  timerLabelPractice: string
  soundLabel: string
  soundOnLabel: string
  soundOnShort: string
  soundOffShort: string
  replayModeLabel: string
  mascotIntro: string
  mascotCheckCorrect: string
  mascotCheckWrong: string
  mascotResultWin: string
  mascotResultLose: string
  check: string
  checkHint: string
  checkRetry: string
  checkLiveCorrect: string
  checkLiveWrong: string
  feedbackCorrectTitle: string
  feedbackWrongTitle: string
  feedbackCorrectBody: string
  feedbackWrongBody: string
  feedbackNext: string
  feedbackFinish: string
  gradeLabel: string
  resultModeLabel: string
}

function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''))
}

const battleAttack = (enemyKey: string, hp: number) =>
  fill(String(tGames.battleLiveAttack), { enemy: String(tGames[enemyKey]), hp })

const battleEnemyAttack = (hearts: number) =>
  fill(String(tGames.battleLiveEnemyAttack), { count: hearts })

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

function twoItemResult(overrides: Partial<GameSubmitOk> = {}): GameSubmitOk {
  return {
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
    best: { score: 600, stars: 1, is_personal_best: true },
    reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
    ...overrides,
  }
}

function oneItemSubmit(overrides: Partial<GameSubmitOk> = {}): GameSubmitOk {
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
        correct_answer: 'type=column|elements=title',
        explanation_th: 'Explanation for item 1',
      },
    ],
    best: { score: 1000, stars: 3, is_personal_best: true },
    reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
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

function checkOk(
  correctAnswer: string,
  correct: boolean,
  explanation = 'Explanation for item 1',
) {
  return jsonResponse({
    ok: true,
    correct,
    correct_answer: correctAnswer,
    explanation_th: explanation,
  })
}

function checkResponder(
  outcomes: Record<
    number,
    { correct: boolean; correct_answer: string; explanation_th?: string }
  >,
) {
  return (body: JsonBody) => {
    const order = Number(body.order_index)
    const outcome = outcomes[order]
    if (!outcome) return jsonResponse({ ok: false, detail: 'invalid_item' }, 404)
    return jsonResponse({
      ok: true,
      correct: outcome.correct,
      correct_answer: outcome.correct_answer,
      explanation_th: outcome.explanation_th ?? `Explanation for item ${order}`,
    })
  }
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

test('intro shows the Arcade Rush marquee, rules, default mode selector, best state and starts the round with the arcade HUD', () => {
  const games = thMessages.games as unknown as Record<string, unknown>
  const { container, getByText } = renderPlayer(slideStart())
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('intro')
  expect(getByText('Slide Clinic')).toBeTruthy()
  expect(getByText('Find the weak slide')).toBeTruthy()
  expect(container.querySelector('[data-ppg-game-marquee="true"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-game-marquee-title="true"]')?.textContent).toBe(
    games.arcadeRushTitle,
  )
  expect(container.querySelector('[data-ppg-game-highscore="true"]')).toBeTruthy()
  const rules = Array.from(container.querySelectorAll('[data-ppg-game-rule]'))
  expect(rules.map((rule) => rule.getAttribute('data-ppg-game-rule'))).toEqual([
    'hearts',
    'timer',
    'fever',
  ])
  expect(rules[0].textContent).toBe(games.ruleHearts)
  expect(rules[1].textContent).toBe(games.ruleTimer)
  expect(rules[2].textContent).toBe(games.ruleFever)
  expect(container.textContent).toContain(tGames.intro as string)
  expect(container.textContent).toContain(tGames.practiceNote as string)
  expect(container.textContent).toContain(fill(tGames.rewardNote as string, { xp: '10', cap: '50' }))
  expect(container.textContent).toContain(fill(tGames.dailyProgress, { daily: '0', cap: '50' }))
  expect(container.textContent).toContain(tGames.notPlayedYet as string)
  // Training note appears only while Training is the selected mode.
  expect(container.querySelector('[data-ppg-game-training-note="true"]')).toBeNull()
  // Fold order: compact hero -> modes -> CTA (START) -> details.
  const marquee = container.querySelector('[data-ppg-game-marquee="true"]')!
  const modeSection = container.querySelector('.ppg-game-mode-section')!
  const cta = container.querySelector('[data-ppg-game-intro-cta="true"]')!
  const details = container.querySelector('details[data-ppg-game-intro-more="true"]')!
  expect(marquee.compareDocumentPosition(modeSection) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(modeSection.compareDocumentPosition(cta) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(cta.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(cta.querySelector('[data-ppg-game-start="true"]')).toBeTruthy()
  expect(details.textContent).toContain(String(games.ruleHearts))
  expect(details.textContent).toContain(tGames.intro as string)
  expect(container.querySelector('[data-ppg-game-back-arcade="true"]')?.getAttribute('href')).toBe('/arcade')
  expect(container.querySelector('[data-ppg-game-back-arcade="true"]')?.textContent).toBe(
    String(tGames.backToArcade),
  )

  // Mascot + mode selector (Arcade Rush selected by default, Training secondary).
  expect(container.querySelector('[data-ppg-mascot-mood]')?.getAttribute('data-ppg-mascot-mood')).toBe('idle')
  expect(container.querySelector('[data-ppg-mascot-bubble]')?.textContent).toBe(tGames.mascotIntro)
  expect(container.querySelector('[data-ppg-game-mode-option="challenge"]')?.getAttribute('aria-checked')).toBe('true')
  expect(container.querySelector('[data-ppg-game-mode-option="practice"]')?.getAttribute('aria-checked')).toBe('false')
  expect(container.querySelector('[data-ppg-game-mode-card="challenge"]')?.className).toContain(
    'ppg-game-mode-card--rush',
  )
  expect(container.querySelector('[data-ppg-game-mode-card="practice"]')?.className).toContain(
    'ppg-game-mode-card--training',
  )
  const sound = container.querySelector<HTMLButtonElement>('[data-ppg-game-sound-toggle]')!
  expect(sound.getAttribute('aria-pressed')).toBe('true')
  expect(sound.getAttribute('data-ppg-game-sound-muted')).toBe('false')
  expect(sound.getAttribute('aria-label')).toBe(tGames.soundLabel)
  expect(sound.textContent).toContain(tGames.soundOnShort)
  expect(container.querySelector('[data-ppg-game-hud]')).toBeNull()

  fireEvent.click(container.querySelector('[data-ppg-game-mode-option="practice"]')!)
  expect(container.querySelector('[data-ppg-game-mode-option="challenge"]')?.getAttribute('aria-checked')).toBe('false')
  expect(container.querySelector('[data-ppg-game-mode-option="practice"]')?.getAttribute('aria-checked')).toBe('true')
  expect(container.querySelector('[data-ppg-game-training-note="true"]')?.textContent).toBe(
    String(games.trainingCardNote),
  )
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    fill(tGames.modeSelectedLive, { mode: tGames.modePractice }),
  )
  // No duplicated mode prefix in live/result copy.
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).not.toMatch(/\u0e42\u0e2b\u0e21\u0e14 \u0e42\u0e2b\u0e21\u0e14/)
  fireEvent.click(container.querySelector('[data-ppg-game-mode-option="challenge"]')!)
  expect(container.querySelector('[data-ppg-game-mode-option="challenge"]')?.getAttribute('aria-checked')).toBe('true')
  expect(container.querySelector('[data-ppg-game-training-note="true"]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    fill(tGames.modeSelectedLive, { mode: tGames.modeChallenge }),
  )
  fireEvent.click(container.querySelector('[data-ppg-game-mode-option="practice"]')!)
  // Mode radios: short aria-label title + aria-describedby desc/meta.
  const radios = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="radio"]'))
  for (const radio of radios) {
    const title = radio.querySelector('.ppg-game-mode-title')?.textContent ?? ''
    expect(radio.getAttribute('aria-label')).toBe(title)
    const describedBy = (radio.getAttribute('aria-describedby') ?? '').split(' ')
    expect(describedBy.length).toBeGreaterThanOrEqual(2)
    for (const id of describedBy) expect(container.querySelector(`#${id}`)).toBeTruthy()
  }

  const startButton = container.querySelector<HTMLButtonElement>('[data-ppg-game-start]')
  expect(startButton?.textContent).toBe(tGames.start as string)
  expect(startButton?.getAttribute('data-ppg-game-start-mode')).toBe('practice')
  fireEvent.click(startButton!)
  releaseReady(container)

  expect(container.querySelector('[data-ppg-game-player]')?.getAttribute('data-ppg-game-phase')).toBe('round')
  expect(container.querySelector('[data-ppg-game-player]')?.getAttribute('data-ppg-game-mode')).toBe('practice')
  const hud = container.querySelector('[data-ppg-game-hud]')
  expect(hud).toBeTruthy()
  expect(container.querySelector('[data-ppg-game-progress]')?.textContent).toBe(
    fill(tGames.missionProgress, { current: 1, total: 2 }),
  )
  const dots = Array.from(container.querySelectorAll('[data-ppg-game-dot]'))
  expect(dots.map((dot) => dot.getAttribute('data-ppg-game-dot-state'))).toEqual([
    'current',
    'upcoming',
  ])
  expect(dots[0].getAttribute('aria-label')).toBe(fill(tGames.dotCurrent, { current: 1 }))
  expect(dots[1].getAttribute('aria-label')).toBe(fill(tGames.dotUpcoming, { current: 2 }))
  expect(container.querySelector('[data-ppg-game-score-projection]')?.getAttribute('data-ppg-game-score-projection')).toBe('0')
  expect(container.querySelector('[data-ppg-game-score-projection]')?.textContent).toContain(tGames.scoreProjection as string)
  // The score label stays in the DOM for assistive tech (compact CSS makes it
  // visually hidden); the combo renders full + short text for the mobile HUD.
  expect(container.querySelector('.ppg-game-hud-label')?.textContent).toBe(tGames.scoreProjection as string)
  expect(container.querySelector('[data-ppg-game-combo]')?.getAttribute('data-ppg-game-combo')).toBe('0')
  expect(container.querySelector('[data-ppg-game-combo]')?.getAttribute('data-active')).toBe('false')
  expect(container.querySelector('[data-ppg-game-combo]')?.getAttribute('aria-label')).toBe(
    fill(tGames.comboAria, { count: 0 }),
  )
  expect(container.querySelector('.ppg-game-combo-full')?.textContent).toBe(
    fill(tGames.comboLabel as string, { count: 0 }),
  )
  expect(container.querySelector('.ppg-game-combo-short')?.textContent).toBe(
    fill(String(games.comboShort), { count: 0 }),
  )
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('3')
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('aria-label')).toBe(
    fill(tGames.heartsLabel, { count: 3 }),
  )
  expect(
    Array.from(container.querySelectorAll('[data-ppg-heart]')).every(
      (heart) => heart.getAttribute('data-ppg-heart-state') === 'full',
    ),
  ).toBe(true)
  const timer = container.querySelector('[data-ppg-game-timer]')
  expect(timer?.getAttribute('data-ppg-game-timer')).toBe('0')
  expect(timer?.getAttribute('data-ppg-game-timer-kind')).toBe('practice')
  expect(timer?.textContent).toContain('00:00')
  expect(timer?.getAttribute('aria-label')).toBe(
    fill(tGames.timerLabelPractice, { time: '00:00' }),
  )
  expect(container.querySelector('[data-ppg-game-hud] [data-ppg-game-sound-toggle]')).toBeTruthy()

  // Linear flow: no previous/next or submit controls in the round.
  expect(container.querySelector('[data-ppg-game-prev]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-next]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-submit]')).toBeNull()
  const check = container.querySelector<HTMLButtonElement>('[data-ppg-game-check]')
  expect(check?.disabled).toBe(true)
  expect(check?.textContent).toBe(tGames.check as string)
  expect(container.textContent).toContain(tGames.checkHint as string)

  const live = container.querySelector('[data-ppg-game-live]')
  expect(live?.getAttribute('aria-live')).toBe('polite')
  expect(live?.textContent).toBe(fill(tGames.roundStarted as string, { current: '1', total: '2' }))
  expect(document.activeElement?.getAttribute('data-ppg-game-question')).toBe('1')
  expect(document.activeElement?.getAttribute('aria-label')).toContain('Prompt 1')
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

test('Slide Clinic linear flow: immediate check per mission, HUD hearts/combo/projection, feedback focus and server-scored result', async () => {
  const fetchMock = apiMock({
    check: checkResponder({
      1: { correct: true, correct_answer: 'z1=b|z2=a', explanation_th: 'Because B and A are right' },
      2: { correct: false, correct_answer: 'z1=e|z2=d', explanation_th: 'Because E and D are right' },
    }),
    submit: () => twoItemResult(),
  })
  const { container } = renderPlayer(slideStart())
  clickStart(container)

  const frame = container.querySelector('[data-ppg-slide-frame]')
  expect(frame?.textContent).toContain('Slide 1')
  expect(container.querySelectorAll('[data-ppg-slide-zone]')).toHaveLength(2)
  expect(container.querySelectorAll('[data-ppg-slide-tool]')).toHaveLength(5)
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-check]')?.disabled).toBe(true)

  slideAssign(container, 'b', 'z1')
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-check]')?.disabled).toBe(true)
  slideAssign(container, 'a', 'z2')
  const check = container.querySelector<HTMLButtonElement>('[data-ppg-game-check]')!
  expect(check.disabled).toBe(false)
  fireEvent.click(check)

  await waitForFeedback(container)
  const checkCalls = callsFor(fetchMock, '/api/games/check')
  expect(checkCalls).toHaveLength(1)
  expect(checkCalls[0][1]?.method).toBe('POST')
  expect(checkCalls[0][1]?.headers).toEqual({ 'Content-Type': 'application/json' })
  expect(callBody(checkCalls[0])).toEqual({
    game_key: 'chapter-04-text-doctor',
    order_index: 1,
    answer: 'z1=b|z2=a',
  })

  // Checked mission locks inputs and shows happy feedback with decoded answer.
  const feedback = container.querySelector('[data-ppg-game-feedback]')
  expect(feedback?.getAttribute('data-ppg-game-feedback-correct')).toBe('true')
  expect(feedback?.querySelector('[data-ppg-mascot-mood="happy"]')).toBeTruthy()
  expect(feedback?.querySelector('[data-ppg-mascot-bubble]')?.textContent).toBe(tGames.mascotCheckCorrect)
  const heading = feedback?.querySelector('h2')
  expect(heading?.textContent).toBe(tGames.feedbackCorrectTitle)
  expect(feedback?.textContent).toContain(tGames.feedbackCorrectBody)
  expect(feedback?.textContent).toContain('Zone 1-1')
  expect(feedback?.textContent).toContain('Tool B')
  expect(feedback?.textContent).toContain('Zone 2-1')
  expect(feedback?.textContent).toContain('Tool A')
  expect(feedback?.textContent).not.toContain('z1=b')
  expect(feedback?.textContent).toContain('Because B and A are right')
  expect(
    Array.from(container.querySelectorAll<HTMLButtonElement>('[data-ppg-slide-tool]')).every(
      (button) => button.disabled,
    ),
  ).toBe(true)
  expect(
    Array.from(container.querySelectorAll<HTMLButtonElement>('[data-ppg-slide-zone]')).every(
      (button) => button.disabled,
    ),
  ).toBe(true)
  expect(container.querySelector('[data-ppg-game-check]')).toBeNull()
  const next = container.querySelector<HTMLButtonElement>('[data-ppg-game-feedback-next]')
  expect(next?.textContent).toBe(tGames.feedbackNext as string)
  expect(next?.getAttribute('data-ppg-game-submit')).toBeNull()

  // HUD reflects the check: projection, combo, hearts and progress dots.
  expect(container.querySelector('[data-ppg-game-score-projection]')?.getAttribute('data-ppg-game-score-projection')).toBe('500')
  expect(container.querySelector('[data-ppg-game-combo]')?.getAttribute('data-ppg-game-combo')).toBe('1')
  expect(container.querySelector('[data-ppg-game-combo]')?.getAttribute('data-active')).toBe('true')
  expect(container.querySelector('[data-ppg-game-combo]')?.textContent).toContain(
    fill(tGames.comboLabel, { count: 1 }),
  )
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('3')
  const dotStates = Array.from(container.querySelectorAll('[data-ppg-game-dot]')).map((dot) =>
    dot.getAttribute('data-ppg-game-dot-state'),
  )
  expect(dotStates).toEqual(['correct', 'upcoming'])
  expect(container.querySelector('[data-ppg-game-dot="1"]')?.getAttribute('aria-label')).toBe(
    fill(tGames.dotCorrect, { current: 1 }),
  )
  await waitFor(() => {
    expect(document.activeElement?.tagName.toLowerCase()).toBe('h2')
    expect(document.activeElement?.textContent).toBe(tGames.feedbackCorrectTitle)
  })
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    `${fill(tGames.checkLiveCorrect, { current: 1, total: 2, combo: 1 })} ${battleAttack('enemyBugName', 50)}`,
  )

  // Advance to mission 2 (linear, keyed mission wrapper).
  clickNext(container)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe('2')
  })
  expect(container.querySelector('[data-ppg-game-mission]')?.getAttribute('data-ppg-game-mission')).toBe('2')
  expect(container.querySelector('[data-ppg-game-progress]')?.textContent).toBe(
    fill(tGames.missionProgress, { current: 2, total: 2 }),
  )
  expect(container.querySelector('[data-ppg-game-feedback]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    fill(tGames.progress, { current: 2, total: 2 }),
  )
  expect(document.activeElement?.getAttribute('data-ppg-game-question')).toBe('2')
  const dots2 = Array.from(container.querySelectorAll('[data-ppg-game-dot]')).map((dot) =>
    dot.getAttribute('data-ppg-game-dot-state'),
  )
  expect(dots2).toEqual(['correct', 'current'])
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-check]')?.disabled).toBe(true)
  expect(container.querySelector('[data-ppg-slide-zone="z1"]')?.getAttribute('data-ppg-zone-state')).toBe('empty')

  // Mission 2 wrong answer: hearts drop, combo resets, longest streak stays.
  slideAssign(container, 'c', 'z1')
  slideAssign(container, 'd', 'z2')
  clickCheck(container)
  await waitForFeedback(container)
  const checkCalls2 = callsFor(fetchMock, '/api/games/check')
  expect(checkCalls2).toHaveLength(2)
  expect(callBody(checkCalls2[1])).toEqual({
    game_key: 'chapter-04-text-doctor',
    order_index: 2,
    answer: 'z1=c|z2=d',
  })
  const wrongFeedback = container.querySelector('[data-ppg-game-feedback]')
  expect(wrongFeedback?.getAttribute('data-ppg-game-feedback-correct')).toBe('false')
  expect(wrongFeedback?.querySelector('[data-ppg-mascot-mood="oops"]')).toBeTruthy()
  expect(wrongFeedback?.textContent).toContain(tGames.feedbackWrongTitle)
  expect(wrongFeedback?.textContent).toContain(tGames.feedbackWrongBody)
  expect(wrongFeedback?.textContent).toContain('Zone 1-2')
  expect(wrongFeedback?.textContent).toContain('Tool E')
  expect(wrongFeedback?.textContent).toContain('Zone 2-2')
  expect(wrongFeedback?.textContent).toContain('Tool D')
  expect(wrongFeedback?.textContent).not.toContain('z1=e')
  expect(wrongFeedback?.textContent).toContain('Because E and D are right')
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('2')
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('aria-label')).toBe(
    fill(tGames.heartsLabel, { count: 2 }),
  )
  expect(
    Array.from(container.querySelectorAll('[data-ppg-heart]')).map((heart) =>
      heart.getAttribute('data-ppg-heart-state'),
    ),
  ).toEqual(['full', 'full', 'empty'])
  expect(container.querySelector('[data-ppg-game-combo]')?.getAttribute('data-ppg-game-combo')).toBe('0')
  expect(container.querySelector('[data-ppg-game-combo]')?.getAttribute('data-active')).toBe('false')
  expect(container.querySelector('[data-ppg-game-score-projection]')?.getAttribute('data-ppg-game-score-projection')).toBe('600')
  // The HUD projection uses the shared formula and matches the server score at completion.
  expect(
    gameScoreForProgress({ correctCount: 1, totalItems: 2, answeredCount: 2, longestStreak: 1 }),
  ).toBe(600)
  expect(container.querySelector('[data-ppg-game-dot="2"]')?.getAttribute('aria-label')).toBe(
    fill(tGames.dotWrong, { current: 2 }),
  )
  const finish = container.querySelector<HTMLButtonElement>('[data-ppg-game-feedback-next]')!
  expect(finish.textContent).toBe(tGames.feedbackFinish as string)
  expect(finish.getAttribute('data-ppg-game-submit')).toBe('true')
  await waitFor(() => {
    expect(document.activeElement?.textContent).toBe(tGames.feedbackWrongTitle)
  })
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    `${fill(tGames.checkLiveWrong, { current: 2, total: 2, hearts: 2 })} ${battleEnemyAttack(2)}`,
  )

  // Last feedback acknowledged -> server-scored submit.
  fireEvent.click(finish)
  await waitForPhase(container, 'result')
  const submitCalls = callsFor(fetchMock, '/api/games/submit')
  expect(submitCalls).toHaveLength(1)
  expect(submitCalls[0][1]?.method).toBe('POST')
  expect(submitCalls[0][1]?.headers).toEqual({ 'Content-Type': 'application/json' })
  const submitBody = callBody(submitCalls[0])
  expect(submitBody).toEqual({
    game_key: 'chapter-04-text-doctor',
    answers: { '1': 'z1=b|z2=a', '2': 'z1=c|z2=d' },
    mode: 'practice',
    duration_ms: expect.any(Number),
  })
  expect(submitBody).not.toHaveProperty('score')
  expect(Number(submitBody.duration_ms)).toBeGreaterThanOrEqual(0)

  // Result screen renders the server response only.
  expect(container.querySelector('[data-ppg-game-score]')?.getAttribute('data-ppg-game-score')).toBe('600')
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-score]')?.textContent).toContain('600')
  })
  expect(container.querySelector('[data-ppg-game-band]')?.getAttribute('data-ppg-game-band')).toBe('cleared')
  expect(container.querySelector('[data-ppg-game-grade]')?.getAttribute('data-ppg-game-grade')).toBe('C')
  expect(container.querySelector('[data-ppg-game-grade]')?.getAttribute('aria-label')).toBe(
    fill(tGames.gradeLabel, { grade: 'C' }),
  )
  expect(container.querySelector('[data-ppg-stars="1"]')?.getAttribute('aria-label')).toBe(
    fill(tGames.starsLabel, { count: '1' }),
  )
  expect(container.textContent).toContain(fill(tGames.correctCount, { correct: '1', total: '2' }))
  expect(container.querySelector('[data-ppg-game-new-best]')?.textContent).toBe(tGames.newBest)
  expect(container.querySelector('[data-ppg-game-reward]')?.getAttribute('data-ppg-game-reward')).toBe('first_clear')
  expect(container.textContent).toContain(fill(tGames.rewardFirstClear, { xp: '10', cap: '50' }))
  expect(container.textContent).toContain(fill(tGames.dailyProgress, { daily: '10', cap: '50' }))
  expect(container.querySelector('[data-ppg-game-attempts]')?.textContent).toBe(
    fill(tGames.attemptsLabel, { count: 1 }),
  )
  expect(container.querySelector('[data-ppg-game-result-mode-label]')?.textContent).toContain(
    tGames.modePractice as string,
  )
  expect(container.querySelector('[data-ppg-mascot-mood="win"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-mascot-mood="win"] [data-ppg-mascot-bubble]')?.textContent).toBe(
    tGames.mascotResultWin,
  )
  expect(container.querySelector('[data-ppg-game-confetti]')).toBeTruthy()

  const reviews = container.querySelectorAll('[data-ppg-review-item]')
  expect(reviews).toHaveLength(2)
  expect(reviews[0].getAttribute('data-ppg-review-correct')).toBe('true')
  expect(reviews[0].textContent).toContain('Tool B')
  expect(reviews[0].textContent).toContain('Tool A')
  expect(reviews[0].textContent).not.toContain('z1=b')
  expect(reviews[1].getAttribute('data-ppg-review-correct')).toBe('false')
  expect(reviews[1].textContent).toContain('Tool E')
  expect(reviews[1].textContent).toContain('Tool D')
  expect(reviews[1].textContent).toContain('Because E and D are right')
  await waitFor(() => {
    expect(document.activeElement?.tagName.toLowerCase()).toBe('h2')
  })
  expect(document.activeElement?.textContent).toBe(tGames.resultTitle)
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    `${fill(tGames.resultLive as string, { score: '600', stars: '1' })} ${String(tGames.battleLiveEnemyDefeated)}`,
  )
  expect(container.querySelector('[data-ppg-game-back]')?.getAttribute('href')).toContain('/course/chapter-04')
  expect(container.querySelector('[data-ppg-game-back-arcade="true"]')?.getAttribute('href')).toBe('/arcade')
  expect(container.querySelector('[data-ppg-game-back-arcade="true"]')?.textContent).toBe(
    String(tGames.backToArcade),
  )
})

test('successful submit refreshes the Shell HUD once and keeps the result across a refresh prop update', async () => {
  const fetchMock = apiMock({
    check: () => checkOk('type=column|elements=title', true),
    submit: () => oneItemSubmit(),
  })
  const start = chartStart()
  const view = renderPlayer(start)
  await reachSingleChartSummary(view.container)
  await waitForPhase(view.container, 'result')
  expect(refreshMock).toHaveBeenCalledTimes(1)
  expect(view.container.querySelector('[data-ppg-game-result]')).toBeTruthy()
  expect(view.container.querySelector('[data-ppg-game-score]')?.getAttribute('data-ppg-game-score')).toBe('1000')
  const reviewBefore = view.container.querySelector('[data-ppg-review-item="1"]')?.textContent

  // router.refresh() re-delivers server props for the same game_key; the
  // player stays on its result screen without remounting or double-submitting.
  view.rerender(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <GamePlayer
        start={{
          ...start,
          attempts: 1,
          best: { score: 1000, stars: 3 },
          reward: { ...start.reward, daily_xp: 10, cleared: true },
        }}
      />
    </NextIntlClientProvider>,
  )
  expect(view.container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  expect(view.container.querySelector('[data-ppg-game-score]')?.getAttribute('data-ppg-game-score')).toBe('1000')
  expect(view.container.querySelector('[data-ppg-review-item="1"]')?.textContent).toBe(reviewBefore)
  expect(refreshMock).toHaveBeenCalledTimes(1)
  expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(1)

  // Replay keeps working; the next successful submit refreshes the HUD once more.
  fireEvent.click(view.container.querySelector('[data-ppg-game-replay]')!)
  releaseReady(view.container)
  chartAnswer(view.container, 'column', ['title'])
  clickCheck(view.container)
  await waitForFeedback(view.container)
  fireEvent.click(view.container.querySelector('[data-ppg-game-submit]')!)
  await waitForPhase(view.container, 'result')
  expect(refreshMock).toHaveBeenCalledTimes(2)
  expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(2)
})

test('Chart Lab: immediate check, correct feedback, summary submit, empty-elements review, grade S and confetti', async () => {
  const fetchMock = apiMock({
    check: (body) =>
      checkOk('type=line|elements=', body.answer === 'type=line|elements=', 'Why line is right'),
    submit: () =>
      oneItemSubmit({
        feedback: [
          {
            order_index: 1,
            correct: true,
            correct_answer: 'type=line|elements=',
            explanation_th: 'Why line is right',
          },
        ],
      }),
  })
  const { container } = renderPlayer(chartStart())
  clickStart(container)

  expect(container.querySelector('[data-ppg-chart-story]')?.textContent).toContain('Story 1')
  expect(container.querySelector('[data-ppg-chart-table]')?.textContent).toContain('One')
  expect(container.querySelectorAll('[data-ppg-chart-type]')).toHaveLength(4)
  expect(container.querySelectorAll('[data-ppg-chart-element]')).toHaveLength(4)
  expect(container.querySelector('svg[role="img"]')).toBeTruthy()
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-check]')?.disabled).toBe(true)

  chartAnswer(container, 'line')
  expect(container.querySelector('[data-ppg-chart-preview]')?.getAttribute('data-ppg-chart-preview-type')).toBe('line')
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-check]')?.disabled).toBe(false)

  clickCheck(container)
  await waitForFeedback(container)
  expect(callBody(callsFor(fetchMock, '/api/games/check')[0])).toEqual({
    game_key: 'chapter-06-chart-match',
    order_index: 1,
    answer: 'type=line|elements=',
  })
  expect(container.querySelector('[data-ppg-game-feedback]')?.textContent).toContain('Line chart')
  expect(container.querySelector('[data-ppg-game-feedback]')?.textContent).toContain('Why line is right')

  const finish = container.querySelector<HTMLButtonElement>('[data-ppg-game-feedback-next]')!
  expect(finish.getAttribute('data-ppg-game-submit')).toBe('true')
  fireEvent.click(finish)
  await waitForPhase(container, 'result')
  const body = callBody(callsFor(fetchMock, '/api/games/submit')[0])
  expect(body.answers).toEqual({ '1': 'type=line|elements=' })
  expect(body.mode).toBe('practice')
  expect(container.querySelector('[data-ppg-game-band]')?.getAttribute('data-ppg-game-band')).toBe('three_stars')
  expect(container.querySelector('[data-ppg-game-grade]')?.getAttribute('data-ppg-game-grade')).toBe('S')
  expect(container.querySelector('[data-ppg-mascot-mood="win"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-game-confetti]')).toBeTruthy()
  const review = container.querySelector('[data-ppg-review-item="1"]')!
  expect(review.textContent).toContain('Line chart')
  expect(review.textContent).toContain(tGames.chartElementsNone)
  expect(review.textContent).not.toContain('type=line')
  expect(review.textContent).not.toContain('elements=')
  // Elements render as their own bulleted list entries when present.
  cleanup()
  const fetchMock2 = apiMock({
    check: () => checkOk('type=column|elements=title', true),
    submit: () => oneItemSubmit(),
  })
  const second = renderPlayer(chartStart())
  clickStart(second.container)
  chartAnswer(second.container, 'column', ['title'])
  expect(second.container.querySelector('[data-ppg-chart-el="title"]')?.textContent).toBe('Monthly visitors 1')
  expect(second.container.querySelectorAll('[data-ppg-chart-bar]')).toHaveLength(3)
  clickCheck(second.container)
  await waitForFeedback(second.container)
  clickNext(second.container)
  await waitForPhase(second.container, 'result')
  expect(callsFor(fetchMock2, '/api/games/submit')).toHaveLength(1)
  const review2 = second.container.querySelector('[data-ppg-review-item="1"]')!
  expect(review2.textContent).toContain('Column chart')
  expect(review2.textContent).toContain('Chart title')
  expect(review2.textContent).not.toContain('type=column')
  const elementItems = review2.querySelectorAll(
    '.ppg-game-review-answers > div:first-child .ppg-game-review-chart-elements li',
  )
  expect(elementItems).toHaveLength(1)
  expect(elementItems[0].textContent).toBe('Chart title')
})

test('Stage Cue: places cues, checks the canonical answer and decodes the review pairs', async () => {
  const fetchMock = apiMock({
    check: (body) =>
      checkOk('s1=fade_in|s2=pulse|s3=exit_zoom', body.answer === 's1=fade_in|s2=pulse|s3=exit_zoom'),
    submit: () =>
      oneItemSubmit({
        feedback: [
          {
            order_index: 1,
            correct: true,
            correct_answer: 's1=fade_in|s2=pulse|s3=exit_zoom',
            explanation_th: 'Explanation for item 1',
          },
        ],
      }),
  })
  const { container } = renderPlayer(stageStart())
  clickStart(container)

  expect(container.querySelector('[data-ppg-stage-preview]')?.textContent).toContain('Scene 1')
  expect(container.querySelectorAll('[data-ppg-stage-slot]')).toHaveLength(3)
  expect(container.querySelectorAll('[data-ppg-stage-cue]')).toHaveLength(5)
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-check]')?.disabled).toBe(true)

  stageAssign(container, 'fade_in', 's1')
  stageAssign(container, 'pulse', 's2')
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-check]')?.disabled).toBe(true)
  stageAssign(container, 'exit_zoom', 's3')
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-check]')?.disabled).toBe(false)

  clickCheck(container)
  await waitForFeedback(container)
  expect(callBody(callsFor(fetchMock, '/api/games/check')[0])).toEqual({
    game_key: 'chapter-08-timing-director',
    order_index: 1,
    answer: 's1=fade_in|s2=pulse|s3=exit_zoom',
  })
  expect(container.querySelector('[data-ppg-game-feedback]')?.textContent).toContain('Fade entrance')
  expect(container.querySelector('[data-ppg-game-feedback]')?.textContent).toContain('Pulse emphasis')
  clickNext(container)
  await waitForPhase(container, 'result')
  const body = callBody(callsFor(fetchMock, '/api/games/submit')[0])
  expect(body.answers).toEqual({ '1': 's1=fade_in|s2=pulse|s3=exit_zoom' })
  const review = container.querySelector('[data-ppg-review-item="1"]')!
  expect(review.textContent).toContain('Start beat')
  expect(review.textContent).toContain('Fade entrance')
  expect(review.textContent).toContain('Pulse emphasis')
  expect(review.textContent).toContain('Zoom exit')
  expect(review.textContent).not.toContain('s1=fade_in')
  expect(review.textContent).not.toContain('exit_zoom')
  const pairs = review.querySelectorAll(
    '.ppg-game-review-answers > div:first-child .ppg-game-review-pairs li',
  )
  expect(pairs).toHaveLength(3)
  expect(pairs[0].textContent).toContain('Start beat')
  expect(pairs[0].textContent).toContain('Fade entrance')
})

test('a failed check keeps the answer editable, mutates no hearts or combo and retries', async () => {
  let secondCheck = false
  const fetchMock = apiMock({
    check: (body) => {
      if (!secondCheck) {
        secondCheck = true
        return Promise.reject(new Error('socket hang up'))
      }
      return checkOk('type=column|elements=', body.answer === 'type=column|elements=')
    },
    submit: () => oneItemSubmit(),
  })
  const { container, getByRole } = renderPlayer(chartStart())
  clickStart(container)
  chartAnswer(container, 'column')
  clickCheck(container)

  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-error]')).toBeTruthy()
  })
  const alert = getByRole('alert')
  expect(alert.getAttribute('data-ppg-game-error')).toBe('network')
  expect(alert.getAttribute('data-ppg-game-error-scope')).toBe('check')
  expect(alert.textContent).toContain(tGames.checkErrors.network)
  expect(alert.textContent).not.toContain('socket hang up')
  await waitFor(() => {
    expect(document.activeElement).toBe(alert)
  })
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe('')
  // No mutation: answer editable, hearts/combo/projection untouched, no feedback.
  expect(container.querySelector('[data-ppg-game-feedback]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('3')
  expect(container.querySelector('[data-ppg-game-combo]')?.getAttribute('data-ppg-game-combo')).toBe('0')
  expect(container.querySelector('[data-ppg-game-score-projection]')?.getAttribute('data-ppg-game-score-projection')).toBe('0')
  expect(
    Array.from(container.querySelectorAll<HTMLButtonElement>('[data-ppg-chart-type]')).every(
      (button) => !button.disabled,
    ),
  ).toBe(true)
  expect(container.querySelector('[data-ppg-game-dot="1"]')?.getAttribute('data-ppg-game-dot-state')).toBe('current')
  const retry = container.querySelector<HTMLButtonElement>('[data-ppg-game-retry]')!
  expect(retry.textContent).toBe(tGames.checkRetry as string)
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-check]')?.disabled).toBe(false)

  fireEvent.click(retry)
  await waitForFeedback(container)
  expect(callsFor(fetchMock, '/api/games/check')).toHaveLength(2)
  expect(container.querySelector('[data-ppg-game-feedback]')?.getAttribute('data-ppg-game-feedback-correct')).toBe('true')
})

test('check status and malformed payloads map to Thai check copy without mutating state', async () => {
  const cases: Array<{ reply: () => unknown; code: string }> = [
    { reply: () => jsonResponse({ ok: false, detail: 'gate_closed' }, 403), code: 'gateClosed' },
    { reply: () => jsonResponse({ ok: false, detail: 'forbidden' }, 403), code: 'denied' },
    { reply: () => jsonResponse({ ok: false, detail: 'invalid_answer_format' }, 400), code: 'invalid' },
    { reply: () => jsonResponse({ ok: false, detail: 'game_not_found' }, 404), code: 'notFound' },
    { reply: () => jsonResponse({ ok: false, detail: 'not-configured' }, 503), code: 'notConfigured' },
    { reply: () => jsonResponse({ ok: false, detail: 'secret_internal_token' }, 500), code: 'generic' },
    { reply: () => jsonResponse({ ok: true, correct: true, correct_answer: '', explanation_th: 'x' }), code: 'generic' },
    { reply: () => jsonResponse({ ok: true, correct: 'yes', correct_answer: 'type=column|elements=title', explanation_th: 'x' }), code: 'generic' },
    { reply: () => jsonResponse({ ok: false }, 200), code: 'generic' },
    {
      reply: () =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: async () => {
            throw new SyntaxError('unexpected token')
          },
        }),
      code: 'generic',
    },
  ]
  for (const entry of cases) {
    cleanup()
    apiMock({ check: () => entry.reply(), submit: () => oneItemSubmit() })
    const { container, getByRole } = renderPlayer(chartStart())
    clickStart(container)
    chartAnswer(container, 'column')
    clickCheck(container)
    await waitFor(() => {
      expect(container.querySelector('[data-ppg-game-error]')?.getAttribute('data-ppg-game-error')).toBe(entry.code)
    })
    const alert = getByRole('alert')
    expect(alert.getAttribute('data-ppg-game-error-scope')).toBe('check')
    expect(alert.textContent).toContain(tGames.checkErrors[entry.code])
    expect(alert.textContent).not.toContain('secret_internal_token')
    expect(alert.textContent).not.toContain('unexpected token')
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('round')
    expect(container.querySelector('[data-ppg-game-feedback]')).toBeNull()
    expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('3')
    expect(container.querySelector('[data-ppg-game-combo]')?.getAttribute('data-ppg-game-combo')).toBe('0')
    expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe('')
    expect(container.querySelector('[data-ppg-game-check]')).toBeTruthy()
    expect(container.querySelector('[data-ppg-game-retry]')).toBeTruthy()
    vi.unstubAllGlobals()
  }
})

test('double check is blocked while the request is in flight', async () => {
  let resolveFetch: (value: unknown) => void = () => undefined
  const pending = new Promise((resolve) => {
    resolveFetch = resolve
  })
  const fetchMock = vi.fn().mockReturnValue(pending)
  vi.stubGlobal('fetch', fetchMock)
  const { container } = renderPlayer(chartStart())
  clickStart(container)
  chartAnswer(container, 'column')

  const check = container.querySelector<HTMLButtonElement>('[data-ppg-game-check]')!
  fireEvent.click(check)
  fireEvent.click(check)
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(check.disabled).toBe(true)
  expect(check.getAttribute('aria-busy')).toBe('true')
  expect(check.textContent).toBe(tGames.checking)
  // Every answer control is disabled while the check is in flight.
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

  resolveFetch({
    ok: true,
    status: 200,
    json: async () => ({ ok: true, correct: true, correct_answer: 'type=column|elements=title', explanation_th: 'ok' }),
  })
  await waitForFeedback(container)
  expect(container.querySelector('[data-ppg-game-feedback]')?.getAttribute('data-ppg-game-feedback-correct')).toBe('true')
})

test('submit error maps from status/detail, clears the live region, focuses the alert and retry resubmits', async () => {
  let resolveSecond: (value: unknown) => void = () => undefined
  const secondPending = new Promise((resolve) => {
    resolveSecond = resolve
  })
  let submitCount = 0
  const fetchMock = apiMock({
    check: () => checkOk('type=column|elements=title', true),
    submit: () => {
      submitCount += 1
      if (submitCount === 1) return jsonResponse({ ok: false, detail: 'gate_closed' }, 403)
      return secondPending
    },
  })
  const { container, getByRole } = renderPlayer(chartStart())
  clickStart(container)
  chartAnswer(container, 'column')
  clickCheck(container)
  await waitForFeedback(container)
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)

  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-error]')).toBeTruthy()
  })
  const alert = getByRole('alert')
  expect(alert.getAttribute('data-ppg-game-error')).toBe('gateClosed')
  expect(alert.getAttribute('data-ppg-game-error-scope')).toBe('submit')
  expect(alert.textContent).toContain(tGames.errors.gateClosed)
  expect(alert.textContent).not.toContain('gate_closed')
  await waitFor(() => {
    expect(document.activeElement).toBe(alert)
  })
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe('')
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).not.toBe(tGames.submitting)
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('round')

  const retry = container.querySelector<HTMLButtonElement>('[data-ppg-game-retry]')!
  expect(retry.textContent).toBe(tGames.retry as string)
  fireEvent.click(retry)
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(tGames.submitting)
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(true)
  resolveSecond({
    ok: true,
    status: 200,
    json: async () => oneItemSubmit(),
  })
  await waitForPhase(container, 'result')
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    `${fill(tGames.resultLive as string, { score: '1000', stars: '3' })} ${String(tGames.battleLiveEnemyDefeated)}`,
  )
  expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(2)
  expect(callsFor(fetchMock, '/api/games/check')).toHaveLength(1)
})

async function reachSingleChartSummary(container: HTMLElement) {
  clickStart(container)
  chartAnswer(container, 'column')
  clickCheck(container)
  await waitForFeedback(container)
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
}

test('415 unsupported media type maps to Thai invalid copy without exposing detail', async () => {
  apiMock({
    check: () => checkOk('type=column|elements=title', true),
    submit: () => jsonResponse({ ok: false, detail: 'unsupported_media_type' }, 415),
  })
  const { container, getByRole } = renderPlayer(chartStart())
  await reachSingleChartSummary(container)
  await waitFor(() => {
    expect(getByRole('alert').getAttribute('data-ppg-game-error')).toBe('invalid')
  })
  const alert = getByRole('alert')
  expect(alert.getAttribute('data-ppg-game-error-scope')).toBe('submit')
  expect(alert.textContent).toContain(tGames.errors.invalid)
  expect(alert.textContent).not.toContain('unsupported_media_type')
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe('')
  expect(container.querySelector('[data-ppg-game-retry]')).toBeTruthy()
})

test('network submit failure maps to Thai network copy and offers retry', async () => {
  apiMock({
    check: () => checkOk('type=column|elements=title', true),
    submit: () => Promise.reject(new Error('socket hang up')),
  })
  const { container, getByRole } = renderPlayer(chartStart())
  await reachSingleChartSummary(container)
  await waitFor(() => {
    expect(getByRole('alert').getAttribute('data-ppg-game-error')).toBe('network')
  })
  expect(getByRole('alert').textContent).toContain(tGames.errors.network)
  expect(getByRole('alert').textContent).not.toContain('socket hang up')
  expect(container.querySelector('[data-ppg-game-retry]')).toBeTruthy()
})

test('a non-JSON 500 response maps to the generic Thai error path without raw text', async () => {
  apiMock({
    check: () => checkOk('type=column|elements=title', true),
    submit: () =>
      Promise.resolve({
        ok: false,
        status: 500,
        json: async () => {
          throw new SyntaxError('unexpected token')
        },
      }),
  })
  const { container, getByRole } = renderPlayer(chartStart())
  await reachSingleChartSummary(container)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-error]')?.getAttribute('data-ppg-game-error')).toBe('generic')
  })
  const alert = getByRole('alert')
  expect(alert.textContent).toContain(tGames.errors.generic)
  expect(alert.textContent).not.toContain('unexpected token')
  expect(container.querySelector('[data-ppg-game-result]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe('')
  expect(container.querySelector('[data-ppg-game-retry]')).toBeTruthy()
})

test('feedback that does not cover the round items falls to the generic Thai error path', async () => {
  apiMock({
    check: () => checkOk('type=column|elements=title', true),
    submit: () =>
      jsonResponse(
        oneItemSubmit({
          feedback: [
            {
              order_index: 2,
              correct: true,
              correct_answer: 'type=column|elements=title',
              explanation_th: 'Wrong item',
            },
          ],
        }),
        200,
      ),
  })
  const { container } = renderPlayer(chartStart())
  await reachSingleChartSummary(container)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-error]')?.getAttribute('data-ppg-game-error')).toBe('generic')
  })
  expect(container.querySelector('[data-ppg-game-result]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-retry]')).toBeTruthy()
})

test('a malformed submit success payload falls to the generic Thai error path', async () => {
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
    { ...base, total_items: 2 },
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
    { ...base, total_items: 2, feedback: [feedbackBase, { ...feedbackBase }] },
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
    apiMock({
      check: () => checkOk('type=column|elements=title', true),
      submit: () => jsonResponse(payload, 200),
    })
    const { container, getByRole } = renderPlayer(chartStart())
    await reachSingleChartSummary(container)
    await waitFor(() => {
      const errorBox = container.querySelector('[data-ppg-game-error]')
      expect(errorBox?.getAttribute('data-ppg-game-error'), JSON.stringify(payload)).toBe('generic')
      expect(errorBox?.getAttribute('data-ppg-game-error-scope')).toBe('submit')
      expect(document.activeElement).toBe(errorBox)
    })
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('round')
    expect(container.querySelector('[data-ppg-game-result]')).toBeNull()
    expect(getByRole('alert').textContent).toContain(tGames.errors.generic)
    expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe('')
    expect(container.querySelector('[data-ppg-game-retry]')).toBeTruthy()
    vi.unstubAllGlobals()
  }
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
})

test('rerendering with a different game_key resets phase, answers and result', async () => {
  apiMock({
    check: () => checkOk('type=column|elements=title', true),
    submit: () => oneItemSubmit({ score: 600, stars: 1, best: { score: 600, stars: 1, is_personal_best: true }, reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' } }),
  })
  const tree = (start: GameStartOk) => (
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <GamePlayer start={start} />
    </NextIntlClientProvider>
  )
  const view = render(tree(chartStart()))
  const { container } = view
  await reachSingleChartSummary(container)
  await waitForPhase(container, 'result')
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
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-check]')?.disabled).toBe(true)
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

test('grade helper thresholds are reflected in the rendered result badge', () => {
  expect(gameGradeForScore(900)).toBe('S')
  expect(gameGradeForScore(899)).toBe('A')
  expect(gameGradeForScore(800)).toBe('A')
  expect(gameGradeForScore(799)).toBe('B')
  expect(gameGradeForScore(700)).toBe('B')
  expect(gameGradeForScore(699)).toBe('C')
})
