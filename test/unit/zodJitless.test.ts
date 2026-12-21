import { expect, test } from 'vitest'
import { readFileSync } from 'node:fs'

import { z } from '../../lib/zodSafe'
import { attendanceRequestSchema } from '../../lib/attendance'
import { auditQuerySchema } from '../../lib/admin/query'
import { parseRoster } from '../../lib/provision/roster'
import { editLearnerSchema } from '../../lib/provision/studentAdmin'

const base = process.cwd()
const read = (file: string) => readFileSync(`${base}/${file}`, 'utf8')

test('client-shared schema modules import the jitless helper before creating schemas', () => {
  const helper = read('lib/zodSafe.ts')
  expect(helper).toContain('z.config({ jitless: true })')
  for (const [file, importLine] of [
    ['lib/attendance.ts', "import './zodSafe'"],
    ['lib/provision/studentAdmin.ts', "import '../zodSafe'"],
    ['lib/provision/roster.ts', "import '../zodSafe'"],
    ['lib/admin/query.ts', "import '../zodSafe'"],
  ] as const) {
    const src = read(file)
    expect(src, file).toContain(importLine)
    expect(src.indexOf(importLine), file).toBeLessThan(src.indexOf("from 'zod'"))
  }
})

test('the jitless helper disables Zod JIT while schemas still validate identically', () => {
  const globalConfig = (z.core as unknown as { globalConfig: { jitless?: boolean } }).globalConfig
  expect(globalConfig.jitless).toBe(true)

  const validTarget = '64110001-0001-0001-0001-000100010001'
  expect(
    editLearnerSchema.safeParse({
      target_id: validTarget,
      student_id: 'Student-1',
      full_name: 'Learner One',
    }).success,
  ).toBe(true)
  expect(
    editLearnerSchema.safeParse({
      target_id: 'not-a-uuid',
      student_id: 'Student-1',
      full_name: 'Learner One',
    }).success,
  ).toBe(false)

  expect(
    attendanceRequestSchema.safeParse({
      action: 'create',
      session_date: '2026-11-20',
      module_key: 'chapter-01',
    }).success,
  ).toBe(true)
  expect(
    attendanceRequestSchema.safeParse({
      action: 'create',
      session_date: '2026-02-30',
      module_key: 'chapter-01',
    }).success,
  ).toBe(false)

  expect(parseRoster('64110001 Learner One')[0]).toMatchObject({
    student_id: '64110001',
    full_name: 'Learner One',
    result: 'created',
  })

  expect(auditQuerySchema.safeParse({ limit: '10' }).success).toBe(true)
  expect(auditQuerySchema.safeParse({ limit: '0' }).success).toBe(false)
})
