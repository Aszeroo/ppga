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
import { readRubricCriteriaViaRpc } from '../../lib/sup/reviews'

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
