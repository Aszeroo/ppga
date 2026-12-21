import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

vi.mock('server-only', () => ({}))

const staffGate = vi.fn()
const editLearner = vi.fn()
vi.mock('../../lib/sup/studentAdmin', () => ({
  staffGate: (...args: unknown[]) => staffGate(...args),
  editLearner: (...args: unknown[]) => editLearner(...args),
}))

const checkDatabaseConnectivity = vi.fn()
vi.mock('../../lib/sup/health', () => ({
  checkDatabaseConnectivity: (...args: unknown[]) => checkDatabaseConnectivity(...args),
}))

import { NextRequest } from 'next/server'

import { logUpstreamError, rpcErrorToken } from '../../lib/apiErrors'
import { detailHttpStatus, okResultHttpStatus, resultHttpStatus } from '../../lib/apiResponse'
import { POST as loginPost } from '../../app/api/auth/login/route'
import { POST as logoutPost } from '../../app/api/auth/logout/route'
import { POST as changePasswordPost } from '../../app/api/auth/change-password/route'
import { GET as healthGet } from '../../app/api/health/route'
import { POST as submissionsPost } from '../../app/api/submissions/route'
import { POST as selfCheckPost } from '../../app/api/self-check/submit/route'
import { GET as reviewHistoryGet } from '../../app/api/review/history/route'
import { POST as miniCheckPost } from '../../app/api/mini-check/grade/route'
import { POST as studentEditPost } from '../../app/api/teacher/students/edit/route'

const base = process.cwd()
const read = (file: string) => readFileSync(`${base}/${file}`, 'utf8')

const savedEnv = {
  url: process.env.NEXT_PUBLIC_SUP_URL,
  anon: process.env.NEXT_PUBLIC_SUP_ANON_KEY,
}

beforeEach(() => {
  delete process.env.NEXT_PUBLIC_SUP_URL
  delete process.env.NEXT_PUBLIC_SUP_ANON_KEY
  staffGate.mockReset()
  editLearner.mockReset()
  checkDatabaseConnectivity.mockReset()
})

afterEach(() => {
  if (savedEnv.url === undefined) delete process.env.NEXT_PUBLIC_SUP_URL
  else process.env.NEXT_PUBLIC_SUP_URL = savedEnv.url
  if (savedEnv.anon === undefined) delete process.env.NEXT_PUBLIC_SUP_ANON_KEY
  else process.env.NEXT_PUBLIC_SUP_ANON_KEY = savedEnv.anon
  vi.unstubAllGlobals()
})

function post(path: string, body: unknown) {
  return new NextRequest(`http://127.0.0.1:3000${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

test('SEC-06 auth validation failures return 400 with a safe token and private no-store', async () => {
  for (const [handler, path] of [
    [loginPost, '/api/auth/login'],
    [logoutPost, '/api/auth/logout'],
    [changePasswordPost, '/api/auth/change-password'],
  ] as const) {
    const res = await handler(post(path, {}))
    expect(res.status, path).toBe(400)
    expect(res.headers.get('cache-control'), path).toBe('private, no-store')
    await expect(res.json(), path).resolves.toEqual({ ok: false, detail: 'invalid_input' })
  }
})

test('SEC-06 auth routes return 503 not-configured when Supabase env is missing', async () => {
  const login = await loginPost(
    post('/api/auth/login', { identifier: 'learner01', password: 'password-123' }),
  )
  expect(login.status).toBe(503)
  expect(login.headers.get('cache-control')).toBe('private, no-store')
  await expect(login.json()).resolves.toEqual({ ok: false, detail: 'not-configured' })

  const logout = await logoutPost(post('/api/auth/logout', { confirm: true }))
  expect(logout.status).toBe(503)
  expect(logout.headers.get('cache-control')).toBe('private, no-store')
  await expect(logout.json()).resolves.toEqual({ ok: false, detail: 'not-configured' })

  const change = await changePasswordPost(
    post('/api/auth/change-password', {
      currentPassword: 'current-password-123',
      newPassword: 'new-password-123',
    }),
  )
  expect(change.status).toBe(503)
  expect(change.headers.get('cache-control')).toBe('private, no-store')
  await expect(change.json()).resolves.toEqual({ ok: false, detail: 'not-configured' })
})

test('SEC-06 public health keeps its payload shape with public no-store', async () => {
  checkDatabaseConnectivity.mockResolvedValue({ status: 'ok', detail: 'ok' })
  const res = await healthGet()
  expect(res.status).toBe(200)
  expect(res.headers.get('cache-control')).toBe('no-store')
  await expect(res.json()).resolves.toEqual({ status: 'ok', detail: 'ok' })
})

test('SEC-06 validation failures across learner/teacher routes return 400 safe tokens and no-store', async () => {
  const submissions = await submissionsPost(
    new NextRequest('http://127.0.0.1:3000/api/submissions', { method: 'POST' }),
  )
  expect(submissions.status).toBe(400)
  expect(submissions.headers.get('cache-control')).toBe('private, no-store')
  await expect(submissions.json()).resolves.toEqual({ ok: false, detail: 'invalid_input' })

  const selfCheck = await selfCheckPost(post('/api/self-check/submit', {}))
  expect(selfCheck.status).toBe(400)
  expect(selfCheck.headers.get('cache-control')).toBe('private, no-store')
  await expect(selfCheck.json()).resolves.toEqual({ ok: false, detail: 'invalid_input' })

  const history = await reviewHistoryGet(
    new NextRequest('http://127.0.0.1:3000/api/review/history'),
  )
  expect(history.status).toBe(400)
  expect(history.headers.get('cache-control')).toBe('private, no-store')
  await expect(history.json()).resolves.toEqual({ status: 'error', detail: 'invalid_input' })

  const miniCheck = await miniCheckPost(post('/api/mini-check/grade', {}))
  expect(miniCheck.status).toBe(400)
  expect(miniCheck.headers.get('cache-control')).toBe('private, no-store')
  await expect(miniCheck.json()).resolves.toEqual({ ok: false, detail: 'invalid_input' })

  const edit = await studentEditPost(post('/api/teacher/students/edit', {}))
  expect(edit.status).toBe(400)
  expect(edit.headers.get('cache-control')).toBe('private, no-store')
  await expect(edit.json()).resolves.toEqual({ ok: false, detail: 'invalid_input' })
  expect(staffGate).not.toHaveBeenCalled()

  // Missing-module query on the other review reads also yields 400.
  for (const file of ['app/api/review/latest/route.ts', 'app/api/review/queue/route.ts']) {
    expect(read(file)).toContain("detail: 'invalid_input'")
    expect(read(file)).toContain('{ status: 400 }')
  }
})

test('SEC-06 failed student mutations map to sensible non-200 statuses', async () => {
  staffGate.mockResolvedValue({ kind: 'ok', role: 'teacher', userId: 'teacher-1' })
  editLearner.mockResolvedValue({ ok: false, detail: 'handle_taken' })
  const res = await studentEditPost(
    post('/api/teacher/students/edit', {
      target_id: '64110001-0001-0001-0001-000100010001',
      student_id: 'test-9001',
      full_name: 'Learner One',
    }),
  )
  expect(res.status).toBe(409)
  expect(res.headers.get('cache-control')).toBe('private, no-store')
  await expect(res.json()).resolves.toEqual({
    ok: false,
    detail: 'handle_taken',
    audit: undefined,
  })
})

test('SEC-06 header/status helpers map validation, auth, denial, conflict and server failures', () => {
  expect(detailHttpStatus('invalid_input')).toBe(400)
  expect(detailHttpStatus('magic_byte_rejected')).toBe(400)
  expect(detailHttpStatus('unauthorized')).toBe(401)
  expect(detailHttpStatus('forbidden')).toBe(403)
  expect(detailHttpStatus('not_found')).toBe(404)
  expect(detailHttpStatus('already_submitted')).toBe(409)
  expect(detailHttpStatus('not-configured')).toBe(503)
  expect(detailHttpStatus('weak_password')).toBe(400)
  expect(detailHttpStatus('same_password')).toBe(409)
  expect(detailHttpStatus('reauthentication_needed')).toBe(403)
  expect(detailHttpStatus('verify_failed')).toBe(503)
  expect(detailHttpStatus('update_failed')).toBe(503)
  expect(detailHttpStatus('auth_unavailable')).toBe(503)
  expect(detailHttpStatus('error')).toBe(500)
  expect(okResultHttpStatus({ ok: true })).toBe(200)
  expect(okResultHttpStatus({ ok: false, detail: 'already_submitted' })).toBe(409)
  expect(okResultHttpStatus({ ok: false, detail: 'not-configured' })).toBe(503)
  expect(resultHttpStatus({ status: 'denied', detail: 'invalid_target' })).toBe(400)
  expect(resultHttpStatus({ status: 'denied', detail: 'forbidden' })).toBe(403)
  expect(resultHttpStatus({ status: 'locked' })).toBe(403)
  expect(resultHttpStatus({ status: 'not-found' })).toBe(404)
  expect(resultHttpStatus({ status: 'error' })).toBe(500)
})

test('SEC-06 explicit conflict/not-found/forbidden detail sets win over the generic invalid_ prefix', () => {
  expect(detailHttpStatus('invalid_transition')).toBe(409)
  expect(resultHttpStatus({ status: 'denied', detail: 'invalid_transition' })).toBe(409)
  expect(okResultHttpStatus({ ok: false, detail: 'invalid_transition' })).toBe(409)
  expect(resultHttpStatus({ status: 'denied', detail: 'forbidden_target' })).toBe(403)
  expect(resultHttpStatus({ status: 'denied', detail: 'submission_missing' })).toBe(404)
  expect(resultHttpStatus({ status: 'denied', detail: 'not_found' })).toBe(404)
})

test('SEC-06 upstream error helper keeps raw detail in server logs only', () => {
  expect(rpcErrorToken('ERROR: permission denied for function x', [])).toBe('forbidden')
  expect(rpcErrorToken('ERROR: gate_closed: nope', ['gate_closed'])).toBe('gate_closed')
  expect(rpcErrorToken('something unexpected', [])).toBeNull()

  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  logUpstreamError('test scope', 'raw postgres detail')
  expect(errorSpy).toHaveBeenCalledWith('[test scope]', 'raw postgres detail')
  errorSpy.mockRestore()
})

function routeFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(join(base, dir), { withFileTypes: true })) {
    const rel = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...routeFiles(rel))
    else if (entry.name === 'route.ts') out.push(rel)
  }
  return out
}

test('SEC-06 every API route sets no-store and no route leaks raw validation/debug details', () => {
  for (const file of routeFiles('app/api')) {
    const src = read(file)
    expect(
      src.includes('jsonNoStore') || src.includes('withNoStore') || src.includes('Cache-Control'),
      `${file} lacks no-store`,
    ).toBe(true)
    expect(src, `${file} leaks Zod issues`).not.toContain("i.path[0] ?? 'input'")
    expect(src, `${file} leaks raw error.message as detail`).not.toMatch(
      /detail:\s*[^,\n]*(?:error\?\.message|error\.message)/,
    )
    expect(src, `${file} leaks debug JSON`).not.toMatch(/detail:\s*`[^`]*JSON\.stringify/)
  }
})

test('SEC-06 sanitized server modules keep raw upstream detail out of details and log it server-side', () => {
  // Every lib/sup module is accounted for: IO modules must log upstream
  // failures server-side; the few pure/factory modules carry no error path.
  const pureNoIo = new Set([
    'lib/sup/authSchemas.ts',
    'lib/sup/challenge.ts',
    'lib/sup/client.ts',
    'lib/sup/exportFormat.ts',
    'lib/sup/server.ts',
    'lib/sup/sessionClient.ts',
  ])
  const files = readdirSync(join(base, 'lib/sup'))
    .filter((name) => name.endsWith('.ts'))
    .map((name) => `lib/sup/${name}`)
    .sort()
  expect(files.length).toBeGreaterThan(20)
  for (const allowed of pureNoIo) {
    expect(files, `${allowed} still exists`).toContain(allowed)
  }
  for (const file of files) {
    const src = read(file)
    expect(src, file).not.toContain('detail: error.message')
    expect(src, file).not.toContain('detail: message')
    expect(src, file).not.toMatch(/\$\{code\}: \$\{error\.message\}/)
    expect(src, file).not.toMatch(/detail:\s*`[^`]*\$\{[^}]*\.message/)
    expect(src, file).not.toContain('NEXT_PUBLIC_SUP_* missing')
    if (!pureNoIo.has(file)) {
      expect(src.includes('logUpstreamError') || src.includes('console.error'), file).toBe(true)
    }
  }
  // Preserve the magic-byte token and the student-admin detail map tokens.
  expect(read('lib/sup/submissions.ts')).toContain('magic_byte_rejected')
  expect(read('components/StudentAdmin.tsx')).toContain('handle_taken')
})

test('SEC-06 login/change-password only lock out real credential failures', () => {
  const login = read('app/api/auth/login/route.ts')
  expect(login).toContain('isCredentialAuthFailure(error)')
  expect(login).toContain("detail: 'auth_unavailable'")
  const change = read('app/api/auth/change-password/route.ts')
  expect(change).toContain("viaHttp.detail === 'current_password_invalid'")
  expect(change).not.toContain("viaHttp.detail === 'weak_password'")
  const changePage = read('app/[locale]/change-password/page.tsx')
  expect(changePage).toContain("t('weakPassword')")
  expect(changePage).toContain("t('samePassword')")
  expect(changePage).toContain("detail === 'reauthentication_needed'")
  expect(changePage).toContain("t('sessionExpired')")
  const loginPage = read('app/[locale]/login/page.tsx')
  expect(loginPage).toContain("t('authUnavailable')")
})
