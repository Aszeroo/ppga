/**
 * Pure path normalization for the request guard. Every protected/gated check
 * runs on the canonical form (lowercase, collapsed slashes, no trailing slash)
 * so `/Admin/users`, `/ADMIN/USERS/` and `//admin/users` reach the same
 * redirect as `/admin/users`; the rewrite/redirect uses the canonical path.
 *
 * Kept dependency-free so the unit suite can cover it without a Next runtime.
 */

/** Real root asset paths served by Next/public — never rewritten to `/th`. */
export const PUBLIC_ASSET_PATHS: ReadonlySet<string> = new Set([
  '/favicon.ico',
  '/robots.txt',
  '/sitemap.xml',
  '/manifest.webmanifest',
  '/icon.svg',
  '/icon.png',
  '/icon.jpg',
  '/apple-icon.png',
  '/apple-icon.jpg',
  '/apple-touch-icon.png',
])

/** Canonical public pathname: lowercase, one slash between segments, no
 * trailing slash (except `/`). */
export function canonicalPath(pathname: string): string {
  const collapsed = pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '')
  return (collapsed || '/').toLowerCase()
}

/** Legacy `/th/...` or `/en/...` path → its prefixless target, or `null`. */
export function legacyLocaleRedirect(pathname: string): string | null {
  const path = canonicalPath(pathname)
  if (path === '/th' || path === '/en') return '/'
  if (path.startsWith('/th/') || path.startsWith('/en/')) return path.slice(3) || '/'
  return null
}

/** Whether a canonical path equals or sits under one of the protected routes. */
export function isProtectedPath(pathname: string, routes: readonly string[]): boolean {
  const path = canonicalPath(pathname)
  return routes.some((route) => path === route || path.startsWith(`${route}/`))
}

/** Public asset folders (files under public/ shipped with the app). */
const PUBLIC_ASSET_PREFIXES: readonly string[] = ['/assets/']

/** Whether the path is a real public asset (served without the locale rewrite). */
export function isPublicAssetPath(pathname: string): boolean {
  const path = pathname.toLowerCase()
  return PUBLIC_ASSET_PATHS.has(path) || PUBLIC_ASSET_PREFIXES.some((prefix) => path.startsWith(prefix))
}

/** Whether two pathnames are equivalent under canonicalization. */
export function sameCanonicalPath(a: string, b: string): boolean {
  return canonicalPath(a) === canonicalPath(b)
}
