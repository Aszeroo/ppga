/**
 * Login identifier handling, shared by the login page (client) and the login
 * route (server). The provisioned accounts sign in with a bare handle, but the
 * SAME person may type (or a password manager may autofill) the internal
 * synthetic email (`<handle>@ppga.local`). Both forms therefore normalise to
 * the bare handle before any validation runs; authentication itself is
 * unchanged (the server always builds the synthetic email from the handle).
 *
 * Deliberately free of `server-only`: the browser's Zod gate uses the exact
 * same rules and suffix as the route.
 */

/** The internal email domain the login handle is expanded to. */
export const LOGIN_HANDLE_SUFFIX = '@ppga.local'

/** The only characters a provisioned handle (student-ID/role name) may hold. */
export const LOGIN_HANDLE_PATTERN = /^[a-z0-9._-]+$/i

/**
 * Reduce a user-supplied identifier to the bare login handle: trim, lowercase,
 * and strip ONE trailing `@ppga.local` (case-insensitive). A foreign domain
 * (`someone@example.com`) is left intact so the pattern check rejects it.
 */
export function normalizeLoginIdentifier(raw: string): string {
  const trimmed = raw.trim().toLowerCase()
  if (trimmed.endsWith(LOGIN_HANDLE_SUFFIX)) {
    return trimmed.slice(0, -LOGIN_HANDLE_SUFFIX.length)
  }
  return trimmed
}
