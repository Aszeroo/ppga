import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const createSupaSessionClient = vi.fn()
vi.mock('../../lib/sup/sessionClient', () => ({
  createSupaSessionClient: (...args: unknown[]) => createSupaSessionClient(...args),
}))

import {
  GAME_DAILY_XP_CAP,
  GAME_GRADE_CONTRACT,
  GAME_PASS_SCORE,
  GAME_REWARD_CONTRACT,
  GAME_TEMPLATES,
  GAME_XP_PER_CLEAR,
  MVP_GAME_KEYS,
  HOTSPOT_SURFACES,
  STAGE_CUE_EFFECTS,
  formatChartLabAnswer,
  formatHotspotAnswer,
  formatSlideClinicAnswer,
  formatStageCueAnswer,
  formatStoryOrderAnswer,
  gameAnswerSyntaxValid,
  gameChartLabPayload,
  gameGradeForScore,
  gameHotspotPayload,
  gamePassed,
  gameResultBand,
  gameScoreForProgress,
  gameSlideClinicPayload,
  gameStageCuePayload,
  gameStarsForScore,
  gameStoryOrderPayload,
  gameWrongPlaceholderAnswer,
  isGameCheckOkPayload,
  isGameKey,
  parseChartLabAnswer,
  parseHotspotAnswer,
  parseSlideClinicAnswer,
  parseStageCueAnswer,
  parseStoryOrderAnswer,
  type ChartLabPayload,
  type GameGrade,
  type GameItemPayload,
  type HotspotPayload,
  type SlideClinicPayload,
  type StageCuePayload,
  type StoryOrderPayload,
} from '../../lib/games'
import { checkGameItem, readGameStart, submitGame } from '../../lib/sup/games'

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
    'story_order',
    'hotspot',
    'scenario_branch',
  ])
  expect(HOTSPOT_SURFACES).toEqual(['ribbon', 'smartart', 'table', 'delivery'])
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

test('result grade contract and helper map S/A/B/C thresholds defensively', () => {
  expect(GAME_GRADE_CONTRACT).toEqual({
    sMinScore: 900,
    aMinScore: 800,
    bMinScore: 700,
  })
  // Exact boundaries: 900 -> S, 800 -> A, 700 -> B, 699 -> C.
  expect(gameGradeForScore(1000)).toBe('S')
  expect(gameGradeForScore(900)).toBe('S')
  expect(gameGradeForScore(899)).toBe('A')
  expect(gameGradeForScore(800)).toBe('A')
  expect(gameGradeForScore(799)).toBe('B')
  expect(gameGradeForScore(700)).toBe('B')
  expect(gameGradeForScore(699)).toBe('C')
  expect(gameGradeForScore(600)).toBe('C')
  expect(gameGradeForScore(0)).toBe('C')
  // Out-of-range handling: negative and non-finite scores fall back to C;
  // scores above the 0..1000 server contract saturate at S.
  expect(gameGradeForScore(-1)).toBe('C')
  expect(gameGradeForScore(-1000)).toBe('C')
  expect(gameGradeForScore(1001)).toBe('S')
  expect(gameGradeForScore(Number.NaN)).toBe('C')
  expect(gameGradeForScore(Number.POSITIVE_INFINITY)).toBe('C')
  expect(gameGradeForScore(Number.NEGATIVE_INFINITY)).toBe('C')
  const grades: GameGrade[] = ['S', 'A', 'B', 'C']
  expect(grades).toContain(gameGradeForScore(950))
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

test('story_order and hotspot answer helpers format and parse canonical values', () => {
  expect(formatStoryOrderAnswer({ s3: 'c', s1: ' a ', s2: 'b', s4: 'd' })).toBe(
    's1=a|s2=b|s3=c|s4=d',
  )
  expect(formatStoryOrderAnswer({ s1: '', s2: 'b' })).toBe('s2=b')
  expect(parseStoryOrderAnswer('s3=c|s1=a|s2=b')).toEqual({ s1: 'a', s2: 'b', s3: 'c' })
  expect(Object.keys(parseStoryOrderAnswer('s10=a|s2=b'))).toEqual(['s2', 's10'])
  expect(parseStoryOrderAnswer('')).toEqual({})

  expect(formatHotspotAnswer(' h2 ')).toBe('pick=h2')
  expect(formatHotspotAnswer('')).toBe('pick=')
  expect(parseHotspotAnswer('pick=h2')).toBe('h2')
  expect(parseHotspotAnswer(' pick = h2 ')).toBe('')
  expect(parseHotspotAnswer(' vote = h2 ')).toBe('')
  expect(parseHotspotAnswer('pick=a|pick=b')).toBe('b')
  expect(parseHotspotAnswer('')).toBe('')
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
  for (const value of [
    's1=a|s2=b|s3=c|s4=d',
    's1=card_1|s2=card_2|s3=card_3|s4=card_4|s5=card_5|s6=card_6',
    ' s1=a|s2=b ',
  ]) {
    expect(gameAnswerSyntaxValid('story_order', value), value).toBe(true)
  }
  for (const value of [
    '',
    's0=a|s1=b',
    's1=A|s2=b',
    's1=a|',
    's1=a;s2=b',
    'z1=a|z2=b',
    'card=a',
  ]) {
    expect(gameAnswerSyntaxValid('story_order', value), value).toBe(false)
  }

  for (const value of ['pick=h2', 'pick=table', 'pick=slide_sorter', ' pick=h2 ']) {
    expect(gameAnswerSyntaxValid('hotspot', value), value).toBe(true)
  }
  for (const value of [
    '',
    'pick=',
    'pick=H2',
    'pick=h2|pick=h3',
    'pick=h-2',
    'type=line|elements=',
    's1=a',
  ]) {
    expect(gameAnswerSyntaxValid('hotspot', value), value).toBe(false)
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
    title_th: 'chart title',
    axis_x_th: 'x axis',
    axis_y_th: 'y axis',
    legend_th: 'series',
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
  for (const field of ['title_th', 'axis_x_th', 'axis_y_th', 'legend_th'] as const) {
    expect(gameChartLabPayload({ ...chartPayload, [field]: '' }), field).toBeNull()
    expect(gameChartLabPayload({ ...chartPayload, [field]: '   ' }), field).toBeNull()
    const missing: Record<string, unknown> = { ...chartPayload }
    delete missing[field]
    expect(gameChartLabPayload(missing), `missing ${field}`).toBeNull()
  }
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
      { key: 's1', label_th: 'slot one', object_key: 'obj1' },
      { key: 's2', label_th: 'slot two', object_key: 'obj2' },
      { key: 's3', label_th: 'slot three', object_key: 'obj1' },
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
      slots: stagePayload.slots.map((slot, index) =>
        index === 0 ? { ...slot, object_key: 'missing' } : slot,
      ),
    }),
  ).toBeNull()
  expect(
    gameStageCuePayload({
      ...stagePayload,
      slots: stagePayload.slots.map((slot, index) => {
        if (index !== 1) return slot
        return { key: slot.key, label_th: slot.label_th } as (typeof stagePayload.slots)[number]
      }),
    }),
  ).toBeNull()
  expect(
    gameStageCuePayload({
      ...stagePayload,
      slots: stagePayload.slots.map((slot, index) =>
        index === 2 ? { ...slot, object_key: '   ' } : slot,
      ),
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

test('story_order and hotspot payload guards are strict', () => {
  const storyPayload: GameItemPayload = {
    kind: 'story_order',
    scene_title_th: 'scene',
    slots: [
      { key: 's1', label_th: 'slot one' },
      { key: 's2', label_th: 'slot two' },
      { key: 's3', label_th: 'slot three' },
      { key: 's4', label_th: 'slot four' },
    ],
    cards: [
      { key: 'a', text_th: 'card a' },
      { key: 'b', text_th: 'card b' },
      { key: 'c', text_th: 'card c' },
      { key: 'd', text_th: 'card d' },
    ],
  } satisfies StoryOrderPayload
  expect(gameStoryOrderPayload(storyPayload)).toBe(storyPayload)
  expect(gameStoryOrderPayload({ ...storyPayload, kind: 'hotspot' })).toBeNull()
  expect(gameStoryOrderPayload({ ...storyPayload, scene_title_th: ' ' })).toBeNull()
  expect(gameStoryOrderPayload({ ...storyPayload, slots: storyPayload.slots.slice(0, 3) })).toBeNull()
  expect(
    gameStoryOrderPayload({
      ...storyPayload,
      slots: [
        ...storyPayload.slots,
        { key: 's5', label_th: 'slot five' },
        { key: 's6', label_th: 'slot six' },
        { key: 's7', label_th: 'slot seven' },
      ],
    }),
  ).toBeNull()
  expect(gameStoryOrderPayload({ ...storyPayload, cards: storyPayload.cards.slice(0, 3) })).toBeNull()
  expect(
    gameStoryOrderPayload({
      ...storyPayload,
      cards: storyPayload.cards.map((card, index) =>
        index === 1 ? { ...card, key: 'a' } : card,
      ),
    }),
  ).toBeNull()
  expect(
    gameStoryOrderPayload({
      ...storyPayload,
      cards: storyPayload.cards.map((card, index) =>
        index === 0 ? { ...card, text_th: '   ' } : card,
      ),
    }),
  ).toBeNull()
  expect(
    gameStoryOrderPayload({
      ...storyPayload,
      cards: storyPayload.cards.map((card, index) =>
        index === 0 ? { ...card, key: 'A' } : card,
      ),
    }),
  ).toBeNull()
  expect(
    gameStoryOrderPayload({
      ...storyPayload,
      slots: storyPayload.slots.map((slot, index) =>
        index === 0 ? { ...slot, key: 'x1' } : slot,
      ),
    }),
  ).toBeNull()
  expect(gameStoryOrderPayload({})).toBeNull()

  const hotspotPayload: GameItemPayload = {
    kind: 'hotspot',
    surface: 'ribbon',
    headline_th: 'headline',
    groups: [
      {
        key: 'g1',
        label_th: 'group one',
        hotspots: [
          { key: 'h1', label_th: 'hotspot one' },
          { key: 'h2', label_th: 'hotspot two' },
        ],
      },
      {
        key: 'g2',
        label_th: 'group two',
        hotspots: [
          { key: 'h3', label_th: 'hotspot three' },
          { key: 'h4', label_th: 'hotspot four' },
        ],
      },
    ],
  } satisfies HotspotPayload
  expect(gameHotspotPayload(hotspotPayload)).toBe(hotspotPayload)
  expect(gameHotspotPayload({ ...hotspotPayload, kind: 'story_order' })).toBeNull()
  expect(gameHotspotPayload({ ...hotspotPayload, surface: 'canvas' })).toBeNull()
  expect(gameHotspotPayload({ ...hotspotPayload, surface: 5 })).toBeNull()
  expect(gameHotspotPayload({ ...hotspotPayload, headline_th: ' ' })).toBeNull()
  expect(gameHotspotPayload({ ...hotspotPayload, groups: [] })).toBeNull()
  expect(
    gameHotspotPayload({
      ...hotspotPayload,
      groups: [...hotspotPayload.groups, ...hotspotPayload.groups, hotspotPayload.groups[0]],
    }),
  ).toBeNull()
  expect(
    gameHotspotPayload({
      ...hotspotPayload,
      groups: [
        {
          ...hotspotPayload.groups[0],
          hotspots: hotspotPayload.groups[0].hotspots.slice(0, 1).concat(
            hotspotPayload.groups[1].hotspots.slice(0, 2),
          ),
        },
      ],
    }),
  ).toBeNull()
  expect(
    gameHotspotPayload({
      ...hotspotPayload,
      groups: [
        {
          ...hotspotPayload.groups[0],
          hotspots: Array.from({ length: 9 }, (_, index) => ({
            key: `h${index + 1}`,
            label_th: `hotspot ${index + 1}`,
          })),
        },
      ],
    }),
  ).toBeNull()
  expect(
    gameHotspotPayload({
      ...hotspotPayload,
      groups: [
        hotspotPayload.groups[0],
        { ...hotspotPayload.groups[1], key: 'g1' },
      ],
    }),
  ).toBeNull()
  expect(
    gameHotspotPayload({
      ...hotspotPayload,
      groups: [
        hotspotPayload.groups[0],
        {
          ...hotspotPayload.groups[1],
          hotspots: [
            { key: 'h1', label_th: 'duplicate' },
            { key: 'h4', label_th: 'hotspot four' },
          ],
        },
      ],
    }),
  ).toBeNull()
  expect(
    gameHotspotPayload({
      ...hotspotPayload,
      groups: [{ ...hotspotPayload.groups[0], hotspots: [] }, hotspotPayload.groups[1]],
    }),
  ).toBeNull()
  expect(
    gameHotspotPayload({
      ...hotspotPayload,
      groups: [
        {
          ...hotspotPayload.groups[0],
          hotspots: hotspotPayload.groups[0].hotspots.map((hotspot, index) =>
            index === 0 ? { ...hotspot, key: 'H1' } : hotspot,
          ),
        },
        hotspotPayload.groups[1],
      ],
    }),
  ).toBeNull()
  expect(
    gameHotspotPayload({
      ...hotspotPayload,
      groups: [
        {
          ...hotspotPayload.groups[0],
          hotspots: hotspotPayload.groups[0].hotspots.map((hotspot, index) =>
            index === 0 ? { ...hotspot, label_th: ' ' } : hotspot,
          ),
        },
        hotspotPayload.groups[1],
      ],
    }),
  ).toBeNull()
  expect(gameHotspotPayload({})).toBeNull()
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
          title_th: 'chart title',
          axis_x_th: 'x axis',
          axis_y_th: 'y axis',
          legend_th: 'series',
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
            { key: 's1', label_th: 'slot one', object_key: 'obj1' },
            { key: 's2', label_th: 'slot two', object_key: 'obj2' },
            { key: 's3', label_th: 'slot three', object_key: 'obj1' },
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

test('readGameStart accepts valid story_order and hotspot payloads and rejects cross-template payloads', async () => {
  const baseReward = { xp_per_clear: 10, daily_cap: 50, daily_xp: 0, cleared: false }
  const storyPayload = {
    status: 'ok',
    game: {
      game_key: 'chapter-01-slide-storyline',
      chapter_key: 'chapter-01',
      template: 'story_order',
      title_th: 'title',
      description_th: 'desc',
    },
    items: [
      {
        order_index: 1,
        prompt_th: 'prompt',
        payload: {
          kind: 'story_order',
          scene_title_th: 'scene',
          slots: [
            { key: 's1', label_th: 'slot one' },
            { key: 's2', label_th: 'slot two' },
            { key: 's3', label_th: 'slot three' },
            { key: 's4', label_th: 'slot four' },
          ],
          cards: [
            { key: 'a', text_th: 'card a' },
            { key: 'b', text_th: 'card b' },
            { key: 'c', text_th: 'card c' },
            { key: 'd', text_th: 'card d' },
          ],
        },
      },
    ],
    best: { score: 0, stars: 0 },
    attempts: 0,
    reward: baseReward,
  }
  const storyClient = fakeClient({ data: storyPayload, error: null })
  createSupaSessionClient.mockResolvedValueOnce(storyClient.sup)
  await expect(readGameStart('chapter-01-slide-storyline')).resolves.toEqual(storyPayload)

  const hotspotPayload = {
    status: 'ok',
    game: {
      game_key: 'chapter-03-ribbon-rush',
      chapter_key: 'chapter-03',
      template: 'hotspot',
      title_th: 'title',
      description_th: 'desc',
    },
    items: [
      {
        order_index: 1,
        prompt_th: 'prompt',
        payload: {
          kind: 'hotspot',
          surface: 'ribbon',
          headline_th: 'headline',
          groups: [
            {
              key: 'g1',
              label_th: 'group one',
              hotspots: [
                { key: 'h1', label_th: 'hotspot one' },
                { key: 'h2', label_th: 'hotspot two' },
                { key: 'h3', label_th: 'hotspot three' },
                { key: 'h4', label_th: 'hotspot four' },
              ],
            },
          ],
        },
      },
    ],
    best: { score: 0, stars: 0 },
    attempts: 0,
    reward: baseReward,
  }
  const hotspotClient = fakeClient({ data: hotspotPayload, error: null })
  createSupaSessionClient.mockResolvedValueOnce(hotspotClient.sup)
  await expect(readGameStart('chapter-03-ribbon-rush')).resolves.toEqual(hotspotPayload)

  console.error = vi.fn()
  const crossTemplate = fakeClient({
    data: { ...storyPayload, items: [{ ...storyPayload.items[0], payload: hotspotPayload.items[0].payload }] },
    error: null,
  })
  createSupaSessionClient.mockResolvedValueOnce(crossTemplate.sup)
  await expect(readGameStart('chapter-01-slide-storyline')).resolves.toEqual({
    status: 'error',
    detail: 'error',
  })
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
    // Server parity: cross-field invariants mirror the client guard.
    { ...okPayload, stars: 2 },
    { ...okPayload, passed: false },
    { ...okPayload, accuracy: 0.5 },
    { ...okPayload, correct_count: 5 },
    {
      ...okPayload,
      feedback: okPayload.feedback.map((entry, index) =>
        index === 0 ? { ...entry, correct: false } : entry,
      ),
    },
    {
      ...okPayload,
      feedback: [okPayload.feedback[0], okPayload.feedback[0], ...okPayload.feedback.slice(2)],
    },
    { ...okPayload, best: { ...okPayload.best, stars: 2 } },
    { ...okPayload, reward: { ...okPayload.reward, xp_awarded: 0 } },
    { ...okPayload, reward: { ...okPayload.reward, xp_awarded: 20 } },
    { ...okPayload, reward: { ...okPayload.reward, reason: 'replay', xp_awarded: 10 } },
    { ...okPayload, reward: { ...okPayload.reward, reason: 'daily_cap', xp_awarded: 10 } },
    {
      ...okPayload,
      reward: { ...okPayload.reward, reason: 'not_cleared', xp_awarded: 0 },
    },
    { ...okPayload, reward: { ...okPayload.reward, daily_xp: 60 } },
    { ...okPayload, reward: { ...okPayload.reward, daily_cap: 40 } },
    { ...okPayload, reward: { ...okPayload.reward, daily_xp: 0 } },
  ]
  for (const variant of malformedVariants) {
    const client = fakeClient({ data: variant, error: null })
    createSupaSessionClient.mockResolvedValueOnce(client.sup)
    await expect(
      submitGame({ gameKey: 'chapter-04-text-doctor', answers: { '1': 'z1=c|z2=e' } }),
    ).resolves.toEqual({ ok: false, status: 'error', detail: 'error' })
  }
})

test('submitGame accepts server-rounded accuracy and reward-reason variants under parity checks', async () => {
  const base = {
    ok: true,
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
      correct_answer: 'z1=c|z2=e',
      explanation_th: 'why',
    })),
    best: { score: 467, stars: 1, is_personal_best: true },
    reward: { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'not_cleared' },
  }
  const variants = [
    base,
    {
      ...base,
      score: 733,
      accuracy: 0.6667,
      stars: 2,
      correct_count: 2,
      longest_streak: 2,
      passed: true,
      feedback: base.feedback.map((entry) => ({
        ...entry,
        correct: entry.order_index <= 2,
      })),
      best: { score: 733, stars: 2, is_personal_best: true },
      reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
    },
    {
      ...base,
      score: 1000,
      accuracy: 1,
      stars: 3,
      correct_count: 3,
      longest_streak: 3,
      passed: true,
      feedback: base.feedback.map((entry) => ({ ...entry, correct: true })),
      best: { score: 900, stars: 3, is_personal_best: false },
      reward: { xp_awarded: 0, daily_xp: 30, daily_cap: 50, reason: 'replay' },
    },
    {
      ...base,
      score: 1000,
      accuracy: 1,
      stars: 3,
      correct_count: 3,
      longest_streak: 3,
      passed: true,
      feedback: base.feedback.map((entry) => ({ ...entry, correct: true })),
      best: { score: 900, stars: 3, is_personal_best: false },
      reward: { xp_awarded: 0, daily_xp: 50, daily_cap: 50, reason: 'daily_cap' },
    },
  ]
  for (const variant of variants) {
    const client = fakeClient({ data: variant, error: null })
    createSupaSessionClient.mockResolvedValueOnce(client.sup)
    await expect(
      submitGame({ gameKey: 'chapter-04-text-doctor', answers: { '1': 'z1=c|z2=e' } }),
    ).resolves.toEqual(variant)
  }
})

test('readGameStart enforces start best/attempts/reward parity and new payload fields', async () => {
  const slideItem = {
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
  }
  const chartItem = {
    order_index: 1,
    prompt_th: 'prompt',
    payload: {
      kind: 'chart_lab',
      story_th: 'story',
      title_th: 'chart title',
      axis_x_th: 'x axis',
      axis_y_th: 'y axis',
      legend_th: 'series',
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
  }
  const stageItem = {
    order_index: 1,
    prompt_th: 'prompt',
    payload: {
      kind: 'stage_cue',
      scene: {
        title_th: 'scene',
        objects: [
          { key: 'obj1', label_th: 'one' },
          { key: 'obj2', label_th: 'two' },
          { key: 'obj3', label_th: 'three' },
        ],
      },
      slots: [
        { key: 's1', label_th: 'slot one', object_key: 'obj1' },
        { key: 's2', label_th: 'slot two', object_key: 'obj2' },
        { key: 's3', label_th: 'slot three', object_key: 'obj3' },
      ],
      cueOptions: [
        { key: 'fade_in', label_th: 'fade', effect: 'fade' },
        { key: 'slide_in', label_th: 'slide', effect: 'slide' },
        { key: 'pulse', label_th: 'pulse', effect: 'pulse' },
        { key: 'exit_zoom', label_th: 'exit', effect: 'exit' },
      ],
    },
  }
  const startBase = {
    status: 'ok',
    game: {
      game_key: 'chapter-04-text-doctor',
      chapter_key: 'chapter-04',
      template: 'slide_clinic',
      title_th: 'title',
      description_th: 'desc',
    },
    items: [slideItem],
    best: { score: 0, stars: 0 },
    attempts: 0,
    reward: { xp_per_clear: 10, daily_cap: 50, daily_xp: 0, cleared: false },
  }
  const variants = [
    { ...startBase, attempts: 0, best: { score: 900, stars: 3 } },
    { ...startBase, attempts: 0, best: { score: 0, stars: 1 } },
    { ...startBase, attempts: 2, best: { score: 900, stars: 2 } },
    { ...startBase, attempts: 2, best: { score: 0, stars: 0 } },
    { ...startBase, reward: { ...startBase.reward, xp_per_clear: 20 } },
    { ...startBase, reward: { ...startBase.reward, daily_cap: 40 } },
    { ...startBase, reward: { ...startBase.reward, daily_xp: 51 } },
    { ...startBase, reward: { ...startBase.reward, daily_xp: 10.5 } },
    {
      ...startBase,
      game: { ...startBase.game, game_key: 'chapter-06-chart-match', chapter_key: 'chapter-06', template: 'chart_lab' },
      items: [
        {
          ...chartItem,
          payload: { ...chartItem.payload, title_th: '' },
        },
      ],
    },
    {
      ...startBase,
      game: { ...startBase.game, game_key: 'chapter-06-chart-match', chapter_key: 'chapter-06', template: 'chart_lab' },
      items: [
        {
          ...chartItem,
          payload: { ...chartItem.payload, legend_th: '   ' },
        },
      ],
    },
    {
      ...startBase,
      game: { ...startBase.game, game_key: 'chapter-08-timing-director', chapter_key: 'chapter-08', template: 'stage_cue' },
      items: [
        {
          ...stageItem,
          payload: {
            ...stageItem.payload,
            slots: stageItem.payload.slots.map((slot, index) =>
              index === 1 ? { ...slot, object_key: 'obj_missing' } : slot,
            ),
          },
        },
      ],
    },
    {
      ...startBase,
      game: { ...startBase.game, game_key: 'chapter-08-timing-director', chapter_key: 'chapter-08', template: 'stage_cue' },
      items: [
        {
          ...stageItem,
          payload: {
            ...stageItem.payload,
            slots: stageItem.payload.slots.map((slot, index) => {
              if (index !== 0) return slot
              return { key: slot.key, label_th: slot.label_th }
            }),
          },
        },
      ],
    },
  ]
  console.error = vi.fn()
  for (const variant of variants) {
    const client = fakeClient({ data: variant, error: null })
    createSupaSessionClient.mockResolvedValueOnce(client.sup)
    await expect(readGameStart(variant.game.game_key)).resolves.toEqual({
      status: 'error',
      detail: 'error',
    })
  }
  // Valid chart/stage payloads with the new required fields still pass.
  const validChart = {
    ...startBase,
    game: { ...startBase.game, game_key: 'chapter-06-chart-match', chapter_key: 'chapter-06', template: 'chart_lab' },
    items: [chartItem],
  }
  const validStage = {
    ...startBase,
    game: { ...startBase.game, game_key: 'chapter-08-timing-director', chapter_key: 'chapter-08', template: 'stage_cue' },
    items: [stageItem],
  }
  for (const variant of [validChart, validStage]) {
    const client = fakeClient({ data: variant, error: null })
    createSupaSessionClient.mockResolvedValueOnce(client.sup)
    await expect(readGameStart(variant.game.game_key)).resolves.toEqual(variant)
  }
})

test('malformed start and submit payloads are logged and mapped to error', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const startBase = {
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
    best: { score: 900, stars: 2 },
    attempts: 2,
    reward: { xp_per_clear: 10, daily_cap: 50, daily_xp: 0, cleared: false },
  }
  const startClient = fakeClient({ data: startBase, error: null })
  createSupaSessionClient.mockResolvedValueOnce(startClient.sup)
  await expect(readGameStart('chapter-04-text-doctor')).resolves.toEqual({
    status: 'error',
    detail: 'error',
  })
  expect(log).toHaveBeenCalledWith('[games start]', 'malformed start payload')

  const submitClient = fakeClient({
    data: {
      ok: true,
      score: 1000,
      accuracy: 1,
      stars: 2,
      correct_count: 1,
      total_items: 1,
      longest_streak: 1,
      passed: true,
      feedback: [
        {
          order_index: 1,
          correct: true,
          correct_answer: 'z1=c|z2=e',
          explanation_th: 'why',
        },
      ],
      best: { score: 1000, stars: 3, is_personal_best: true },
      reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
    },
    error: null,
  })
  createSupaSessionClient.mockResolvedValueOnce(submitClient.sup)
  await expect(
    submitGame({ gameKey: 'chapter-04-text-doctor', answers: { '1': 'z1=c|z2=e' } }),
  ).resolves.toEqual({ ok: false, status: 'error', detail: 'error' })
  expect(log).toHaveBeenCalledWith('[games submit]', 'malformed submit payload')
})

test('gameScoreForProgress matches the server scoring formula across full and partial rounds', () => {
  // Known server outputs from ppg_game_submit (completion = 1 at submit).
  expect(
    gameScoreForProgress({ correctCount: 6, totalItems: 6, answeredCount: 6, longestStreak: 6 }),
  ).toBe(1000)
  expect(
    gameScoreForProgress({ correctCount: 0, totalItems: 6, answeredCount: 6, longestStreak: 0 }),
  ).toBe(200)
  expect(
    gameScoreForProgress({ correctCount: 3, totalItems: 6, answeredCount: 6, longestStreak: 3 }),
  ).toBe(600)
  expect(
    gameScoreForProgress({ correctCount: 5, totalItems: 6, answeredCount: 6, longestStreak: 5 }),
  ).toBe(867)
  expect(
    gameScoreForProgress({ correctCount: 3, totalItems: 6, answeredCount: 6, longestStreak: 1 }),
  ).toBe(567)
  expect(
    gameScoreForProgress({ correctCount: 5, totalItems: 6, answeredCount: 6, longestStreak: 1 }),
  ).toBe(800)

  // In-progress HUD projection uses completion = answered / total.
  expect(
    gameScoreForProgress({ correctCount: 0, totalItems: 6, answeredCount: 0, longestStreak: 0 }),
  ).toBe(0)
  expect(
    gameScoreForProgress({ correctCount: 0, totalItems: 6, answeredCount: 3, longestStreak: 0 }),
  ).toBe(100)
  expect(
    gameScoreForProgress({ correctCount: 3, totalItems: 6, answeredCount: 3, longestStreak: 3 }),
  ).toBe(500)
  expect(
    gameScoreForProgress({ correctCount: 1, totalItems: 6, answeredCount: 1, longestStreak: 1 }),
  ).toBe(167)
  // Half-up rounding (Postgres round(numeric) for non-negative values): 62.5 -> 63.
  expect(
    gameScoreForProgress({ correctCount: 1, totalItems: 16, answeredCount: 1, longestStreak: 1 }),
  ).toBe(63)

  // Defensive clamping and bad totals.
  expect(
    gameScoreForProgress({ correctCount: 9, totalItems: 6, answeredCount: 9, longestStreak: 9 }),
  ).toBe(1000)
  expect(
    gameScoreForProgress({ correctCount: -2, totalItems: 6, answeredCount: -1, longestStreak: -3 }),
  ).toBe(0)
  expect(
    gameScoreForProgress({ correctCount: 2, totalItems: 6, answeredCount: 1, longestStreak: 2 }),
  ).toBe(167)
  expect(
    gameScoreForProgress({ correctCount: 0, totalItems: 0, answeredCount: 0, longestStreak: 0 }),
  ).toBe(0)
  expect(
    gameScoreForProgress({ correctCount: 0, totalItems: -1, answeredCount: 0, longestStreak: 0 }),
  ).toBe(0)
  expect(
    gameScoreForProgress({
      correctCount: 0,
      totalItems: Number.NaN,
      answeredCount: 0,
      longestStreak: 0,
    }),
  ).toBe(0)
})

test('gameWrongPlaceholderAnswer builds syntactic wrong answers from real payload keys', () => {
  const slidePayload: SlideClinicPayload = {
    kind: 'slide_clinic',
    slide: { title_th: 'slide', lines: ['line one'] },
    zones: [
      { key: 'z2', label_th: 'zone two' },
      { key: 'z10', label_th: 'zone ten' },
    ],
    tools: [
      { key: 'a', label_th: 'tool a' },
      { key: 'b', label_th: 'tool b' },
      { key: 'c', label_th: 'tool c' },
      { key: 'd', label_th: 'tool d' },
    ],
  }
  const slidePlaceholder = gameWrongPlaceholderAnswer('slide_clinic', slidePayload)
  expect(slidePlaceholder).toBe('z2=__wrong|z10=__wrong')
  expect(gameAnswerSyntaxValid('slide_clinic', slidePlaceholder as string)).toBe(true)
  expect(slidePlaceholder).not.toBe('z2=c|z10=e')
  expect(
    gameWrongPlaceholderAnswer('slide_clinic', {
      ...slidePayload,
      tools: [
        { key: '__wrong', label_th: 'tool' },
        { key: 'b', label_th: 'tool b' },
        { key: 'c', label_th: 'tool c' },
        { key: 'd', label_th: 'tool d' },
      ],
    }),
  ).toBe('z2=__wrong_1|z10=__wrong_1')
  expect(gameWrongPlaceholderAnswer('slide_clinic', { ...slidePayload, zones: [] })).toBeNull()

  const chartPayload: ChartLabPayload = {
    kind: 'chart_lab',
    story_th: 'story',
    title_th: 'chart title',
    axis_x_th: 'x axis',
    axis_y_th: 'y axis',
    legend_th: 'series',
    data: { labels: ['a', 'b'], values: [1, 2] },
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
  }
  const chartPlaceholder = gameWrongPlaceholderAnswer('chart_lab', chartPayload)
  expect(chartPlaceholder).toBe('type=__wrong|elements=')
  expect(gameAnswerSyntaxValid('chart_lab', chartPlaceholder as string)).toBe(true)
  expect(chartPlaceholder).not.toBe('type=line|elements=')
  expect(
    gameWrongPlaceholderAnswer('chart_lab', {
      ...chartPayload,
      chartOptions: chartPayload.chartOptions.map((option, index) =>
        index === 0 ? { ...option, key: 'donut' } : option,
      ),
    }),
  ).toBeNull()
  expect(gameWrongPlaceholderAnswer('chart_lab', { ...chartPayload, data: { labels: [], values: [] } })).toBeNull()

  const stagePayload: StageCuePayload = {
    kind: 'stage_cue',
    scene: {
      title_th: 'scene',
      objects: [
        { key: 'obj1', label_th: 'one' },
        { key: 'obj2', label_th: 'two' },
      ],
    },
    slots: [
      { key: 's3', label_th: 'slot three', object_key: 'obj1' },
      { key: 's1', label_th: 'slot one', object_key: 'obj1' },
      { key: 's2', label_th: 'slot two', object_key: 'obj2' },
    ],
    cueOptions: [
      { key: 'fade_in', label_th: 'fade', effect: 'fade' },
      { key: 'slide_in', label_th: 'slide', effect: 'slide' },
      { key: 'pulse', label_th: 'pulse', effect: 'pulse' },
      { key: 'exit_zoom', label_th: 'exit', effect: 'exit' },
    ],
  }
  const stagePlaceholder = gameWrongPlaceholderAnswer('stage_cue', stagePayload)
  expect(stagePlaceholder).toBe('s1=__wrong|s2=__wrong|s3=__wrong')
  expect(gameAnswerSyntaxValid('stage_cue', stagePlaceholder as string)).toBe(true)
  expect(stagePlaceholder).not.toBe('s1=fade_in|s2=pulse|s3=exit_zoom')
  expect(
    gameWrongPlaceholderAnswer('stage_cue', {
      ...stagePayload,
      cueOptions: stagePayload.cueOptions.map((cue, index) =>
        index === 0 ? { ...cue, key: '__wrong' } : cue,
      ),
    }),
  ).toBe('s1=__wrong_1|s2=__wrong_1|s3=__wrong_1')
  expect(gameWrongPlaceholderAnswer('stage_cue', { ...stagePayload, slots: [] })).toBeNull()

  const storyPayload: StoryOrderPayload = {
    kind: 'story_order',
    scene_title_th: 'scene',
    slots: [
      { key: 's3', label_th: 'slot three' },
      { key: 's1', label_th: 'slot one' },
      { key: 's4', label_th: 'slot four' },
      { key: 's2', label_th: 'slot two' },
    ],
    cards: [
      { key: 'a', text_th: 'card a' },
      { key: 'b', text_th: 'card b' },
      { key: '__wrong', text_th: 'sentinel card' },
      { key: 'd', text_th: 'card d' },
    ],
  }
  expect(gameWrongPlaceholderAnswer('story_order', storyPayload)).toBe(
    's1=__wrong_1|s2=__wrong_1|s3=__wrong_1|s4=__wrong_1',
  )
  expect(
    gameAnswerSyntaxValid(
      'story_order',
      gameWrongPlaceholderAnswer('story_order', storyPayload) as string,
    ),
  ).toBe(true)
  expect(
    gameWrongPlaceholderAnswer('story_order', {
      ...storyPayload,
      cards: storyPayload.cards.map((card) =>
        card.key === '__wrong' ? { ...card, key: 'c' } : card,
      ),
    }),
  ).toBe('s1=__wrong|s2=__wrong|s3=__wrong|s4=__wrong')
  expect(gameWrongPlaceholderAnswer('story_order', { ...storyPayload, cards: [] })).toBeNull()

  const hotspotPayload: HotspotPayload = {
    kind: 'hotspot',
    surface: 'table',
    headline_th: 'headline',
    groups: [
      {
        key: 'g1',
        label_th: 'group one',
        hotspots: [
          { key: 'h1', label_th: 'hotspot one' },
          { key: 'h2', label_th: 'hotspot two' },
        ],
      },
      {
        key: 'g2',
        label_th: 'group two',
        hotspots: [
          { key: 'h3', label_th: 'hotspot three' },
          { key: 'h4', label_th: 'hotspot four' },
        ],
      },
    ],
  }
  expect(gameWrongPlaceholderAnswer('hotspot', hotspotPayload)).toBe('pick=__wrong')
  expect(
    gameAnswerSyntaxValid('hotspot', gameWrongPlaceholderAnswer('hotspot', hotspotPayload) as string),
  ).toBe(true)
  expect(
    gameWrongPlaceholderAnswer('hotspot', {
      ...hotspotPayload,
      groups: [
        {
          ...hotspotPayload.groups[0],
          hotspots: [{ key: '__wrong', label_th: 'sentinel' }, ...hotspotPayload.groups[0].hotspots],
        },
        hotspotPayload.groups[1],
      ],
    }),
  ).toBe('pick=__wrong_1')
  expect(gameWrongPlaceholderAnswer('hotspot', { ...hotspotPayload, groups: [] })).toBeNull()

  expect(gameWrongPlaceholderAnswer('scenario_branch', slidePayload)).toBeNull()
  expect(gameWrongPlaceholderAnswer('slide_clinic', null)).toBeNull()
})

test('isGameCheckOkPayload accepts only the exact success contract', () => {
  const ok = {
    ok: true,
    correct: true,
    correct_answer: 'type=line|elements=title',
    explanation_th: 'why',
  }
  expect(isGameCheckOkPayload(ok)).toBe(true)
  expect(isGameCheckOkPayload({ ...ok, correct: false })).toBe(true)
  for (const bad of [
    null,
    [],
    'ok',
    { ...ok, ok: false },
    { ...ok, correct: 'yes' },
    { ...ok, correct_answer: '' },
    { ...ok, correct_answer: '   ' },
    { ...ok, explanation_th: '' },
    { ...ok, explanation_th: 5 },
    { ok: true, correct: true },
  ]) {
    expect(isGameCheckOkPayload(bad), JSON.stringify(bad)).toBe(false)
  }
})

test('checkGameItem validates input shape before calling Supabase', async () => {
  await expect(
    checkGameItem({ gameKey: 'bad key', orderIndex: 1, answer: 'type=line|elements=' }),
  ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_game_key' })
  for (const orderIndex of [0, -1, 51, 1.5, Number.NaN, '1' as unknown as number]) {
    await expect(
      checkGameItem({ gameKey: 'chapter-06-chart-match', orderIndex, answer: 'type=line|elements=' }),
    ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_item' })
  }
  for (const answer of [
    '',
    '   ',
    'type=line|elements='.padEnd(513, 'a'),
    'a' + String.fromCharCode(0),
    'a' + String.fromCharCode(1) + 'b',
    'a\tb',
    'a' + String.fromCharCode(127),
    5 as unknown as string,
  ]) {
    await expect(
      checkGameItem({ gameKey: 'chapter-06-chart-match', orderIndex: 1, answer }),
    ).resolves.toEqual({ ok: false, status: 'invalid_input', detail: 'invalid_answer_format' })
  }
  expect(createSupaSessionClient).not.toHaveBeenCalled()
})

test('checkGameItem calls the check RPC, validates success and maps failures/errors', async () => {
  createSupaSessionClient.mockResolvedValueOnce(null)
  await expect(
    checkGameItem({
      gameKey: 'chapter-06-chart-match',
      orderIndex: 1,
      answer: 'type=line|elements=axis_titles+title',
    }),
  ).resolves.toEqual({ ok: false, status: 'not-configured', detail: 'not-configured' })

  const noSession = fakeClient({ data: null, error: null }, false)
  createSupaSessionClient.mockResolvedValueOnce(noSession.sup)
  await expect(
    checkGameItem({
      gameKey: 'chapter-06-chart-match',
      orderIndex: 1,
      answer: 'type=line|elements=axis_titles+title',
    }),
  ).resolves.toEqual({ ok: false, status: 'unauthorized', detail: 'unauthorized' })

  const okPayload = {
    ok: true,
    correct: true,
    correct_answer: 'type=line|elements=axis_titles+title',
    explanation_th: 'why',
  }
  const okClient = fakeClient({ data: okPayload, error: null })
  createSupaSessionClient.mockResolvedValueOnce(okClient.sup)
  await expect(
    checkGameItem({
      gameKey: 'chapter-06-chart-match',
      orderIndex: 1,
      answer: 'type=line|elements=axis_titles+title',
    }),
  ).resolves.toEqual(okPayload)
  expect(okClient.rpc).toHaveBeenCalledWith('ppg_game_check_item', {
    p_game_key: 'chapter-06-chart-match',
    p_order_index: 1,
    p_answer: 'type=line|elements=axis_titles+title',
  })

  console.error = vi.fn()
  const wrongClient = fakeClient({
    data: {
      ok: true,
      correct: false,
      correct_answer: 'type=line|elements=axis_titles+title',
      explanation_th: 'why',
    },
    error: null,
  })
  createSupaSessionClient.mockResolvedValueOnce(wrongClient.sup)
  await expect(
    checkGameItem({
      gameKey: 'chapter-06-chart-match',
      orderIndex: 1,
      answer: 'type=column|elements=',
    }),
  ).resolves.toEqual({
    ok: true,
    correct: false,
    correct_answer: 'type=line|elements=axis_titles+title',
    explanation_th: 'why',
  })

  const failureCases: Array<{
    data: unknown
    expected: { ok: false; status: string; detail: string }
  }> = [
    {
      data: { ok: false, status: 'invalid_input', detail: 'invalid_answer_format' },
      expected: { ok: false, status: 'invalid_input', detail: 'invalid_answer_format' },
    },
    {
      data: { ok: false, status: 'denied', detail: 'gate_closed' },
      expected: { ok: false, status: 'denied', detail: 'gate_closed' },
    },
    {
      data: { ok: false, status: 'not_found', detail: 'invalid_item' },
      expected: { ok: false, status: 'not_found', detail: 'invalid_item' },
    },
    {
      data: { ok: false, status: 'not_found', detail: 'game_not_found' },
      expected: { ok: false, status: 'not_found', detail: 'game_not_found' },
    },
    {
      data: { ok: false, status: 'error', detail: 'unsupported_template' },
      expected: { ok: false, status: 'error', detail: 'unsupported_template' },
    },
    {
      data: { ok: false, status: 'weird', detail: 'x' },
      expected: { ok: false, status: 'error', detail: 'x' },
    },
    {
      data: { ok: false, status: 'not_found', detail: '' },
      expected: { ok: false, status: 'not_found', detail: 'not_found' },
    },
  ]
  for (const entry of failureCases) {
    const client = fakeClient({ data: entry.data, error: null })
    createSupaSessionClient.mockResolvedValueOnce(client.sup)
    await expect(
      checkGameItem({
        gameKey: 'chapter-06-chart-match',
        orderIndex: 1,
        answer: 'type=column|elements=',
      }),
    ).resolves.toEqual(entry.expected)
  }

  for (const [message, expected] of [
    ['gate_closed: gate must pass', { ok: false, status: 'denied', detail: 'gate_closed' }],
    ['game_not_found', { ok: false, status: 'not_found', detail: 'game_not_found' }],
    ['permission_denied', { ok: false, status: 'denied', detail: 'forbidden' }],
    ['boom', { ok: false, status: 'error', detail: 'error' }],
  ] as const) {
    const client = fakeClient({ data: null, error: { message } })
    createSupaSessionClient.mockResolvedValueOnce(client.sup)
    await expect(
      checkGameItem({
        gameKey: 'chapter-06-chart-match',
        orderIndex: 1,
        answer: 'type=column|elements=',
      }),
    ).resolves.toEqual(expected)
  }

  for (const bad of [
    null,
    'ok',
    { ...okPayload, correct: 'yes' },
    { ...okPayload, correct_answer: '' },
    { ...okPayload, explanation_th: '   ' },
    { ok: true, correct: true },
  ]) {
    const client = fakeClient({ data: bad, error: null })
    createSupaSessionClient.mockResolvedValueOnce(client.sup)
    await expect(
      checkGameItem({
        gameKey: 'chapter-06-chart-match',
        orderIndex: 1,
        answer: 'type=column|elements=',
      }),
    ).resolves.toEqual({ ok: false, status: 'error', detail: 'error' })
  }
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const malformed = fakeClient({ data: { ok: true, correct: 'yes' }, error: null })
  createSupaSessionClient.mockResolvedValueOnce(malformed.sup)
  await expect(
    checkGameItem({
      gameKey: 'chapter-06-chart-match',
      orderIndex: 1,
      answer: 'type=column|elements=',
    }),
  ).resolves.toEqual({ ok: false, status: 'error', detail: 'error' })
  expect(log).toHaveBeenCalledWith('[games check]', 'malformed check payload')
})
