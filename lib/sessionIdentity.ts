/**
 * Phase 0 QA hardening: derive the verified-identity candidate from the
 * session's access token instead of the cookie bundle's mutable `user` object.
 *
 * The token signature is never checked here. Every caller uses this subject
 * only to scope a PostgREST query (or a server-side service-role write AFTER a
 * PostgREST-verified session probe); PostgREST verifies the same token on
 * every request, so a forged payload cannot read or write rows.
 */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function looksLikeJwt(token: string | null | undefined): token is string {
  if (typeof token !== 'string') return false
  const parts = token.split('.')
  return parts.length === 3 && parts.every((part) => part.length > 0)
}

export function jwtSubjectFromAccessToken(token: string | null | undefined): string | null {
  if (!looksLikeJwt(token)) return null
  const payload = token.split('.')[1]
  try {
    const base64 = payload.replaceAll('-', '+').replaceAll('_', '/') +
      '='.repeat((4 - (payload.length % 4)) % 4)
    const claims = JSON.parse(Buffer.from(base64, 'base64').toString('utf8')) as { sub?: unknown }
    return typeof claims?.sub === 'string' && UUID_PATTERN.test(claims.sub) ? claims.sub : null
  } catch {
    return null
  }
}
