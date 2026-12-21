import { test, expect } from 'vitest'
import { readFileSync } from 'node:fs'

import {
  adminFailureCopyKey,
  adminFailureReason,
  adminMutationHttpStatus,
  adminStateHttpStatus,
  parseAdminActionResponse,
  submitAdminAction,
  type AdminFetch,
} from '../../lib/admin/actionResult'
import { auditQuerySchema } from '../../lib/admin/query'

/**
 * ADMIN-04 pure guards: HTTP status semantics (400 validation, 401 no
 * session, 403 denial), safe detail -> Thai copy mapping, the client fetch
 * wrapper, and the Zod audit `limit` schema rejecting NaN/negative/empty.
 */
const base = process.cwd()
const read = (file: string) => readFileSync(`${base}/${file}`, 'utf8')

test('adminMutationHttpStatus: 200 ok, 400 validation, 401 no session, 403 denial, 503 unconfigured, 500 error', () => {
  expect(adminMutationHttpStatus({ ok: true })).toBe(200)
  expect(adminMutationHttpStatus({ ok: false, detail: 'invalid_input' })).toBe(400)
  expect(adminMutationHttpStatus({ ok: false, detail: 'invalid_target' })).toBe(400)
  expect(adminMutationHttpStatus({ ok: false, detail: 'invalid_state' })).toBe(400)
  expect(adminMutationHttpStatus({ ok: false, detail: 'self_change_denied' })).toBe(403)
  expect(adminMutationHttpStatus({ ok: false, detail: 'unauthorized' })).toBe(401)
  expect(adminMutationHttpStatus({ ok: false, detail: 'forbidden' })).toBe(403)
  expect(adminMutationHttpStatus({ ok: false, detail: 'not_found' })).toBe(404)
  expect(adminMutationHttpStatus({ ok: false, detail: 'not-configured' })).toBe(503)
  expect(adminMutationHttpStatus({ ok: false, detail: 'error' })).toBe(500)
  expect(adminMutationHttpStatus({ ok: false })).toBe(500)
})

test('adminStateHttpStatus maps read states to the same semantics', () => {
  expect(adminStateHttpStatus('ok')).toBe(200)
  expect(adminStateHttpStatus('empty')).toBe(200)
  expect(adminStateHttpStatus('unauthorized')).toBe(401)
  expect(adminStateHttpStatus('denied')).toBe(403)
  expect(adminStateHttpStatus('not-configured')).toBe(503)
  expect(adminStateHttpStatus('error')).toBe(500)
})

test('parseAdminActionResponse maps success and safe detail tokens', () => {
  expect(parseAdminActionResponse(200, { ok: true, detail: 'ok' })).toEqual({ ok: true })
  expect(parseAdminActionResponse(403, { ok: false, detail: 'forbidden' })).toEqual({
    ok: false,
    reason: 'denied',
    httpStatus: 403,
  })
  expect(parseAdminActionResponse(401, { ok: false, detail: 'unauthorized' })).toEqual({
    ok: false,
    reason: 'unauthorized',
    httpStatus: 401,
  })
  expect(parseAdminActionResponse(400, { ok: false, detail: 'invalid_input' })).toEqual({
    ok: false,
    reason: 'invalid-input',
    httpStatus: 400,
  })
  expect(parseAdminActionResponse(403, { ok: false, detail: 'self_change_denied' })).toEqual({
    ok: false,
    reason: 'self-change-denied',
    httpStatus: 403,
  })
  expect(parseAdminActionResponse(404, { ok: false, detail: 'not_found' })).toEqual({
    ok: false,
    reason: 'not-found',
    httpStatus: 404,
  })
  expect(parseAdminActionResponse(400, { ok: false, detail: 'invalid_state' })).toEqual({
    ok: false,
    reason: 'invalid-state',
    httpStatus: 400,
  })
  expect(parseAdminActionResponse(503, { ok: false, detail: 'not-configured' })).toEqual({
    ok: false,
    reason: 'not-configured',
    httpStatus: 503,
  })
  // No detail: fall back to the HTTP status, never leak a raw body.
  expect(parseAdminActionResponse(403, null)).toEqual({
    ok: false,
    reason: 'denied',
    httpStatus: 403,
  })
  expect(adminFailureReason('permission_denied: ppg_x', 403)).toBe('denied')
  expect(parseAdminActionResponse(500, { ok: false, detail: 'error' }).ok).toBe(false)
})

test('adminFailureCopyKey maps every reason to a non-empty Thai admin.errors key', () => {
  const th = JSON.parse(read('messages/th.json')) as {
    admin: { errors: Record<string, string> }
  }
  const reasons = [
    'denied',
    'unauthorized',
    'not-configured',
    'invalid-input',
    'invalid-state',
    'not-found',
    'self-change-denied',
    'network',
    'error',
  ] as const
  for (const reason of reasons) {
    const key = adminFailureCopyKey(reason)
    expect(key.startsWith('errors.'), reason).toBe(true)
    const leaf = key.slice('errors.'.length)
    expect(th.admin.errors[leaf], leaf).toBeTruthy()
  }
})

test('submitAdminAction posts JSON, parses success/error bodies, and maps network failure', async () => {
  const calls: Array<{ url: string; init: RequestInit }> = []
  const okFetch: AdminFetch = async (url, init) => {
    calls.push({ url, init })
    return { status: 200, json: async () => ({ ok: true, detail: 'ok' }) }
  }
  const ok = await submitAdminAction('/api/admin/consent', { target_id: 'x' }, okFetch)
  expect(ok).toEqual({ ok: true })
  expect(calls[0].url).toBe('/api/admin/consent')
  expect(calls[0].init.method).toBe('POST')
  expect(JSON.parse(String(calls[0].init.body))).toEqual({ target_id: 'x' })

  const deniedFetch: AdminFetch = async () => ({
    status: 403,
    json: async () => ({ ok: false, detail: 'forbidden' }),
  })
  expect(await submitAdminAction('/api/admin/role', {}, deniedFetch)).toEqual({
    ok: false,
    reason: 'denied',
    httpStatus: 403,
  })

  const brokenJson: AdminFetch = async () => ({
    status: 500,
    json: async () => {
      throw new Error('not json')
    },
  })
  expect(await submitAdminAction('/api/admin/role', {}, brokenJson)).toEqual({
    ok: false,
    reason: 'error',
    httpStatus: 500,
  })

  const networkFail: AdminFetch = async () => {
    throw new Error('offline')
  }
  expect(await submitAdminAction('/api/admin/role', {}, networkFail)).toEqual({
    ok: false,
    reason: 'network',
    httpStatus: 0,
  })
})

test('auditQuerySchema validates limit 1..200 and rejects NaN/negative/empty/decimals', () => {
  expect(auditQuerySchema.safeParse({ limit: null }).success).toBe(true)
  expect(auditQuerySchema.parse({ limit: null }).limit).toBe(50)
  expect(auditQuerySchema.parse({ limit: '1' }).limit).toBe(1)
  expect(auditQuerySchema.parse({ limit: '200' }).limit).toBe(200)
  expect(auditQuerySchema.parse({ limit: '50' }).limit).toBe(50)

  for (const bad of ['NaN', '-1', '0', '201', '1.5', '', 'abc', '1e2', ' 5']) {
    expect(auditQuerySchema.safeParse({ limit: bad }).success, bad).toBe(false)
  }
})

test('routes standardize status codes and the audit route uses the Zod schema', () => {
  for (const file of [
    'app/api/admin/role/route.ts',
    'app/api/admin/consent/route.ts',
    'app/api/admin/override/route.ts',
    'app/api/curriculum/publication/route.ts',
  ]) {
    const route = read(file)
    expect(route, file).toContain('adminMutationHttpStatus')
    expect(route, file).toContain('NextResponse.json(result, { status: adminMutationHttpStatus(result) })')
  }
  for (const file of ['app/api/admin/users/route.ts', 'app/api/admin/audit/route.ts']) {
    const route = read(file)
    expect(route, file).toContain('adminStateHttpStatus')
    expect(route, file).toContain('adminStateHttpStatus(state.status)')
  }
  const audit = read('app/api/admin/audit/route.ts')
  expect(audit).toContain('auditQuerySchema')
  expect(audit).toContain('safeParse')
  expect(audit).not.toContain('Number.isInteger(limit)')

  // No raw database error prefix is ever returned as a detail token.
  const adminLib = read('lib/sup/admin.ts')
  expect(adminLib).not.toMatch(/detail:\s*`?\$\{?.*error\.message/)
  expect(adminLib).not.toContain('permission_denied: ${')
  expect(adminLib).toContain("detail: 'self_change_denied'")
  expect(adminLib).toContain("detail: 'not_found'")
})
