import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { readFileSync } from 'node:fs'

vi.mock('server-only', () => ({}))

const mocks = vi.hoisted(() => ({
  submitViaRpc: vi.fn(),
  signedUrl: vi.fn(),
}))

vi.mock('../../lib/sup/prettest', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/sup/prettest')>()
  return {
    ...actual,
    submitViaRpc: (...args: unknown[]) => mocks.submitViaRpc(...args),
  }
})

vi.mock('../../lib/sup/submissions', () => ({
  signedUrlForOwnSubmission: (...args: unknown[]) => mocks.signedUrl(...args),
}))

import { NextRequest } from 'next/server'

import { POST as prettestSubmit } from '../../app/api/prettest/submit/route'
import { GET as downloadGet } from '../../app/api/submissions/download/route'

const base = process.cwd()
const read = (file: string) => readFileSync(`${base}/${file}`, 'utf8')

beforeEach(() => {
  delete process.env.PPGA_ALLOWED_ORIGINS
  mocks.submitViaRpc.mockReset()
  mocks.signedUrl.mockReset()
})

afterEach(() => {
  vi.restoreAllMocks()
})

function formRequest(path: string, fields: Record<string, string>) {
  const form = new FormData()
  for (const [k, v] of Object.entries(fields)) form.append(k, v)
  return new NextRequest(`http://127.0.0.1:3000${path}`, {
    method: 'POST',
    body: form,
  })
}

test('native form 303 redirects carry private no-store', async () => {
  const invalid = await prettestSubmit(formRequest('/api/prettest/submit', { language: 'fr' }))
  expect(invalid.status).toBe(303)
  expect(invalid.headers.get('location')).toBe('/pre-test')
  expect(invalid.headers.get('cache-control')).toBe('private, no-store')

  mocks.submitViaRpc.mockResolvedValue({ ok: true, score: 1, detail: 'ok' })
  const ok = await prettestSubmit(
    formRequest('/api/prettest/submit', { language: 'th', item_1: 'A' }),
  )
  expect(ok.status).toBe(303)
  expect(ok.headers.get('location')).toBe('/course')
  expect(ok.headers.get('cache-control')).toBe('private, no-store')
  expect(ok.headers.get('set-cookie') ?? '').toContain('ppga_pretest_submitted=1')
})

test('submissions download redirect carries private no-store', async () => {
  mocks.signedUrl.mockResolvedValue({ ok: true, url: 'https://signed.example/file' })
  const res = await downloadGet(
    new NextRequest(
      'http://127.0.0.1:3000/api/submissions/download?module_key=module-08&submission_seq=1',
    ),
  )
  expect(res.status).toBe(307)
  expect(res.headers.get('location')).toBe('https://signed.example/file')
  expect(res.headers.get('cache-control')).toBe('private, no-store')
})

test('all native-form submit routes use the no-store redirect helper', () => {
  for (const file of [
    'app/api/prettest/submit/route.ts',
    'app/api/posttest/submit/route.ts',
    'app/api/survey/submit/route.ts',
    'app/api/mission/submit/route.ts',
    'app/api/chapter-test/submit/route.ts',
  ]) {
    const src = read(file)
    expect(src, file).toMatch(/withNoStore|redirectNoStore/)
    expect(src, file).not.toMatch(/return\s+new NextResponse\(null,\s*\{/)
  }
  for (const file of [
    'app/api/posttest/submit/route.ts',
    'app/api/survey/submit/route.ts',
    'app/api/mission/submit/route.ts',
    'app/api/chapter-test/submit/route.ts',
  ]) {
    expect(read(file), file).toContain('redirectNoStore(')
  }
})
