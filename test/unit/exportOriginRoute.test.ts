// @vitest-environment node
import { beforeEach, expect, test, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const runExportViaRpc = vi.fn()
const previewExportViaRpc = vi.fn()
const runPdfSummaryViaRpc = vi.fn()
const callerRoleGate = vi.fn()
const renderSummaryPdf = vi.fn()

vi.mock('../../lib/sup/export', () => ({
  exportQuerySchema: {
    safeParse: (input: { format?: string | null }) =>
      input.format === 'csv' || input.format === 'xlsx' || input.format === 'sql'
        ? { success: true, data: { format: input.format } }
        : { success: false },
  },
  runExportViaRpc: (...args: unknown[]) => runExportViaRpc(...args),
  previewExportViaRpc: (...args: unknown[]) => previewExportViaRpc(...args),
}))

vi.mock('../../lib/sup/pdfSummary', () => ({
  runPdfSummaryViaRpc: (...args: unknown[]) => runPdfSummaryViaRpc(...args),
}))

vi.mock('../../lib/sup/roleGate', () => ({
  callerRoleGate: (...args: unknown[]) => callerRoleGate(...args),
  gateStateResponse: () => null,
}))

vi.mock('../../lib/pdf/summaryReport', () => ({
  renderSummaryPdf: (...args: unknown[]) => renderSummaryPdf(...args),
}))

import { NextRequest } from 'next/server'

import { GET as researchGet } from '../../app/api/export/research/route'
import { GET as pdfGet } from '../../app/api/export/pdf/route'
import { GET as previewGet } from '../../app/api/export/preview/route'

function request(url: string, headers: Record<string, string> = {}) {
  return new NextRequest(url, { headers })
}

beforeEach(() => {
  runExportViaRpc.mockReset()
  previewExportViaRpc.mockReset()
  runPdfSummaryViaRpc.mockReset()
  callerRoleGate.mockReset()
  renderSummaryPdf.mockReset()
  delete process.env.PPGA_ALLOWED_ORIGINS
})

test('SEC-06: research export refuses cross-site metadata, foreign Origin and foreign Referer before the RPC', async () => {
  const cases: Array<Record<string, string>> = [
    { 'sec-fetch-site': 'cross-site' },
    { 'sec-fetch-site': 'same-site' },
    { origin: 'https://evil.example.net', 'sec-fetch-site': 'same-origin' },
    { origin: 'null' },
    { referer: 'https://evil.example.net/page' },
  ]
  for (const headers of cases) {
    const res = await researchGet(request('https://ppga.example.com/api/export/research?format=csv', headers))
    expect(res.status, JSON.stringify(headers)).toBe(403)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    await expect(res.json()).resolves.toMatchObject({
      ok: false,
      detail: 'origin_not_allowed',
    })
  }
  expect(callerRoleGate).not.toHaveBeenCalled()
  expect(runExportViaRpc).not.toHaveBeenCalled()
})

test('SEC-06: research export allows a same-origin top-level link and a non-browser client', async () => {
  callerRoleGate.mockResolvedValue({ kind: 'ok', role: 'admin' })
  runExportViaRpc.mockResolvedValue({
    status: 'ok',
    format: 'csv',
    participantCount: 0,
    columns: ['id'],
    rows: [],
  })
  const sameOrigin = request('https://ppga.example.com/api/export/research?format=csv', {
    'sec-fetch-site': 'same-origin',
    referer: 'https://ppga.example.com/admin/export',
  })
  const res = await researchGet(sameOrigin)
  expect(res.status).toBe(200)
  expect(callerRoleGate).toHaveBeenCalledWith('staff')
  expect(runExportViaRpc).toHaveBeenCalledWith('csv')
  expect(res.headers.get('cache-control')).toBe('no-store')

  const none = request('https://ppga.example.com/api/export/research?format=csv', {
    'sec-fetch-site': 'none',
  })
  expect((await researchGet(none)).status).toBe(200)
  const curl = request('https://ppga.example.com/api/export/research?format=csv')
  expect((await researchGet(curl)).status).toBe(200)
})

test('SEC-06: PDF export refuses cross-site metadata and foreign origins before the RPC', async () => {
  const cases: Array<Record<string, string>> = [
    { 'sec-fetch-site': 'cross-site' },
    { origin: 'https://evil.example.net' },
    { referer: 'https://evil.example.net/x' },
  ]
  for (const headers of cases) {
    const res = await pdfGet(request('https://ppga.example.com/api/export/pdf', headers))
    expect(res.status).toBe(403)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    await expect(res.json()).resolves.toMatchObject({
      ok: false,
      detail: 'origin_not_allowed',
    })
  }
  expect(callerRoleGate).not.toHaveBeenCalled()
  expect(runPdfSummaryViaRpc).not.toHaveBeenCalled()
})

test('SEC-06: PDF export still streams to a same-origin top-level link', async () => {
  callerRoleGate.mockResolvedValue({ kind: 'ok', role: 'teacher' })
  runPdfSummaryViaRpc.mockResolvedValue({
    status: 'ok',
    stats: { participant_count: 0 },
  })
  renderSummaryPdf.mockResolvedValue(new Uint8Array([0x25, 0x50, 0x44, 0x46]))
  const res = await pdfGet(
    request('https://ppga.example.com/api/export/pdf', {
      'sec-fetch-site': 'same-origin',
      referer: 'https://ppga.example.com/admin/export',
    }),
  )
  expect(res.status).toBe(200)
  expect(res.headers.get('content-type')).toBe('application/pdf')
  expect(res.headers.get('cache-control')).toBe('no-store')
  expect(runPdfSummaryViaRpc).toHaveBeenCalledTimes(1)
})

test('SEC-06: PDF export with ok status but missing stats returns status error matching HTTP 500', async () => {
  callerRoleGate.mockResolvedValue({ kind: 'ok', role: 'teacher' })
  runPdfSummaryViaRpc.mockResolvedValue({ status: 'ok' })
  const res = await pdfGet(request('https://ppga.example.com/api/export/pdf'))
  expect(res.status).toBe(500)
  expect(res.headers.get('cache-control')).toBe('private, no-store')
  await expect(res.json()).resolves.toEqual({ status: 'error', detail: 'error' })
  expect(renderSummaryPdf).not.toHaveBeenCalled()
})

test('SEC-06: PDF export catches renderer exceptions and returns a JSON 500', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  callerRoleGate.mockResolvedValue({ kind: 'ok', role: 'teacher' })
  runPdfSummaryViaRpc.mockResolvedValue({ status: 'ok', stats: { participant_count: 0 } })
  renderSummaryPdf.mockRejectedValue(new Error('font missing'))
  const res = await pdfGet(request('https://ppga.example.com/api/export/pdf'))
  expect(res.status).toBe(500)
  expect(res.headers.get('content-type')).toContain('application/json')
  expect(res.headers.get('cache-control')).toBe('private, no-store')
  await expect(res.json()).resolves.toEqual({ status: 'error', detail: 'error' })
  errorSpy.mockRestore()
})

test('SEC-06: export preview refuses cross-origin requests before the role gate or preview RPC', async () => {
  const cases: Array<Record<string, string>> = [
    { 'sec-fetch-site': 'cross-site' },
    { origin: 'https://evil.example.net', 'sec-fetch-site': 'same-origin' },
    { origin: 'null' },
    { referer: 'https://evil.example.net/page' },
  ]
  for (const headers of cases) {
    const res = await previewGet(
      request('https://ppga.example.com/api/export/preview', headers),
    )
    expect(res.status, JSON.stringify(headers)).toBe(403)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    await expect(res.json()).resolves.toMatchObject({
      ok: false,
      detail: 'origin_not_allowed',
    })
  }
  expect(callerRoleGate).not.toHaveBeenCalled()
  expect(previewExportViaRpc).not.toHaveBeenCalled()
})

test('SEC-06: export preview allows the same-origin admin export page and returns counts', async () => {
  callerRoleGate.mockResolvedValue({ kind: 'ok', role: 'teacher' })
  previewExportViaRpc.mockResolvedValue({
    status: 'ok',
    counts: { participant_count: 1, pretest_submitted: 1, posttest_submitted: 0, survey_submitted: 0, rubric_review_count: 0, submission_count: 0 },
  })
  const res = await previewGet(
    request('https://ppga.example.com/api/export/preview', {
      'sec-fetch-site': 'same-origin',
      referer: 'https://ppga.example.com/admin/export',
    }),
  )
  expect(res.status).toBe(200)
  expect(res.headers.get('cache-control')).toBe('private, no-store')
  expect(callerRoleGate).toHaveBeenCalledWith('staff')
  expect(previewExportViaRpc).toHaveBeenCalledTimes(1)
  await expect(res.json()).resolves.toMatchObject({ status: 'ok' })
})
