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

import { GamePlayer, gameSubmitErrorKey, initialGameAnswers } from '../../components/games/GamePlayer'
import type { GameItem, GameStartOk, GameSubmitOk } from '../../lib/games'
import thMessages from '../../messages/th.json'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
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
}

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? '')
}

const slideOptions = [
  { key: 'a', text_th: 'Fix A' },
  { key: 'b', text_th: 'Fix B' },
  { key: 'c', text_th: 'Fix C' },
]

const slideItem = (order: number): GameItem => ({
  order_index: order,
  prompt_th: `Prompt ${order}`,
  payload: {
    slide: { title_th: `Slide ${order}`, lines: [`Line ${order}A`, `Line ${order}B`] },
    options: slideOptions,
  },
})

function slideStart(overrides: Partial<GameStartOk> = {}): GameStartOk {
  return {
    status: 'ok',
    game: {
      game_key: 'chapter-04-text-doctor',
      chapter_key: 'chapter-04',
      template: 'slide_doctor',
      title_th: 'Text Doctor',
      description_th: 'Find the weak slide',
    },
    items: [slideItem(1), slideItem(2)],
    best: { score: 0, stars: 0 },
    attempts: 0,
    reward: { xp_per_clear: 10, daily_cap: 50, daily_xp: 0, cleared: false },
    ...overrides,
  }
}

function quickStart(): GameStartOk {
  return {
    status: 'ok',
    game: {
      game_key: 'chapter-06-chart-match',
      chapter_key: 'chapter-06',
      template: 'quick_match',
      title_th: 'Chart Match',
      description_th: 'Match charts',
    },
    items: [
      {
        order_index: 1,
        prompt_th: 'Which chart?',
        payload: {
          options: [
            { key: 'a', text_th: 'Column chart' },
            { key: 'b', text_th: 'Pie chart' },
          ],
        },
      },
    ],
    best: { score: 0, stars: 0 },
    attempts: 0,
    reward: { xp_per_clear: 10, daily_cap: 50, daily_xp: 0, cleared: false },
  }
}

function orderStart(): GameStartOk {
  return {
    status: 'ok',
    game: {
      game_key: 'chapter-08-timing-director',
      chapter_key: 'chapter-08',
      template: 'order_up',
      title_th: 'Timing Director',
      description_th: 'Order the steps',
    },
    items: [
      {
        order_index: 1,
        prompt_th: 'Order the cards',
        payload: {
          cards: [
            { key: 'c', text_th: 'Card C' },
            { key: 'a', text_th: 'Card A' },
            { key: 'b', text_th: 'Card B' },
          ],
        },
      },
    ],
    best: { score: 0, stars: 0 },
    attempts: 0,
    reward: { xp_per_clear: 10, daily_cap: 50, daily_xp: 0, cleared: false },
  }
}

function submitOk(overrides: Partial<GameSubmitOk> = {}): GameSubmitOk {
  return {
    ok: true,
    score: 867,
    accuracy: 0.8333,
    stars: 2,
    correct_count: 5,
    total_items: 6,
    longest_streak: 5,
    passed: true,
    feedback: [
      { order_index: 1, correct: true, correct_answer: 'b', explanation_th: 'Because B is right' },
      { order_index: 2, correct: false, correct_answer: 'c', explanation_th: 'Because C is right' },
    ],
    best: { score: 867, stars: 2, is_personal_best: true },
    reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
    ...overrides,
  }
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

test('intro shows the game, best state, practice note and reward note, then starts the round with focus and a live announcement', () => {
  const { container, getByText } = renderPlayer(slideStart())
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('intro')
  expect(getByText('Text Doctor')).toBeTruthy()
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
  // Focus lands on the question surface when the round starts.
  expect(document.activeElement?.getAttribute('data-ppg-game-question')).toBe('1')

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

test('Slide Doctor round: navigate between items, keep answers, submit the server-scored payload and render the result review', async () => {
  const fetchMock = vi.fn().mockReturnValueOnce(jsonResponse(submitOk()))
  vi.stubGlobal('fetch', fetchMock)
  const { container, getByRole } = renderPlayer(slideStart())

  fireEvent.click(container.querySelector('[data-ppg-game-start]')!)
  // Slide Doctor renders the mock slide frame and an accessible radio group.
  expect(container.querySelector('[data-ppg-game-slide]')?.textContent).toContain('Slide 1')
  const group = getByRole('group', { name: 'Prompt 1' })
  expect(group.tagName.toLowerCase()).toBe('fieldset')
  expect(group.querySelector('legend')?.textContent).toBe(tGames.chooseOne)
  const radioB = getByRole('radio', { name: 'Fix B' }) as HTMLInputElement
  // Unique ids/names per item.
  expect(radioB.id).toContain('1')
  fireEvent.click(radioB)
  expect(radioB.checked).toBe(true)

  fireEvent.click(container.querySelector('[data-ppg-game-next]')!)
  expect(container.querySelector('[data-ppg-game-progress]')?.textContent).toBe(
    fill(tGames.progress, { current: '2', total: '2' }),
  )
  expect(document.activeElement?.getAttribute('data-ppg-game-question')).toBe('2')
  expect(container.querySelector('[data-ppg-game-live]')?.textContent).toBe(
    fill(tGames.progress, { current: '2', total: '2' }),
  )
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-next]')?.disabled).toBe(true)
  fireEvent.click(getByRole('radio', { name: 'Fix A' }))

  // Going back keeps the earlier answer.
  fireEvent.click(container.querySelector('[data-ppg-game-prev]')!)
  expect((getByRole('radio', { name: 'Fix B' }) as HTMLInputElement).checked).toBe(true)
  fireEvent.click(container.querySelector('[data-ppg-game-next]')!)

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
  expect(body.answers).toEqual({ '1': 'b', '2': 'a' })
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
  expect(container.textContent).toContain(fill(tGames.correctCount, { correct: '5', total: '6' }))
  expect(container.querySelector('[data-ppg-game-new-best]')?.textContent).toBe(tGames.newBest)
  expect(container.querySelector('[data-ppg-game-reward]')?.getAttribute('data-ppg-game-reward')).toBe('first_clear')
  expect(container.textContent).toContain(fill(tGames.rewardFirstClear, { xp: '10', cap: '50' }))
  expect(container.textContent).toContain(fill(tGames.dailyProgress, { daily: '10', cap: '50' }))

  // Per-item review maps option keys back to the option text and keeps explanations.
  const reviews = container.querySelectorAll('[data-ppg-review-item]')
  expect(reviews).toHaveLength(2)
  expect(reviews[0].getAttribute('data-ppg-review-correct')).toBe('true')
  expect(reviews[0].textContent).toContain('Prompt 1')
  expect(reviews[0].textContent).toContain('Fix B')
  expect(reviews[0].textContent).toContain(tGames.reviewCorrect)
  expect(reviews[0].textContent).toContain('Because B is right')
  expect(reviews[1].getAttribute('data-ppg-review-correct')).toBe('false')
  expect(reviews[1].textContent).toContain('Fix A')
  expect(reviews[1].textContent).toContain('Fix C')
  expect(reviews[1].textContent).toContain(tGames.reviewIncorrect)
  expect(reviews[1].textContent).toContain('Because C is right')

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

test('Quick Match renders an accessible radio group named by the prompt and submits the selected key', async () => {
  const fetchMock = vi.fn().mockReturnValueOnce(
    jsonResponse(
      submitOk({
        score: 1000,
        stars: 3,
        correct_count: 1,
        total_items: 1,
        passed: true,
        feedback: [{ order_index: 1, correct: true, correct_answer: 'b', explanation_th: 'Pie shows parts' }],
        best: { score: 1000, stars: 3, is_personal_best: true },
      }),
    ),
  )
  vi.stubGlobal('fetch', fetchMock)
  const { container, getByRole } = renderPlayer(quickStart())
  fireEvent.click(container.querySelector('[data-ppg-game-start]')!)

  expect(getByRole('group', { name: 'Which chart?' }).tagName.toLowerCase()).toBe('fieldset')
  expect(container.querySelectorAll('input[type="radio"]')).toHaveLength(2)
  const radio = getByRole('radio', { name: /Pie chart/ }) as HTMLInputElement
  fireEvent.click(radio)
  expect(radio.checked).toBe(true)

  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  })
  const body = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))
  expect(body.answers).toEqual({ '1': 'b' })
  expect(container.querySelector('[data-ppg-game-band]')?.getAttribute('data-ppg-game-band')).toBe('three_stars')
  expect(container.querySelector('[data-ppg-game-review-item], [data-ppg-review-item="1"]')).toBeTruthy()
  expect(container.textContent).toContain('Pie shows parts')
})

test('Order Up reorders with accessible move buttons, announces movement and submits the canonical key order', async () => {
  expect(initialGameAnswers(orderStart().items, 'order_up')).toEqual({ '1': 'c,a,b' })
  const fetchMock = vi.fn().mockReturnValueOnce(
    jsonResponse(
      submitOk({
        score: 1000,
        stars: 3,
        correct_count: 1,
        total_items: 1,
        feedback: [{ order_index: 1, correct: true, correct_answer: 'a,b,c', explanation_th: 'Canonical order' }],
        best: { score: 1000, stars: 3, is_personal_best: true },
      }),
    ),
  )
  vi.stubGlobal('fetch', fetchMock)
  const { container, getByRole } = renderPlayer(orderStart())
  fireEvent.click(container.querySelector('[data-ppg-game-start]')!)

  const orderKeys = () =>
    Array.from(container.querySelectorAll('[data-ppg-order-card]')).map((el) =>
      el.getAttribute('data-ppg-order-card'),
    )
  expect(orderKeys()).toEqual(['c', 'a', 'b'])

  const cards = container.querySelectorAll('[data-ppg-order-card]')
  // First card cannot move up; last card cannot move down.
  expect(cards[0].querySelector<HTMLButtonElement>('[data-ppg-order-move="up"]')?.disabled).toBe(true)
  expect(cards[2].querySelector<HTMLButtonElement>('[data-ppg-order-move="down"]')?.disabled).toBe(true)

  const moveDown = getByRole('button', { name: fill(tGames.moveDown as string, { text: 'Card C' }) })
  expect(moveDown.textContent).toBeTruthy()
  fireEvent.click(moveDown)
  expect(orderKeys()).toEqual(['a', 'c', 'b'])
  const live = container.querySelector('[data-ppg-order-live]')
  expect(live?.getAttribute('aria-live')).toBe('polite')
  expect(live?.textContent).toBe(fill(tGames.orderMoved as string, { text: 'Card C', position: '2' }))
  // Focus stays on a usable move control of the moved card.
  expect(document.activeElement?.getAttribute('aria-label')).toContain('Card C')

  // Move Card C back... no: move the last card (Card B) up to form a,b,c.
  const moveUpB = getByRole('button', { name: fill(tGames.moveUp as string, { text: 'Card B' }) })
  fireEvent.click(moveUpB)
  expect(orderKeys()).toEqual(['a', 'b', 'c'])
  expect(live?.textContent).toBe(fill(tGames.orderMoved as string, { text: 'Card B', position: '2' }))

  const submit = container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')!
  expect(submit.disabled).toBe(false)
  fireEvent.click(submit)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  })
  const body = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))
  expect(body.answers).toEqual({ '1': 'a,b,c' })
  // Review shows the ordered card text, not the raw keys.
  const reviewLists = container.querySelectorAll('.ppg-game-review-order')
  expect(reviewLists).toHaveLength(2)
  expect(Array.from(reviewLists[0].querySelectorAll('li')).map((li) => li.textContent)).toEqual([
    'Card A',
    'Card B',
    'Card C',
  ])
  expect(Array.from(reviewLists[1].querySelectorAll('li')).map((li) => li.textContent)).toEqual([
    'Card A',
    'Card B',
    'Card C',
  ])
})

test('double submit is blocked while the request is in flight', async () => {
  let resolveFetch: (value: unknown) => void = () => undefined
  const pending = new Promise((resolve) => {
    resolveFetch = resolve
  })
  const fetchMock = vi.fn().mockReturnValue(pending)
  vi.stubGlobal('fetch', fetchMock)
  const { container, getByRole } = renderPlayer(quickStart())
  fireEvent.click(container.querySelector('[data-ppg-game-start]')!)
  fireEvent.click(getByRole('radio', { name: /Column chart/ }))

  const submit = container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')!
  fireEvent.click(submit)
  fireEvent.click(submit)
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(submit.disabled).toBe(true)
  expect(submit.getAttribute('aria-busy')).toBe('true')
  expect(submit.textContent).toBe(tGames.submitting)

  resolveFetch({
    ok: true,
    status: 200,
    json: async () => submitOk({ score: 600, stars: 1, correct_count: 1, total_items: 1 }),
  })
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  })
})

test('error copy is mapped from status/detail, never rendered raw, and retry resubmits', async () => {
  const fetchMock = vi
    .fn()
    .mockReturnValueOnce(jsonResponse({ ok: false, detail: 'gate_closed' }, 403))
    .mockReturnValueOnce(jsonResponse(submitOk({ score: 600, stars: 1, correct_count: 1, total_items: 1, feedback: [] })))
  vi.stubGlobal('fetch', fetchMock)
  const { container, getByRole } = renderPlayer(quickStart())
  fireEvent.click(container.querySelector('[data-ppg-game-start]')!)
  fireEvent.click(getByRole('radio', { name: /Column chart/ }))
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)

  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-error]')).toBeTruthy()
  })
  const alert = getByRole('alert')
  expect(alert.getAttribute('data-ppg-game-error')).toBe('gateClosed')
  expect(alert.textContent).toContain(tGames.errors.gateClosed)
  expect(alert.textContent).not.toContain('gate_closed')
  expect(document.activeElement).toBe(alert)

  const retry = container.querySelector<HTMLButtonElement>('[data-ppg-game-retry]')!
  expect(retry.textContent).toBe(tGames.retry)
  fireEvent.click(retry)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  })
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

test('network failure maps to the Thai network copy with a retry control', async () => {
  const fetchMock = vi.fn().mockRejectedValueOnce(new Error('socket hang up'))
  vi.stubGlobal('fetch', fetchMock)
  const { container, getByRole } = renderPlayer(quickStart())
  fireEvent.click(container.querySelector('[data-ppg-game-start]')!)
  fireEvent.click(getByRole('radio', { name: /Column chart/ }))
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)

  await waitFor(() => {
    expect(getByRole('alert').getAttribute('data-ppg-game-error')).toBe('network')
  })
  expect(getByRole('alert').textContent).toContain(tGames.errors.network)
  expect(getByRole('alert').textContent).not.toContain('socket hang up')
  expect(container.querySelector('[data-ppg-game-retry]')).toBeTruthy()
})

test('gameSubmitErrorKey maps every HTTP status/token without exposing detail', () => {
  expect(gameSubmitErrorKey(401, 'unauthorized')).toBe('unauthorized')
  expect(gameSubmitErrorKey(403, 'gate_closed')).toBe('gateClosed')
  expect(gameSubmitErrorKey(403, 'forbidden')).toBe('denied')
  expect(gameSubmitErrorKey(400, 'incomplete_answers')).toBe('invalid')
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
      rewardText: fill(tGames.rewardFirstClear, { xp: '10', cap: '50' }),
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
          stars: entry.stars,
          correct_count: 1,
          total_items: 1,
          feedback: [],
          best: { score: entry.score, stars: entry.stars, is_personal_best: false },
          reward: { xp_awarded: entry.xp, daily_xp: entry.daily, daily_cap: 50, reason: entry.reason },
        }),
      ),
    )
    vi.stubGlobal('fetch', fetchMock)
    const { container, getByRole } = renderPlayer(quickStart())
    fireEvent.click(container.querySelector('[data-ppg-game-start]')!)
    fireEvent.click(getByRole('radio', { name: /Column chart/ }))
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
  const fetchMock = vi
    .fn()
    .mockReturnValueOnce(
      jsonResponse(submitOk({ score: 600, stars: 1, correct_count: 1, total_items: 1, feedback: [] })),
    )
    .mockReturnValueOnce(
      jsonResponse(submitOk({ score: 900, stars: 3, correct_count: 1, total_items: 1, feedback: [] })),
    )
  vi.stubGlobal('fetch', fetchMock)
  const { container, getByRole } = renderPlayer(quickStart())
  fireEvent.click(container.querySelector('[data-ppg-game-start]')!)
  fireEvent.click(getByRole('radio', { name: /Column chart/ }))
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  })

  fireEvent.click(container.querySelector('[data-ppg-game-replay]')!)
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('round')
  expect(container.querySelector('[data-ppg-game-result]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-progress]')?.textContent).toBe(
    fill(tGames.progress, { current: '1', total: '1' }),
  )
  const radio = getByRole('radio', { name: /Column chart/ }) as HTMLInputElement
  expect(radio.checked).toBe(false)
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(true)
  expect(document.activeElement?.getAttribute('data-ppg-game-question')).toBe('1')

  fireEvent.click(radio)
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-score]')?.getAttribute('data-ppg-game-score')).toBe('900')
  })
  expect(fetchMock).toHaveBeenCalledTimes(2)
  const secondBody = JSON.parse(String((fetchMock.mock.calls[1] as [string, RequestInit])[1].body))
  expect(secondBody.answers).toEqual({ '1': 'a' })
  expect(typeof secondBody.duration_ms).toBe('number')
})

test('an unsupported template renders a Thai unavailable message instead of crashing', () => {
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
})

test('a malformed item payload shows the Thai item-unavailable line, not a crash', () => {
  const start = quickStart()
  start.items[0].payload = {} as never
  const { container } = renderPlayer(start)
  fireEvent.click(container.querySelector('[data-ppg-game-start]')!)
  const alert = container.querySelector('[role="alert"]')
  expect(alert?.textContent).toBe(tGames.itemUnavailable)
  expect(container.querySelector('[data-ppg-game-progress]')?.textContent).toBe(
    fill(tGames.progress, { current: '1', total: '1' }),
  )
})
