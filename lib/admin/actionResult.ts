/**
 * Pure admin-action response helpers shared by the console client forms and
 * the API routes: one place for the HTTP-status semantics (400 validation,
 * 401 no session, 403 denial) and for mapping a server detail token to a
 * Thai-copy key. No server-only import — unit-testable.
 */

export type AdminActionFailureReason =
  | 'denied'
  | 'unauthorized'
  | 'not-configured'
  | 'invalid-input'
  | 'invalid-state'
  | 'not-found'
  | 'self-change-denied'
  | 'network'
  | 'error'

export type AdminActionResult =
  | { ok: true }
  | { ok: false; reason: AdminActionFailureReason; httpStatus: number }

/** Map a mutation result to the HTTP status its route returns. */
export function adminMutationHttpStatus(result: {
  ok: boolean
  detail?: string
}): number {
  if (result.ok) return 200
  switch (result.detail) {
    case 'unauthorized':
      return 401
    case 'forbidden':
    case 'self_change_denied':
      return 403
    case 'invalid_input':
    case 'invalid_target':
    case 'invalid_state':
      return 400
    case 'not_found':
      return 404
    case 'not-configured':
      return 503
    default:
      return 500
  }
}

export type AdminStateStatus =
  | 'ok'
  | 'empty'
  | 'error'
  | 'denied'
  | 'not-configured'
  | 'unauthorized'

/** Map a read/state result to the HTTP status its route returns. */
export function adminStateHttpStatus(status: AdminStateStatus): number {
  switch (status) {
    case 'ok':
    case 'empty':
      return 200
    case 'denied':
      return 403
    case 'unauthorized':
      return 401
    case 'not-configured':
      return 503
    default:
      return 500
  }
}

/** Safe token -> UI reason (never expose a raw PostgreSQL message). */
export function adminFailureReason(
  detail: string | null | undefined,
  httpStatus: number,
): AdminActionFailureReason {
  switch (detail) {
    case 'forbidden':
      return 'denied'
    case 'unauthorized':
      return 'unauthorized'
    case 'not-configured':
      return 'not-configured'
    case 'invalid_input':
    case 'invalid_target':
      return 'invalid-input'
    case 'invalid_state':
      return 'invalid-state'
    case 'not_found':
      return 'not-found'
    case 'self_change_denied':
      return 'self-change-denied'
    default:
      break
  }
  if (httpStatus === 401) return 'unauthorized'
  if (httpStatus === 403) return 'denied'
  if (httpStatus === 400) return 'invalid-input'
  if (httpStatus === 404) return 'not-found'
  if (httpStatus === 503) return 'not-configured'
  return 'error'
}

/** Parse the JSON body + HTTP status of an admin route into one result. */
export function parseAdminActionResponse(
  httpStatus: number,
  body: unknown,
): AdminActionResult {
  const obj =
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {}
  if (obj.ok === true) return { ok: true }
  const detail = typeof obj.detail === 'string' ? obj.detail : null
  return {
    ok: false,
    reason: adminFailureReason(detail, httpStatus),
    httpStatus,
  }
}

/** The `admin.*` message key for a failed action's inline Thai copy. */
export function adminFailureCopyKey(reason: AdminActionFailureReason): string {
  switch (reason) {
    case 'denied':
      return 'errors.denied'
    case 'unauthorized':
      return 'errors.unauthorized'
    case 'not-configured':
      return 'errors.notConfigured'
    case 'invalid-input':
      return 'errors.invalidInput'
    case 'invalid-state':
      return 'errors.invalidState'
    case 'not-found':
      return 'errors.notFound'
    case 'self-change-denied':
      return 'errors.selfChangeDenied'
    case 'network':
      return 'errors.network'
    default:
      return 'errors.error'
  }
}

export type AdminFetch = (
  input: string,
  init: RequestInit,
) => Promise<{ status: number; json: () => Promise<unknown> }>

/**
 * Submit an admin mutation as JSON via fetch. Network failures become the
 * `network` reason; non-2xx responses are still parsed so the route's safe
 * detail token drives the Thai copy.
 */
export async function submitAdminAction(
  url: string,
  body: Record<string, unknown>,
  doFetch: AdminFetch = fetch as unknown as AdminFetch,
): Promise<AdminActionResult> {
  try {
    const response = await doFetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
      credentials: 'same-origin',
    })
    let parsed: unknown = null
    try {
      parsed = await response.json()
    } catch {
      parsed = null
    }
    return parseAdminActionResponse(response.status, parsed)
  } catch {
    return { ok: false, reason: 'network', httpStatus: 0 }
  }
}
