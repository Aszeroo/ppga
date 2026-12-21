import { NextResponse } from 'next/server'

/**
 * SEC-06 API response helpers: every authenticated API JSON response carries
 * `Cache-Control: private, no-store` (the public health probe carries
 * `no-store`), and failed results map to sensible 4xx/5xx statuses instead of
 * 200. Pure-ish (only `next/server`) so routes and tests share one place.
 */
export const PRIVATE_NO_STORE = 'private, no-store'
export const PUBLIC_NO_STORE = 'no-store'

export function withNoStore<T extends { headers: Headers }>(
  res: T,
  cacheControl: string = PRIVATE_NO_STORE,
): T {
  res.headers.set('Cache-Control', cacheControl)
  return res
}

export function jsonNoStore(
  body: unknown,
  init?: { status?: number; headers?: HeadersInit },
): NextResponse {
  return withNoStore(NextResponse.json(body, init))
}

/** A redirect response that carries the same `private, no-store` header as
 * every authenticated API response. Relative Locations keep native form 303s
 * on the caller's own origin; absolute URLs/types use `NextResponse.redirect`. */
export function redirectNoStore(location: URL | string, status: number = 307): NextResponse {
  if (location instanceof URL || /^https?:\/\//i.test(location)) {
    return withNoStore(NextResponse.redirect(location, status))
  }
  return withNoStore(new NextResponse(null, { status, headers: { Location: location } }))
}

const BAD_REQUEST_DETAILS = new Set([
  'invalid_input',
  'invalid_target',
  'invalid_lesson_key',
  'invalid_module_key',
  'invalid_state',
  'magic_byte_rejected',
  'upload_type_denied',
  'submission_size_denied',
  'file_size_denied',
  'scores_denied',
  'decision_denied',
  'check_not_found',
  'option_not_found',
  'no-session-email',
  'current_password_invalid',
  'weak_password',
])

const NOT_FOUND_DETAILS = new Set(['not_found', 'target_missing', 'submission_missing', 'mission_content_missing'])

const CONFLICT_DETAILS = new Set([
  'already_submitted',
  'already_submitted_or_missing',
  'pre_already_submitted',
  'invalid_transition',
  'append_only',
  'response_missing',
  'bank_missing',
  'handle_taken',
  'same_password',
])

const FORBIDDEN_DETAILS = new Set([
  'forbidden',
  'denied',
  'permission_denied',
  'denied_role',
  'denied_caller',
  'forbidden_target',
  'self_change_denied',
  'gate_closed',
  'consent_not_yet',
  'lesson_not_visible',
  'mission_not_visible',
  'lesson_completed',
  'chapter_denied',
  'chapter_locked',
  'final_project_not_accepted',
  'posttest_not_submitted',
  'phase_denied',
  'language_denied',
  'answers_denied',
  'storage_put_denied',
  'reauthentication_needed',
])

/** Explicit status sets win over the generic `invalid_*` prefix: e.g.
 * `invalid_transition` is a CONFLICT (409), not a malformed request. */
function explicitDetailStatus(detail: string): number | null {
  if (FORBIDDEN_DETAILS.has(detail)) return 403
  if (NOT_FOUND_DETAILS.has(detail)) return 404
  if (CONFLICT_DETAILS.has(detail)) return 409
  return null
}

/** Map a safe detail token to an HTTP status. */
export function detailHttpStatus(detail: string | undefined): number {
  if (!detail) return 500
  if (
    detail === 'not-configured' ||
    detail === 'verify_failed' ||
    detail === 'update_failed' ||
    detail === 'auth_unavailable'
  )
    return 503
  if (detail === 'unauthorized' || detail === 'no session') return 401
  const explicit = explicitDetailStatus(detail)
  if (explicit !== null) return explicit
  if (detail === 'invalid_input' || detail.startsWith('invalid_') || BAD_REQUEST_DETAILS.has(detail)) {
    return 400
  }
  if (detail.endsWith('_missing')) return 404
  return 500
}

export function stateResultHttpStatus(status: string | undefined): number {
  switch (status) {
    case 'ok':
    case 'empty':
      return 200
    case 'unauthorized':
      return 401
    case 'denied':
    case 'locked':
      return 403
    case 'not-found':
      return 404
    case 'not-configured':
      return 503
    default:
      return 500
  }
}

/** Map an `{ ok: boolean, detail?, status? }` result to an HTTP status. */
export function okResultHttpStatus(result: {
  ok: boolean
  detail?: string
  status?: number | string
}): number {
  const explicit = typeof result.status === 'number' ? result.status : undefined
  if (result.ok) return explicit ?? 200
  if (explicit !== undefined) return explicit
  return detailHttpStatus(result.detail)
}

/** Map either an `{ ok }` result or a `{ status }` read state to a status. */
export function resultHttpStatus(result: {
  ok?: boolean
  status?: string
  detail?: string
}): number {
  if (typeof result.ok === 'boolean') {
    if (result.ok) return 200
    return detailHttpStatus(result.detail)
  }
  if (result.detail) {
    const explicit = explicitDetailStatus(result.detail)
    if (explicit !== null) return explicit
    if (
      result.detail.startsWith('invalid_') ||
      result.detail === 'invalid_input' ||
      result.detail === 'not_found'
    ) {
      return 400
    }
  }
  return stateResultHttpStatus(result.status)
}
