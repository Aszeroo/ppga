import { test, expect } from 'vitest'

import {
  gameFeedbackCoversItems,
  isGameSubmitOkPayload,
  itemIsPlayable,
  readGameChoiceOptions,
  readGameOrderCards,
  readGameSlide,
  validateGameStart,
} from '../../components/games/gameValidation'
import type { GameItem, GameStartOk, GameSubmitOk } from '../../lib/games'

const slideItem = (order = 1): GameItem => ({
  order_index: order,
  prompt_th: `Prompt ${order}`,
  payload: {
    slide: { title_th: `Slide ${order}`, lines: [`Line ${order}A`, `Line ${order}B`] },
    options: [
      { key: 'a', text_th: 'Fix A' },
      { key: 'b', text_th: 'Fix B' },
    ],
  },
})

const quickItem = (order = 1): GameItem => ({
  order_index: order,
  prompt_th: `Prompt ${order}`,
  payload: {
    options: [
      { key: 'a', text_th: 'Column chart' },
      { key: 'b', text_th: 'Pie chart' },
    ],
  },
})

const orderItem = (order = 1): GameItem => ({
  order_index: order,
  prompt_th: `Prompt ${order}`,
  payload: {
    cards: [
      { key: 'a', text_th: 'Step A' },
      { key: 'b', text_th: 'Step B' },
    ],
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

function quickStart(overrides: Partial<GameStartOk> = {}): GameStartOk {
  return {
    ...slideStart(),
    game: {
      game_key: 'chapter-06-chart-match',
      chapter_key: 'chapter-06',
      template: 'quick_match',
      title_th: 'Chart Match',
      description_th: 'Match charts',
    },
    items: [quickItem(1)],
    ...overrides,
  }
}

function orderStart(overrides: Partial<GameStartOk> = {}): GameStartOk {
  return {
    ...slideStart(),
    game: {
      game_key: 'chapter-08-timing-director',
      chapter_key: 'chapter-08',
      template: 'order_up',
      title_th: 'Timing Director',
      description_th: 'Order the steps',
    },
    items: [orderItem(1)],
    ...overrides,
  }
}

function validResult(): GameSubmitOk {
  return {
    ok: true,
    score: 750,
    accuracy: 0.75,
    stars: 2,
    correct_count: 3,
    total_items: 4,
    longest_streak: 2,
    passed: true,
    feedback: [1, 2, 3, 4].map((order) => ({
      order_index: order,
      correct: order <= 3,
      correct_answer: 'a',
      explanation_th: 'Because A is correct',
    })),
    best: { score: 750, stars: 2, is_personal_best: true },
    reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
  }
}

test('validateGameStart accepts valid payloads for every supported template and non-contiguous server order indexes', () => {
  expect(validateGameStart(slideStart())).toBe('ok')
  expect(validateGameStart(quickStart())).toBe('ok')
  expect(validateGameStart(orderStart())).toBe('ok')
  // The server orders items by order_index and only requires unique 1..50
  // indexes, so a sparse index list is still playable.
  expect(validateGameStart(slideStart({ items: [slideItem(1), slideItem(3)] }))).toBe('ok')
})

test('validateGameStart rejects non-ok status, malformed game metadata and unsupported templates', () => {
  expect(validateGameStart(null)).toBe('invalid')
  expect(validateGameStart(undefined)).toBe('invalid')
  expect(validateGameStart({ ...slideStart(), status: 'error' } as never)).toBe('invalid')
  const noStatus: Record<string, unknown> = { ...slideStart() }
  delete noStatus.status
  expect(validateGameStart(noStatus as never)).toBe('invalid')

  expect(
    validateGameStart({
      ...slideStart(),
      game: { ...slideStart().game, template: 'scenario_branch' },
    }),
  ).toBe('unsupported')
  expect(
    validateGameStart({
      ...slideStart(),
      game: { ...slideStart().game, template: 'mystery' } as never,
    }),
  ).toBe('unsupported')
  expect(
    validateGameStart({
      ...slideStart(),
      game: { ...slideStart().game, template: 42 as never },
    }),
  ).toBe('invalid')

  for (const game of [
    { ...slideStart().game, game_key: 'bad key' },
    { ...slideStart().game, game_key: '' },
    { ...slideStart().game, chapter_key: 'chapter-4' },
    { ...slideStart().game, chapter_key: 'module-01' },
    { ...slideStart().game, title_th: '   ' },
    { ...slideStart().game, description_th: '' },
  ]) {
    expect(validateGameStart(slideStart({ game })), JSON.stringify(game)).toBe('invalid')
  }
  expect(validateGameStart({ ...slideStart(), game: null } as never)).toBe('invalid')
})

test('validateGameStart enforces integer best, attempts and reward bounds', () => {
  const bad: Array<[string, Partial<GameStartOk>]> = [
    ['best missing', { best: undefined as never }],
    ['best score -1', { best: { score: -1, stars: 0 } }],
    ['best score 1001', { best: { score: 1001, stars: 0 } }],
    ['best score fractional', { best: { score: 10.5, stars: 0 } }],
    ['best stars -1', { best: { score: 0, stars: -1 } }],
    ['best stars 4', { best: { score: 0, stars: 4 } }],
    ['best stars fractional', { best: { score: 0, stars: 1.5 } }],
    ['attempts -1', { attempts: -1 }],
    ['attempts fractional', { attempts: 1.5 }],
    ['reward missing', { reward: undefined as never }],
    ['xp_per_clear -1', { reward: { xp_per_clear: -1, daily_cap: 50, daily_xp: 0, cleared: false } }],
    ['xp_per_clear 100001', { reward: { xp_per_clear: 100001, daily_cap: 50, daily_xp: 0, cleared: false } }],
    ['daily_cap -1', { reward: { xp_per_clear: 10, daily_cap: -1, daily_xp: 0, cleared: false } }],
    ['daily_xp 100001', { reward: { xp_per_clear: 10, daily_cap: 50, daily_xp: 100001, cleared: false } }],
    ['daily_xp fractional', { reward: { xp_per_clear: 10, daily_cap: 50, daily_xp: 0.5, cleared: false } }],
    ['cleared non-boolean', { reward: { xp_per_clear: 10, daily_cap: 50, daily_xp: 0, cleared: 'no' as never } }],
  ]
  for (const [label, override] of bad) {
    expect(validateGameStart(slideStart(override)), label).toBe('invalid')
  }
})

test('validateGameStart enforces best/attempts/reward cross-field consistency', () => {
  // No attempts => the server returns { score: 0, stars: 0 }.
  expect(validateGameStart(slideStart({ attempts: 0, best: { score: 900, stars: 3 } }))).toBe('invalid')
  expect(validateGameStart(slideStart({ attempts: 0, best: { score: 0, stars: 1 } }))).toBe('invalid')
  // With attempts, best.stars is derived from best.score.
  expect(validateGameStart(slideStart({ attempts: 2, best: { score: 900, stars: 3 } }))).toBe('ok')
  expect(validateGameStart(slideStart({ attempts: 2, best: { score: 700, stars: 2 } }))).toBe('ok')
  expect(validateGameStart(slideStart({ attempts: 2, best: { score: 900, stars: 2 } }))).toBe('invalid')
  expect(validateGameStart(slideStart({ attempts: 2, best: { score: 500, stars: 2 } }))).toBe('invalid')
  expect(validateGameStart(slideStart({ attempts: 2, best: { score: 0, stars: 0 } }))).toBe('invalid')
  // Reward contract: xp_per_clear 10, daily_cap 50, daily_xp <= daily_cap.
  expect(
    validateGameStart(
      slideStart({ reward: { xp_per_clear: 20, daily_cap: 50, daily_xp: 0, cleared: false } }),
    ),
  ).toBe('invalid')
  expect(
    validateGameStart(
      slideStart({ reward: { xp_per_clear: 10, daily_cap: 40, daily_xp: 0, cleared: false } }),
    ),
  ).toBe('invalid')
  expect(
    validateGameStart(
      slideStart({ reward: { xp_per_clear: 10, daily_cap: 50, daily_xp: 60, cleared: false } }),
    ),
  ).toBe('invalid')
})

test('validateGameStart enforces item list shape and 1..50 integer unique order indexes', () => {
  expect(validateGameStart(slideStart({ items: [] }))).toBe('empty')
  expect(validateGameStart(slideStart({ items: null as never }))).toBe('empty')

  const tooMany = Array.from({ length: 51 }, (_, index) => quickItem(index + 1))
  expect(validateGameStart(quickStart({ items: tooMany as never }))).toBe('invalid')

  const badItems: Array<[string, GameItem]> = [
    ['order 0', quickItem(0)],
    ['order 51', quickItem(51)],
    ['order fractional', { ...quickItem(1), order_index: 1.5 }],
    ['empty prompt', { ...quickItem(1), prompt_th: '   ' }],
  ]
  for (const [label, item] of badItems) {
    expect(validateGameStart(quickStart({ items: [item] })), label).toBe('invalid')
  }
  // Duplicate order indexes reject the whole round even when both items are playable.
  expect(validateGameStart(slideStart({ items: [slideItem(1), slideItem(1)] }))).toBe('invalid')

  // Payload shape bounds match the server item contract.
  const manyOptions = Array.from({ length: 11 }, (_, index) => ({
    key: String(index),
    text_th: `Option ${index}`,
  }))
  const tooManyCards = Array.from({ length: 51 }, (_, index) => ({
    key: String(index + 1),
    text_th: `Card ${index}`,
  }))
  const tooManyLines = Array.from({ length: 21 }, (_, index) => `Line ${index}`)
  expect(readGameChoiceOptions({ options: manyOptions })).toBeNull()
  expect(readGameChoiceOptions({ options: [{ key: 'a', text_th: 'A' }] })).toBeNull()
  expect(
    readGameChoiceOptions({
      options: [
        { key: 'a', text_th: 'A' },
        { key: 'a', text_th: 'Again' },
      ],
    }),
  ).toBeNull()
  expect(readGameOrderCards({ cards: tooManyCards })).toBeNull()
  expect(readGameOrderCards({ cards: [{ key: 'a', text_th: 'A' }] })).toBeNull()
  expect(
    readGameOrderCards({
      cards: [
        { key: 'a', text_th: 'A' },
        { key: 'a', text_th: 'Again' },
      ],
    }),
  ).toBeNull()
  expect(
    readGameSlide({ slide: { title_th: 'Title', lines: tooManyLines }, options: [] }),
  ).toBeNull()
  expect(readGameSlide({ slide: { title_th: 'Title', lines: [] } })).toBeNull()
  expect(readGameSlide({ slide: { title_th: '', lines: ['Line'] } })).toBeNull()
  expect(itemIsPlayable(quickItem(0), 'quick_match')).toBe(false)
  expect(itemIsPlayable(quickItem(50), 'quick_match')).toBe(true)
  expect(itemIsPlayable(quickItem(1), 'order_up')).toBe(false)
})

test('isGameSubmitOkPayload accepts a contract-valid result and rejects every malformed shape', () => {
  expect(isGameSubmitOkPayload(validResult())).toBe(true)
  expect(isGameSubmitOkPayload(null)).toBe(false)
  expect(isGameSubmitOkPayload([])).toBe(false)
  expect(isGameSubmitOkPayload('ok')).toBe(false)

  const base = validResult()
  const without = (key: keyof GameSubmitOk) => {
    const payload: Record<string, unknown> = { ...base }
    delete payload[key]
    return payload
  }
  const feedback = base.feedback[0]
  const bad: Array<[string, unknown]> = [
    ['ok false', { ...base, ok: false }],
    ['ok missing', without('ok')],
    ['score missing', without('score')],
    ['score -1', { ...base, score: -1 }],
    ['score 1001', { ...base, score: 1001 }],
    ['score fractional', { ...base, score: 750.5 }],
    ['score NaN', { ...base, score: Number.NaN }],
    ['accuracy missing', without('accuracy')],
    ['accuracy -0.1', { ...base, accuracy: -0.1 }],
    ['accuracy 1.1', { ...base, accuracy: 1.1 }],
    ['accuracy Infinity', { ...base, accuracy: Number.POSITIVE_INFINITY }],
    ['stars 0', { ...base, stars: 0 }],
    ['stars 4', { ...base, stars: 4 }],
    ['stars fractional', { ...base, stars: 2.5 }],
    ['stars missing', without('stars')],
    ['total_items 0', { ...base, total_items: 0 }],
    ['total_items 51', { ...base, total_items: 51 }],
    ['total_items fractional', { ...base, total_items: 4.5 }],
    ['total_items missing', without('total_items')],
    ['feedback length mismatch', { ...base, total_items: 5 }],
    ['feedback missing', without('feedback')],
    ['feedback non-array', { ...base, feedback: 'nope' }],
    ['correct_count -1', { ...base, correct_count: -1 }],
    ['correct_count above total', { ...base, correct_count: 5 }],
    ['correct_count fractional', { ...base, correct_count: 1.5 }],
    ['correct_count missing', without('correct_count')],
    ['longest_streak -1', { ...base, longest_streak: -1 }],
    ['longest_streak above total', { ...base, longest_streak: 5 }],
    ['longest_streak fractional', { ...base, longest_streak: 1.5 }],
    ['passed missing', without('passed')],
    ['passed non-boolean', { ...base, passed: 'yes' }],
    [
      'feedback entry not object',
      { ...base, feedback: [null, ...base.feedback.slice(1)] },
    ],
    [
      'feedback correct non-boolean',
      { ...base, feedback: [{ ...feedback, correct: 'yes' }, ...base.feedback.slice(1)] },
    ],
    [
      'feedback order 0',
      { ...base, feedback: [{ ...feedback, order_index: 0 }, ...base.feedback.slice(1)] },
    ],
    [
      'feedback order 51',
      { ...base, feedback: [{ ...feedback, order_index: 51 }, ...base.feedback.slice(1)] },
    ],
    [
      'feedback order fractional',
      { ...base, feedback: [{ ...feedback, order_index: 1.5 }, ...base.feedback.slice(1)] },
    ],
    [
      'feedback duplicate order',
      {
        ...base,
        feedback: [feedback, { ...feedback }, ...base.feedback.slice(2)],
      },
    ],
    [
      'feedback empty correct_answer',
      { ...base, feedback: [{ ...feedback, correct_answer: ' ' }, ...base.feedback.slice(1)] },
    ],
    [
      'feedback empty explanation_th',
      { ...base, feedback: [{ ...feedback, explanation_th: '' }, ...base.feedback.slice(1)] },
    ],
    ['best missing', without('best')],
    ['best score 1001', { ...base, best: { ...base.best, score: 1001 } }],
    ['best score fractional', { ...base, best: { ...base.best, score: 10.5 } }],
    ['best stars 0', { ...base, best: { ...base.best, stars: 0 } }],
    ['best stars 4', { ...base, best: { ...base.best, stars: 4 } }],
    ['best stars fractional', { ...base, best: { ...base.best, stars: 1.5 } }],
    ['best flag missing', { ...base, best: { score: 750, stars: 2 } }],
    ['best flag non-boolean', { ...base, best: { ...base.best, is_personal_best: 'yes' } }],
    ['reward missing', without('reward')],
    ['reward xp negative', { ...base, reward: { ...base.reward, xp_awarded: -1 } }],
    ['reward xp too high', { ...base, reward: { ...base.reward, xp_awarded: 100001 } }],
    ['reward xp fractional', { ...base, reward: { ...base.reward, xp_awarded: 1.5 } }],
    ['reward daily xp negative', { ...base, reward: { ...base.reward, daily_xp: -1 } }],
    ['reward daily cap too high', { ...base, reward: { ...base.reward, daily_cap: 100001 } }],
    ['reward reason unknown', { ...base, reward: { ...base.reward, reason: 'mystery' } }],
    ['reward reason missing', { ...base, reward: { ...base.reward, reason: undefined } }],
  ]
  for (const [label, payload] of bad) {
    expect(isGameSubmitOkPayload(payload), label).toBe(false)
  }
})

test('isGameSubmitOkPayload enforces server cross-field consistency and rejects the QA malformed example', () => {
  const base = validResult()
  const feedback = base.feedback
  const bad: Array<[string, unknown]> = [
    // The QA round-3 example: score 1000 / accuracy 0 / stars 3 / correct 0 /
    // passed false / reward xp 99999.
    [
      'QA malformed example',
      {
        ok: true,
        score: 1000,
        accuracy: 0,
        stars: 3,
        correct_count: 0,
        total_items: 4,
        longest_streak: 0,
        passed: false,
        feedback: [1, 2, 3, 4].map((order) => ({
          order_index: order,
          correct: false,
          correct_answer: 'a',
          explanation_th: 'Because',
        })),
        best: { score: 1000, stars: 3, is_personal_best: true },
        reward: { xp_awarded: 99999, daily_xp: 99999, daily_cap: 50, reason: 'first_clear' },
      },
    ],
    ['passed false on passing score', { ...base, passed: false }],
    ['passed true on failing score', { ...base, score: 500, stars: 1, passed: true }],
    ['stars mismatch score', { ...base, stars: 3 }],
    ['best stars mismatch best score', { ...base, best: { ...base.best, stars: 3 } }],
    ['accuracy mismatch correct/total', { ...base, accuracy: 0.5 }],
    ['accuracy too far from 4-decimal rounding', { ...base, accuracy: 0.7449 }],
    ['correct_count mismatch feedback', { ...base, correct_count: 2 }],
    [
      'feedback correct flags mismatch correct_count',
      {
        ...base,
        feedback: feedback.map((entry) => ({ ...entry, correct: false })),
      },
    ],
    [
      'feedback duplicate order_index',
      {
        ...base,
        feedback: [feedback[0], { ...feedback[1], order_index: 1 }, feedback[2], feedback[3]],
      },
    ],
    ['daily_xp above daily_cap', { ...base, reward: { ...base.reward, daily_xp: 51 } }],
    ['xp_awarded above daily_xp', { ...base, reward: { ...base.reward, daily_xp: 0, xp_awarded: 10 } }],
    ['first_clear without 10 xp', { ...base, reward: { ...base.reward, xp_awarded: 0 } }],
    ['first_clear with wrong xp', { ...base, reward: { ...base.reward, xp_awarded: 20 } }],
    ['replay with xp awarded', { ...base, reward: { ...base.reward, reason: 'replay', xp_awarded: 10 } }],
    ['daily_cap with xp awarded', { ...base, reward: { ...base.reward, reason: 'daily_cap', xp_awarded: 10 } }],
    ['not_cleared while passed', { ...base, reward: { ...base.reward, reason: 'not_cleared', xp_awarded: 0 } }],
    [
      'passed without clear reason',
      { ...base, reward: { ...base.reward, reason: 'not_cleared', xp_awarded: 0 } },
    ],
    ['daily_cap outside contract', { ...base, reward: { ...base.reward, daily_cap: 100 } }],
  ]
  for (const [label, payload] of bad) {
    expect(isGameSubmitOkPayload(payload), label).toBe(false)
  }
})

test('isGameSubmitOkPayload accepts server-rounded accuracy and passing/clearing fixture variants', () => {
  // Server scoring for 1/3 correct, completed, longest streak 1:
  // round(1000 * (0.7/3 + 0.2 + 0.1/3)) = 467; accuracy round(1/3, 4) = 0.3333.
  const failing = {
    ...validResult(),
    score: 467,
    accuracy: 0.3333,
    stars: 1,
    correct_count: 1,
    total_items: 3,
    longest_streak: 1,
    passed: false,
    feedback: [1, 2, 3].map((order) => ({
      order_index: order,
      correct: order === 1,
      correct_answer: 'a',
      explanation_th: 'Because',
    })),
    best: { score: 467, stars: 1, is_personal_best: true },
    reward: { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'not_cleared' },
  }
  expect(isGameSubmitOkPayload(failing)).toBe(true)

  // 2/3 correct: score 733, accuracy 0.6667, passed, first clear.
  const passing = {
    ...failing,
    score: 733,
    accuracy: 0.6667,
    stars: 2,
    correct_count: 2,
    longest_streak: 2,
    passed: true,
    feedback: failing.feedback.map((entry) => ({
      ...entry,
      correct: entry.order_index <= 2,
    })),
    best: { score: 733, stars: 2, is_personal_best: true },
    reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
  }
  expect(isGameSubmitOkPayload(passing)).toBe(true)

  // Replay and daily-cap server variants award no XP and keep best scores.
  expect(
    isGameSubmitOkPayload({
      ...passing,
      best: { score: 900, stars: 3, is_personal_best: false },
      reward: { xp_awarded: 0, daily_xp: 30, daily_cap: 50, reason: 'replay' },
    }),
  ).toBe(true)
  expect(
    isGameSubmitOkPayload({
      ...passing,
      best: { score: 900, stars: 3, is_personal_best: false },
      reward: { xp_awarded: 0, daily_xp: 50, daily_cap: 50, reason: 'daily_cap' },
    }),
  ).toBe(true)
  // Sparse item order indexes stay valid: two items at orders 1 and 3 return
  // total_items 2 and feedback order indexes 1 and 3.
  expect(
    isGameSubmitOkPayload({
      ...passing,
      total_items: 2,
      correct_count: 2,
      longest_streak: 2,
      accuracy: 1,
      score: 1000,
      stars: 3,
      feedback: [1, 3].map((order) => ({
        order_index: order,
        correct: true,
        correct_answer: 'a',
        explanation_th: 'Because',
      })),
      best: { score: 1000, stars: 3, is_personal_best: true },
      reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
    }),
  ).toBe(true)
})

test('gameFeedbackCoversItems requires a one-to-one match with the round items', () => {
  const items = [quickItem(1), quickItem(2)]
  const feedback = validResult().feedback.slice(0, 2)
  expect(gameFeedbackCoversItems(feedback, items)).toBe(true)
  expect(gameFeedbackCoversItems(feedback.slice().reverse(), items)).toBe(true)
  expect(gameFeedbackCoversItems(feedback.slice(0, 1), items)).toBe(false)
  expect(gameFeedbackCoversItems([...feedback, feedback[0]], items)).toBe(false)
  expect(gameFeedbackCoversItems([feedback[0], feedback[0]], items)).toBe(false)
  expect(
    gameFeedbackCoversItems(
      [feedback[0], { ...feedback[1], order_index: 3 }],
      items,
    ),
  ).toBe(false)
  expect(gameFeedbackCoversItems(feedback, [])).toBe(false)
  expect(gameFeedbackCoversItems([], items)).toBe(false)
  expect(
    gameFeedbackCoversItems(
      [{ ...feedback[0], order_index: 0 }, feedback[1]],
      items,
    ),
  ).toBe(false)
})
