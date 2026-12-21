import { NextRequest, NextResponse } from 'next/server'

import { jsonNoStore, withNoStore } from '../../../../lib/apiResponse'
import { logUpstreamError } from '../../../../lib/apiErrors'
import {
  auditAuthEvent,
  firstLimited,
  getAuthLimiters,
  getClientIp,
  normalizeHandle,
  rejectCrossOrigin,
  shouldAuditThrottle,
  throttledResponse,
} from '../../../../lib/authGuard'
import {
  createSupaSessionClientForRoute,
  isCredentialAuthFailure,
  newSessionCookieJar,
  syntheticEmail,
} from '../../../../lib/sup/auth'
import { loginFormSchema } from '../../../../lib/sup/authSchemas'
import { normalizeLoginIdentifier } from '../../../../lib/loginHandle'

/**
 * Ticket #3 login: a learner/teacher/admin signs in with their provisioned
 * handle (student-ID for learners) and password against the real Supabase
 * Auth service. The session's token bundle lands in a httpOnly, SameSite=cuda
 * cookie on `/` — the refresh token never reaches the browser or localStorage.
 * No self-registration route exists anywhere in the app (README: "No self-registration").
 *
 * `force-dynamic` so `next build` never pre-render this POST. A failure carries
 * the service message verbatim so the UI shows an error state, never a blank
 * screen.
 */
export const dynamic = 'force-dynamic'

// fallow-ignore-next-line complexity
export async function POST(req: NextRequest) {
  // Ticket #63: the consistent Origin gate every mutating route carries.
  const crossOrigin = rejectCrossOrigin(req)
  if (crossOrigin) return crossOrigin

  const body = await req
    .json()
    .catch(() => ({}) as never)

  // Tolerate the internal email form (and case/whitespace) BEFORE validation:
  // `ploenta`, `Ploenta`, `ploenta@ppga.local` and surrounding whitespace all
  // become the bare handle. Any OTHER `@domain` survives normalisation and the
  // pattern check rejects it. Authentication semantics are unchanged.
  const normalizedBody =
    body !== null &&
    typeof body === 'object' &&
    typeof (body as Record<string, unknown>).identifier === 'string'
      ? {
          ...(body as Record<string, unknown>),
          identifier: normalizeLoginIdentifier((body as Record<string, unknown>).identifier as string),
        }
      : body

  const parsed = loginFormSchema.safeParse(normalizedBody)

  if (!parsed.success) {
    logUpstreamError('login validation', parsed.error.issues.map((i) => i.message).join('; '))
    return jsonNoStore({ ok: false, detail: 'invalid_input' }, { status: 400 })
  }

  // Ticket #63: per-handle AND per-IP fixed windows, checked BEFORE the Auth
  // service is touched — an enumeration probe and a real handle burn the same
  // counter, and a blocked request never reveals which kind it was. The
  // counters live in-process (`.env.example` documents the limitation).
  const identifier = normalizeHandle(parsed.data.identifier)
  const limits = getAuthLimiters('login')
  const handleKey = `handle:${identifier}`
  const ipKey = `ip:${getClientIp(req)}`
  const blocked = firstLimited([
    { scope: 'handle', state: limits.handle.check(handleKey) },
    { scope: 'ip', state: limits.ip.check(ipKey) },
  ])
  if (blocked) {
    const auditKey = `login:${blocked.scope}:${blocked.scope === 'ip' ? ipKey : handleKey}`
    if (shouldAuditThrottle(auditKey, limits.handle.windowSeconds)) {
      await auditAuthEvent('login_throttled', req, {
        identifier,
        reason: blocked.scope,
        retryAfterSeconds: blocked.state.retryAfterSeconds,
      })
    }
    return throttledResponse(blocked.state.retryAfterSeconds)
  }

  // PPGA #49: the factory may TRADE a stale stored bundle before building the
  // client — the jar captures that rotation (and a refusal's clear) so the
  // error responses below can still persist it; the success path always rides
  // the fresh sign-in's own cookies, set after the merge below.
  const cookieJar = newSessionCookieJar()
  const sup = await createSupaSessionClientForRoute(req, cookieJar.res)
  if (!sup) {
    return jsonNoStore({ ok: false, detail: 'not-configured' }, { status: 503 })
  }

  const { error, data } = await sup.auth.signInWithPassword({
    email: syntheticEmail(parsed.data.identifier),
    password: parsed.data.password,
  })

  if (error || !data) {
    // SEC-06: only a real credential refusal counts toward lockout. A
    // network/5xx/429/unknown upstream failure is a service availability
    // problem — never charge the caller's handle/IP window or audit it as
    // invalid credentials, and tell the UI the sign-in service is unavailable.
    if (!isCredentialAuthFailure(error)) {
      logUpstreamError('login auth', error?.message ?? 'empty session')
      const res = jsonNoStore({ ok: false, detail: 'auth_unavailable' }, { status: 503 })
      cookieJar.mergeInto(res)
      return res
    }
    // Ticket #63: count the failure and emit the audit signal. The response
    // shape is identical whether or not the handle exists: the Auth service's
    // own message plus a generic throttle once the window is crossed.
    const handleState = limits.handle.recordFailure(handleKey)
    const ipState = limits.ip.recordFailure(ipKey)
    await auditAuthEvent('login_failed', req, { identifier, reason: 'invalid_credentials' })
    const crossed = firstLimited([
      { scope: 'handle', state: handleState },
      { scope: 'ip', state: ipState },
    ])
    if (crossed) {
      const auditKey = `login:${crossed.scope}:${crossed.scope === 'ip' ? ipKey : handleKey}`
      if (shouldAuditThrottle(auditKey, limits.handle.windowSeconds)) {
        await auditAuthEvent('login_throttled', req, {
          identifier,
          reason: crossed.scope,
          retryAfterSeconds: crossed.state.retryAfterSeconds,
        })
      }
      const throttled = throttledResponse(crossed.state.retryAfterSeconds)
      // A guard-rotated old session still rides back with the refusal.
      cookieJar.mergeInto(throttled)
      return throttled
    }
    logUpstreamError('login auth', error?.message ?? 'empty session')
    const res = jsonNoStore({ ok: false, detail: 'invalid_credentials' }, { status: 401 })
    // A guard-rotated old session rides this response (the caller is still
    // signed in with a FRESH token); a guard-deadened one is cleared here.
    cookieJar.mergeInto(res)
    return res
  }

  // Ticket #63: a successful sign-in clears the handle + IP windows.
  limits.handle.reset(handleKey)
  limits.ip.reset(ipKey)

  // Ticket #7 first-login force-change gate: the account's `must_change_
  // password` flag lives in the DATABASE (the profiles column) and the read
  // rides the CALLER's own JWT + RLS (the learner's own-row select policy
  // grants exactly their own row — a smuggled `must_change_password` value
  // from the browser can never pass this read). The flag is `true` only for a
  // provisioned learner (the #7 finalize's metadata rewrite + the trigger's
  // `coalesce((meta->>'must_change_password')::boolean, false)`); the #3
  // seeded accounts never have it. A flagged account's first login must set a
  // new password BEFORE anything else — the redirect below speaks `/
  // change-password` first, and the httpOnly cookie carries the flag to the
  // middleware (the deeper redirect on any other pathname).
  const { data: flagRows } = await sup
    .from('ppg_profiles')
    .select('role, must_change_password, consent, prettest_unlocked_override')
    // The caller's own row only: a teacher/admin sees EVERY profile row under
    // their SELECT policy (#3's admin/teacher read-all), so an unfiltered
    // `limit(1)` here would pick some OTHER provisioned learner's `true` flag
    // and force the ADMIN/TEACHER themself to change their password on a
    // unrelated row's metadata. The filter narrows to `id = auth.uid()` — the
    // learner's own-row RLS read already restricts them to their own row; the
    // admin/teacher's read of every row now resolves to their own one row.
    .eq('id', data.user.id)
    .limit(1)
  const flag =
    flagRows && flagRows.length === 1 && typeof flagRows[0].must_change_password === 'boolean'
      ? (flagRows[0].must_change_password as boolean)
      : false
  // Ticket #8 gate status: the consent flag + the override flag live in the
  // DATABASE (the profiles columns) and the submission state rides the
  // response's own row (the single-attempt PK: a learner never has more than
  // one response row). The read rides the CALLER's own JWT + RLS (the
  // learner's own-row policies grant exactly their own row — a smuggled gate
  // value from the browser can never pass this read). The flags ride httpOnly
  // cookies (a client script can never clear or smuggle them; the login
  // route's read of the DATABASE's flags already spoke) so the middleware
  // can speak the deeper redirect on any other pathname, and the gate's
  // server-side authority (the content policy + the RLS) decides outcome —
  // never a hidden UI. A failed gate read is `false`/`false`/`un-submitted`
  // by default (no blank screen; the next read speaks again).
  const gateRows = flagRows && flagRows.length === 1 ? (flagRows as Array<{
    role?: string
    must_change_password: boolean
    consent: boolean
    prettest_unlocked_override: boolean
  }>) : null
  const consent =
    gateRows && gateRows.length === 1 && typeof gateRows[0].consent === 'boolean'
      ? (gateRows[0].consent as boolean)
      : false
  const override =
    gateRows && gateRows.length === 1 && typeof gateRows[0].prettest_unlocked_override === 'boolean'
      ? (gateRows[0].prettest_unlocked_override as boolean)
      : false
  // The submission state rides the response's own row (the single-attempt
  // PK: no row to read means never a submit; the filter narrows to the
  // CALLER's own `learner_id = auth.uid()` — the read of the teacher/admin
  // every row now resolves to their own one row).
  const { data: resRows, error: resError } = await sup
    .from('ppg_pretest_responses')
    .select('submitted_at')
    .eq('learner_id', data.user.id)
    .limit(1)
  const submitted =
    resRows && resRows.length === 1 && resRows[0].submitted_at != null &&
    !resError
  // A `not-configured` / RLS-deny on the responses read is un-submitted by
  // default (no blank screen; the next read speaks again).
  // The #7 first-login force-change gate speaks first (flag verbatim — a
  // flagged account must change its password BEFORE anything else). The
  // Ticket #8 gate then speaks: a Learner without consent sees the
  // dashboard's respectful explanation and no access to the Pre-Test; a
  // consenting un-submitted Learner sees the Pre-Test screen only (the
  // #10 story — content stays locked server-side until submit); a
  // submitted (or audited-override — the #54 story) Learner sees the
  // locked-content placeholder (the override is what opened the gate,
  // not a submit).
  let gateRedirect = '/'
  // PPGA #18 (production verification, finding #3, in one with the
  // middleware's same scoping): the #8 consent gate is a LEARNER's gate —
  // paper consent is the research-participant's own flag; every seeded
  // Admin/Teacher holds `consent = false` by construction (the profile
  // trigger's coalesce default — staff never sign participant papers), so
  // the redirect as #8 shipped it lands EVERY unconsented user on `/` and
  // the middleware then blocks EVERY other pathname from them (the admin
  // could never reach `/admin/users` to SET the consent it is the admin's
  // job to record). The role claim the GOTRUE issued here (the
  // raw_user_meta_data the seeds write; the JWT's own claim rides the
  // session cookie the middleware scopes the same rule) names the CALLER;
  // a non-learner never rides the consent branch — `/profile` the neutral
  // landing; the DATABASE's RLS keeps denying their writes/reads at the
  // row level exactly as before.
  const gateRole = (() => {
    // Phase 0 security: the profile row is the only role authority for the
    // UI gate; a missing profile read falls back to the learner gate (never
    // user-writable metadata).
    const profileRole = gateRows?.[0]?.role
    return profileRole === 'learner' || profileRole === 'teacher' || profileRole === 'admin'
      ? profileRole
      : 'learner'
  })()
  if (flag) gateRedirect = '/change-password'
  else if (gateRole === 'learner' && !consent) gateRedirect = '/'
  else if (gateRole === 'learner' && consent && !submitted && !override) gateRedirect = '/pre-test'
  // The gate flags ride httpOnly cookies so the middleware can speak the
  // deeper redirect on any pathname, and the change-password/login pathname
  // is the allowlist the #3 guard already carries.

  const noConsentLearner = gateRole === 'learner' && !consent && !flag
  const res = withNoStore(NextResponse.json({
    ok: true,
    detail:
      gateRedirect === '/change-password'
        ? 'signed in; password change forced'
        : gateRedirect === '/pre-test'
        ? 'signed in; Pre-Test only (content locked server-side until submit)'
        : noConsentLearner
        ? 'signed in; no consent — the explanation is the next action'
        : 'signed in; gate opened (content readable server-side)',
    redirect: gateRedirect,
  }))
  // The guard's capture first, the login's own envelope after (same name+path
  // — the last write speaks): a re-login on a spent-but-tradable cookie both
  // persists the fresh session AND leaves nothing stale on the jar.
  cookieJar.mergeInto(res)
  // The refresh/access tokens ride httpOnly cookies set here, not in the body.
  // PPGA #18 (production verification, finding #4): the session clients every
  // server read builds (lib/sup/*, `storageKey: 'ppga_session'` + the request
  // cookie jar as storage) hand the cookie VALUE to supabase-js's session
  // parser — a raw JWT is NOT a parseable stored session, so every signed-in
  // browser page ran UNAUTHORIZED while the seam tests (RPC-direct, service
  // key) never saw it. The cookie now carries the stored-session JSON
  // supabase-js itself writes (the browser seam's real contract; middleware's
  // presence check + the role claim read parse it below). The WHOLE session
  // object rides (the `user` too): a hand-picked subset parses but rebuilds a
  // session with `user === undefined`, and every `session.session.user.id`
  // read then threw inside the server components (#18's second live-browser
  // round — the first round's UNAUTHORIZED became a 500 at the profile read).
  res.cookies.set('ppga_session', JSON.stringify({
    current_version: '1',
    ...data.session,
  }), {
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    maxAge: 60 * 60 * 24 * 7,
  })
  res.cookies.set('ppga_refresh', data.session.refresh_token, {
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    maxAge: 60 * 60 * 24 * 7,
  })
  // The must-change flag rides a third httpOnly cookie so the middleware (the
  // pathname's unauthorized state already goes to login) can speak the deeper
  // redirect on any other pathname, and the change-password route clears it on
  // success (the first-login force-change completes before anything else).
  if (flag) {
    res.cookies.set('ppga_must_change_password', '1', {
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 7,
    })
  } else {
    // A stale flag cookie must never outlive the DATABASE's cleared flag.
    res.cookies.set('ppga_must_change_password', '', { path: '/', maxAge: 0 })
  }
  // Ticket #8 gate flags ride httpOnly cookies so the middleware (the #3
  // guard's pathname allowlist already carries the login/change-password
  // pathnames) can speak the deeper redirect on any other pathname: an
  // unconsented Learner goes back to the dashboard's respectful explanation,
  // a consenting un-submitted Learner goes back to the Pre-Test pathname,
  // and the content pathname is denied by the DATABASE's own gate — never
  // a hidden UI. The flags are cleared on a later logout / re-read on the
  // next login (the DATABASE's own flags, never a client-side value,
  // decide this redirect).
  if (consent) {
    res.cookies.set('ppga_consent', '1', {
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 7,
    })
  } else {
    res.cookies.set('ppga_consent', '', { path: '/', maxAge: 0 })
  }
  if (override) {
    res.cookies.set('ppga_pretest_unlocked', '1', {
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 7,
    })
  } else {
    res.cookies.set('ppga_pretest_unlocked', '', { path: '/', maxAge: 0 })
  }
  // Phase 0 LEARN-01: gate cookies share the 7-day session lifetime (the
  // submitted cookie used to expire after 24h and re-gate a live session).
  if (submitted) {
    res.cookies.set('ppga_pretest_submitted', '1', {
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 7,
    })
  } else {
    res.cookies.set('ppga_pretest_submitted', '', { path: '/', maxAge: 0 })
  }
  return res
}
