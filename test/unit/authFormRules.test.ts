import { test, expect } from 'vitest'
import { readFileSync } from 'node:fs'

import {
  changePasswordFormRules,
  loginFormRules,
  validateChangePasswordForm,
  validateLoginForm,
} from '../../lib/authFormRules'
import { changePasswordFormSchema, loginFormSchema } from '../../lib/sup/authSchemas'
import { normalizeLoginIdentifier } from '../../lib/loginHandle'

const base = process.cwd()
const read = (file: string) => readFileSync(`${base}/${file}`, 'utf8')

function issuePaths(issues: Array<{ path: PropertyKey[] }>): string[] {
  return issues.map((issue) => issue.path.map(String).join('.')).sort()
}

const LOGIN_CASES: unknown[] = [
  { identifier: '64110000', password: 'ppga-test-2026' },
  { identifier: 'student.a-b', password: 'ppga-test-2026' },
  { identifier: '  abc  ', password: '12345678' },
  { identifier: 'ABC', password: '12345678' },
  { identifier: 'aa', password: 'ppga-test-2026' },
  { identifier: 'a b', password: 'ppga-test-2026' },
  { identifier: 'student#id', password: 'ppga-test-2026' },
  { identifier: 'x'.repeat(51), password: 'ppga-test-2026' },
  { identifier: '64110000', password: 'a'.repeat(7) },
  { identifier: '64110000', password: 'a'.repeat(8) },
  { identifier: '64110000', password: 'a'.repeat(72) },
  { identifier: '64110000', password: 'a'.repeat(73) },
  { identifier: '64110000', password: 'ppga-test-2026', extra: true },
  { identifier: '64110000' },
  { password: 'ppga-test-2026' },
  { identifier: 123, password: 'ppga-test-2026' },
  { identifier: '64110000', password: 123 },
  { identifier: '', password: '' },
  { identifier: '   ', password: '        ' },
  { identifier: 'A', password: 'short' },
  { identifier: 'a b', password: 'short' },
  { identifier: 'aa', password: '\u{1F600}'.repeat(8) },
  { identifier: '\u{1F600}'.repeat(4), password: 'ppga-test-2026' },
  { identifier: '64110000', password: '\u{1F600}'.repeat(71) + 'a' },
  { identifier: '64110000', password: '\u{1F600}'.repeat(72) },
  { identifier: '64110000', password: '\u{1F600}'.repeat(73) },
  { identifier: [], password: 'ppga-test-2026' },
  { identifier: ['a', 'b'], password: 'ppga-test-2026' },
  { identifier: ['a', 'b', 'c', 'd'], password: 'ppga-test-2026' },
  { identifier: Array(51).fill('a'), password: 'ppga-test-2026' },
  { identifier: true, password: {} },
  { identifier: '64110000', password: [] },
  { identifier: '64110000', password: Array(9).fill('a') },
  { identifier: '64110000', password: Array(73).fill('a') },
  { identifier: undefined, password: undefined },
  { identifier: 'a b', password: 'short', extra: true },
  null,
  [],
  'not-an-object',
]

const CHANGE_PASSWORD_CASES: unknown[] = [
  { currentPassword: 'right-password-123', newPassword: 'new-password-123' },
  { currentPassword: 'a'.repeat(8), newPassword: 'b'.repeat(72) },
  { currentPassword: 'short', newPassword: 'new-password-123' },
  { currentPassword: 'right-password-123', newPassword: 'short' },
  { currentPassword: 'a'.repeat(7), newPassword: 'b'.repeat(73) },
  { currentPassword: 'a'.repeat(73), newPassword: 'b'.repeat(8) },
  { currentPassword: 'right-password-123', newPassword: 'new-password-123', extra: 1 },
  { currentPassword: 'right-password-123' },
  { newPassword: 'new-password-123' },
  { currentPassword: 1, newPassword: 'new-password-123' },
  { currentPassword: 'right-password-123', newPassword: null },
  { currentPassword: '', newPassword: '' },
  { currentPassword: '        ', newPassword: '        ' },
  { currentPassword: 'short', newPassword: 'tiny' },
  { currentPassword: '\u{1F600}'.repeat(71) + 'a', newPassword: '\u{1F600}'.repeat(72) },
  { currentPassword: '\u{1F600}'.repeat(72), newPassword: '\u{1F600}'.repeat(73) },
  { currentPassword: [], newPassword: 'new-password-123' },
  { currentPassword: 'right-password-123', newPassword: Array(9).fill('a') },
  { currentPassword: Array(73).fill('a'), newPassword: 'new-password-123' },
  { currentPassword: 'short', newPassword: 'tiny', extra: 1 },
  { currentPassword: 'right-password-123', newPassword: {} },
  null,
  [],
]

test('loginFormRules mirrors the server Zod schema rule-for-rule (success, paths, wording)', () => {
  for (const input of LOGIN_CASES) {
    const zod = loginFormSchema.safeParse(input)
    const local = validateLoginForm(input)
    expect(local.success, JSON.stringify(input)).toBe(zod.success)
    if (!zod.success && !local.success) {
      expect(issuePaths(local.error.issues)).toEqual(issuePaths(zod.error.issues))
      expect(local.error.issues.map((issue) => issue.message)).toEqual(
        zod.error.issues.map((issue) => issue.message),
      )
    }
  }
  // The page normalizes before validation; the internal email form passes.
  const email = loginFormRules.safeParse({
    identifier: normalizeLoginIdentifier('  Ploenta@PPGA.LOCAL  '),
    password: 'ppga-test-2026',
  })
  expect(email).toEqual({
    success: true,
    data: { identifier: 'ploenta', password: 'ppga-test-2026' },
  })
  const foreign = loginFormRules.safeParse({
    identifier: normalizeLoginIdentifier('ploenta@example.com'),
    password: 'ppga-test-2026',
  })
  expect(foreign.success).toBe(false)
})

test('changePasswordFormRules mirrors the server Zod schema rule-for-rule (success, paths, wording)', () => {
  for (const input of CHANGE_PASSWORD_CASES) {
    const zod = changePasswordFormSchema.safeParse(input)
    const local = validateChangePasswordForm(input)
    expect(local.success, JSON.stringify(input)).toBe(zod.success)
    if (!zod.success && !local.success) {
      expect(issuePaths(local.error.issues)).toEqual(issuePaths(zod.error.issues))
      expect(local.error.issues.map((issue) => issue.message)).toEqual(
        zod.error.issues.map((issue) => issue.message),
      )
    }
  }
  const ok = changePasswordFormRules.safeParse({
    currentPassword: 'right-password-123',
    newPassword: 'new-password-123',
  })
  expect(ok).toEqual({
    success: true,
    data: { currentPassword: 'right-password-123', newPassword: 'new-password-123' },
  })
})

test('client pages and middleware no longer bundle Zod; server routes still validate with it', () => {
  const loginPage = read('app/[locale]/login/page.tsx')
  const changePage = read('app/[locale]/change-password/page.tsx')
  const auth = read('lib/sup/auth.ts')
  expect(loginPage).not.toContain("from 'zod'")
  expect(changePage).not.toContain("from 'zod'")
  expect(auth).not.toContain("from 'zod'")
  expect(loginPage).toContain('loginFormRules')
  expect(changePage).toContain('changePasswordFormRules')
  expect(loginPage).toContain('formSchema.safeParse')
  expect(loginPage).toContain('identifier: normalizeLoginIdentifier(')
  // Server-side validation stays authoritative via the split schema module.
  const loginRoute = read('app/api/auth/login/route.ts')
  const changeRoute = read('app/api/auth/change-password/route.ts')
  const logoutRoute = read('app/api/auth/logout/route.ts')
  expect(loginRoute).toContain('loginFormSchema.safeParse')
  expect(changeRoute).toContain('changePasswordFormSchema.safeParse')
  expect(logoutRoute).toContain('logoutFormSchema.safeParse')
  expect(loginRoute).toContain("from '../../../../lib/sup/authSchemas'")
  expect(changeRoute).toContain("from '../../../../lib/sup/authSchemas'")
  expect(logoutRoute).toContain("from '../../../../lib/sup/authSchemas'")
  const schemas = read('lib/sup/authSchemas.ts')
  expect(schemas).toContain("import { z } from 'zod'")
  expect(schemas).toContain('.strict()')
})
