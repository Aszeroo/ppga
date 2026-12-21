// @vitest-environment node
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  getSession: vi.fn(),
}))

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    get: () => ({ value: 'stored-session' }),
    set: () => undefined,
    delete: () => undefined,
  })),
}))

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({
    auth: { getSession: () => mocks.getSession() },
    rpc: (...args: unknown[]) => mocks.rpc(...args),
  })),
}))

import { runPdfSummaryViaRpc, isPdfSummaryStats } from '../../lib/sup/pdfSummary'
import { runExportViaRpc, previewExportViaRpc, isExportPayload } from '../../lib/sup/export'
import {
  latestReviewStateFromRpc,
  readReviewHistoryViaRpc,
  readReviewQueueViaRpc,
  readRubricCriteriaViaRpc,
} from '../../lib/sup/reviews'

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUP_URL = 'https://example.supabase.co'
  process.env.NEXT_PUBLIC_SUP_ANON_KEY = 'anon-key'
  mocks.rpc.mockReset()
  mocks.getSession.mockReset()
  mocks.getSession.mockResolvedValue({
    data: { session: { access_token: 'token', user: { id: 'user-1' } } },
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

const minimalStats = {
  generated_at: '2026-09-30T00:00:00Z',
  participant_count: 0,
  pretest: { submitted_count: 0, mean: null, min: null, max: null },
  posttest: { submitted_count: 0, mean: null, min: null, max: null },
  rubric: {
    review_count: 0,
    total_mean: null,
    decisions: { approved: 0, needs_improvement: 0 },
    total_distribution: {},
    criteria: [],
  },
  satisfaction: { submitted_count: 0, items: [] },
}

test('PDF summary guards null/malformed RPC payloads and logs server-side', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

  mocks.rpc.mockResolvedValueOnce({ data: null, error: null })
  await expect(runPdfSummaryViaRpc()).resolves.toEqual({ status: 'error', detail: 'error' })

  mocks.rpc.mockResolvedValueOnce({ data: { participant_count: 1 }, error: null })
  await expect(runPdfSummaryViaRpc()).resolves.toEqual({ status: 'error', detail: 'error' })

  mocks.rpc.mockResolvedValueOnce({ data: minimalStats, error: null })
  await expect(runPdfSummaryViaRpc()).resolves.toEqual({ status: 'ok', stats: minimalStats })

  expect(errorSpy).toHaveBeenCalled()
  expect(isPdfSummaryStats(null)).toBe(false)
  expect(isPdfSummaryStats(minimalStats)).toBe(true)
})

test('research export guards null/malformed RPC payloads before dereference', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

  mocks.rpc.mockResolvedValueOnce({ data: null, error: null })
  await expect(runExportViaRpc('csv')).resolves.toEqual({ status: 'error', detail: 'error' })

  mocks.rpc.mockResolvedValueOnce({ data: { participant_count: 1 }, error: null })
  await expect(runExportViaRpc('csv')).resolves.toEqual({ status: 'error', detail: 'error' })

  mocks.rpc.mockResolvedValueOnce({
    data: { participant_count: 1, columns: ['id'], rows: [{ id: 1 }], sql_dump: null },
    error: null,
  })
  await expect(runExportViaRpc('csv')).resolves.toMatchObject({
    status: 'ok',
    participantCount: 1,
    columns: ['id'],
    rows: [{ id: 1 }],
  })

  expect(errorSpy).toHaveBeenCalled()
  expect(isExportPayload(null)).toBe(false)
  expect(isExportPayload({ participant_count: 1 })).toBe(false)
})

test('export preview guards null/malformed count payloads', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  mocks.rpc.mockResolvedValueOnce({ data: null, error: null })
  await expect(previewExportViaRpc()).resolves.toEqual({ status: 'error', detail: 'error' })
  mocks.rpc.mockResolvedValueOnce({ data: { participant_count: 'bad' }, error: null })
  await expect(previewExportViaRpc()).resolves.toEqual({ status: 'error', detail: 'error' })
  expect(errorSpy).toHaveBeenCalled()
})

test('rubric criteria guards a missing/non-array criteria payload before mapping', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  mocks.rpc.mockResolvedValueOnce({
    data: { criteria: null, descriptors: [] },
    error: null,
  })
  await expect(readRubricCriteriaViaRpc()).resolves.toEqual({ status: 'error', detail: 'error' })

  mocks.rpc.mockResolvedValueOnce({
    data: { criteria: {}, descriptors: [] },
    error: null,
  })
  await expect(readRubricCriteriaViaRpc()).resolves.toEqual({ status: 'error', detail: 'error' })
  expect(errorSpy).toHaveBeenCalled()
})

const validCriterion = {
  ordinal: 1,
  criterion: 'content_structure',
  label_th: 'เนื้อหา',
  label_en: 'Content',
  reviews: 2,
  mean: 4,
  counts: { '1': 0, '2': 0, '3': 1, '4': 1, '5': 0 },
}

function cloneStats() {
  return JSON.parse(JSON.stringify(minimalStats)) as Record<string, unknown>
}

test('PDF summary guard validates every nested field the renderer dereferences', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  const populated = cloneStats()
  ;(populated.rubric as Record<string, unknown>).criteria = [validCriterion]
  ;(populated.rubric as Record<string, unknown>).total_distribution = { '21-27': 1 }
  ;(populated.satisfaction as Record<string, unknown>).items = [
    { item: 'item_1', tallies: { A: 1 } },
  ]
  expect(isPdfSummaryStats(populated)).toBe(true)

  const malformed: Array<(stats: Record<string, unknown>) => void> = [
    (stats) => delete stats.generated_at,
    (stats) => { stats.generated_at = 123 },
    (stats) => { stats.participant_count = '0' },
    (stats) => { stats.pretest = null },
    (stats) => { (stats.pretest as Record<string, unknown>).submitted_count = '0' },
    (stats) => { (stats.pretest as Record<string, unknown>).mean = 'bad' },
    (stats) => { stats.posttest = null },
    (stats) => { stats.rubric = null },
    (stats) => { (stats.rubric as Record<string, unknown>).decisions = null },
    (stats) => {
      const rubric = stats.rubric as Record<string, unknown>
      rubric.decisions = { approved: '0', needs_improvement: 0 }
    },
    (stats) => { (stats.rubric as Record<string, unknown>).total_distribution = null },
    (stats) => {
      const rubric = stats.rubric as Record<string, unknown>
      rubric.total_distribution = { '7-13': '0' }
    },
    (stats) => {
      const rubric = stats.rubric as Record<string, unknown>
      rubric.criteria = [null]
    },
    (stats) => {
      const rubric = stats.rubric as Record<string, unknown>
      rubric.criteria = [{ ...validCriterion, counts: null }]
    },
    (stats) => {
      const rubric = stats.rubric as Record<string, unknown>
      rubric.criteria = [{ ...validCriterion, counts: { '1': '0' } }]
    },
    (stats) => {
      const rubric = stats.rubric as Record<string, unknown>
      rubric.criteria = [{ ...validCriterion, label_th: 5 }]
    },
    (stats) => { stats.satisfaction = null },
    (stats) => {
      const satisfaction = stats.satisfaction as Record<string, unknown>
      satisfaction.items = [null]
    },
    (stats) => {
      const satisfaction = stats.satisfaction as Record<string, unknown>
      satisfaction.items = [{ item: 'item_1', tallies: null }]
    },
    (stats) => {
      const satisfaction = stats.satisfaction as Record<string, unknown>
      satisfaction.items = [{ item: 'item_1', tallies: { A: '1' } }]
    },
  ]
  for (const mutate of malformed) {
    const stats = cloneStats()
    mutate(stats)
    expect(isPdfSummaryStats(stats), JSON.stringify(stats)).toBe(false)
  }

  const nestedMalformed = cloneStats()
  ;(nestedMalformed.rubric as Record<string, unknown>).decisions = null
  mocks.rpc.mockResolvedValueOnce({ data: nestedMalformed, error: null })
  await expect(runPdfSummaryViaRpc()).resolves.toEqual({ status: 'error', detail: 'error' })
  expect(errorSpy).toHaveBeenCalled()
})

test('export payload guard validates column and row element types', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  expect(isExportPayload({ participant_count: 1, columns: ['id'], rows: [{ id: 1 }] })).toBe(true)
  expect(isExportPayload({ participant_count: 1, columns: [], rows: [] })).toBe(true)
  expect(isExportPayload({ participant_count: 1, columns: [1], rows: [] })).toBe(false)
  expect(isExportPayload({ participant_count: 1, columns: [null], rows: [] })).toBe(false)
  expect(isExportPayload({ participant_count: 1, columns: ['id'], rows: [null] })).toBe(false)
  expect(isExportPayload({ participant_count: 1, columns: ['id'], rows: ['row'] })).toBe(false)
  expect(isExportPayload({ participant_count: 1, columns: ['id'], rows: [[]] })).toBe(false)
  expect(isExportPayload({ participant_count: 1, columns: ['id'], rows: [], sql_dump: 1 })).toBe(false)

  mocks.rpc.mockResolvedValueOnce({
    data: { participant_count: 1, columns: ['id'], rows: [null], sql_dump: null },
    error: null,
  })
  await expect(runExportViaRpc('csv')).resolves.toEqual({ status: 'error', detail: 'error' })
  expect(errorSpy).toHaveBeenCalled()
})

test('review queue and history guard non-array and malformed nested payloads', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  mocks.rpc.mockResolvedValueOnce({ data: {}, error: null })
  await expect(readReviewQueueViaRpc('module-08')).resolves.toEqual({ status: 'error', detail: 'error' })
  mocks.rpc.mockResolvedValueOnce({ data: [null], error: null })
  await expect(readReviewQueueViaRpc('module-08')).resolves.toEqual({ status: 'error', detail: 'error' })
  mocks.rpc.mockResolvedValueOnce({ data: null, error: null })
  await expect(readReviewQueueViaRpc('module-08')).resolves.toEqual({ status: 'empty', detail: 'no queue' })
  mocks.rpc.mockResolvedValueOnce({
    data: [{
      learner_id: 'l1',
      learner_name: 'Learner',
      student_id: '64110001',
      mission_id: 'module-08',
      submission_seq: 1,
      reflection: 'ok',
    }],
    error: null,
  })
  await expect(readReviewQueueViaRpc('module-08')).resolves.toMatchObject({ status: 'ok' })

  mocks.rpc.mockResolvedValueOnce({ data: { history: null }, error: null })
  await expect(readReviewHistoryViaRpc('module-08')).resolves.toEqual({ status: 'error', detail: 'error' })
  mocks.rpc.mockResolvedValueOnce({ data: { history: [{ scores: null }] }, error: null })
  await expect(readReviewHistoryViaRpc('module-08')).resolves.toEqual({ status: 'error', detail: 'error' })
  expect(errorSpy).toHaveBeenCalled()
})

test('latestReviewStateFromRpc guards history array and latest.scores object', () => {
  const scores = {
    content_structure: 4,
    text_formatting: 4,
    images_visual: 3,
    slide_design: 4,
    powerpoint_tool_usage: 5,
    creativity: 4,
    completeness: 4,
  }
  const latest = {
    submission_seq: 1,
    scores,
    total_score: 28,
    decision: 'approved',
    feedback_th: 'ดี',
    feedback_en: 'Good',
  }
  const historyRow = {
    mission_id: 'module-08',
    ...latest,
    teacher_id: 't1',
    created_at: '2026-09-30T00:00:00Z',
  }

  expect(latestReviewStateFromRpc({ latest, history: [historyRow] })).toMatchObject({ status: 'ok' })
  expect(() =>
    latestReviewStateFromRpc({ latest, history: null as never }),
  ).not.toThrow()
  expect(latestReviewStateFromRpc({ latest, history: null as never })).toEqual({
    status: 'error',
    detail: 'error',
  })
  expect(latestReviewStateFromRpc({ latest: { ...latest, scores: null as never }, history: [] })).toEqual({
    status: 'error',
    detail: 'error',
  })
  expect(latestReviewStateFromRpc({ latest: { ...latest, scores: {} as never }, history: [] })).toEqual({
    status: 'error',
    detail: 'error',
  })
  expect(latestReviewStateFromRpc({ latest, history: [null as never] })).toEqual({
    status: 'error',
    detail: 'error',
  })
  expect(
    latestReviewStateFromRpc({ latest, history: [{ ...historyRow, scores: null as never }] }),
  ).toEqual({ status: 'error', detail: 'error' })
})
