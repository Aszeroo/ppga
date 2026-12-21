import { LOGIN_HANDLE_PATTERN } from './loginHandle'

/**
 * PERF-01: dependency-free client-side validation for the two auth forms.
 *
 * The login and change-password pages used to import Zod (94 KB of the login
 * bundle). This module mirrors the server's Zod schemas rule-for-rule
 * (`lib/sup/authSchemas.ts`), including trim/length/regex bounds, strict
 * unknown-key rejection and Zod's v4 default issue wording, while keeping the
 * `{ success, data | error.issues }` result shape the pages already consume.
 * The server remains the authority: every route re-validates with Zod.
 */

export interface AuthFormIssue {
  path: (string | number)[]
  message: string
}

export type AuthFormResult<T> =
  | { success: true; data: T }
  | { success: false; error: { issues: AuthFormIssue[] } }

export interface LoginFormData {
  identifier: string
  password: string
}

export interface ChangePasswordFormData {
  currentPassword: string
  newPassword: string
}

export const LOGIN_IDENTIFIER_MIN = 3
export const LOGIN_IDENTIFIER_MAX = 50
export const PASSWORD_MIN = 8
export const PASSWORD_MAX = 72

function receivedType(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

function objectIssue(value: unknown): AuthFormIssue | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return {
      path: [],
      message: `Invalid input: expected object, received ${receivedType(value)}`,
    }
  }
  return null
}

function stringIssue(
  field: string,
  value: unknown,
  min: number,
  max: number,
  options: { trim?: boolean; pattern?: RegExp } = {},
): { issue: AuthFormIssue | null; value: string } {
  if (typeof value !== 'string') {
    return {
      issue: {
        path: [field],
        message: `Invalid input: expected string, received ${receivedType(value)}`,
      },
      value: '',
    }
  }
  const text = options.trim ? value.trim() : value
  if (text.length < min) {
    return {
      issue: {
        path: [field],
        message: `Too small: expected string to have >=${min} characters`,
      },
      value: text,
    }
  }
  if (text.length > max) {
    return {
      issue: {
        path: [field],
        message: `Too big: expected string to have <=${max} characters`,
      },
      value: text,
    }
  }
  if (options.pattern && !options.pattern.test(text)) {
    return {
      issue: {
        path: [field],
        message: `Invalid string: must match pattern ${options.pattern}`,
      },
      value: text,
    }
  }
  return { issue: null, value: text }
}

function unknownKeysIssue(input: Record<string, unknown>, allowed: readonly string[]): AuthFormIssue | null {
  const keys = Object.keys(input).filter((key) => !allowed.includes(key))
  if (keys.length === 0) return null
  const quoted = keys.map((key) => JSON.stringify(key)).join(', ')
  return {
    path: [],
    message: keys.length === 1 ? `Unrecognized key: ${quoted}` : `Unrecognized keys: ${quoted}`,
  }
}

/** Mirrors `loginFormSchema` in `lib/sup/authSchemas.ts` after the caller has
 * run `normalizeLoginIdentifier` (the identifier schema still trims). */
export function validateLoginForm(input: unknown): AuthFormResult<LoginFormData> {
  const top = objectIssue(input)
  if (top) return { success: false, error: { issues: [top] } }
  const record = input as Record<string, unknown>
  const issues: AuthFormIssue[] = []

  const identifier = stringIssue('identifier', record.identifier, LOGIN_IDENTIFIER_MIN, LOGIN_IDENTIFIER_MAX, {
    trim: true,
    pattern: LOGIN_HANDLE_PATTERN,
  })
  if (identifier.issue) issues.push(identifier.issue)

  const password = stringIssue('password', record.password, PASSWORD_MIN, PASSWORD_MAX)
  if (password.issue) issues.push(password.issue)

  const unknown = unknownKeysIssue(record, ['identifier', 'password'])
  if (unknown) issues.push(unknown)

  if (issues.length > 0) return { success: false, error: { issues } }
  return {
    success: true,
    data: { identifier: identifier.value, password: password.value },
  }
}

/** Mirrors `changePasswordFormSchema` in `lib/sup/authSchemas.ts` (shape
 * order: newPassword then currentPassword, strict unknown keys). */
export function validateChangePasswordForm(input: unknown): AuthFormResult<ChangePasswordFormData> {
  const top = objectIssue(input)
  if (top) return { success: false, error: { issues: [top] } }
  const record = input as Record<string, unknown>
  const issues: AuthFormIssue[] = []

  const newPassword = stringIssue('newPassword', record.newPassword, PASSWORD_MIN, PASSWORD_MAX)
  if (newPassword.issue) issues.push(newPassword.issue)

  const currentPassword = stringIssue('currentPassword', record.currentPassword, PASSWORD_MIN, PASSWORD_MAX)
  if (currentPassword.issue) issues.push(currentPassword.issue)

  const unknown = unknownKeysIssue(record, ['currentPassword', 'newPassword'])
  if (unknown) issues.push(unknown)

  if (issues.length > 0) return { success: false, error: { issues } }
  return {
    success: true,
    data: { currentPassword: currentPassword.value, newPassword: newPassword.value },
  }
}

export const loginFormRules = { safeParse: validateLoginForm }
export const changePasswordFormRules = { safeParse: validateChangePasswordForm }
