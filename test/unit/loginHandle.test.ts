import { test, expect } from 'vitest'

import { z } from 'zod'

import {
  LOGIN_HANDLE_PATTERN,
  LOGIN_HANDLE_SUFFIX,
  normalizeLoginIdentifier,
} from '../../lib/loginHandle'

/**
 * Login-handle tolerance: the same account must sign in whether the person
 * types the bare handle, the internal `@ppga.local` email a password manager
 * autofills, or either form with different casing / padding. A foreign domain
 * must still fail (authentication semantics unchanged).
 */
test('normalizeLoginIdentifier: trims, lowercases and strips one internal suffix', () => {
  expect(LOGIN_HANDLE_SUFFIX).toBe('@ppga.local')
  expect(normalizeLoginIdentifier('ploenta')).toBe('ploenta')
  expect(normalizeLoginIdentifier('Ploenta')).toBe('ploenta')
  expect(normalizeLoginIdentifier('  ploenta  ')).toBe('ploenta')
  expect(normalizeLoginIdentifier('ploenta@ppga.local')).toBe('ploenta')
  expect(normalizeLoginIdentifier('Ploenta@PPGA.LOCAL')).toBe('ploenta')
  expect(normalizeLoginIdentifier('  Ploenta@Ppga.Local  ')).toBe('ploenta')
})

test('normalizeLoginIdentifier: only one trailing suffix is stripped', () => {
  expect(normalizeLoginIdentifier('ploenta@ppga.local@ppga.local')).toBe('ploenta@ppga.local')
})

test('normalizeLoginIdentifier: a foreign domain survives normalisation and stays invalid', () => {
  const foreign = normalizeLoginIdentifier('ploenta@example.com')
  expect(foreign).toBe('ploenta@example.com')
  expect(LOGIN_HANDLE_PATTERN.test(foreign)).toBe(false)
})

/** The same bounds + pattern both the page and the route apply AFTER
 * normalisation. */
const handleSchema = z
  .string()
  .trim()
  .min(3)
  .max(50)
  .regex(LOGIN_HANDLE_PATTERN)

test('the normalised internal-email form passes the shared handle rules', () => {
  for (const raw of ['ploenta', 'Ploenta', ' ploenta@ppga.local ', 'PLOENTA@ppga.local']) {
    expect(handleSchema.safeParse(normalizeLoginIdentifier(raw)).success).toBe(true)
  }
  // Foreign domains and out-of-bounds handles still fail.
  for (const raw of ['ploenta@example.com', 'a@ppga.local', 'x'.repeat(51)]) {
    expect(handleSchema.safeParse(normalizeLoginIdentifier(raw)).success).toBe(false)
  }
})
