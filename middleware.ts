import { NextRequest, NextResponse } from 'next/server'

import {
  refreshStaleSession,
  sessionStateViaHttp,
  type SessionState,
} from './lib/sup/auth'
import { canonicalPath, isPublicAssetPath, legacyLocaleRedirect } from './lib/routePath'
import { canAccessAdminPath } from './lib/adminAccess'
import { jsonNoStore, withNoStore } from './lib/apiResponse'
import { applySecurityHeaders } from './lib/securityHeaders'

/**
 * Session/consent guard and Thai-only routing in one middleware.
 *
 * Public URLs carry no locale prefix (`/login`, `/course`, ...). Valid
 * prefixless pathnames are rewritten internally to the `/th` route segment so
 * the `app/[locale]` pages keep rendering; legacy `/th/...` and `/en/...` links
 * redirect to the prefixless path. The guard runs before the rewrite and keeps
 * its redirects on the public prefixless URLs.
 */
// ADMIN-06 (decision D3): `/health` now requires a signed-in session like
// the rest of the framed pages; the public probe stays at `/api/health`
// (minimal `{status}` payload, used by scripts/verify-production.sh).
const protectedRoutes = ['/profile', '/change-password', '/logout', '/health', '/admin/users', '/admin/audit', '/admin/provisioning', '/pre-test', '/post-test', '/survey', '/course', '/arcade', '/admin/publication', '/admin/export', '/admin/arcade', '/content', '/teacher/progress', '/teacher/students', '/teacher/attendance', '/teacher/review']
const sessionCookie = 'ppga_session'
const mustChangeCookie = 'ppga_must_change_password'
const consentCookie = 'ppga_consent'
const unlockedCookie = 'ppga_pretest_unlocked'
const submittedCookie = 'ppga_pretest_submitted'
const publicApiPaths = new Set(['/api/auth/login', '/api/auth/logout', '/api/health'])

/** Rewrite a public prefixless pathname to its internal `/th` route. */
function rewriteToThai(req: NextRequest, pathname: string, requestHeaders: Headers) {
  requestHeaders.set('x-ppga-path', pathname)
  const url = req.nextUrl.clone()
  url.pathname = pathname === '/' ? '/th' : `/th${pathname}`
  return NextResponse.rewrite(url, { request: { headers: requestHeaders } })
}

/** Build a plain URL for a redirect target (keeps query/hash). NextURL keeps
 * its parsed `trailingSlash` flag, so cloning and setting `pathname` would
 * re-format `/course` back to `/course/`. */
function redirectUrlFor(req: NextRequest, pathname: string): URL {
  const base = `${req.nextUrl.protocol}//${req.nextUrl.host}`
  return new URL(`${pathname}${req.nextUrl.search}${req.nextUrl.hash}`, base)
}

/** One canonicalizing 308 redirect (keeps the query string, private no-store;
 * the outer applySecurityHeaders wrapper adds the shared security headers). */
function canonicalRedirect(req: NextRequest, pathname: string) {
  return withNoStore(NextResponse.redirect(redirectUrlFor(req, pathname), 308))
}

/** Clear every session/gate cookie on a response (a revoked session must not
 * keep riding the browser). */
function clearAllCookies(res: NextResponse) {
  for (const name of [
    sessionCookie,
    'ppga_refresh',
    mustChangeCookie,
    consentCookie,
    unlockedCookie,
    submittedCookie,
  ]) {
    res.cookies.set(name, '', { path: '/', maxAge: 0 })
  }
  return res
}

/**
 * SEC-06: every response this middleware returns (redirects, rewrites, and the
 * 401 JSON) carries the shared security headers. Wrapping the whole handler
 * keeps the individual gate branches readable and impossible to forget.
 */
export default async function middleware(req: NextRequest) {
  return applySecurityHeaders(await handleRequest(req))
}

// fallow-ignore-next-line complexity
async function handleRequest(req: NextRequest) {
  const rawPathname = new URL(req.url).pathname

  // Real root assets (favicon/robots/sitemap/...) pass through untouched.
  if (isPublicAssetPath(rawPathname)) return NextResponse.next()

  // Every guard check speaks the canonical path: lowercase, collapsed
  // slashes, no trailing slash. So `/Admin/users` gets the same redirect as
  // `/admin/users`, and dotted/unknown paths are rewritten to the `/th`
  // route and reach the normal 404 instead of rendering the app shell.
  const pathname = canonicalPath(rawPathname)
  const hasSession = Boolean(req.cookies.get(sessionCookie)?.value)
  const mustChange = Boolean(req.cookies.get(mustChangeCookie)?.value)
  const accessToken = hasSession ? accessTokenFromCookie(req.cookies.get(sessionCookie)?.value) : null

  // Thai-only: legacy `/th/...` and `/en/...` links redirect to the same
  // pathname without a locale prefix.
  const legacyTarget = legacyLocaleRedirect(pathname)
  if (legacyTarget) {
    return withNoStore(NextResponse.redirect(redirectUrlFor(req, legacyTarget)))
  }

  // Anonymous callers land on the login title screen, never the dashboard.
  if (!hasSession && pathname === '/') {
    return withNoStore(NextResponse.redirect(new URL('/login', req.url)))
  }

  if (!hasSession && protectedRoutes.some((route) => pathname === route || pathname.startsWith(`${route}/`))) {
    return withNoStore(NextResponse.redirect(new URL('/login', req.url)))
  }

  // API routes pass through after the same revoked-session check: a dead
  // session gets a JSON 401 (and cleared cookies) immediately instead of
  // reaching a route handler. The public auth/health routes stay reachable.
  // Non-canonical API paths (`/API/health`, `/api/health/`) still get the one
  // 308 to the canonical form BEFORE the pass-through, so Next's case-sensitive
  // router never sees them and answers with its default English 404.
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    if (rawPathname !== pathname) return canonicalRedirect(req, pathname)
    if (hasSession && !publicApiPaths.has(pathname)) {
      // Persist a stale-bundle rotation on API requests too, so the route's
      // read-only session client never discards the rotated token.
      const stale = await refreshStaleSession(req)
      if (stale === 'invalidated') {
        return clearAllCookies(
          jsonNoStore({ ok: false, detail: 'session_revoked' }, { status: 401 }),
        )
      }
      if (stale && stale !== 'transient') {
        const headers = new Headers(req.headers)
        headers.set('cookie', swapSessionCookies(headers.get('cookie'), stale.bundle, stale.refreshToken))
        const res = NextResponse.next({ request: { headers } })
        res.cookies.set('ppga_session', stale.bundle, sessionCookieAttrs)
        res.cookies.set('ppga_refresh', stale.refreshToken, sessionCookieAttrs)
        return res
      }
      if (accessToken) {
        const state = await sessionStateViaHttp(accessToken)
        if (state && !state.active) {
          return clearAllCookies(
            jsonNoStore({ ok: false, detail: 'session_revoked' }, { status: 401 }),
          )
        }
      }
    }
    return NextResponse.next()
  }

  // Phase 0 security: a revoked session (role change / password reset bumps
  // session_revoked_at) is cleared and sent to login immediately, even though
  // its access JWT is not expired yet. A transient check failure keeps the
  // existing behavior; the RLS/RPC gates still deny at the database.
  // Phase 0 LEARN-01: the same one-call state read supplies the fresh role +
  // gate flags from the DATABASE, so a cookie that expired or went stale
  // (and an admin consent/override change) never decides the next request —
  // cookies are only the transient-failure fallback.
  let sessionState: SessionState | null = null
  if (hasSession && accessToken) {
    sessionState = await sessionStateViaHttp(accessToken)
    if (sessionState && !sessionState.active) {
      if (pathname === '/login') {
        const headers = new Headers(req.headers)
        return clearAllCookies(rewriteToThai(req, pathname, headers))
      }
      return clearAllCookies(withNoStore(NextResponse.redirect(new URL('/login', req.url))))
    }
  }

  // First-login force-change gate.
  const mustChangeEffective = sessionState ? sessionState.must_change_password : mustChange
  if (hasSession && mustChangeEffective && !pathname.startsWith('/change-password') && !pathname.startsWith('/logout') && pathname !== '/') {
    return withNoStore(NextResponse.redirect(new URL('/change-password', req.url)))
  }

  // Admin surface role boundary (Phase 0 task 9 + QA hardening): when the
  // fresh DB session state is available, enforce the admin/staff path rule
  // before any admin page segment renders (layouts and pages render in
  // parallel, so the layout gate alone cannot short-circuit a page read or a
  // client-side transition into an admin-only path).
  if (
    hasSession &&
    sessionState?.active &&
    (pathname === '/admin' || pathname.startsWith('/admin/')) &&
    !canAccessAdminPath(sessionState.role, pathname)
  ) {
    return withNoStore(NextResponse.redirect(new URL('/', req.url)))
  }

  // Consent and pre-test gates for learners. The DATABASE state is the
  // authority when the probe answered; cookies only cover a transient miss.
  const consent = sessionState ? sessionState.consent : Boolean(req.cookies.get(consentCookie)?.value)
  const unlocked = sessionState ? sessionState.override : Boolean(req.cookies.get(unlockedCookie)?.value)
  const submitted = sessionState ? sessionState.submitted : Boolean(req.cookies.get(submittedCookie)?.value)
  const unlockedGateOpen = unlocked || submitted
  const gateRole = sessionState ? sessionState.role : jwtRole(req.cookies.get(sessionCookie)?.value)
  if (hasSession && !mustChangeEffective && (gateRole == null || gateRole === 'learner')) {
    if (!consent && !pathname.startsWith('/login') && !pathname.startsWith('/logout') && !pathname.startsWith('/content') && pathname !== '/') {
      return withNoStore(NextResponse.redirect(new URL('/', req.url)))
    }
    if (
      consent &&
      !unlockedGateOpen &&
      (pathname.startsWith('/content') ||
        pathname.startsWith('/course') ||
        pathname === '/arcade' ||
        pathname.startsWith('/arcade/'))
    ) {
      return withNoStore(NextResponse.redirect(new URL('/pre-test', req.url)))
    }
  }

  // Session persistence: trade a stale bundle before the render.
  if (hasSession) {
    const stale = await refreshStaleSession(req)
    if (stale === 'invalidated') {
      return clearAllCookies(withNoStore(NextResponse.redirect(new URL('/login', req.url))))
    }
    if (stale && stale !== 'transient') {
      // A non-canonical path must still take its one canonical 308 before the
      // rewrite, with the rotated cookies riding the redirect response so the
      // traded (spent) refresh token never burns a second time.
      if (rawPathname !== pathname) {
        const res = canonicalRedirect(req, pathname)
        res.cookies.set('ppga_session', stale.bundle, sessionCookieAttrs)
        res.cookies.set('ppga_refresh', stale.refreshToken, sessionCookieAttrs)
        return res
      }
      const headers = new Headers(req.headers)
      headers.set('cookie', swapSessionCookies(headers.get('cookie'), stale.bundle, stale.refreshToken))
      const response = rewriteToThai(req, pathname, headers)
      response.cookies.set('ppga_session', stale.bundle, sessionCookieAttrs)
      response.cookies.set('ppga_refresh', stale.refreshToken, sessionCookieAttrs)
      return response
    }
  }

  // A non-canonical path (uppercase / trailing slash / duplicate slash) is
  // redirected once to its canonical form after the gates above.
  if (rawPathname !== pathname) return canonicalRedirect(req, pathname)

  const requestHeaders = new Headers(req.headers)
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
  // Every pathname except Next's internal build assets. API routes are
  // matched too (they pass through after the revoked-session check), dotted
  // paths are INCLUDED so unknown `/*.txt|/*.ico|/x.y/...` requests are
  // rewritten to `/th/...` and reach the 404 instead of matching the
  // `[locale]` segment and rendering the app shell with 200.
  matcher: '/((?!_next(?:/|$)|trfc(?:/|$)).*)',
}