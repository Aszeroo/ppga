import { test, expect } from 'vitest'

import { parseRoster } from '../../lib/provision/roster'
import {
  ROSTER_MAX_CHARS,
  previewRoster,
  previewSingle,
} from '../../lib/provision/preview'

/**
 * Phase 1 ADMIN-05 pure tests: the client preview must classify exactly what
 * the server route will do — valid/invalid/duplicate counts, within-paste and
 * existing-account duplicates, blank lines, typical delimiters, trim rules,
 * the 8,192-character cap and single-add validation.
 */

test('previewRoster counts valid, duplicate (within paste + existing) and malformed lines', () => {
  const text = [
    '64110001, Lew A.',
    '64110002\tSam B.',
    '64110002 Sam again',
    'bad! Name',
    '',
    '64110003;Somchai J.',
  ].join('\r\n')
  const preview = previewRoster(text, ['64110002'])
  expect(preview.lines).toHaveLength(5)
  expect(preview.counts).toEqual({ create: 2, duplicate: 2, malformed: 1 })
  expect(preview.lines.find((line) => line.student_id === '64110002')?.result).toBe('duplicate')
  expect(preview.lines.filter((line) => line.student_id === '64110002')).toHaveLength(2)
  expect(preview.lines.find((line) => line.student_id === 'bad!')?.result).toBe('malformed')
  expect(preview.charCount).toBe(text.length)
  expect(preview.tooLong).toBe(false)
})

test('previewRoster skips blank/whitespace rows and trims values', () => {
  const preview = previewRoster('   \n 64110001   Lew A. Boonthi  \n\t\n')
  expect(preview.lines).toHaveLength(1)
  expect(preview.lines[0]).toMatchObject({
    student_id: '64110001',
    full_name: 'Lew A. Boonthi',
    result: 'created',
  })
  expect(preview.counts).toEqual({ create: 1, duplicate: 0, malformed: 0 })
})

test('previewRoster flags the 8,192-character cap before submit', () => {
  expect(previewRoster('').charCount).toBe(0)
  expect(previewRoster('a'.repeat(ROSTER_MAX_CHARS)).tooLong).toBe(false)
  const tooLong = previewRoster('a'.repeat(ROSTER_MAX_CHARS + 1))
  expect(tooLong.tooLong).toBe(true)
  expect(tooLong.charCount).toBe(ROSTER_MAX_CHARS + 1)
})

test('previewRoster matches the shared parser for within-paste duplicates', () => {
  const text = '64110010 First\n64110010 Second'
  expect(parseRoster(text).filter((line) => line.result === 'duplicate')).toHaveLength(1)
  expect(previewRoster(text).counts).toEqual({ create: 1, duplicate: 1, malformed: 0 })
})

test('previewSingle trims, lowercases the handle and rejects whitespace-only input', () => {
  const ok = previewSingle('  64110009  ', '  Somchai J.  ')
  expect(ok.line).toEqual({
    student_id: '64110009',
    full_name: 'Somchai J.',
    result: 'created',
  })
  expect(ok.counts).toEqual({ create: 1, duplicate: 0, malformed: 0 })

  const blank = previewSingle('   ', '   ')
  expect(blank.line.result).toBe('malformed')
  expect(blank.counts).toEqual({ create: 0, duplicate: 0, malformed: 1 })

  const noName = previewSingle('64110009', '   ')
  expect(noName.line.result).toBe('malformed')

  const badHandle = previewSingle('bad handle!', 'Name')
  expect(badHandle.line.result).toBe('malformed')
})

test('previewSingle flags existing handles as duplicate', () => {
  const dup = previewSingle('64110002', 'Sam B.', ['64110002'])
  expect(dup.line.result).toBe('duplicate')
  expect(dup.counts).toEqual({ create: 0, duplicate: 1, malformed: 0 })
})
