/**
 * Pure admin-users helpers (no server-only, no React): the RPC page loop
 * that removes the silent 20-row cap, the client-side roster search/role
 * filter/pagination, and the target-id validation shared by the console
 * forms. Unit-testable like `lib/contentKeys.ts`.
 */

/** The page size `ppg_admin_users_list(p_page)` returns per call. */
export const ADMIN_USERS_PAGE_SIZE = 20

/** A safety cap on the page loop (100 pages = 2000 profiles). */
export const ADMIN_USERS_MAX_PAGES = 100

export type AdminUserRole = 'learner' | 'teacher' | 'admin'

export interface AdminUserRow {
  id: string
  student_id: string
  full_name: string
  role: AdminUserRole
  created_at: string
}

export type AdminUsersStatus =
  | 'ok'
  | 'empty'
  | 'error'
  | 'denied'
  | 'not-configured'
  | 'unauthorized'

export interface AdminUsersPageResult {
  status: AdminUsersStatus
  detail?: string
  rows?: AdminUserRow[]
}

/**
 * Read every page of `ppg_admin_users_list` until a short/empty page.
 * The RPC is page-20 ordered by student_id; a caller that only asked for
 * page 0 silently hid every profile past the first 20. The loop is pure so
 * the >20-user / hidden-user behaviour is covered without a database.
 */
export async function collectAllUserPages(
  fetchPage: (page: number) => Promise<AdminUsersPageResult>,
  options: { pageSize?: number; maxPages?: number } = {},
): Promise<AdminUsersPageResult> {
  const pageSize = options.pageSize ?? ADMIN_USERS_PAGE_SIZE
  const maxPages = options.maxPages ?? ADMIN_USERS_MAX_PAGES
  const rows: AdminUserRow[] = []
  const seen = new Set<string>()

  for (let page = 0; page < maxPages; page += 1) {
    const result = await fetchPage(page)
    if (result.status === 'empty') {
      return rows.length > 0
        ? { status: 'ok', rows }
        : { status: 'empty', detail: 'empty' }
    }
    if (result.status !== 'ok') return result

    const pageRows = result.rows ?? []
    for (const row of pageRows) {
      if (seen.has(row.id)) continue
      seen.add(row.id)
      rows.push(row)
    }
    if (pageRows.length < pageSize) break
  }

  if (rows.length === 0) return { status: 'empty', detail: 'empty' }
  return { status: 'ok', rows }
}

export type AdminUserRoleFilter = 'all' | AdminUserRole

/**
 * Filter the roster by free text (student id, full name, profile UUID) and
 * role. Case-insensitive and whitespace-trimmed; Thai names match as-is.
 */
export function filterUsers(
  rows: readonly AdminUserRow[],
  query: string,
  roleFilter: AdminUserRoleFilter = 'all',
): AdminUserRow[] {
  const needle = query.trim().toLowerCase()
  return rows.filter((row) => {
    if (roleFilter !== 'all' && row.role !== roleFilter) return false
    if (needle === '') return true
    return (
      row.student_id.toLowerCase().includes(needle) ||
      row.full_name.toLowerCase().includes(needle) ||
      row.id.toLowerCase().includes(needle)
    )
  })
}

export interface AdminUserPage {
  rows: AdminUserRow[]
  page: number
  pageCount: number
  total: number
}

/**
 * Slice the filtered roster into a real page. An out-of-range requested page
 * clamps to the last page (never an empty ghost page).
 */
export function paginateUsers(
  rows: readonly AdminUserRow[],
  requestedPage: number,
  pageSize: number = ADMIN_USERS_PAGE_SIZE,
): AdminUserPage {
  const total = rows.length
  const safeSize = Math.max(1, Math.trunc(pageSize))
  const pageCount = Math.ceil(total / safeSize)
  const raw = Number.isFinite(requestedPage) ? Math.trunc(requestedPage) : 0
  const page = pageCount === 0 ? 0 : Math.min(Math.max(0, raw), pageCount - 1)
  const start = page * safeSize
  return {
    rows: rows.slice(start, start + safeSize),
    page,
    pageCount,
    total,
  }
}

/** The standard 8-4-4-4-12 UUID shape the admin routes accept. */
export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: string): boolean {
  return UUID_RE.test(value)
}

export type TargetIdValidation = 'ok' | 'required' | 'invalid'

/** Inline validation for the target profile UUID input (Thai copy at the UI). */
export function validateUserTargetId(raw: string): TargetIdValidation {
  const value = raw.trim()
  if (value === '') return 'required'
  if (!UUID_RE.test(value)) return 'invalid'
  return 'ok'
}

/** Resolve a target UUID to its roster row (for pickers + confirmation copy). */
export function findUserById(
  rows: readonly AdminUserRow[],
  id: string,
): AdminUserRow | undefined {
  const needle = id.trim().toLowerCase()
  if (needle === '') return undefined
  return rows.find((row) => row.id.toLowerCase() === needle)
}
