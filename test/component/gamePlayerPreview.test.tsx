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

import { GamePlayer } from '../../components/games/GamePlayer'
import type { GameStartOk, GameSubmitOk } from '../../lib/games'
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

const games = thMessages.games as unknown as Record<string, string>
const previewErrors = thMessages.games.previewErrors as unknown as Record<string, string>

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

function previewApiMock(handlers: {
  check?: (body: JsonBody) => unknown
  submit?: (body: JsonBody) => unknown
}): FetchMock {
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const body = init?.body ? (JSON.parse(String(init.body)) as JsonBody) : {}
    const handler =
      url === '/api/admin/arcade/check'
        ? handlers.check
        : url === '/api/admin/arcade/submit'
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

function previewChartStart(overrides: Partial<GameStartOk> = {}): GameStartOk {
  return {
    status: 'ok',
    game: {
      game_key: 'chapter-06-chart-match',
      chapter_key: 'chapter-06',
      template: 'chart_lab',
      title_th: 'Chart Match',
      description_th: 'Match the chart',
    },
    items: [
      {
        order_index: 1,
        prompt_th: 'Prompt 1',
        payload: {
          kind: 'chart_lab',
          story_th: 'Story 1',
          title_th: 'Monthly visitors',
          axis_x_th: 'Month',
          axis_y_th: 'Visits',
          legend_th: 'Visitors',
          data: { labels: ['One', 'Two'], values: [10, 20] },
          chartOptions,
          elementOptions,
        },
      },
    ],
    best: { score: 0, stars: 0 },
    attempts: 0,
    reward: { xp_per_clear: 0, daily_cap: 50, daily_xp: 0, cleared: false },
    ...overrides,
  }
}

type PreviewSubmitPayload = Omit<GameSubmitOk, 'reward'> & {
  reward: Omit<GameSubmitOk['reward'], 'reason'> & {
    reason: GameSubmitOk['reward']['reason'] | 'preview'
  }
}

function previewSubmit(overrides: Partial<PreviewSubmitPayload> = {}): PreviewSubmitPayload {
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
    best: { score: 1000, stars: 3, is_personal_best: false },
    reward: { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'preview' },
    ...overrides,
  }
}

function renderPreviewPlayer(start: GameStartOk) {
  return render(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <GamePlayer start={start} preview={{ backHref: '/admin/arcade' }} />
    </NextIntlClientProvider>,
  )
}

function releaseReady(container: HTMLElement) {
  const go = container.querySelector('.ppg-game-ready-word--go')
  if (go) fireEvent.animationEnd(go)
}

function clickStart(container: HTMLElement) {
  fireEvent.click(container.querySelector('[data-ppg-game-mode-option="practice"]')!)
  fireEvent.click(container.querySelector('[data-ppg-game-start]')!)
  releaseReady(container)
}

function chartAnswer(container: HTMLElement, typeKey: string, elementKeys: string[] = []) {
  fireEvent.click(container.querySelector<HTMLButtonElement>(`[data-ppg-chart-type="${typeKey}"]`)!)
  for (const key of elementKeys) {
    fireEvent.click(
      container.querySelector<HTMLButtonElement>(`[data-ppg-chart-element="${key}"]`)!,
    )
  }
}

async function waitForFeedback(container: HTMLElement) {
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-feedback]')).toBeTruthy()
  })
}

async function waitForPhase(container: HTMLElement, phase: string) {
  await waitFor(() => {
    expect(
      container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase'),
    ).toBe(phase)
  })
}

test('preview intro shows the persistent preview notice/back link and replaces XP/high-score claims', () => {
  const { container } = renderPreviewPlayer(previewChartStart())
  expect(container.querySelector('[data-ppg-game-preview="true"]')).toBeTruthy()
  expect(container.querySelector('.ppg-game-preview-text')?.textContent).toBe(games.previewBanner)
  const previewBack = container.querySelector('[data-ppg-game-preview-back="true"]')
  expect(previewBack?.getAttribute('href')).toBe('/admin/arcade')
  expect(previewBack?.textContent).toBe(games.previewBackLink)

  expect(container.querySelector('[data-ppg-game-preview-highscore="true"]')?.textContent).toBe(
    games.previewHighscoreNote,
  )
  expect(container.textContent).not.toContain(games.notPlayedYet)
  expect(container.querySelector('[data-ppg-game-preview-reward="true"]')?.textContent).toBe(
    games.previewRewardNote,
  )
  expect(container.textContent).not.toContain(
    games.rewardNote.replace('{xp}', '0').replace('{cap}', '50'),
  )
  expect(container.textContent).not.toContain(
    games.dailyProgress.replace('{daily}', '0').replace('{cap}', '50'),
  )
  const backArcade = container.querySelector('[data-ppg-game-back-arcade="true"]')
  expect(backArcade?.getAttribute('href')).toBe('/admin/arcade')
  expect(backArcade?.textContent).toBe(games.previewBackLink)

  // Learner player still renders the real reward/high-score copy.
  cleanup()
  const learner = render(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <GamePlayer
        start={previewChartStart({
          reward: { xp_per_clear: 10, daily_cap: 50, daily_xp: 0, cleared: false },
        })}
      />
    </NextIntlClientProvider>,
  )
  expect(learner.container.querySelector('[data-ppg-game-preview="true"]')).toBeNull()
  expect(learner.container.querySelector('[data-ppg-game-preview-highscore="true"]')).toBeNull()
  expect(learner.container.textContent).toContain(games.notPlayedYet)
  expect(learner.container.textContent).toContain(
    games.rewardNote.replace('{xp}', '10').replace('{cap}', '50'),
  )
})

test('preview round/check/submit use the admin endpoints, show preview reward copy, no router.refresh and replay works', async () => {
  const fetchMock = previewApiMock({
    check: (body) =>
      jsonResponse({
        ok: true,
        correct: body.answer === 'type=column|elements=title',
        correct_answer: 'type=column|elements=title',
        explanation_th: 'Explanation for item 1',
      }),
    submit: () => previewSubmit(),
  })
  const { container } = renderPreviewPlayer(previewChartStart())
  clickStart(container)

  // Persistent preview notice in round.
  expect(container.querySelector('[data-ppg-game-preview="true"]')).toBeTruthy()
  chartAnswer(container, 'column', ['title'])
  fireEvent.click(container.querySelector('[data-ppg-game-check]')!)
  await waitForFeedback(container)

  const checkCalls = callsFor(fetchMock, '/api/admin/arcade/check')
  expect(checkCalls).toHaveLength(1)
  expect(callsFor(fetchMock, '/api/games/check')).toHaveLength(0)
  expect(callBody(checkCalls[0])).toEqual({
    game_key: 'chapter-06-chart-match',
    order_index: 1,
    answer: 'type=column|elements=title',
  })

  fireEvent.click(container.querySelector('[data-ppg-game-submit="true"]')!)
  await waitForPhase(container, 'result')

  const submitCalls = callsFor(fetchMock, '/api/admin/arcade/submit')
  expect(submitCalls).toHaveLength(1)
  expect(callsFor(fetchMock, '/api/games/submit')).toHaveLength(0)
  const submitBody = callBody(submitCalls[0])
  expect(submitBody).toMatchObject({
    game_key: 'chapter-06-chart-match',
    answers: { '1': 'type=column|elements=title' },
    mode: 'practice',
  })
  expect(submitBody).not.toHaveProperty('score')
  expect(refreshMock).not.toHaveBeenCalled()

  // Preview result keeps the shared result features but hides learner stats/XP.
  expect(container.querySelector('[data-ppg-game-result="true"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-game-preview="true"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-game-score]')?.getAttribute('data-ppg-game-score')).toBe('1000')
  expect(container.querySelector('[data-ppg-game-grade]')?.getAttribute('data-ppg-game-grade')).toBe('S')
  expect(container.querySelector('[data-ppg-game-confetti]')).toBeTruthy()
  expect(container.querySelectorAll('[data-ppg-review-item]')).toHaveLength(1)
  expect(container.querySelector('[data-ppg-game-reward]')?.getAttribute('data-ppg-game-reward')).toBe(
    'preview',
  )
  expect(container.querySelector('[data-ppg-game-preview-reward="true"]')?.textContent).toBe(
    games.rewardPreview,
  )
  expect(container.textContent).not.toContain(games.dailyProgress.replace('{daily}', '0').replace('{cap}', '50'))
  expect(container.querySelector('[data-ppg-game-attempts]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-new-best]')).toBeNull()
  const resultBack = container.querySelector('[data-ppg-game-back-arcade="true"]')
  expect(resultBack?.getAttribute('href')).toBe('/admin/arcade')
  expect(resultBack?.textContent).toBe(games.previewBackLink)

  // Replay still works and keeps using the admin preview endpoints.
  fireEvent.click(container.querySelector('[data-ppg-game-replay]')!)
  releaseReady(container)
  await waitForPhase(container, 'round')
  chartAnswer(container, 'column', ['title'])
  fireEvent.click(container.querySelector('[data-ppg-game-check]')!)
  await waitForFeedback(container)
  fireEvent.click(container.querySelector('[data-ppg-game-submit="true"]')!)
  await waitForPhase(container, 'result')
  expect(callsFor(fetchMock, '/api/admin/arcade/check')).toHaveLength(2)
  expect(callsFor(fetchMock, '/api/admin/arcade/submit')).toHaveLength(2)
  expect(refreshMock).not.toHaveBeenCalled()
})

test('preview player shows preview-specific Thai error copy on admin endpoint failures', async () => {
  previewApiMock({
    check: () => jsonResponse({ ok: false, detail: 'forbidden' }, 403),
  })
  const { container } = renderPreviewPlayer(previewChartStart())
  clickStart(container)
  chartAnswer(container, 'column', ['title'])
  fireEvent.click(container.querySelector('[data-ppg-game-check]')!)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-error]')).toBeTruthy()
  })
  const errorBox = container.querySelector('[data-ppg-game-error]')
  expect(errorBox?.getAttribute('data-ppg-game-error')).toBe('denied')
  expect(errorBox?.textContent).toContain(previewErrors.denied)
})

test('preview start validation accepts zero-XP preview starts and rejects learner-shaped XP starts', () => {
  const { container } = renderPreviewPlayer(previewChartStart())
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe(
    'intro',
  )
  cleanup()
  const invalid = renderPreviewPlayer(
    previewChartStart({
      reward: { xp_per_clear: 10, daily_cap: 50, daily_xp: 0, cleared: false },
    }),
  )
  expect(
    invalid.container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase'),
  ).toBe('unavailable')
  expect(invalid.container.querySelector('[data-ppg-game-preview="true"]')).toBeTruthy()
})
