import { test, expect } from 'vitest'

import {
  gameFeedbackCoversItems,
  isGameAnswerComplete,
  isGameSubmitOkPayload,
  isValidGameAnswer,
  itemIsPlayable,
  readGamePayload,
  validateGameStart,
} from '../../components/games/gameValidation'
import type { GameItem, GameStartOk, GameSubmitOk } from '../../lib/games'

const slideClinicItem = (order = 1): GameItem => ({
  order_index: order,
  prompt_th: `Prompt ${order}`,
  payload: {
    kind: 'slide_clinic',
    slide: { title_th: `Slide ${order}`, lines: [`Line ${order}A`, `Line ${order}B`] },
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
})

const chartLabItem = (order = 1): GameItem => ({
  order_index: order,
  prompt_th: `Prompt ${order}`,
  payload: {
    kind: 'chart_lab',
    story_th: 'Story',
    title_th: 'Chart title',
    axis_x_th: 'X axis',
    axis_y_th: 'Y axis',
    legend_th: 'Series',
    data: { labels: ['One', 'Two', 'Three'], values: [10, 20, 30] },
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
})

const stageCueItem = (order = 1): GameItem => ({
  order_index: order,
  prompt_th: `Prompt ${order}`,
  payload: {
    kind: 'stage_cue',
    scene: {
      title_th: 'Scene',
      objects: [
        { key: 'obj1', label_th: 'Object 1' },
        { key: 'obj2', label_th: 'Object 2' },
        { key: 'obj3', label_th: 'Object 3' },
      ],
    },
    slots: [
      { key: 's1', label_th: 'Slot 1', object_key: 'obj1' },
      { key: 's2', label_th: 'Slot 2', object_key: 'obj2' },
      { key: 's3', label_th: 'Slot 3', object_key: 'obj3' },
    ],
    cueOptions: [
      { key: 'fade_in', label_th: 'Fade in', effect: 'fade' },
      { key: 'slide_in', label_th: 'Slide in', effect: 'slide' },
      { key: 'pulse', label_th: 'Pulse', effect: 'pulse' },
      { key: 'exit_zoom', label_th: 'Exit zoom', effect: 'exit' },
    ],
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
      description_th: 'Fix the slide zones',
    },
    items: [slideClinicItem(1), slideClinicItem(2)],
    best: { score: 0, stars: 0 },
    attempts: 0,
    reward: { xp_per_clear: 10, daily_cap: 50, daily_xp: 0, cleared: false },
    ...overrides,
  }
}

function chartStart(overrides: Partial<GameStartOk> = {}): GameStartOk {
  return {
    ...slideStart(),
    game: {
      game_key: 'chapter-06-chart-match',
      chapter_key: 'chapter-06',
      template: 'chart_lab',
      title_th: 'Chart Lab',
      description_th: 'Pick the chart and elements',
    },
    items: [chartLabItem(1)],
    ...overrides,
  }
}

function stageStart(overrides: Partial<GameStartOk> = {}): GameStartOk {
  return {
    ...slideStart(),
    game: {
      game_key: 'chapter-08-timing-director',
      chapter_key: 'chapter-08',
      template: 'stage_cue',
      title_th: 'Stage Cue',
      description_th: 'Place cue cards on the timeline',
    },
    items: [stageCueItem(1)],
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
      correct_answer: 'z1=a|z2=b',
      explanation_th: 'Because A is correct',
    })),
    best: { score: 750, stars: 2, is_personal_best: true },
    reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
  }
}

test('validateGameStart accepts valid payloads for every supported template and non-contiguous server order indexes', () => {
  expect(validateGameStart(slideStart())).toBe('ok')
  expect(validateGameStart(chartStart())).toBe('ok')
  expect(validateGameStart(stageStart())).toBe('ok')
  // The server orders items by order_index and only requires unique 1..50
  // indexes, so a sparse index list is still playable.
  expect(validateGameStart(slideStart({ items: [slideClinicItem(1), slideClinicItem(3)] }))).toBe(
    'ok',
  )
  expect(validateGameStart(chartStart({ items: [chartLabItem(1), chartLabItem(3)] }))).toBe('ok')
  expect(validateGameStart(stageStart({ items: [stageCueItem(1), stageCueItem(3)] }))).toBe('ok')
})

test('validateGameStart rejects non-ok status, malformed game metadata and unsupported/old templates', () => {
  expect(validateGameStart(null)).toBe('invalid')
  expect(validateGameStart(undefined)).toBe('invalid')
  expect(validateGameStart({ ...slideStart(), status: 'error' } as never)).toBe('invalid')
  const noStatus: Record<string, unknown> = { ...slideStart() }
  delete noStatus.status
  expect(validateGameStart(noStatus as never)).toBe('invalid')

  for (const template of ['scenario_branch', 'slide_doctor', 'quick_match', 'order_up', 'mystery']) {
    expect(
      validateGameStart({
        ...slideStart(),
        game: { ...slideStart().game, template } as never,
      }),
      template,
    ).toBe('unsupported')
  }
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

  const tooMany = Array.from({ length: 51 }, (_, index) => chartLabItem(index + 1))
  expect(validateGameStart(chartStart({ items: tooMany as never }))).toBe('invalid')

  const badItems: Array<[string, GameItem]> = [
    ['order 0', chartLabItem(0)],
    ['order 51', chartLabItem(51)],
    ['order fractional', { ...chartLabItem(1), order_index: 1.5 }],
    ['empty prompt', { ...chartLabItem(1), prompt_th: '   ' }],
  ]
  for (const [label, item] of badItems) {
    expect(validateGameStart(chartStart({ items: [item] })), label).toBe('invalid')
  }
  // Duplicate order indexes reject the whole round even when both items are playable.
  expect(validateGameStart(slideStart({ items: [slideClinicItem(1), slideClinicItem(1)] }))).toBe(
    'invalid',
  )
})

test('payload guards reject malformed interactive template payloads and wrong template/kind pairs', () => {
  const slide = slideClinicItem(1)
  const slidePayload = slide.payload as unknown as Record<string, unknown>
  const chart = chartLabItem(1)
  const chartPayload = chart.payload as unknown as Record<string, unknown>
  const stage = stageCueItem(1)
  const stagePayload = stage.payload as unknown as Record<string, unknown>

  // Valid payloads narrow for their own template and fail for another.
  expect(readGamePayload('slide_clinic', slide.payload)).not.toBeNull()
  expect(readGamePayload('chart_lab', chart.payload)).not.toBeNull()
  expect(readGamePayload('stage_cue', stage.payload)).not.toBeNull()
  expect(readGamePayload('slide_clinic', chart.payload)).toBeNull()
  expect(readGamePayload('chart_lab', slide.payload)).toBeNull()
  expect(readGamePayload('stage_cue', chart.payload)).toBeNull()
  expect(readGamePayload('slide_doctor', slide.payload)).toBeNull()

  const badSlidePayloads: unknown[] = [
    { ...slidePayload, kind: 'chart_lab' },
    { ...slidePayload, slide: { title_th: 'Title', lines: [] } },
    { ...slidePayload, slide: { title_th: 'Title', lines: Array.from({ length: 21 }, (_, i) => `L${i}`) } },
    { ...slidePayload, zones: [{ key: 'z1', label_th: 'Only one' }] },
    { ...slidePayload, zones: [{ key: 'z1', label_th: 'A' }, { key: 'z1', label_th: 'Duplicate' }] },
    { ...slidePayload, zones: [{ key: 'bad', label_th: 'A' }, { key: 'z2', label_th: 'B' }] },
    { ...slidePayload, tools: [{ key: 'a', label_th: 'A' }, { key: 'b', label_th: 'B' }, { key: 'c', label_th: 'C' }] },
    { ...slidePayload, tools: Array.from({ length: 6 }, (_, i) => ({ key: `t${i}`, label_th: `T${i}` })) },
  ]
  for (const payload of badSlidePayloads) {
    expect(itemIsPlayable({ ...slide, payload }, 'slide_clinic')).toBe(false)
    expect(validateGameStart(slideStart({ items: [{ ...slide, payload } as never] }))).toBe('invalid')
  }

  const chartOptions = chartPayload.chartOptions
  const elementOptions = chartPayload.elementOptions
  const badChartPayloads: unknown[] = [
    { ...chartPayload, kind: 'slide_clinic' },
    { ...chartPayload, story_th: '   ' },
    { ...chartPayload, title_th: '   ' },
    { ...chartPayload, axis_x_th: '' },
    { ...chartPayload, axis_y_th: '  ' },
    { ...chartPayload, legend_th: '' },
    { ...chartPayload, data: { labels: ['A', 'B'], values: [1] } },
    { ...chartPayload, data: { labels: [], values: [] } },
    { ...chartPayload, data: { labels: ['A'], values: [Number.NaN] } },
    { ...chartPayload, chartOptions: (chartOptions as unknown[]).slice(0, 3) },
    { ...chartPayload, elementOptions: (elementOptions as unknown[]).map((entry, index) => (index === 0 ? { ...(entry as object), key: 'mystery' } : entry)) },
    { ...chartPayload, chartOptions: [...(chartOptions as unknown[]), { key: 'pie', label_th: 'Duplicate' }] },
  ]
  for (const payload of badChartPayloads) {
    expect(itemIsPlayable({ ...chart, payload }, 'chart_lab')).toBe(false)
    expect(validateGameStart(chartStart({ items: [{ ...chart, payload } as never] }))).toBe('invalid')
  }

  const badStagePayloads: unknown[] = [
    { ...stagePayload, kind: 'chart_lab' },
    { ...stagePayload, scene: { title_th: '', objects: [{ key: 'obj1', label_th: 'O' }] } },
    { ...stagePayload, scene: { title_th: 'Scene', objects: [] } },
    { ...stagePayload, slots: [{ key: 's1', label_th: 'A', object_key: 'obj1' }, { key: 's2', label_th: 'B', object_key: 'obj2' }] },
    { ...stagePayload, slots: [{ key: 's1', label_th: 'A', object_key: 'obj1' }, { key: 's1', label_th: 'B', object_key: 'obj2' }, { key: 's3', label_th: 'C', object_key: 'obj3' }] },
    {
      ...stagePayload,
      slots: [
        { key: 's1', label_th: 'A', object_key: 'missing' },
        { key: 's2', label_th: 'B', object_key: 'obj2' },
        { key: 's3', label_th: 'C', object_key: 'obj3' },
      ],
    },
    {
      ...stagePayload,
      slots: [
        { key: 's1', label_th: 'A' },
        { key: 's2', label_th: 'B', object_key: 'obj2' },
        { key: 's3', label_th: 'C', object_key: 'obj3' },
      ],
    },
    { ...stagePayload, cueOptions: [] },
    {
      ...stagePayload,
      cueOptions: [
        { key: 'fade_in', label_th: 'Fade in', effect: 'explode' },
        { key: 'slide_in', label_th: 'Slide in', effect: 'slide' },
        { key: 'pulse', label_th: 'Pulse', effect: 'pulse' },
        { key: 'exit_zoom', label_th: 'Exit zoom', effect: 'exit' },
      ],
    },
  ]
  for (const payload of badStagePayloads) {
    expect(itemIsPlayable({ ...stage, payload }, 'stage_cue')).toBe(false)
    expect(validateGameStart(stageStart({ items: [{ ...stage, payload } as never] }))).toBe('invalid')
  }

  expect(itemIsPlayable(chartLabItem(0), 'chart_lab')).toBe(false)
  expect(itemIsPlayable(chartLabItem(50), 'chart_lab')).toBe(true)
  expect(itemIsPlayable(chartLabItem(1), 'stage_cue')).toBe(false)
  expect(itemIsPlayable(slideClinicItem(1), 'slide_doctor')).toBe(false)
  expect(itemIsPlayable(stageCueItem(1), 'slide_clinic')).toBe(false)
})

test('isValidGameAnswer checks non-empty canonical syntax per template', () => {
  expect(isValidGameAnswer('slide_clinic', 'z1=c|z2=e')).toBe(true)
  expect(isValidGameAnswer('slide_clinic', ' z1=a|z2=b ')).toBe(true)
  expect(isValidGameAnswer('slide_clinic', 'z1=a')).toBe(true)
  expect(isValidGameAnswer('slide_clinic', '')).toBe(false)
  expect(isValidGameAnswer('slide_clinic', '   ')).toBe(false)
  expect(isValidGameAnswer('slide_clinic', 'b')).toBe(false)
  expect(isValidGameAnswer('slide_clinic', 'z1=UPPER|z2=e')).toBe(false)
  expect(isValidGameAnswer('slide_clinic', undefined)).toBe(false)
  expect(isValidGameAnswer('chart_lab', 'type=line|elements=')).toBe(true)
  expect(isValidGameAnswer('chart_lab', 'type=pie|elements=title+legend')).toBe(true)
  expect(isValidGameAnswer('chart_lab', 'type=line')).toBe(false)
  expect(isValidGameAnswer('chart_lab', 'elements=title')).toBe(false)
  expect(isValidGameAnswer('chart_lab', 'type=PIE|elements=title')).toBe(false)
  expect(isValidGameAnswer('stage_cue', 's1=fade_in|s2=pulse|s3=exit_zoom')).toBe(true)
  expect(isValidGameAnswer('stage_cue', '')).toBe(false)
  expect(isValidGameAnswer('stage_cue', 's1=fade\n_in|s2=pulse')).toBe(false)
  expect(isValidGameAnswer('stage_cue', 's0=fade')).toBe(false)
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
          correct_answer: 'z1=a|z2=b',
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
      correct_answer: 'z1=a|z2=b',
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
        correct_answer: 'z1=a|z2=b',
        explanation_th: 'Because',
      })),
      best: { score: 1000, stars: 3, is_personal_best: true },
      reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
    }),
  ).toBe(true)
})

test('gameFeedbackCoversItems requires a one-to-one match with the round items', () => {
  const items = [chartLabItem(1), chartLabItem(2)]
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

test('isGameAnswerComplete requires every payload zone/slot or a chart type, not just non-empty syntax', () => {
  const slide = slideClinicItem(1)
  expect(isGameAnswerComplete(slide, 'z1=a|z2=b')).toBe(true)
  expect(isGameAnswerComplete(slide, 'z2=d|z1=c')).toBe(true)
  // Partial canonical drafts are syntax-valid but incomplete.
  expect(isGameAnswerComplete(slide, 'z1=a')).toBe(false)
  expect(isGameAnswerComplete(slide, 'z2=b')).toBe(false)
  expect(isGameAnswerComplete(slide, '')).toBe(false)
  expect(isGameAnswerComplete(slide, '   ')).toBe(false)
  expect(isGameAnswerComplete(slide, undefined)).toBe(false)
  expect(isGameAnswerComplete(slide, 42)).toBe(false)
  // Unknown tool keys and unknown zone keys never count as assigned.
  expect(isGameAnswerComplete(slide, 'z1=zz|z2=b')).toBe(false)
  expect(isGameAnswerComplete(slide, 'z1=a|z2=b|z9=c')).toBe(false)

  const chart = chartLabItem(1)
  expect(isGameAnswerComplete(chart, 'type=line|elements=')).toBe(true)
  expect(isGameAnswerComplete(chart, 'type=pie|elements=legend+title')).toBe(true)
  // Elements without a type, or an invalid canonical string, are drafts only.
  expect(isGameAnswerComplete(chart, 'type=|elements=title')).toBe(false)
  expect(isGameAnswerComplete(chart, 'type=|elements=')).toBe(false)
  expect(isGameAnswerComplete(chart, 'elements=title')).toBe(false)
  expect(isGameAnswerComplete(chart, 'type=line')).toBe(false)
  expect(isGameAnswerComplete(chart, '')).toBe(false)

  const stage = stageCueItem(1)
  expect(isGameAnswerComplete(stage, 's1=fade_in|s2=slide_in|s3=pulse')).toBe(true)
  expect(isGameAnswerComplete(stage, 's1=fade_in')).toBe(false)
  expect(isGameAnswerComplete(stage, 's1=fade_in|s2=slide_in')).toBe(false)
  expect(isGameAnswerComplete(stage, 's1=nope|s2=slide_in|s3=pulse')).toBe(false)
  expect(isGameAnswerComplete(stage, 's1=fade_in|s2=slide_in|s3=pulse|s9=pulse')).toBe(false)
  expect(isGameAnswerComplete(stage, '')).toBe(false)

  // Malformed payloads fail closed.
  expect(isGameAnswerComplete({ payload: {} as never }, 'z1=a|z2=b')).toBe(false)
  expect(isGameAnswerComplete({ payload: null as never }, 'z1=a|z2=b')).toBe(false)
  expect(isGameAnswerComplete(null, 'z1=a|z2=b')).toBe(false)
})

const storyOrderItem = (order = 1): GameItem => ({
  order_index: order,
  prompt_th: `Prompt ${order}`,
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
})

const hotspotItem = (order = 1, surface: 'ribbon' | 'smartart' | 'table' | 'delivery' = 'ribbon'): GameItem => ({
  order_index: order,
  prompt_th: `Prompt ${order}`,
  payload: {
    kind: 'hotspot',
    surface,
    headline_th: 'Ribbon headline',
    groups: [
      {
        key: 'insert',
        label_th: 'Insert tab',
        hotspots: [
          { key: 'pictures', label_th: 'Pictures' },
          { key: 'table', label_th: 'Table' },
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
})

function storyStart(overrides: Partial<GameStartOk> = {}): GameStartOk {
  return {
    ...slideStart(),
    game: {
      game_key: 'chapter-01-slide-storyline',
      chapter_key: 'chapter-01',
      template: 'story_order',
      title_th: 'Story Order',
      description_th: 'Order the story cards',
    },
    items: [storyOrderItem(1)],
    ...overrides,
  }
}

function hotspotStart(overrides: Partial<GameStartOk> = {}): GameStartOk {
  return {
    ...slideStart(),
    game: {
      game_key: 'chapter-03-ribbon-rush',
      chapter_key: 'chapter-03',
      template: 'hotspot',
      title_th: 'Ribbon Rush',
      description_th: 'Find the ribbon command',
    },
    items: [hotspotItem(1)],
    ...overrides,
  }
}

test('validateGameStart accepts valid story_order and hotspot payloads and readGamePayload guards their kind', () => {
  expect(validateGameStart(storyStart())).toBe('ok')
  expect(validateGameStart(hotspotStart())).toBe('ok')
  for (const surface of ['ribbon', 'smartart', 'table', 'delivery'] as const) {
    expect(validateGameStart(hotspotStart({ items: [hotspotItem(1, surface)] }))).toBe('ok')
  }
  const story = storyOrderItem(1)
  const hotspot = hotspotItem(1)
  expect(readGamePayload('story_order', story.payload)).not.toBeNull()
  expect(readGamePayload('hotspot', hotspot.payload)).not.toBeNull()
  expect(readGamePayload('story_order', hotspot.payload)).toBeNull()
  expect(readGamePayload('hotspot', story.payload)).toBeNull()
  expect(readGamePayload('slide_clinic', story.payload)).toBeNull()
  expect(itemIsPlayable(story, 'story_order')).toBe(true)
  expect(itemIsPlayable(hotspot, 'hotspot')).toBe(true)
  expect(itemIsPlayable(story, 'hotspot')).toBe(false)
  expect(itemIsPlayable(hotspot, 'story_order')).toBe(false)
  // Malformed payloads reject the whole round.
  expect(validateGameStart(storyStart({ items: [{ ...story, payload: { ...story.payload, cards: [] } } as never] }))).toBe('invalid')
  expect(
    validateGameStart(
      hotspotStart({
        items: [
          {
            ...hotspot,
            payload: {
              ...(hotspot.payload as unknown as Record<string, unknown>),
              surface: 'canvas',
            },
          } as never,
        ],
      }),
    ),
  ).toBe('invalid')
})

test('isValidGameAnswer and isGameAnswerComplete cover story_order and hotspot', () => {
  const story = storyOrderItem(1)
  expect(isValidGameAnswer('story_order', 's1=a|s2=b|s3=c|s4=d')).toBe(true)
  expect(isValidGameAnswer('story_order', 's1=a')).toBe(true)
  expect(isValidGameAnswer('story_order', 'pick=a')).toBe(false)
  expect(isGameAnswerComplete(story, 's1=a|s2=b|s3=c|s4=d')).toBe(true)
  expect(isGameAnswerComplete(story, 's4=d|s2=b|s1=a|s3=c')).toBe(true)
  expect(isGameAnswerComplete(story, 's1=a|s2=b|s3=c')).toBe(false)
  expect(isGameAnswerComplete(story, 's1=a|s2=b|s3=c|s4=d|s5=a')).toBe(false)
  expect(isGameAnswerComplete(story, 's1=a|s2=b|s3=c|s4=a')).toBe(false)
  expect(isGameAnswerComplete(story, 's1=a|s2=a|s3=b|s4=c')).toBe(false)
  expect(isGameAnswerComplete(story, 's1=a|s2=b|s3=c|s4=zz')).toBe(false)
  expect(isGameAnswerComplete(story, 's1=__wrong|s2=__wrong|s3=__wrong|s4=__wrong')).toBe(false)
  expect(isGameAnswerComplete(story, '')).toBe(false)

  const hotspot = hotspotItem(1)
  expect(isValidGameAnswer('hotspot', 'pick=table')).toBe(true)
  expect(isValidGameAnswer('hotspot', 'pick=')).toBe(false)
  expect(isValidGameAnswer('hotspot', 's1=a')).toBe(false)
  expect(isGameAnswerComplete(hotspot, 'pick=table')).toBe(true)
  expect(isGameAnswerComplete(hotspot, 'pick=pictures')).toBe(true)
  expect(isGameAnswerComplete(hotspot, 'pick=missing')).toBe(false)
  expect(isGameAnswerComplete(hotspot, 'pick=__wrong')).toBe(false)
  expect(isGameAnswerComplete(hotspot, 'pick=table|pick=pictures')).toBe(false)
  expect(isGameAnswerComplete(hotspot, '')).toBe(false)
})

test('validateGameStart accepts the admin preview zero-XP shape only in preview mode and keeps learner strict', () => {
  const previewStart = slideStart({
    reward: { xp_per_clear: 0, daily_cap: 50, daily_xp: 0, cleared: false },
  })
  // Learner mode stays strict: xp_per_clear 0 is still rejected.
  expect(validateGameStart(previewStart)).toBe('invalid')
  // Preview mode accepts the neutral zero-XP start (best 0 / attempts 0).
  expect(validateGameStart(previewStart, { preview: true })).toBe('ok')
  // Preview mode still requires the exact zero-XP / 50-cap / uncleared shape.
  for (const [label, reward] of [
    ['xp_per_clear 10', { xp_per_clear: 10, daily_cap: 50, daily_xp: 0, cleared: false }],
    ['daily_xp 10', { xp_per_clear: 0, daily_cap: 50, daily_xp: 10, cleared: false }],
    ['daily_cap 40', { xp_per_clear: 0, daily_cap: 40, daily_xp: 0, cleared: false }],
    ['cleared true', { xp_per_clear: 0, daily_cap: 50, daily_xp: 0, cleared: true }],
  ] as const) {
    expect(validateGameStart(slideStart({ reward }), { preview: true }), label).toBe('invalid')
  }
  // Non-zero best without attempts still fails cross-field validation.
  expect(
    validateGameStart(
      slideStart({
        best: { score: 900, stars: 3 },
        attempts: 0,
        reward: { xp_per_clear: 0, daily_cap: 50, daily_xp: 0, cleared: false },
      }),
      { preview: true },
    ),
  ).toBe('invalid')
  // Preview starts never carry saved attempts or best stats.
  expect(
    validateGameStart(
      slideStart({
        best: { score: 900, stars: 3 },
        attempts: 2,
        reward: { xp_per_clear: 0, daily_cap: 50, daily_xp: 0, cleared: false },
      }),
      { preview: true },
    ),
  ).toBe('invalid')
})

test('isGameSubmitOkPayload accepts the admin preview reward shape and keeps learner rewards strict', () => {
  const base = validResult()
  const preview = {
    ...base,
    best: { score: base.best.score, stars: base.best.stars, is_personal_best: false },
    reward: { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'preview' },
  }
  expect(isGameSubmitOkPayload(preview)).toBe(true)
  // A preview round may fail the pass score while still reporting the preview reason.
  expect(
    isGameSubmitOkPayload({
      ...preview,
      score: 500,
      stars: 1,
      accuracy: base.accuracy,
      passed: false,
      best: { score: 500, stars: 1, is_personal_best: false },
    }),
  ).toBe(true)
  for (const [label, payload] of [
    ['preview xp awarded', { ...preview, reward: { ...preview.reward, xp_awarded: 10 } }],
    ['preview daily_xp non-zero', { ...preview, reward: { ...preview.reward, daily_xp: 10 } }],
    ['preview daily_cap wrong', { ...preview, reward: { ...preview.reward, daily_cap: 40 } }],
    ['preview personal best flag', { ...preview, best: { ...preview.best, is_personal_best: true } }],
    [
      'preview reason with first_clear xp',
      { ...preview, reward: { ...preview.reward, xp_awarded: 10 } },
    ],
  ] as const) {
    expect(isGameSubmitOkPayload(payload), label).toBe(false)
  }
  // Learner first_clear still requires its 10 XP.
  expect(
    isGameSubmitOkPayload({
      ...base,
      reward: { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'first_clear' },
    }),
  ).toBe(false)
})
