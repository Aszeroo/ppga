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
    accuracy: 0.5,
    stars: 2,
    correct_count: 1,
    total_items: 2,
    longest_streak: 1,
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

function oneItemFeedback(correctAnswer = 'b', correct = true): GameSubmitOk['feedback'] {
  return [
    { order_index: 1, correct, correct_answer: correctAnswer, explanation_th: 'Explanation for item 1' },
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
  const radioBLabel = radioB.closest('label')!
  expect(radioBLabel.querySelector('[data-ppg-option-marker="selected"] [data-ppg-icon="check"]')).toBeTruthy()
  const radioALabel = (getByRole('radio', { name: 'Fix A' }) as HTMLInputElement).closest('label')!
  expect(radioALabel.querySelector('[data-ppg-option-marker="unselected"]')).toBeTruthy()
  expect(radioALabel.querySelector('[data-ppg-icon="check"]')).toBeNull()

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
  expect(container.textContent).toContain(fill(tGames.correctCount, { correct: '1', total: '2' }))
  expect(container.querySelector('[data-ppg-game-new-best]')?.textContent).toBe(tGames.newBest)
  expect(container.querySelector('[data-ppg-game-reward]')?.getAttribute('data-ppg-game-reward')).toBe('first_clear')
  expect(container.textContent).toContain(fill(tGames.rewardFirstClear, { xp: '10', cap: '50' }))
  expect(container.textContent).toContain(fill(tGames.dailyProgress, { daily: '10', cap: '50' }))

  // Per-item review maps option keys back to the option text and keeps explanations.
  expect(container.querySelector('ol.ppg-game-review-list')?.getAttribute('role')).toBe('list')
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
        accuracy: 1,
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
  const selectedLabel = radio.closest('label')!
  expect(selectedLabel.querySelector('[data-ppg-option-marker="selected"] [data-ppg-icon="check"]')).toBeTruthy()
  const otherLabel = (getByRole('radio', { name: /Column chart/ }) as HTMLInputElement).closest('label')!
  expect(otherLabel.querySelector('[data-ppg-option-marker="unselected"]')).toBeTruthy()
  expect(otherLabel.querySelector('[data-ppg-icon="check"]')).toBeNull()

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
        accuracy: 1,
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
  expect(Array.from(reviewLists).every((list) => list.getAttribute('role') === 'list')).toBe(true)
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
  // Every other control is disabled while the request is in flight.
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-prev]')?.disabled).toBe(true)
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-next]')?.disabled).toBe(true)
  expect(
    Array.from(container.querySelectorAll<HTMLInputElement>('input[type="radio"]')).every((radio) => radio.disabled),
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
  const { container, getByRole } = renderPlayer(quickStart())
  fireEvent.click(container.querySelector('[data-ppg-game-start]')!)
  fireEvent.click(getByRole('radio', { name: /Column chart/ }))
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
  const { container, getByRole } = renderPlayer(quickStart())
  fireEvent.click(container.querySelector('[data-ppg-game-start]')!)
  fireEvent.click(getByRole('radio', { name: /Column chart/ }))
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
  expect(gameSubmitErrorKey(415, 'unsupported_media_type')).toBe('invalid')
  expect(gameSubmitErrorKey(415, null)).toBe('invalid')
  expect(gameSubmitErrorKey(400, 'unsupported_media_type')).toBe('invalid')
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
  const nowSpy = vi.spyOn(Date, 'now')
  const fetchMock = vi
    .fn()
    .mockReturnValueOnce(
      jsonResponse(oneItemSubmit({ score: 600, stars: 1 })),
    )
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
  const { container, getByRole } = renderPlayer(quickStart())
  nowSpy.mockReturnValue(1_000)
  fireEvent.click(container.querySelector('[data-ppg-game-start]')!)
  fireEvent.click(getByRole('radio', { name: /Column chart/ }))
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
  const radio = getByRole('radio', { name: /Column chart/ }) as HTMLInputElement
  expect(radio.checked).toBe(false)
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(true)
  expect(document.activeElement?.getAttribute('data-ppg-game-question')).toBe('1')

  fireEvent.click(radio)
  nowSpy.mockReturnValue(11_000)
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-score]')?.getAttribute('data-ppg-game-score')).toBe('900')
  })
  expect(fetchMock).toHaveBeenCalledTimes(2)
  const secondBody = JSON.parse(String((fetchMock.mock.calls[1] as [string, RequestInit])[1].body))
  expect(secondBody.answers).toEqual({ '1': 'a' })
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

test('a malformed item payload renders the whole-game Thai unavailable state with back links, not a half round', () => {
  const start = quickStart()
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
  const start = quickStart()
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

test('initialGameAnswers guards non-arrays and skips unplayable items', () => {
  expect(initialGameAnswers([], 'order_up')).toEqual({})
  expect(initialGameAnswers(null as never, 'order_up')).toEqual({})
  const mixed = [
    orderStart().items[0],
    null,
    { order_index: 2, prompt_th: 'Broken', payload: {} },
  ] as never
  expect(initialGameAnswers(mixed, 'order_up')).toEqual({ '1': 'c,a,b' })
  expect(initialGameAnswers(orderStart().items, 'quick_match')).toEqual({})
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
    const { container, getByRole } = renderPlayer(quickStart())
    fireEvent.click(container.querySelector('[data-ppg-game-start]')!)
    fireEvent.click(getByRole('radio', { name: /Column chart/ }))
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
    feedback: [{ order_index: 2, correct: true, correct_answer: 'b', explanation_th: 'Wrong item' }],
  })
  const fetchMock = vi.fn().mockReturnValueOnce(jsonResponse(mismatchedItem, 200))
  vi.stubGlobal('fetch', fetchMock)
  const { container, getByRole } = renderPlayer(quickStart())
  fireEvent.click(container.querySelector('[data-ppg-game-start]')!)
  fireEvent.click(getByRole('radio', { name: /Column chart/ }))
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
  const { container, getByRole } = renderPlayer(quickStart())
  fireEvent.click(container.querySelector('[data-ppg-game-start]')!)
  fireEvent.click(getByRole('radio', { name: /Column chart/ }))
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
      submitOk({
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
  const view = render(tree(slideStart()))
  const { container } = view
  fireEvent.click(container.querySelector('[data-ppg-game-start]')!)
  fireEvent.click(container.querySelector<HTMLInputElement>('input[type="radio"]')!)
  fireEvent.click(container.querySelector('[data-ppg-game-next]')!)
  fireEvent.click(container.querySelector<HTMLInputElement>('input[type="radio"]')!)
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  })
  expect(container.querySelector('[data-ppg-game-result]')).toBeTruthy()

  view.rerender(tree(quickStart()))
  expect(container.querySelector('[data-ppg-game-player]')?.getAttribute('data-ppg-game-player')).toBe('chapter-06-chart-match')
  expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('intro')
  expect(container.querySelector('[data-ppg-game-result]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-progress]')).toBeNull()

  fireEvent.click(container.querySelector('[data-ppg-game-start]')!)
  const radio = container.querySelector<HTMLInputElement>('input[type="radio"]')!
  expect(radio.checked).toBe(false)
  expect(container.querySelector('[data-ppg-option-marker="selected"]')).toBeNull()
  expect(container.querySelector<HTMLButtonElement>('[data-ppg-game-submit]')?.disabled).toBe(true)
})

test('review numbering follows the feedback sequence position, not raw order_index', async () => {
  const start = slideStart({ items: [slideItem(1), slideItem(3)] })
  const fetchMock = vi.fn().mockReturnValueOnce(
    jsonResponse(
      submitOk({
        score: 500,
        stars: 1,
        correct_count: 1,
        total_items: 2,
        passed: false,
        feedback: [
          { order_index: 3, correct: true, correct_answer: 'b', explanation_th: 'Third item explanation' },
          { order_index: 1, correct: false, correct_answer: 'c', explanation_th: 'First item explanation' },
        ],
        best: { score: 500, stars: 1, is_personal_best: true },
        reward: { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'not_cleared' },
      }),
    ),
  )
  vi.stubGlobal('fetch', fetchMock)
  const { container, getByRole } = renderPlayer(start)
  fireEvent.click(container.querySelector('[data-ppg-game-start]')!)
  fireEvent.click(getByRole('radio', { name: 'Fix A' }))
  fireEvent.click(container.querySelector('[data-ppg-game-next]')!)
  fireEvent.click(getByRole('radio', { name: 'Fix B' }))
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  })
  const reviews = Array.from(container.querySelectorAll('[data-ppg-review-item]'))
  expect(reviews.map((node) => node.getAttribute('data-ppg-review-item'))).toEqual(['1', '3'])
  expect(reviews[0].textContent).toContain(fill(tGames.questionOf, { current: '1', total: '2' }))
  expect(reviews[0].textContent).toContain('Prompt 1')
  expect(reviews[1].textContent).toContain(fill(tGames.questionOf, { current: '2', total: '2' }))
  expect(reviews[1].textContent).toContain('Prompt 3')
  expect(reviews[1].textContent).not.toContain(fill(tGames.questionOf, { current: '3', total: '2' }))
})

test('Order Up wrong-order review shows the submitted order and the correct order separately', async () => {
  const fetchMock = vi.fn().mockReturnValueOnce(
    jsonResponse(
      submitOk({
        score: 400,
        accuracy: 0,
        stars: 1,
        correct_count: 0,
        total_items: 1,
        passed: false,
        feedback: [
          { order_index: 1, correct: false, correct_answer: 'a,b,c', explanation_th: 'Correct is A then B then C' },
        ],
        best: { score: 400, stars: 1, is_personal_best: false },
        reward: { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'not_cleared' },
      }),
    ),
  )
  vi.stubGlobal('fetch', fetchMock)
  const { container } = renderPlayer(orderStart())
  fireEvent.click(container.querySelector('[data-ppg-game-start]')!)
  // The initial presentation order c,a,b is a playable (wrong) submission.
  fireEvent.click(container.querySelector('[data-ppg-game-submit]')!)
  await waitFor(() => {
    expect(container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  })
  const body = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))
  expect(body.answers).toEqual({ '1': 'c,a,b' })
  expect(container.querySelector('[data-ppg-review-correct]')?.getAttribute('data-ppg-review-correct')).toBe('false')
  const reviewLists = container.querySelectorAll('.ppg-game-review-order')
  expect(reviewLists).toHaveLength(2)
  expect(Array.from(reviewLists[0].querySelectorAll('li')).map((li) => li.textContent)).toEqual([
    'Card C',
    'Card A',
    'Card B',
  ])
  expect(Array.from(reviewLists[1].querySelectorAll('li')).map((li) => li.textContent)).toEqual([
    'Card A',
    'Card B',
    'Card C',
  ])
})

test('unknown feedback keys map to safe Thai copy instead of raw keys', async () => {
  const choiceFetch = vi.fn().mockReturnValueOnce(
    jsonResponse(
      submitOk({
        score: 500,
        accuracy: 0,
        stars: 1,
        correct_count: 0,
        total_items: 1,
        passed: false,
        feedback: [
          { order_index: 1, correct: false, correct_answer: 'missing-option', explanation_th: 'Because' },
        ],
        best: { score: 500, stars: 1, is_personal_best: false },
        reward: { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'not_cleared' },
      }),
    ),
  )
  vi.stubGlobal('fetch', choiceFetch)
  const choiceView = renderPlayer(quickStart())
  fireEvent.click(choiceView.container.querySelector('[data-ppg-game-start]')!)
  fireEvent.click(choiceView.getByRole('radio', { name: /Column chart/ }))
  fireEvent.click(choiceView.container.querySelector('[data-ppg-game-submit]')!)
  await waitFor(() => {
    expect(choiceView.container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  })
  const choiceReview = choiceView.container.querySelector('[data-ppg-review-item="1"]')!
  expect(choiceReview.textContent).toContain(tGames.unknownAnswer)
  expect(choiceReview.textContent).not.toContain('missing-option')

  cleanup()
  const orderFetch = vi.fn().mockReturnValueOnce(
    jsonResponse(
      submitOk({
        score: 500,
        accuracy: 0,
        stars: 1,
        correct_count: 0,
        total_items: 1,
        passed: false,
        feedback: [
          { order_index: 1, correct: false, correct_answer: 'missing-card', explanation_th: 'Because' },
        ],
        best: { score: 500, stars: 1, is_personal_best: false },
        reward: { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'not_cleared' },
      }),
    ),
  )
  vi.stubGlobal('fetch', orderFetch)
  const orderView = renderPlayer(orderStart())
  fireEvent.click(orderView.container.querySelector('[data-ppg-game-start]')!)
  fireEvent.click(orderView.container.querySelector('[data-ppg-game-submit]')!)
  await waitFor(() => {
    expect(orderView.container.querySelector('[data-ppg-game-phase]')?.getAttribute('data-ppg-game-phase')).toBe('result')
  })
  const orderReview = orderView.container.querySelector('[data-ppg-review-item="1"]')!
  expect(orderReview.textContent).toContain(tGames.unknownAnswer)
  expect(orderReview.textContent).not.toContain('missing-card')
})
