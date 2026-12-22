import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const createSupaSessionClient = vi.fn()
vi.mock('../../lib/sup/sessionClient', () => ({
  createSupaSessionClient: (...args: unknown[]) => createSupaSessionClient(...args),
}))

import {
  GAME_DAILY_XP_CAP,
  GAME_PASS_SCORE,
  GAME_REWARD_CONTRACT,
  GAME_TEMPLATES,
  GAME_XP_PER_CLEAR,
  MVP_GAME_KEYS,
  STAGE_CUE_EFFECTS,
  formatChartLabAnswer,
  formatSlideClinicAnswer,
  formatStageCueAnswer,
  gameAnswerSyntaxValid,
  gameChartLabPayload,
  gamePassed,
  gameResultBand,
  gameSlideClinicPayload,
  gameStageCuePayload,
  gameStarsForScore,
  isGameKey,
  parseChartLabAnswer,
  parseSlideClinicAnswer,
  parseStageCueAnswer,
  type ChartLabPayload,
  type GameItemPayload,
  type SlideClinicPayload,
  type StageCuePayload,
} from '../../lib/games'
import { readGameStart, submitGame } from '../../lib/sup/games'

beforeEach(() => {
  createSupaSessionClient.mockReset()
})

afterEach(() => {
  vi.restoreAllMocks()
})

test('pure contract constants match the provisional D8/D9 defaults', () => {
  expect(GAME_TEMPLATES).toEqual([
    'slide_clinic',
    'chart_lab',
    'stage_cue',
    'scenario_branch',
  ])
  expect(STAGE_CUE_EFFECTS).toEqual(['fade', 'slide', 'zoom', 'pop', 'pulse', 'exit'])
  expect(MVP_GAME_KEYS).toEqual({
    textDoctor: 'chapter-04-text-doctor',
    chartMatch: 'chapter-06-chart-match',
    timingDirector: 'chapter-08-timing-director',
  })
  expect(GAME_REWARD_CONTRACT).toEqual({
    xpPerClear: 10,
    dailyCap: 50,
    passScore: 600,
    starTwoScore: 700,
    starThreeScore: 900,
  })
  expect(GAME_XP_PER_CLEAR).toBe(10)
  expect(GAME_DAILY_XP_CAP).toBe(50)
  expect(GAME_PASS_SCORE).toBe(600)
})

test('stars, pass state, and result band follow the score thresholds', () => {
  expect(gameStarsForScore(0)).toBe(1)
  expect(gameStarsForScore(699)).toBe(1)
  expect(gameStarsForScore(700)).toBe(2)
  expect(gameStarsForScore(899)).toBe(2)
  expect(gameStarsForScore(900)).toBe(3)
  expect(gameStarsForScore(1000)).toBe(3)

  expect(gamePassed(599)).toBe(false)
  expect(gamePassed(600)).toBe(true)

  expect(gameResultBand(599)).toBe('not_cleared')
  expect(gameResultBand(600)).toBe('cleared')
  expect(gameResultBand(700)).toBe('two_stars')
  expect(gameResultBand(900)).toBe('three_stars')
})

test('slide_clinic answer helpers sort assignments by zone key', () => {
  expect(formatSlideClinicAnswer({ z2: 'd', z1: ' c ' })).toBe('z1=c|z2=d')
  expect(formatSlideClinicAnswer({ z1: '', z2: 'd' })).toBe('z2=d')
  expect(parseSlideClinicAnswer('z2=d|z1=c')).toEqual({ z1: 'c', z2: 'd' })
  expect(Object.keys(parseSlideClinicAnswer('z10=a|z2=b'))).toEqual(['z2', 'z10'])
  expect(parseSlideClinicAnswer('')).toEqual({})
})

test('chart_lab answer helpers sort and dedupe elements and allow an empty list', () => {
  expect(formatChartLabAnswer(' pie ', ['title', ' legend ', 'title', ''])).toBe(
    'type=pie|elements=legend+title',
  )
  expect(formatChartLabAnswer('line', [])).toBe('type=line|elements=')
  expect(parseChartLabAnswer('type=pie|elements=title+data_labels')).toEqual({
    type: 'pie',
    elements: ['data_labels', 'title'],
  })
  expect(parseChartLabAnswer('type=line|elements=')).toEqual({
    type: 'line',
    elements: [],
  })
})

test('stage_cue answer helpers sort assignments by slot key', () => {
  expect(
    formatStageCueAnswer({ s3: 'exit_zoom', s1: 'fade_in', s2: ' pulse ' }),
  ).toBe('s1=fade_in|s2=pulse|s3=exit_zoom')
  expect(parseStageCueAnswer('s2=pulse|s1=fade_in')).toEqual({
    s1: 'fade_in',
    s2: 'pulse',
  })
})

test('gameAnswerSyntaxValid mirrors the per-template server regexes', () => {
  for (const value of [
    'z1=c|z2=e',
    'z1=a|z2=b',
    'z1=tool_1|z10=tool_2',
    ' z1=c|z2=e ',
  ]) {
    expect(gameAnswerSyntaxValid('slide_clinic', value), value).toBe(true)
  }
  for (const value of [
    '',
    'z0=a|z1=b',
    'z1=A|z2=b',
    'z1=',
    'z1=a,',
    'z1=a|',
    'x1=a|z2=b',
    'z1=a;z2=b',
  ]) {
    expect(gameAnswerSyntaxValid('slide_clinic', value), value).toBe(false)
  }

  for (const value of [
    'type=line|elements=',
    'type=pie|elements=legend+title',
    'type=scatter|elements=axis_titles+title',
  ]) {
    expect(gameAnswerSyntaxValid('chart_lab', value), value).toBe(true)
  }
  for (const value of [
    '',
    'type=line',
    'type=Line|elements=title',
    'type=line|elements=title+',
    'type=line|elements=title,legend',
    'type=line|elements=title++legend',
    'elements=title|type=line',
  ]) {
    expect(gameAnswerSyntaxValid('chart_lab', value), value).toBe(false)
  }

  for (const value of [
    's1=fade_in|s2=pulse|s3=exit_zoom',
    's1=a|s2=b|s3=c',
    's1=fade_in|s2=pulse|s3=exit_zoom|s4=pop_in',
  ]) {
    expect(gameAnswerSyntaxValid('stage_cue', value), value).toBe(true)
  }
  for (const value of [
    '',
    's0=a|s1=b',
    's1=a|s2=b|c',
    's1=A|s2=b',
    's1=a;s2=b',
    'z1=a|z2=b|z3=c',
  ]) {
    expect(gameAnswerSyntaxValid('stage_cue', value), value).toBe(false)
  }
  expect(gameAnswerSyntaxValid('scenario_branch', 'a')).toBe(false)
})

test('game key and payload guards are strict', () => {
  expect(isGameKey('chapter-04-text-doctor')).toBe(true)
  expect(isGameKey('ab')).toBe(false)
  expect(isGameKey('Chapter-04')).toBe(false)
  expect(isGameKey(null)).toBe(false)

  const slidePayload: GameItemPayload = {
    kind: 'slide_clinic',
    slide: { title_th: 'slide', lines: ['line one', 'line two'] },
    zones: [
      { key: 'z1', label_th: 'zone one' },
      { key: 'z2', label_th: 'zone two' },
    ],
    tools: [
      { key: 'a', label_th: 'tool a' },
      { key: 'b', label_th: 'tool b' },
      { key: 'c', label_th: 'tool c' },
      { key: 'd', label_th: 'tool d' },
    ],
  } satisfies SlideClinicPayload
  expect(gameSlideClinicPayload(slidePayload)).toBe(slidePayload)
  expect(gameSlideClinicPayload({ ...slidePayload, kind: 'chart_lab' })).toBeNull()
  expect(
    gameSlideClinicPayload({
      ...slidePayload,
      slide: { title_th: 'slide', lines: [] },
    }),
  ).toBeNull()
  expect(
    gameSlideClinicPayload({
      ...slidePayload,
      slide: { title_th: 'slide', lines: Array.from({ length: 21 }, () => 'x') },
    }),
  ).toBeNull()
  expect(
    gameSlideClinicPayload({
      ...slidePayload,
      zones: [{ key: 'z1', label_th: 'one' }],
    }),
  ).toBeNull()
  expect(
    gameSlideClinicPayload({
      ...slidePayload,
      zones: [
        { key: 'z1', label_th: 'one' },
        { key: 'z2', label_th: '   ' },
      ],
    }),
  ).toBeNull()
  expect(
    gameSlideClinicPayload({
      ...slidePayload,
      tools: [
        { key: 'a', label_th: 'one' },
        { key: 'a', label_th: 'two' },
      ],
    }),
  ).toBeNull()
  expect(gameSlideClinicPayload({})).toBeNull()

  const chartPayload: GameItemPayload = {
    kind: 'chart_lab',
    story_th: 'story',
    data: { labels: ['a', 'b', 'c'], values: [1, 2, 3] },
    chartOptions: [
      { key: 'pie', label_th: 'pie' },
      { key: 'column', label_th: 'column' },
      { key: 'line', label_th: 'line' },
      { key: 'scatter', label_th: 'scatter' },
    ],
    elementOptions: [
      { key: 'title', label_th: 'title' },
      { key: 'legend', label_th: 'legend' },
      { key: 'data_labels', label_th: 'data labels' },
      { key: 'axis_titles', label_th: 'axis titles' },
    ],
  } satisfies ChartLabPayload
  expect(gameChartLabPayload(chartPayload)).toBe(chartPayload)
  expect(
    gameChartLabPayload({
      ...chartPayload,
      data: { labels: ['a', 'b'], values: [1] },
    }),
  ).toBeNull()
  expect(
    gameChartLabPayload({
      ...chartPayload,
      data: { labels: ['a'], values: ['1' as unknown as number] },
    }),
  ).toBeNull()
  expect(
    gameChartLabPayload({
      ...chartPayload,
      chartOptions: chartPayload.chartOptions.slice(0, 3),
    }),
  ).toBeNull()
  expect(
    gameChartLabPayload({
      ...chartPayload,
      chartOptions: chartPayload.chartOptions.map((option, index) =>
        index === 0 ? { ...option, key: 'donut' } : option,
      ),
    }),
  ).toBeNull()
  expect(
    gameChartLabPayload({
      ...chartPayload,
      elementOptions: chartPayload.elementOptions.map((option, index) =>
        index === 1 ? { ...option, label_th: '' } : option,
      ),
    }),
  ).toBeNull()
  expect(gameChartLabPayload({})).toBeNull()

  const stagePayload: GameItemPayload = {
    kind: 'stage_cue',
    scene: {
      title_th: 'scene',
      objects: [
        { key: 'obj1', label_th: 'one' },
        { key: 'obj2', label_th: 'two' },
      ],
    },
    slots: [
      { key: 's1', label_th: 'slot one' },
      { key: 's2', label_th: 'slot two' },
      { key: 's3', label_th: 'slot three' },
    ],
    cueOptions: [
      { key: 'fade_in', label_th: 'fade', effect: 'fade' },
      { key: 'slide_in', label_th: 'slide', effect: 'slide' },
      { key: 'pulse', label_th: 'pulse', effect: 'pulse' },
      { key: 'exit_zoom', label_th: 'exit', effect: 'exit' },
    ],
  } satisfies StageCuePayload
  expect(gameStageCuePayload(stagePayload)).toBe(stagePayload)
  expect(
    gameStageCuePayload({
      ...stagePayload,
      slots: stagePayload.slots.slice(0, 2),
    }),
  ).toBeNull()
  expect(
    gameStageCuePayload({
      ...stagePayload,
      scene: { ...stagePayload.scene, objects: [] },
    }),
  ).toBeNull()
  expect(
    gameStageCuePayload({
      ...stagePayload,
      scene: {
        title_th: 'scene',
        objects: [
          { key: 'obj1', label_th: 'one' },
          { key: 'obj1', label_th: 'dup' },
        ],
      },
    }),
  ).toBeNull()
  expect(
    gameStageCuePayload({
      ...stagePayload,
      cueOptions: stagePayload.cueOptions.map((cue, index) =>
        index === 0 ? { ...cue, effect: 'spin' as never } : cue,
      ),
    }),
  ).toBeNull()
  expect(
    gameStageCuePayload({
      ...stagePayload,
      cueOptions: [
        ...stagePayload.cueOptions,
        { key: 'fade_in', label_th: 'dup', effect: 'fade' },
      ],
    }),
  ).toBeNull()
  expect(gameStageCuePayload({})).toBeNull()
})

function fakeClient(rpcResult: unknown, hasSession = true) {
  const rpc = vi.fn().mockResolvedValue(rpcResult)
  return {
    rpc,
    sup: {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: hasSession ? { access_token: 'token' } : null },
        }),
      },
      rpc,
    },
  }
}

test('readGameStart validates the key before any client or RPC call', async () => {
  createSupaSessionClient.mockResolvedValue(null)
  await expect(readGameStart('bad key')).resolves.toEqual({
    status: 'invalid_input',
    detail: 'invalid_game_key',
  })
  expect(createSupaSessionClient).not.toHaveBeenCalled()
})

test('readGameStart maps missing configuration, missing session, success and failures', async () => {
  createSupaSessionClient.mockResolvedValueOnce(null)
  await expect(readGameStart('chapter-04-text-doctor')).resolves.toEqual({
    status: 'not-configured',
    detail: 'not-configured',
  })

  const noSession = fakeClient({ data: null, error: null }, false)
  createSupaSessionClient.mockResolvedValueOnce(noSession.sup)
  await expect(readGameStart('chapter-04-text-doctor')).resolves.toEqual({
    status: 'unauthorized',
    detail: 'unauthorized',
  })

  const okPayload = {
    status: 'ok',
    game: {
      game_key: 'chapter-04-text-doctor',
      chapter_key: 'chapter-04',
      template: 'slide_clinic',
      title_th: 'title',
      description_th: 'desc',
    },
    items: [
      {
        order_index: 1,
        prompt_th: 'prompt',
        payload: {
          kind: 'slide_clinic',
          slide: { title_th: 'title', lines: ['line'] },
          zones: [
            { key: 'z1', label_th: 'zone one' },
            { key: 'z2', label_th: 'zone two' },
          ],
          tools: [
            { key: 'a', label_th: 'one' },
            { key: 'b', label_th: 'two' },
            { key: 'c', label_th: 'three' },
            { key: 'd', label_th: 'four' },
          ],
        },
      },
    ],
    best: { score: 0, stars: 0 },
    attempts: 0,
    reward: { xp_per_clear: 10, daily_cap: 50, daily_xp: 0, cleared: false },
  }
  const okClient = fakeClient({ data: okPayload, error: null })
  createSupaSessionClient.mockResolvedValueOnce(okClient.sup)
  await expect(readGameStart('chapter-04-text-doctor')).resolves.toEqual(okPayload)
  expect(okClient.rpc).toHaveBeenCalledWith('ppg_game_start', {
    p_game_key: 'chapter-04-text-doctor',
  })

  console.error = vi.fn()
  const deniedClient = fakeClient({ data: null, error: { message: 'permission_denied' } })
  createSupaSessionClient.mockResolvedValueOnce(deniedClient.sup)
  await expect(readGameStart('chapter-04-text-doctor')).resolves.toEqual({
    status: 'denied',
    detail: 'forbidden',
  })

  const gateClient = fakeClient({ data: null, error: { message: 'gate_closed: no' } })
  createSupaSessionClient.mockResolvedValueOnce(gateClient.sup)
  await expect(readGameStart('chapter-04-text-doctor')).resolves.toEqual({
    status: 'denied',
    detail: 'gate_closed',
  })

  const notFoundClient = fakeClient({
    data: { status: 'not_found', detail: 'game_not_found' },
    error: null,
  })
  createSupaSessionClient.mockResolvedValueOnce(notFoundClient.sup)
  await expect(readGameStart('chapter-04-text-doctor')).resolves.toEqual({
    status: 'not_found',
    detail: 'game_not_found',
  })

  const malformed = fakeClient({ data: { status: 'ok', items: 'not-an-array' }, error: null })
  createSupaSessionClient.mockResolvedValueOnce(malformed.sup)
  await expect(readGameStart('chapter-04-text-doctor')).resolves.toEqual({
    status: 'error',
    detail: 'error',
  })
})

test('readGameStart accepts valid chart_lab and stage_cue payloads', async () => {
  const baseReward = { xp_per_clear: 10, daily_cap: 50, daily_xp: 0, cleared: false }
  const chartPayload = {
    status: 'ok',
    game: {
      game_key: 'chapter-06-chart-match',
      chapter_key: 'chapter-06',
      template: 'chart_lab',
      title_th: 'title',
      description_th: 'desc',
    },
    items: [
      {
        order_index: 1,
        prompt_th: 'prompt',
        payload: {
          kind: 'chart_lab',
          story_th: 'story',
          data: { labels: ['1', '2'], values: [1, 2] },
          chartOptions: [
            { key: 'pie', label_th: 'pie' },
            { key: 'column', label_th: 'column' },
            { key: 'line', label_th: 'line' },
            { key: 'scatter', label_th: 'scatter' },
          ],
          elementOptions: [
            { key: 'title', label_th: 'title' },
            { key: 'legend', label_th: 'legend' },
            { key: 'data_labels', label_th: 'data labels' },
            { key: 'axis_titles', label_th: 'axis titles' },
          ],
        },
      },
    ],
    best: { score: 0, stars: 0 },
    attempts: 0,
    reward: baseReward,
  }
  const chartClient = fakeClient({ data: chartPayload, error: null })
  createSupaSessionClient.mockResolvedValueOnce(chartClient.sup)
  await expect(readGameStart('chapter-06-chart-match')).resolves.toEqual(chartPayload)

  const stagePayload = {
    status: 'ok',
    game: {
      game_key: 'chapter-08-timing-director',
      chapter_key: 'chapter-08',
      template: 'stage_cue',
      title_th: 'title',
      description_th: 'desc',
    },
    items: [
      {
        order_index: 1,
        prompt_th: 'prompt',
        payload: {
          kind: 'stage_cue',
          scene: {
            title_th: 'scene',
            objects: [
              { key: 'obj1', label_th: 'one' },
              { key: 'obj2', label_th: 'two' },
            ],
          },
          slots: [
            { key: 's1', label_th: 'slot one' },
            { key: 's2', label_th: 'slot two' },
            { key: 's3', label_th: 'slot three' },
          ],
          cueOptions: [
            { key: 'fade_in', label_th: 'fade', effect: 'fade' },
            { key: 'slide_in', label_th: 'slide', effect: 'slide' },
            { key: 'pulse', label_th: 'pulse', effect: 'pulse' },
            { key: 'exit_zoom', label_th: 'exit', effect: 'exit' },
          ],
        },
      },
    ],
    best: { score: 0, stars: 0 },
    attempts: 0,
    reward: baseReward,
  }
  const stageClient = fakeClient({ data: stagePayload, error: null })
  createSupaSessionClient.mockResolvedValueOnce(stageClient.sup)
  await expect(readGameStart('chapter-08-timing-director')).resolves.toEqual(stagePayload)
})

test('readGameStart logs malformed ok/unknown start statuses instead of mapping them', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  for (const payload of [
    { status: 'ok' },
    { status: 'ok', detail: 'ok' },
    { status: 'unexpected', detail: 'ok' },
  ]) {
    const client = fakeClient({ data: payload, error: null })
    createSupaSessionClient.mockResolvedValueOnce(client.sup)
    await expect(readGameStart('chapter-04-text-doctor')).resolves.toEqual({
      status: 'error',
      detail: 'error',
    })
  }
  expect(log).toHaveBeenCalledTimes(3)
  expect(log).toHaveBeenCalledWith('[games start]', 'malformed start payload')
})

test('readGameStart deep-validates game metadata, item payload shape and mismatched keys', async () => {
  createSupaSessionClient.mockResolvedValue(null)
  const base = {
    status: 'ok',
    game: {
      game_key: 'chapter-04-text-doctor',
      chapter_key: 'chapter-04',
      template: 'slide_clinic',
      title_th: 'title',
      description_th: 'desc',
    },
    items: [
      {
        order_index: 1,
        prompt_th: 'prompt',
        payload: {
          kind: 'slide_clinic',
          slide: { title_th: 'title', lines: ['line'] },
          zones: [
            { key: 'z1', label_th: 'zone one' },
            { key: 'z2', label_th: 'zone two' },
          ],
          tools: [
            { key: 'a', label_th: 'one' },
            { key: 'b', label_th: 'two' },
            { key: 'c', label_th: 'three' },
            { key: 'd', label_th: 'four' },
          ],
        },
      },
    ],
    best: { score: 0, stars: 0 },
    attempts: 0,
    reward: { xp_per_clear: 10, daily_cap: 50, daily_xp: 0, cleared: false },
  }
  const variants = [
    { ...base, game: { ...base.game, game_key: 'chapter-06-chart-match' } },
    { ...base, game: { ...base.game, template: 'scenario_branch' } },
    { ...base, game: { ...base.game, template: 'unknown-template' } },
    {
      ...base,
      items: [
        {
          ...base.items[0],
          payload: { ...base.items[0].payload, kind: 'chart_lab' },
        },
      ],
    },
    {
      ...base,
      items: [
        {
          ...base.items[0],
          payload: {
            ...base.items[0].payload,
            slide: { title_th: 'title', lines: [] },
          },
        },
      ],
    },
    {
      ...base,
      items: [
        {
          ...base.items[0],
          payload: {
            ...base.items[0].payload,
            tools: [
              { key: 'a', label_th: 'one' },
              { key: 'a', label_th: 'duplicate' },
            ],
          },
        },
      ],
    },
    {
      ...base,
      items: [
        {
          ...base.items[0],
          payload: {
            ...base.items[0].payload,
            zones: [{ key: 'z1', label_th: 'one' }],
          },
        },
      ],
    },
    { ...base, reward: { ...base.reward, cleared: 'no' } },
  ]
  console.error = vi.fn()
  for (const variant of variants) {
    const client = fakeClient({ data: variant, error: null })
    createSupaSessionClient.mockResolvedValueOnce(client.sup)
    await expect(readGameStart('chapter-04-text-doctor')).resolves.toEqual({
      status: 'error',
      detail: 'error',
    })
  }
})

test('submitGame validates input shape before calling Supabase', async () => {
  createSupaSessionClient.mockResolvedValue(null)

  await expect(
    submitGame({ gameKey: 'bad key', answers: { '1': 'z1=c|z2=e' } }),
  ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_game_key' })
  await expect(
    submitGame({
      gameKey: 'chapter-04-text-doctor',
      answers: ['z1=c|z2=e'] as unknown as Record<string, string>,
    }),
  ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_answers' })
  await expect(
    submitGame({
      gameKey: 'chapter-04-text-doctor',
      answers: { '1': 5 } as unknown as Record<string, string>,
    }),
  ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_answer_format' })
  await expect(
    submitGame({ gameKey: 'chapter-04-text-doctor', answers: { '1': '' } }),
  ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_answer_format' })
  await expect(
    submitGame({ gameKey: 'chapter-04-text-doctor', answers: { '1': '   ' } }),
  ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_answer_format' })
  await expect(
    submitGame({
      gameKey: 'chapter-04-text-doctor',
      answers: { '1': 'z1=c|z2=e'.padEnd(513, 'a') },
    }),
  ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_answer_format' })
  for (const badValue of [
    'a' + String.fromCharCode(0),
    'a' + String.fromCharCode(1) + 'b',
    'a\tb',
    'a' + String.fromCharCode(127),
  ]) {
    await expect(
      submitGame({ gameKey: 'chapter-04-text-doctor', answers: { '1': badValue } }),
    ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_answer_format' })
  }
  await expect(
    submitGame({ gameKey: 'chapter-04-text-doctor', answers: { x: 'a' } }),
  ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_answer_format' })
  await expect(
    submitGame({
      gameKey: 'chapter-04-text-doctor',
      answers: Object.fromEntries(
        Array.from({ length: 51 }, (_, index) => [String(index + 1), 'a']),
      ),
    }),
  ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_answers' })
  await expect(
    submitGame({
      gameKey: 'chapter-04-text-doctor',
      answers: { '1': 'z1=c|z2=e' },
      mode: 'speedrun' as never,
    }),
  ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_mode' })
  await expect(
    submitGame({
      gameKey: 'chapter-04-text-doctor',
      answers: { '1': 'z1=c|z2=e' },
      durationMs: -1,
    }),
  ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_duration' })
  expect(createSupaSessionClient).not.toHaveBeenCalled()
})

test('submitGame uses a plain jsonb answers object and maps success/failure/error', async () => {
  createSupaSessionClient.mockResolvedValueOnce(null)
  await expect(
    submitGame({
      gameKey: 'chapter-04-text-doctor',
      answers: { '1': 'z1=c|z2=e' },
    }),
  ).resolves.toEqual({ ok: false, status: 'not-configured', detail: 'not-configured' })

  const noSession = fakeClient({ data: null, error: null }, false)
  createSupaSessionClient.mockResolvedValueOnce(noSession.sup)
  await expect(
    submitGame({
      gameKey: 'chapter-04-text-doctor',
      answers: { '1': 'z1=c|z2=e' },
    }),
  ).resolves.toEqual({ ok: false, status: 'unauthorized', detail: 'unauthorized' })

  const okPayload = {
    ok: true,
    score: 1000,
    accuracy: 1,
    stars: 3,
    correct_count: 6,
    total_items: 6,
    longest_streak: 6,
    passed: true,
    feedback: Array.from({ length: 6 }, (_, index) => ({
      order_index: index + 1,
      correct: true,
      correct_answer: 'z1=c|z2=e',
      explanation_th: 'why',
    })),
    best: { score: 1000, stars: 3, is_personal_best: true },
    reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
  }
  const okClient = fakeClient({ data: okPayload, error: null })
  createSupaSessionClient.mockResolvedValueOnce(okClient.sup)
  await expect(
    submitGame({
      gameKey: 'chapter-04-text-doctor',
      answers: { '1': 'z1=c|z2=e' },
      mode: 'practice',
      durationMs: 1234,
    }),
  ).resolves.toEqual(okPayload)
  expect(okClient.rpc).toHaveBeenCalledWith('ppg_game_submit', {
    p_game_key: 'chapter-04-text-doctor',
    p_answers: { '1': 'z1=c|z2=e' },
    p_mode: 'practice',
    p_duration_ms: 1234,
  })
  expect(typeof okClient.rpc.mock.calls[0][1].p_answers).toBe('object')

  console.error = vi.fn()
  const invalidClient = fakeClient({
    data: { ok: false, status: 'invalid_input', detail: 'incomplete_answers' },
    error: null,
  })
  createSupaSessionClient.mockResolvedValueOnce(invalidClient.sup)
  await expect(
    submitGame({ gameKey: 'chapter-04-text-doctor', answers: { '1': 'z1=c|z2=e' } }),
  ).resolves.toEqual({
    ok: false,
    status: 'invalid_input',
    detail: 'incomplete_answers',
  })

  const gateClient = fakeClient({
    data: null,
    error: { message: 'gate_closed: gate must pass' },
  })
  createSupaSessionClient.mockResolvedValueOnce(gateClient.sup)
  await expect(
    submitGame({ gameKey: 'chapter-04-text-doctor', answers: { '1': 'z1=c|z2=e' } }),
  ).resolves.toEqual({ ok: false, status: 'denied', detail: 'gate_closed' })

  const malformed = fakeClient({ data: { ok: true, score: '1000' }, error: null })
  createSupaSessionClient.mockResolvedValueOnce(malformed.sup)
  await expect(
    submitGame({ gameKey: 'chapter-04-text-doctor', answers: { '1': 'z1=c|z2=e' } }),
  ).resolves.toEqual({ ok: false, status: 'error', detail: 'error' })

  const malformedVariants = [
    { ...okPayload, feedback: okPayload.feedback.slice(0, 1) },
    {
      ...okPayload,
      feedback: okPayload.feedback.map((entry, index) =>
        index === 0 ? { ...entry, explanation_th: '' } : entry,
      ),
    },
    { ...okPayload, best: { ...okPayload.best, stars: 0 } },
    { ...okPayload, reward: { ...okPayload.reward, reason: 'something_else' } },
    { ...okPayload, reward: { ...okPayload.reward, xp_awarded: 10.5 } },
    { ...okPayload, accuracy: 2 },
  ]
  for (const variant of malformedVariants) {
    const client = fakeClient({ data: variant, error: null })
    createSupaSessionClient.mockResolvedValueOnce(client.sup)
    await expect(
      submitGame({ gameKey: 'chapter-04-text-doctor', answers: { '1': 'z1=c|z2=e' } }),
    ).resolves.toEqual({ ok: false, status: 'error', detail: 'error' })
  }
})
