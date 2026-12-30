/**
 * Pure Admin Preview decisions (safe for server and client).
 *
 * The `/admin/arcade` pages are admin-only: the admin subtree layout and the
 * middleware already gate the path, but each page re-checks the caller's role
 * so a direct render can never leak the preview catalog or a draft game start
 * payload. These helpers keep the branch decisions unit-testable.
 */

export type AdminPreviewAccess = 'ok' | 'unauthorized' | 'gate-error' | 'denied'

/** Decide whether the caller may see the admin preview pages. Only an `admin`
 * role with a readable profile passes; a missing session is sent to login and
 * every other role (teacher included) gets the Thai denied surface. */
export function resolveAdminPreviewAccess(
  profileStatus: string,
  role: string | null | undefined,
): AdminPreviewAccess {
  if (profileStatus === 'unauthorized') return 'unauthorized'
  if (profileStatus === 'error' || profileStatus === 'not-configured') return 'gate-error'
  if (profileStatus === 'ok' && role === 'admin') return 'ok'
  return 'denied'
}

export type AdminCatalogViewState =
  | 'ready'
  | 'empty'
  | 'error'
  | 'denied'
  | 'unauthorized'
  | 'not-configured'

/** Map the admin catalog read to a page surface. A ready catalog needs at
 * least one row; every upstream failure maps to its own Thai state. */
export function resolveAdminCatalogState(
  status: string,
  games: readonly unknown[] | null | undefined,
): AdminCatalogViewState {
  if (status === 'ok') return games && games.length > 0 ? 'ready' : 'empty'
  if (status === 'empty') return 'empty'
  if (status === 'denied') return 'denied'
  if (status === 'unauthorized') return 'unauthorized'
  if (status === 'not-configured') return 'not-configured'
  return 'error'
}

export type AdminGameStartRoute =
  | 'ok'
  | 'login'
  | 'notFound'
  | 'denied'
  | 'notConfigured'
  | 'unavailable'

/** Map an admin game start failure status to the page response. Draft and
 * archived games that are absent from the admin catalog read as not found. */
export function resolveAdminGameStartRoute(status: string): AdminGameStartRoute {
  if (status === 'ok') return 'ok'
  if (status === 'unauthorized') return 'login'
  if (status === 'not_found' || status === 'invalid_input') return 'notFound'
  if (status === 'denied') return 'denied'
  if (status === 'not-configured') return 'notConfigured'
  return 'unavailable'
}

/** Normalize a catalog row's publication state for the cabinet badge. Only an
 * explicit `published` row shows the published badge; everything else is
 * treated as draft (the admin preview never presents an unknown state as
 * live). */
export function normalizeAdminPublicationState(value: unknown): 'draft' | 'published' {
  return value === 'published' ? 'published' : 'draft'
}
