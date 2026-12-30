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
import { GameEnemy, gameEnemyForTemplate } from '../../components/games/GameEnemy'
import { GamePlayer } from '../../components/games/GamePlayer'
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

function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''))
}

const enemyNameKey: Record<string, string> = {
  slide_clinic: 'enemyBugName',
  chart_lab: 'enemyChartName',
  stage_cue: 'enemyStageName',
}

const battleAttack = (template: string, hp: number) =>
  fill(text('battleLiveAttack'), { enemy: text(enemyNameKey[template]), hp })

const battleEnemyAttack = (hearts: number) =>
  fill(text('battleLiveEnemyAttack'), { count: hearts })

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

const chartItem = (order: number): GameItem => ({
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
    tools: [
      { key: 'a', label_th: 'Tool A' },
      { key: 'b', label_th: 'Tool B' },
      { key: 'c', label_th: 'Tool C' },
      { key: 'd', label_th: 'Tool D' },
      { key: 'e', label_th: 'Tool E' },
    ],
  },
})

const stageItem = (order: number): GameItem => ({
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

function startFor(template: 'slide_clinic' | 'chart_lab' | 'stage_cue', count: number, overrides: Partial<GameStartOk> = {}): GameStartOk {
  const items =
    template === 'slide_clinic'
      ? Array.from({ length: count }, (_, index) => slideItem(index + 1))
      : template === 'stage_cue'
        ? Array.from({ length: count }, (_, index) => stageItem(index + 1))
        : Array.from({ length: count }, (_, index) => chartItem(index + 1))
  const meta =
    template === 'slide_clinic'
      ? { game_key: 'chapter-04-text-doctor', chapter_key: 'chapter-04', title_th: 'Slide Clinic', description_th: 'Find the weak slide' }
      : template === 'stage_cue'
        ? { game_key: 'chapter-08-timing-director', chapter_key: 'chapter-08', title_th: 'Stage Cue', description_th: 'Place the cue cards' }
        : { game_key: 'chapter-06-chart-match', chapter_key: 'chapter-06', title_th: 'Chart Lab', description_th: 'Match charts' }
  return {
    status: 'ok',
    game: { ...meta, template },
    items,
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

function chartAnswer(container: HTMLElement, typeKey = 'column') {
  fireEvent.click(container.querySelector<HTMLButtonElement>(`[data-ppg-chart-type="${typeKey}"]`)!)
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
        correct_answer: 'type=column|elements=',
        explanation_th: 'Explanation 1',
      },
    ],
    best: { score: 1000, stars: 3, is_personal_best: true },
    reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
    ...overrides,
  }
}

test('intro boss preview names the per-template enemy and taunt with an accessible sprite', () => {
  const cases: Array<{ template: 'slide_clinic' | 'chart_lab' | 'stage_cue'; nameKey: string; tauntKey: string; slug: string }> = [
    { template: 'slide_clinic', nameKey: 'enemyBugName', tauntKey: 'enemyBugTaunt', slug: 'bug' },
    { template: 'chart_lab', nameKey: 'enemyChartName', tauntKey: 'enemyChartTaunt', slug: 'glitch' },
    { template: 'stage_cue', nameKey: 'enemyStageName', tauntKey: 'enemyStageTaunt', slug: 'phantom' },
  ]
  for (const entry of cases) {
    const { container, unmount } = renderPlayer(startFor(entry.template, 1))
    const preview = container.querySelector('[data-ppg-game-boss]')
    expect(preview?.getAttribute('data-ppg-game-boss')).toBe(entry.slug)
    expect(preview?.textContent).toContain(text('bossLabel'))
    expect(preview?.textContent).toContain(text(entry.nameKey))
    expect(preview?.querySelector('[data-ppg-game-boss-taunt]')?.textContent).toBe(text(entry.tauntKey))
    const enemy = preview?.querySelector('[data-ppg-enemy]')
    expect(enemy?.getAttribute('role')).toBe('img')
    expect(enemy?.getAttribute('data-ppg-enemy')).toBe(entry.slug)
    expect(enemy?.getAttribute('data-ppg-enemy-mood')).toBe('idle')
    expect(enemy?.getAttribute('aria-label')).toBe(fill(text('enemyAria'), { name: text(entry.nameKey) }))
    expect(enemy?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    expect(container.querySelector('[data-ppg-game-start]')).toBeTruthy()
    unmount()
  }
  expect(gameEnemyForTemplate('slide_clinic').slug).toBe('bug')
  expect(gameEnemyForTemplate('chart_lab').slug).toBe('glitch')
  expect(gameEnemyForTemplate('stage_cue').slug).toBe('phantom')
  expect(gameEnemyForTemplate('scenario_branch').slug).toBe('bug')
})

test('GameEnemy renders every mood with role img, Thai state label and aria-hidden pixel art', () => {
  const moods = ['idle', 'attack', 'hit', 'defeated'] as const
  for (const template of ['slide_clinic', 'chart_lab', 'stage_cue'] as const) {
    for (const mood of moods) {
      const meta = gameEnemyForTemplate(template)
      const label = fill(text('enemyStateAria'), {
        name: text(meta.nameKey),
        state: text(
          mood === 'idle'
            ? 'enemyMoodIdle'
            : mood === 'attack'
              ? 'enemyMoodAttack'
              : mood === 'hit'
                ? 'enemyMoodHit'
                : 'enemyMoodDefeated',
        ),
      })
      const { container, unmount } = render(
        <NextIntlClientProvider locale="th" messages={thMessages}>
          <GameEnemy template={template} mood={mood} label={label} />
        </NextIntlClientProvider>,
      )
      const enemy = container.querySelector('[data-ppg-enemy]')
      expect(enemy?.getAttribute('role')).toBe('img')
      expect(enemy?.getAttribute('aria-label')).toBe(label)
      expect(enemy?.getAttribute('data-ppg-enemy')).toBe(meta.slug)
      expect(enemy?.getAttribute('data-ppg-enemy-mood')).toBe(mood)
      expect(enemy?.className).toContain(`ppg-game-enemy--${mood}`)
      const svg = enemy?.querySelector('svg')
      expect(svg?.getAttribute('aria-hidden')).toBe('true')
      const shapes = enemy?.querySelectorAll('rect, g')
      expect((shapes?.length ?? 0)).toBeGreaterThan(0)
      unmount()
    }
  }
})

test('six-mission battle: each correct deals ceil(100/6)=17 damage, HP bar/live update, FEVER critical label and defeated enemy', async () => {
  apiMock({
    check: () => checkOk('type=column|elements=', true),
    submit: () => passedResult({ total_items: 6, score: 1000, correct_count: 6 }),
  })
  const { container } = renderPlayer(startFor('chart_lab', 6))
  clickStart(container, 'practice')

  const battle = () => container.querySelector('[data-ppg-game-battle="true"]')
  const hpBar = () => container.querySelector('[role="progressbar"]')
  const enemySprite = () => container.querySelector('[data-ppg-game-battle] [data-ppg-enemy]')
  expect(battle()?.getAttribute('data-ppg-battle-enemy')).toBe('glitch')
  expect(battle()?.getAttribute('data-ppg-battle-hero-pose')).toBe('idle')
  expect(battle()?.getAttribute('data-ppg-battle-enemy-mood')).toBe('idle')
  expect(container.querySelector('[data-ppg-battle-hero-name]')?.textContent).toBe(text('heroName'))
  expect(container.querySelector('[data-ppg-battle-hero-level]')?.textContent).toBe(text('heroLevel'))
  expect(container.querySelector('[data-ppg-battle-hero] img')?.getAttribute('src')).toBe(
    '/assets/v3-illustrations/mascot-power.png',
  )
  expect(container.querySelector('[data-ppg-battle-hearts]')?.getAttribute('data-ppg-battle-hearts')).toBe('3')
  expect(container.querySelector('[data-ppg-battle-hearts]')?.getAttribute('aria-label')).toBe(
    fill(text('battleHeroHeartsLabel'), { count: 3 }),
  )
  expect(container.querySelector('[data-ppg-battle-enemy-name]')?.textContent).toBe(text('enemyChartName'))
  expect(container.querySelector('[data-ppg-battle-hp-text]')?.textContent).toBe(fill(text('enemyHpText'), { hp: 100 }))
  expect(hpBar()?.getAttribute('aria-valuemin')).toBe('0')
  expect(hpBar()?.getAttribute('aria-valuemax')).toBe('100')
  expect(hpBar()?.getAttribute('aria-valuenow')).toBe('100')
  expect(hpBar()?.getAttribute('aria-label')).toBe(
    fill(text('battleEnemyHpLabel'), { enemy: text('enemyChartName') }),
  )
  expect(hpBar()?.getAttribute('aria-valuetext')).toBe(fill(text('battleEnemyHpValue'), { hp: 100 }))
  expect(enemySprite()?.getAttribute('aria-label')).toBe(
    fill(text('enemyStateAria'), { name: text('enemyChartName'), state: text('enemyMoodIdle') }),
  )
  expect(container.querySelectorAll('[data-ppg-game-live]')).toHaveLength(1)

  const expectedHp = [83, 66, 49, 32, 15, 0]
  for (let mission = 1; mission <= 6; mission += 1) {
    chartAnswer(container)
    clickCheck(container)
    await waitForFeedback(container)
    const hp = expectedHp[mission - 1]
    expect(hpBar()?.getAttribute('aria-valuenow')).toBe(String(hp))
    expect(hpBar()?.getAttribute('data-ppg-battle-enemy-hp')).toBe(String(hp))
    expect(container.querySelector('[data-ppg-battle-hp-text]')?.textContent).toBe(
      fill(text('enemyHpText'), { hp }),
    )
    const fillEl = container.querySelector<HTMLElement>('.ppg-game-battle-hp-fill')
    expect(fillEl?.style.getPropertyValue('--ppg-battle-hp')).toBe(`${hp}%`)
    const damage = container.querySelector('[data-ppg-battle-damage]')
    expect(damage?.getAttribute('data-ppg-battle-damage')).toBe('17')
    expect(damage?.textContent).toContain('-17')
    expect(battle()?.getAttribute('data-ppg-battle-fx')).toBe('attack')
    expect(container.querySelector('[data-ppg-battle-projectile="attack"]')).toBeTruthy()
    expect(battle()?.getAttribute('data-ppg-battle-hero-pose')).toBe('attack')
    expect(enemySprite()?.getAttribute('data-ppg-enemy-mood')).toBe('hit')
    const fever = mission >= 3
    expect(battle()?.getAttribute('data-ppg-battle-fever')).toBe(fever ? 'true' : null)
    if (mission === 1) {
      expect(damage?.getAttribute('data-ppg-battle-critical')).toBeNull()
      expect(container.querySelector('[data-ppg-battle-critical-label]')).toBeNull()
    }
    if (mission === 3) {
      expect(battle()?.getAttribute('data-ppg-battle-fever')).toBe('true')
      expect(damage?.getAttribute('data-ppg-battle-critical')).toBe('true')
      expect(container.querySelector('[data-ppg-battle-critical-label]')?.textContent).toBe(
        text('battleCritical'),
      )
      expect(damage?.getAttribute('data-ppg-battle-damage')).toBe('17')
    }
    const base = fill(text('checkLiveCorrect'), { current: mission, total: 6, combo: mission })
    const feverStart = mission === 3 ? ` ${text('feverStart')}` : ''
    const defeated = hp === 0 ? ` ${text('battleLiveEnemyDefeated')}` : ''
    expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
      `${base}${feverStart} ${battleAttack('chart_lab', hp)}${defeated}`,
    )
    expect(container.querySelector('[data-ppg-game-feedback]')).toBeTruthy()
    if (mission < 6) {
      clickNext(container)
      await waitFor(() => {
        expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe(
          String(mission + 1),
        )
      })
      // Next skips/clears the previous mission's battle choreography.
      expect(battle()?.getAttribute('data-ppg-battle-fx')).toBeNull()
      expect(container.querySelector('[data-ppg-battle-float]')).toBeNull()
    }
  }

  // Animationend on the damage float clears the hit frame; HP 0 stays defeated.
  fireEvent.animationEnd(container.querySelector('[data-ppg-battle-float="damage"]')!)
  expect(battle()?.getAttribute('data-ppg-battle-fx')).toBeNull()
  expect(battle()?.getAttribute('data-ppg-battle-enemy-mood')).toBe('defeated')
  expect(enemySprite()?.getAttribute('data-ppg-enemy-mood')).toBe('defeated')
  expect(enemySprite()?.getAttribute('aria-label')).toBe(
    fill(text('enemyStateAria'), { name: text('enemyChartName'), state: text('enemyMoodDefeated') }),
  )
  expect(container.querySelector('[data-ppg-battle-enemy-hp="0"]')).toBeTruthy()
})

test('wrong answer: enemy attacks, hero is hurt, a heart pops and combo resets without blocking Next', async () => {
  apiMock({
    check: () => checkOk('type=column|elements=', false),
    submit: () => ({} as never),
  })
  const { container } = renderPlayer(startFor('chart_lab', 2))
  clickStart(container, 'challenge')
  chartAnswer(container)
  clickCheck(container)
  await waitForFeedback(container)

  const battle = () => container.querySelector('[data-ppg-game-battle="true"]')
  expect(battle()?.getAttribute('data-ppg-battle-fx')).toBe('enemyAttack')
  expect(battle()?.getAttribute('data-ppg-battle-hero-pose')).toBe('hurt')
  expect(battle()?.getAttribute('data-ppg-battle-enemy-mood')).toBe('attack')
  expect(container.querySelector('[data-ppg-game-battle] [data-ppg-enemy]')?.getAttribute('data-ppg-enemy-mood')).toBe(
    'attack',
  )
  expect(container.querySelector('[data-ppg-battle-projectile="enemyAttack"]')).toBeTruthy()
  const heartFloat = container.querySelector('[data-ppg-battle-heart-lost-float="true"]')
  expect(heartFloat?.textContent).toBe(text('battleHeartFloat'))
  expect(container.querySelector('[data-ppg-battle-damage]')).toBeNull()
  expect(container.querySelector('[data-ppg-battle-hearts]')?.getAttribute('data-ppg-battle-hearts')).toBe('2')
  expect(container.querySelector('[data-ppg-battle-hearts]')?.getAttribute('aria-label')).toBe(
    fill(text('battleHeroHeartsLabel'), { count: 2 }),
  )
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('2')
  expect(container.querySelector('[data-ppg-battle-enemy-hp]')?.getAttribute('data-ppg-battle-enemy-hp')).toBe('100')
  expect(container.querySelector('[data-ppg-game-combo]')?.getAttribute('data-ppg-game-combo')).toBe('0')
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    `${fill(text('checkLiveWrong'), { current: 1, total: 2, hearts: 2 })} ${battleEnemyAttack(2)}`,
  )
  // Feedback/Next stays usable immediately while the attack choreography runs.
  const next = container.querySelector<HTMLButtonElement>('[data-ppg-game-feedback-next]')
  expect(next?.disabled).toBe(false)

  // animationend clears the choreography and the enemy returns to idle.
  fireEvent.animationEnd(heartFloat!)
  expect(battle()?.getAttribute('data-ppg-battle-fx')).toBeNull()
  expect(battle()?.getAttribute('data-ppg-battle-hero-pose')).toBe('idle')
  expect(battle()?.getAttribute('data-ppg-battle-enemy-mood')).toBe('idle')
  expect(container.querySelector('[data-ppg-battle-float]')).toBeNull()
})

test('Arcade Rush timeout makes the enemy attack, drains a heart and announces the hit', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(20_000_000)
  apiMock({
    check: () => checkOk('type=column|elements=', true),
    submit: () => ({} as never),
  })
  const { container } = renderPlayer(startFor('chart_lab', 1))
  clickStart(container, 'challenge')
  act(() => {
    vi.advanceTimersByTime(15_000)
  })
  await settleMicrotasks()
  expect(container.querySelector('[data-ppg-game-feedback]')?.getAttribute('data-ppg-game-feedback-timeout')).toBe(
    'true',
  )
  expect(container.querySelector('[data-ppg-game-battle]')?.getAttribute('data-ppg-battle-fx')).toBe('enemyAttack')
  expect(container.querySelector('[data-ppg-battle-hero-pose]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-game-battle]')?.getAttribute('data-ppg-battle-hero-pose')).toBe('hurt')
  expect(container.querySelector('[data-ppg-battle-heart-lost-float="true"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-battle-hearts]')?.getAttribute('data-ppg-battle-hearts')).toBe('2')
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    `${fill(text('checkLiveTimeout'), { current: 1, total: 1, hearts: 2 })} ${battleEnemyAttack(2)}`,
  )
})

test('Training battle continues at zero hearts: the enemy still attacks on a wrong answer', async () => {
  apiMock({
    check: () => checkOk('type=column|elements=', false),
    submit: () => ({} as never),
  })
  const { container } = renderPlayer(startFor('chart_lab', 4))
  clickStart(container, 'practice')
  for (let order = 1; order <= 3; order += 1) {
    chartAnswer(container)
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
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('0')
  expect(container.querySelector('[data-ppg-battle-hearts]')?.getAttribute('data-ppg-battle-hearts')).toBe('0')
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('round')

  chartAnswer(container)
  clickCheck(container)
  await waitForFeedback(container)
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('round')
  expect(container.querySelector('[data-ppg-game-battle]')?.getAttribute('data-ppg-battle-fx')).toBe('enemyAttack')
  expect(container.querySelector('[data-ppg-game-battle]')?.getAttribute('data-ppg-battle-hero-pose')).toBe('hurt')
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('0')
  expect(container.querySelector('[data-ppg-battle-heart-lost-float="true"]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    `${fill(text('checkLiveWrong'), { current: 4, total: 4, hearts: 0 })} ${battleEnemyAttack(0)}`,
  )
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-feedback-next]')?.disabled).toBe(false)
})

test('Arcade Rush heartbreak auto-finishes as a defeat: banner, enemy remains and defeat sound cue', async () => {
  FakeAudioContext.instances = []
  ;(window as unknown as { AudioContext?: unknown }).AudioContext = FakeAudioContext
  apiMock({
    check: () => checkOk('type=column|elements=', false),
    submit: () =>
      jsonResponse({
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
          correct_answer: 'type=column|elements=',
          explanation_th: `Explanation ${order_index}`,
        })),
        best: { score: 200, stars: 1, is_personal_best: true },
        reward: { xp_awarded: 0, daily_xp: 10, daily_cap: 50, reason: 'not_cleared' },
      }),
  })
  const { container } = renderPlayer(startFor('chart_lab', 3))
  clickStart(container, 'challenge')
  for (let order = 1; order <= 2; order += 1) {
    chartAnswer(container)
    clickCheck(container)
    await waitForFeedback(container)
    clickNext(container)
    await waitFor(() => {
      expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe(
        String(order + 1),
      )
    })
  }
  chartAnswer(container)
  clickCheck(container)
  await waitForPhase(container, 'result')
  expect(container.querySelector('[data-ppg-game-auto-finish]')?.getAttribute('data-ppg-game-auto-finish')).toBe(
    'hearts',
  )
  expect(container.querySelector('[data-ppg-game-result]')?.getAttribute('data-ppg-game-passed')).toBe('false')
  const resultBattle = container.querySelector('[data-ppg-game-battle="true"]')
  expect(resultBattle?.getAttribute('data-ppg-battle-mode')).toBe('result')
  expect(resultBattle?.getAttribute('data-ppg-battle-outcome')).toBe('defeat')
  expect(resultBattle?.getAttribute('data-ppg-battle-enemy-mood')).toBe('idle')
  expect(resultBattle?.getAttribute('data-ppg-battle-hero-pose')).toBe('defeat')
  expect(resultBattle?.getAttribute('data-ppg-battle-final-blow')).toBeNull()
  expect(container.querySelector('[data-ppg-game-battle] [data-ppg-enemy]')?.getAttribute('data-ppg-enemy-mood')).toBe(
    'idle',
  )
  expect(container.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('100')
  expect(container.querySelector('[data-ppg-battle-hp-text]')?.textContent).toBe(
    fill(text('enemyHpText'), { hp: 100 }),
  )
  const banner = container.querySelector('[data-ppg-battle-banner="defeat"]')
  expect(banner?.textContent).toContain(text('battleDefeatTitle'))
  expect(banner?.textContent).toContain(text('battleDefeatBody'))
  expect(container.querySelector('[data-ppg-battle-final-blow]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-confetti]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    `${fill(text('resultLive'), { score: 200, stars: 1 })} ${text('battleLiveDefeat')}`,
  )
  const oscillators = FakeAudioContext.instances[0].oscillators
  expect(oscillators[oscillators.length - 1]?.frequency.value).toBe(146.83)
})

test('victory follows server passed even with enemy HP remaining: final blow, defeated enemy, hero victory pose and confetti', async () => {
  apiMock({
    check: (body) => checkOk('type=column|elements=', Number(body.order_index) === 1),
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
          { order_index: 1, correct: true, correct_answer: 'type=column|elements=', explanation_th: 'Explanation 1' },
          { order_index: 2, correct: false, correct_answer: 'type=column|elements=', explanation_th: 'Explanation 2' },
        ],
        best: { score: 600, stars: 1, is_personal_best: true },
        reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
      }),
  })
  const { container } = renderPlayer(startFor('chart_lab', 2))
  clickStart(container, 'practice')
  chartAnswer(container)
  clickCheck(container)
  await waitForFeedback(container)
  // One correct hit: 50 damage, enemy still at 50 HP.
  expect(container.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('50')
  expect(container.querySelector('[data-ppg-battle-damage]')?.getAttribute('data-ppg-battle-damage')).toBe('50')
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    `${fill(text('checkLiveCorrect'), { current: 1, total: 2, combo: 1 })} ${battleAttack('chart_lab', 50)}`,
  )
  clickNext(container)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe('2')
  })
  chartAnswer(container)
  clickCheck(container)
  await waitForFeedback(container)
  clickNext(container)
  await waitForPhase(container, 'result')

  const resultBattle = container.querySelector('[data-ppg-game-battle="true"]')
  expect(resultBattle?.getAttribute('data-ppg-battle-mode')).toBe('result')
  expect(resultBattle?.getAttribute('data-ppg-battle-outcome')).toBe('victory')
  expect(resultBattle?.getAttribute('data-ppg-battle-enemy-mood')).toBe('defeated')
  expect(resultBattle?.getAttribute('data-ppg-battle-hero-pose')).toBe('victory')
  expect(resultBattle?.getAttribute('data-ppg-battle-final-blow')).toBe('true')
  expect(container.querySelector('[data-ppg-game-battle] [data-ppg-enemy]')?.getAttribute('data-ppg-enemy-mood')).toBe(
    'defeated',
  )
  expect(container.querySelector('p.ppg-game-battle-final-blow')?.textContent).toBe(
    text('battleFinalBlow'),
  )
  expect(container.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('0')
  expect(container.querySelector('[data-ppg-battle-hp-text]')?.textContent).toBe(fill(text('enemyHpText'), { hp: 0 }))
  const banner = container.querySelector('[data-ppg-battle-banner="victory"]')
  expect(banner?.textContent).toContain(text('battleVictoryTitle'))
  expect(banner?.textContent).toContain(fill(text('battleVictoryBody'), { enemy: text('enemyChartName') }))
  expect(container.querySelector('[data-ppg-game-confetti]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    `${fill(text('resultLive'), { score: 600, stars: 1 })} ${text('battleLiveEnemyDefeated')}`,
  )
})

test('a passed run with enemy HP at zero shows victory without a final blow and plays the win cue', async () => {
  FakeAudioContext.instances = []
  ;(window as unknown as { AudioContext?: unknown }).AudioContext = FakeAudioContext
  apiMock({
    check: () => checkOk('type=column|elements=', true),
    submit: () => jsonResponse(passedResult()),
  })
  const { container } = renderPlayer(startFor('chart_lab', 1))
  clickStart(container, 'practice')
  chartAnswer(container)
  clickCheck(container)
  await waitForFeedback(container)
  expect(container.querySelector('[data-ppg-battle-damage]')?.getAttribute('data-ppg-battle-damage')).toBe('100')
  clickNext(container)
  await waitForPhase(container, 'result')
  const resultBattle = container.querySelector('[data-ppg-game-battle="true"]')
  expect(resultBattle?.getAttribute('data-ppg-battle-outcome')).toBe('victory')
  expect(resultBattle?.getAttribute('data-ppg-battle-final-blow')).toBeNull()
  expect(container.querySelector('[data-ppg-battle-final-blow]')).toBeNull()
  expect(container.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('0')
  expect(container.querySelector('[data-ppg-battle-banner="victory"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-game-confetti]')).toBeTruthy()
  const oscillators = FakeAudioContext.instances[0].oscillators
  expect(oscillators[oscillators.length - 1]?.frequency.value).toBe(1046.5)
})

test('replay resets the battle HP, moods, hearts and choreography', async () => {
  apiMock({
    check: () => checkOk('type=column|elements=', true),
    submit: () => jsonResponse(passedResult()),
  })
  const { container } = renderPlayer(startFor('chart_lab', 1))
  clickStart(container, 'practice')
  chartAnswer(container)
  clickCheck(container)
  await waitForFeedback(container)
  clickNext(container)
  await waitForPhase(container, 'result')
  expect(container.querySelector('[data-ppg-game-battle]')?.getAttribute('data-ppg-battle-outcome')).toBe('victory')

  fireEvent.click(container.querySelector('[data-ppg-game-replay]')!)
  releaseReady(container)
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('round')
  const battle = container.querySelector('[data-ppg-game-battle="true"]')
  expect(battle?.getAttribute('data-ppg-battle-mode')).toBe('round')
  expect(battle?.getAttribute('data-ppg-battle-outcome')).toBeNull()
  expect(battle?.getAttribute('data-ppg-battle-fx')).toBeNull()
  expect(battle?.getAttribute('data-ppg-battle-enemy-mood')).toBe('idle')
  expect(battle?.getAttribute('data-ppg-battle-hero-pose')).toBe('idle')
  expect(container.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('100')
  expect(container.querySelector('[data-ppg-battle-hp-text]')?.textContent).toBe(
    fill(text('enemyHpText'), { hp: 100 }),
  )
  expect(container.querySelector('[data-ppg-battle-hearts]')?.getAttribute('data-ppg-battle-hearts')).toBe('3')
  expect(container.querySelector('[data-ppg-battle-float]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    fill(text('roundStarted'), { current: 1, total: 1 }),
  )
})

test('reduced motion updates battle state instantly with no choreography or floats', async () => {
  installReducedMotionPreference()
  apiMock({
    check: (body) => checkOk('type=column|elements=', Number(body.order_index) === 1),
    submit: () => ({} as never),
  })
  const { container } = renderPlayer(startFor('chart_lab', 2))
  clickStart(container, 'practice')
  chartAnswer(container)
  clickCheck(container)
  await waitForFeedback(container)
  const battle = () => container.querySelector('[data-ppg-game-battle="true"]')
  expect(container.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('50')
  expect(container.querySelector('[data-ppg-battle-hp-text]')?.textContent).toBe(
    fill(text('enemyHpText'), { hp: 50 }),
  )
  expect(battle()?.getAttribute('data-ppg-battle-fx')).toBeNull()
  expect(battle()?.getAttribute('data-ppg-battle-hero-pose')).toBe('idle')
  expect(battle()?.getAttribute('data-ppg-battle-enemy-mood')).toBe('idle')
  expect(container.querySelector('[data-ppg-battle-float]')).toBeNull()
  expect(container.querySelector('[data-ppg-battle-projectile]')).toBeNull()
  expect(container.querySelector('[data-ppg-battle-impact]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    `${fill(text('checkLiveCorrect'), { current: 1, total: 2, combo: 1 })} ${battleAttack('chart_lab', 50)}`,
  )
  clickNext(container)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-question]')?.getAttribute('data-ppg-game-question')).toBe('2')
  })
  chartAnswer(container)
  clickCheck(container)
  await waitForFeedback(container)
  expect(container.querySelector('[data-ppg-game-hearts]')?.getAttribute('data-ppg-game-hearts')).toBe('2')
  expect(battle()?.getAttribute('data-ppg-battle-fx')).toBeNull()
  expect(container.querySelector('[data-ppg-battle-heart-lost-float="true"]')).toBeNull()
})

test('battle CSS covers forced-colors, reduced-motion, print and no raw palette values', async () => {
  const fs = await import('node:fs')
  const css = fs.readFileSync('app/styles/components.css', 'utf8')
  const forcedStart = css.indexOf('@media (forced-colors: active)')
  const reducedStart = css.indexOf('@media (prefers-reduced-motion: reduce)', forcedStart)
  const printStart = css.indexOf('@media print', reducedStart)
  const forced = css.slice(forcedStart, reducedStart)
  const reduced = css.slice(reducedStart, printStart)
  const print = css.slice(printStart)
  expect(forced).toContain('.ppg-game-battle')
  expect(forced).toContain('.ppg-game-battle-hp-fill')
  expect(forced).toContain('background-color: Highlight')
  expect(forced).toContain('.ppg-game-enemy-part-body')
  expect(forced).toContain('fill: CanvasText')
  expect(forced).toContain('.ppg-game-boss-preview')
  expect(reduced).toMatch(/\.ppg-game-battle-hp-fill\s*\{[^}]*transition:\s*none/)
  expect(reduced).toMatch(/\.ppg-game-battle-float[\s\S]*display:\s*none/)
  expect(reduced).toMatch(/\.ppg-game-enemy \.ppg-game-enemy-svg/)
  expect(reduced).toMatch(/\.ppg-game-battle-hero-img/)
  expect(print).toContain('.ppg-game-battle-projectile')
  expect(print).toContain('.ppg-game-battle-float')
  expect(print).toContain('.ppg-game-boss-preview')
  // Result arena stays a live group; final-blow text is visible copy.
  const { container } = render(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <BattleStage
        template="stage_cue"
        enemyHp={0}
        enemyMood="defeated"
        heroPose="victory"
        outcome="victory"
        finalBlow
      />
    </NextIntlClientProvider>,
  )
  expect(container.querySelector('[data-ppg-game-battle]')?.getAttribute('role')).toBe('group')
  expect(container.querySelector('[data-ppg-game-battle]')?.getAttribute('aria-label')).toBe(
    fill(text('battleResultLabel'), { enemy: text('enemyStageName') }),
  )
  expect(container.querySelector('[data-ppg-battle-final-blow="true"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-battle-enemy-mood="defeated"]')).toBeTruthy()
})
