import { test, expect } from 'vitest'
import { readFileSync } from 'node:fs'

import {
  ADMIN_USERS_PAGE_SIZE,
  collectAllUserPages,
  filterUsers,
  findUserById,
  paginateUsers,
  validateUserTargetId,
  type AdminUserRow,
  type AdminUsersPageResult,
} from '../../lib/admin/users'

/**
 * ADMIN-02 pure guards: the page-20 RPC loop makes all 29+ profiles
 * reachable (no silent truncation), search/role filter find hidden rows,
 * pagination is real, and the inline target-id validation covers empty and
 * malformed UUIDs. Also pins the page/route wiring statically.
 */
const base = process.cwd()
const read = (file: string) => readFileSync(`${base}/${file}`, 'utf8')

function makeUsers(count: number): AdminUserRow[] {
  const rows: AdminUserRow[] = []
  for (let i = 1; i <= count; i += 1) {
    const padded = String(i).padStart(2, '0')
    rows.push({
      id: `6411${padded}00-0000-0000-0000-0000000000${padded}`,
      student_id: `6411${padded}00`,
      full_name: `Learner ${padded}`,
      role: 'learner',
      created_at: '2026-11-18T00:00:00Z',
    })
  }
  return rows
}

test('collectAllUserPages walks every page: 29 learners are all returned, none hidden past row 20', async () => {
  const all = makeUsers(29)
  const requestedPages: number[] = []
  const result = await collectAllUserPages(async (page): Promise<AdminUsersPageResult> => {
    requestedPages.push(page)
    const start = page * ADMIN_USERS_PAGE_SIZE
    const rows = all.slice(start, start + ADMIN_USERS_PAGE_SIZE)
    if (rows.length === 0) return { status: 'empty', detail: 'empty' }
    return { status: 'ok', rows }
  })

  expect(requestedPages).toEqual([0, 1])
  expect(result.status).toBe('ok')
  expect(result.rows).toHaveLength(29)
  expect(result.rows?.map((r) => r.student_id)).toContain('64112900')
  expect(result.rows?.map((r) => r.student_id)).toContain('64110100')
})

test('collectAllUserPages handles an exact multiple of 20 and keeps every row', async () => {
  const all = makeUsers(40)
  const pages: number[] = []
  const result = await collectAllUserPages(async (page) => {
    pages.push(page)
    const rows = all.slice(page * 20, page * 20 + 20)
    return rows.length ? { status: 'ok', rows } : { status: 'empty', detail: 'empty' }
  })
  expect(pages).toEqual([0, 1, 2])
  expect(result.status).toBe('ok')
  expect(result.rows).toHaveLength(40)
})

test('collectAllUserPages propagates errors/denials and reports empty honestly', async () => {
  const denied = await collectAllUserPages(async () => ({ status: 'denied', detail: 'forbidden' }))
  expect(denied.status).toBe('denied')
  expect(denied.rows).toBeUndefined()

  const unauthorized = await collectAllUserPages(async () => ({
    status: 'unauthorized',
    detail: 'unauthorized',
  }))
  expect(unauthorized.status).toBe('unauthorized')

  const empty = await collectAllUserPages(async () => ({ status: 'empty', detail: 'empty' }))
  expect(empty.status).toBe('empty')

  const error = await collectAllUserPages(async () => ({ status: 'error', detail: 'error' }))
  expect(error.status).toBe('error')
})

test('collectAllUserPages dedupes a row repeated across pages and stops on a short page', async () => {
  const all = makeUsers(25)
  const calls: number[] = []
  const result = await collectAllUserPages(async (page) => {
    calls.push(page)
    if (page === 0) return { status: 'ok', rows: all.slice(0, 20) }
    // Simulate a row shifting: the 20th row repeats as the 21st.
    return { status: 'ok', rows: [all[19], ...all.slice(20)] }
  })
  expect(calls).toEqual([0, 1])
  expect(result.rows).toHaveLength(25)
})

test('filterUsers finds hidden users by student id, name, UUID and role', () => {
  const rows: AdminUserRow[] = [
    ...makeUsers(25),
    {
      id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      student_id: 'teacher01',
      full_name: 'Teacher One',
      role: 'teacher',
      created_at: '2026-11-18T00:00:00Z',
    },
    {
      id: 'ffffffff-bbbb-cccc-dddd-eeeeeeeeeeee',
      student_id: 'admin01',
      full_name: 'Admin One',
      role: 'admin',
      created_at: '2026-11-18T00:00:00Z',
    },
  ]

  // The 25th learner is beyond the old page-0 cap and still searchable.
  expect(filterUsers(rows, '64112500', 'all').map((r) => r.student_id)).toEqual(['64112500'])
  expect(filterUsers(rows, 'learner 25', 'all').map((r) => r.student_id)).toEqual(['64112500'])
  expect(filterUsers(rows, 'AAAAAAAA-BBBB', 'all').map((r) => r.student_id)).toEqual(['teacher01'])
  expect(filterUsers(rows, '', 'teacher').map((r) => r.student_id)).toEqual(['teacher01'])
  expect(filterUsers(rows, '', 'admin').map((r) => r.student_id)).toEqual(['admin01'])
  expect(filterUsers(rows, 'teacher', 'learner')).toEqual([])
  expect(filterUsers(rows, '  ', 'all')).toHaveLength(rows.length)
})

test('paginateUsers returns real pages, clamps out-of-range pages and reports totals', () => {
  const rows = makeUsers(29)
  const first = paginateUsers(rows, 0)
  expect(first.page).toBe(0)
  expect(first.pageCount).toBe(2)
  expect(first.total).toBe(29)
  expect(first.rows).toHaveLength(20)

  const second = paginateUsers(rows, 1)
  expect(second.page).toBe(1)
  expect(second.rows).toHaveLength(9)
  expect(second.rows[0].student_id).toBe('64112100')

  const clampedHigh = paginateUsers(rows, 99)
  expect(clampedHigh.page).toBe(1)
  const clampedLow = paginateUsers(rows, -5)
  expect(clampedLow.page).toBe(0)

  const empty = paginateUsers([], 0)
  expect(empty.page).toBe(0)
  expect(empty.pageCount).toBe(0)
  expect(empty.rows).toEqual([])
})

test('validateUserTargetId accepts only the standard 8-4-4-4-12 UUID and trims', () => {
  expect(validateUserTargetId('')).toBe('required')
  expect(validateUserTargetId('   ')).toBe('required')
  expect(validateUserTargetId('not-a-uuid')).toBe('invalid')
  expect(validateUserTargetId('64110002-0002-0002-0002-000200020002')).toBe('ok')
  expect(validateUserTargetId('  64110002-0002-0002-0002-000200020002  ')).toBe('ok')
  expect(validateUserTargetId('64110002-0002-0002-0002')).toBe('invalid')
})

test('findUserById resolves the roster row case-insensitively', () => {
  const rows = makeUsers(3)
  expect(findUserById(rows, rows[2].id.toUpperCase())?.student_id).toBe('64110300')
  expect(findUserById(rows, '')).toBeUndefined()
  expect(findUserById(rows, 'no-such-id')).toBeUndefined()
})

test('wiring: the page reads all pages, the console exposes search/filter/picker/UUID copy and no pattern attribute', () => {
  const lib = read('lib/sup/admin.ts')
  expect(lib).toContain('listUsersViaRpcAll')
  expect(lib).toContain('collectAllUserPages')
  expect(lib).toContain("'ppg_admin_users_list'")

  const page = read('app/[locale]/admin/users/page.tsx')
  expect(page).toContain('listUsersViaRpcAll')
  expect(page).toContain('UsersConsole')

  const client = read('app/[locale]/admin/users/UsersConsole.tsx')
  expect(client).toContain('data-ppg-admin-form="role-change"')
  expect(client).toContain('data-ppg-admin-form="consent"')
  expect(client).toContain('data-ppg-admin-form="override"')
  for (const id of [
    'admin_target_id',
    'admin_consent_target_id',
    'admin_consent_flag',
    'admin_override_target_id',
  ]) {
    expect(client, id).toContain(id)
  }
  // No native browser `pattern` validation (its error string is English).
  expect(client).not.toContain('pattern=')
  expect(client).toContain('validateUserTargetId')
  expect(client).toContain('noValidate')
  expect(client).toContain('filterUsers')
  expect(client).toContain('paginateUsers')
  expect(client).toContain('AdminConfirmPanel')
  const feedback = read('components/admin/AdminActionFeedback.tsx')
  expect(feedback).toContain('data-ppg-admin-confirm')
  expect(feedback).toContain('data-ppg-confirm-submit')
  expect(feedback).toContain('role="status"')
  expect(feedback).toContain('role="alert"')
  const hook = read('components/admin/useAdminAction.ts')
  expect(hook).toContain('submitAdminAction')
  expect(hook).toContain('router.refresh()')
  expect(hook).toContain("phase: AdminFormPhase")
})
