import { NextRequest, NextResponse } from 'next/server'

import { refreshStaleSession } from './lib/sup/auth'

/**
 * Session/consent guard and Thai-only routing in one middleware.
 *
 * Public URLs carry no locale prefix (`/login`, `/course`, ...). Valid
 * prefixless pathnames are rewritten internally to the `/th` route segment so
 * the `app/[locale]` pages keep rendering; legacy `/th/...` and `/en/...` links
 * redirect to the prefixless path. The guard runs before the rewrite and keeps
 * its redirects on the public prefixless URLs.
 */
const protectedRoutes = ['/profile', '/change-password', '/logout', '/admin/users', '/admin/audit', '/admin/provisioning', '/pre-test', '/post-test', '/survey', '/course', '/admin/publication', '/admin/export', '/content', '/teacher/progress', '/teacher/students', '/teacher/attendance', '/teacher/review']
const sessionCookie = 'ppga_session'
const mustChangeCookie = 'ppga_must_change_password'
const consentCookie = 'ppga_consent'
const unlockedCookie = 'ppga_pretest_unlocked'
const submittedCookie = 'ppga_pretest_submitted'

/** Rewrite a public prefixless pathname to its internal `/th` route. */
function rewriteToThai(req: NextRequest, pathname: string, requestHeaders: Headers) {
  const url = req.nextUrl.clone()
  url.pathname = pathname === '/' ? '/th' : `/th${pathname}`
  return NextResponse.rewrite(url, { request: { headers: requestHeaders } })
}

// fallow-ignore-next-line complexity
export default async function middleware(req: NextRequest) {
  const pathname = new URL(req.url).pathname
  const hasSession = Boolean(req.cookies.get(sessionCookie)?.value)
  const mustChange = Boolean(req.cookies.get(mustChangeCookie)?.value)

  // Thai-only: legacy `/th/...` and `/en/...` links redirect to the same
  // pathname without a locale prefix.
  if (pathname === '/th' || pathname.startsWith('/th/') || pathname === '/en' || pathname.startsWith('/en/')) {
    const rest = pathname.slice(3).replace(/\/+$/, '')
    const url = req.nextUrl.clone()
    url.pathname = rest || '/'
    return NextResponse.redirect(url)
  }

  // Anonymous callers land on the login title screen, never the dashboard.
  if (!hasSession && pathname === '/') {
    return NextResponse.redirect(new URL('/login', req.url))
  }

  if (!hasSession && protectedRoutes.some((route) => pathname === route || pathname.startsWith(`${route}/`))) {
    return NextResponse.redirect(new URL('/login', req.url))
  }

  // First-login force-change gate.
  if (hasSession && mustChange && !pathname.startsWith('/change-password') && !pathname.startsWith('/logout') && pathname !== '/') {
    return NextResponse.redirect(new URL('/change-password', req.url))
  }

  // Consent and pre-test gates for learners.
  const consent = Boolean(req.cookies.get(consentCookie)?.value)
  const unlocked = Boolean(req.cookies.get(unlockedCookie)?.value)
  const submitted = Boolean(req.cookies.get(submittedCookie)?.value)
  const unlockedGateOpen = unlocked || submitted
  const gateRole = jwtRole(req.cookies.get(sessionCookie)?.value)
  if (hasSession && !mustChange && (gateRole == null || gateRole === 'learner')) {
    if (!consent && !pathname.startsWith('/login') && !pathname.startsWith('/logout') && !pathname.startsWith('/content') && pathname !== '/') {
      return NextResponse.redirect(new URL('/', req.url))
    }
    if (consent && !unlockedGateOpen && (pathname.startsWith('/content') || pathname.startsWith('/course'))) {
      return NextResponse.redirect(new URL('/pre-test', req.url))
    }
  }

  // Session persistence: trade a stale bundle before the render.
  if (hasSession) {
    const stale = await refreshStaleSession(req)
    if (stale === 'invalidated') {
      const response = NextResponse.redirect(new URL('/login', req.url))
      response.cookies.set('ppga_session', '', { path: '/', maxAge: 0 })
      response.cookies.set('ppga_refresh', '', { path: '/', maxAge: 0 })
      return response
    }
    if (stale && stale !== 'transient') {
      const headers = new Headers(req.headers)
      headers.set('cookie', swapSessionCookies(headers.get('cookie'), stale.bundle, stale.refreshToken))
      headers.set('x-ppga-path', pathname)
      const response = rewriteToThai(req, pathname, headers)
      response.cookies.set('ppga_session', stale.bundle, sessionCookieAttrs)
      response.cookies.set('ppga_refresh', stale.refreshToken, sessionCookieAttrs)
      return response
    }
  }

  const requestHeaders = new Headers(req.headers)
  requestHeaders.set('x-ppga-path', pathname)
  return rewriteToThai(req, pathname, requestHeaders)
}

/**
 * PPGA #18 (finding #3): the JWT payload's `role` claim, UI-routing-only.
 * The `ppga_session` cookie carries the stored-session JSON (#18's finding
 * #4 fix) whose `access_token` holds the claim; the raw-JWT form is still
 * read for any pre-#4 cookie. NO signature verification (the middleware
 * never trusts it as authority; the DATABASE's RLS + gate functions
 * evaluate the request's own verified claims at the row level, always). A
 * payload that never decodes / carries no `role` yields `null` — the safe
 * default keeps the UI's gate (the unconsented learner's state) running
 * for that caller.
 */
function jwtRole(cookie: string | undefined | null): string | null {
  const token = accessTokenFromCookie(cookie)
  const payload = token?.split('.').at(1)
  if (!payload) return null
  const claims = decodeJwtPayload(payload)
  return typeof claims?.role === 'string' ? claims.role : null
}

/** The JWT inside the stored-session JSON (`access_token`), or the raw-JWT
 * cookie verbatim (pre-#4 form). A garbage/missing `access_token` yields a
 * string with no payload segment — the `null` jwtRole already means. */
function accessTokenFromCookie(cookie: string | undefined | null): string | null {
  if (!cookie) return null
  if (!cookie.startsWith('{')) return cookie
  try {
    return String((JSON.parse(cookie) as { access_token?: unknown }).access_token)
  } catch {
    return null
  }
}

/** Base64url-decodes the payload segment to its claims JSON (or `null`). */
function decodeJwtPayload(payload: string): { role?: string } | null {
  try {
    const base64 = payload.replaceAll('-', '+').replaceAll('_', '/') +
      '='.repeat((4 - (payload.length % 4)) % 4)
    return JSON.parse(Buffer.from(base64, 'base64').toString('utf8')) as { role?: string }
  } catch {
    return null
  }
}

/** The session cookie attributes, verbatim the login route's (httpOnly,
 * Secure, SameSite=lax on `/`, 7-day window) — a rotation RE-ARMS the window
 * exactly like a fresh sign-in does (the ticket's 7-day cookie semantics; the
 * access JWT inside stays the service's ~1h token the guard keeps trading). */
const sessionCookieAttrs = {
  path: '/',
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  maxAge: 60 * 60 * 24 * 7,
} as const

/**
 * PPGA #49 (session persistence): the incoming `cookie` request header with
 * the two session values swapped for the rotated pair — everything else the
 * caller carries rides UNCHANGED (a rotation never smuggles, widens, or
 * drops another cookie). Values ride `encodeURIComponent`, exactly what the
 * browser echoes back for the cookies the login route sets (the cookie jar's
 * default encode), so the rewritten request parses identically upstream.
 */
function swapSessionCookies(incoming: string | null, bundle: string, refresh: string): string {
  const replacement = new Map([
    ['ppga_session', encodeURIComponent(bundle)],
    ['ppga_refresh', encodeURIComponent(refresh)],
  ])
  const parts = (incoming ?? '')
    .split('; ')
    .filter(Boolean)
    .map((pair) => {
      const eq = pair.indexOf('=')
      const name = eq < 0 ? pair : pair.slice(0, eq)
      const swapped = replacement.get(name)
      if (swapped === undefined) return pair
      replacement.delete(name)
      return `${name}=${swapped}`
    })
  for (const [name, value] of replacement) {
    parts.push(`${name}=${value}`)
  }
  return parts.join('; ')
}

export const config = {
  // Every pathname except the API routes (they carry JSON, not copy) and the
  // Next's internal build assets.
  matcher: '/((?!api|_next|trfc|.*\\..*).*)',
}