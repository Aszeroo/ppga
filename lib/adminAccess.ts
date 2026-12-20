import { canonicalPath } from './routePath'

/**
 * Phase 0 task 9 (ADMIN-01) / decision D4: the admin area's role boundary as
 * pure string logic so both the server layout gate and the unit suite use one
 * decision table.
 *
 * The DATABASE stays authoritative (RLS + the admin/staff RPC gates are
 * unchanged); this table only gates WHICH admin surfaces render for which
 * role, matching the existing RPC permissions:
 *
 *   admin-only  /admin/users, /admin/audit, /admin/publication
 *   staff       /admin/export, /admin/provisioning (admin OR teacher)
 *
 * Every other /admin path (and a missing/empty path) is fail-closed as
 * admin-only.
 */
export type AdminPathRequirement = 'admin' | 'staff'

/** The staff surface paths under /admin (admin + teacher per the existing
 * `ppg_research_export` and `ppg_provision_finalize` gates). */
const STAFF_ADMIN_PATHS: readonly string[] = ['/admin/export', '/admin/provisioning']

/** Normalize a public/internal pathname for the access decision: strip query
 * or hash, canonicalize (lowercase, collapsed slashes, no trailing slash),
 * and strip a legacy/internal locale prefix (`/th` or `/en`). */
export function normalizeAdminPath(pathname: string | null | undefined): string {
  const raw = (pathname ?? '').split(/[?#]/, 1)[0] ?? ''
  const withSlash = raw.startsWith('/') ? raw : `/${raw}`
  let path = canonicalPath(withSlash)
  if (path === '/th' || path === '/en') return '/'
  if (path.startsWith('/th/')) path = path.slice(3)
  if (path.startsWith('/en/')) path = path.slice(3)
  return path === '' ? '/' : path
}

/** Whether a pathname needs admin-only or staff (admin|teacher) access.
 * Anything unrecognised under /admin defaults to admin-only (fail-closed). */
export function adminPathRequirement(pathname: string | null | undefined): AdminPathRequirement {
  const path = normalizeAdminPath(pathname)
  return STAFF_ADMIN_PATHS.some((p) => path === p || path.startsWith(`${p}/`)) ? 'staff' : 'admin'
}

/** Whether a role satisfies an admin-area requirement. Unknown/absent roles
 * never pass. */
export function roleSatisfiesAdminRequirement(
  role: string | null | undefined,
  requirement: AdminPathRequirement,
): boolean {
  if (requirement === 'admin') return role === 'admin'
  if (requirement === 'staff') return role === 'admin' || role === 'teacher'
  return false
}

/** The single page-gate decision for /admin/*: allowed only when the role
 * satisfies the path's requirement. */
export function canAccessAdminPath(
  role: string | null | undefined,
  pathname: string | null | undefined,
): boolean {
  return roleSatisfiesAdminRequirement(role, adminPathRequirement(pathname))
}
