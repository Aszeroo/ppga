import { NextRequest, NextResponse } from 'next/server'

import { detailHttpStatus, jsonNoStore, withNoStore } from '../../../../lib/apiResponse'
import { logUpstreamError } from '../../../../lib/apiErrors'
import {
  auditAuthEvent,
  firstLimited,
  getAuthLimiters,
  getClientIp,
  rejectCrossOrigin,
  shouldAuditThrottle,
  throttledResponse,
} from '../../../../lib/authGuard'
import {
  changePasswordViaSupaHttp,
  createSupaSessionClientForRoute,
  newSessionCookieJar,
} from '../../../../lib/sup/auth'
import { changePasswordFormSchema } from '../../../../lib/sup/authSchemas'
import { createSupabaseServerClient } from '../../../../lib/sup/server'
import { jwtSubjectFromAccessToken } from '../../../../lib/sessionIdentity'

/**
 * Ticket #3 change-password: a signed-in user swaps their password at the
 * Supabase Auth service via PUT /auth/user. The form is Zod-valid before we
 * touch Auth; a weak-password/reauthentication/same-password gate maps to
 * observable state (the response carries the service's message verbatim).
 *
 * `force-dynamic` so `next build` never pre-render this POST — the endpoint is
 * only real once a live Supabase Auth is configured.
 */
export const dynamic = 'force-dynamic'

// fallow-ignore-next-line complexity
export async function POST(req: NextRequest) {
  // Ticket #63: the consistent Origin gate every mutating route carries.
  const crossOrigin = rejectCrossOrigin(req)
  if (crossOrigin) return crossOrigin

  const parsed = changePasswordFormSchema.safeParse(
    await req
      .json()
      .catch(() => ({}) as never), // malformed body => `{}` fails the Zod check below
  )

  if (!parsed.success) {
    logUpstreamError('change-password validation', parsed.error.issues.map((i) => i.message).join('; '))
    return jsonNoStore({ ok: false, detail: 'invalid_input' }, { status: 400 })
  }

  // Ticket #63: per-IP AND per-account fixed windows. The account key is read
  // from the caller's own session below (a handle-equivalent that never
  // reveals whether the password matched). The IP window is checked before
  // the session read so a throttled caller costs no Auth traffic.
  const limits = getAuthLimiters('change-password')
  const ipKey = `ip:${getClientIp(req)}`
  const blockedIp = limits.ip.check(ipKey)
  if (blockedIp.limited) {
    const auditKey = `change-password:ip:${ipKey}`
    if (shouldAuditThrottle(auditKey, limits.ip.windowSeconds)) {
      await auditAuthEvent('change_password_throttled', req, {
        reason: 'ip',
        retryAfterSeconds: blockedIp.retryAfterSeconds,
      })
    }
    return throttledResponse(blockedIp.retryAfterSeconds)
  }

  // PPGA #49: the factory's freshness guard MAY rotate a stale bundle before
  // this route reads — the jar captures that rotation (or a refusal's clear)
  // and merges onto every response below so the caller's NEXT request rides
  // the traded token instead of burning it a second time.
  const cookieJar = newSessionCookieJar()
  const sup = await createSupaSessionClientForRoute(req, cookieJar.res)
  if (!sup) return jsonNoStore({ ok: false, detail: 'not-configured' }, { status: 503 })

  const { data: session } = await sup.auth.getSession()
  if (!session || !session.session) {
    const res = jsonNoStore({ ok: false, detail: 'unauthorized' }, { status: 401 })
    cookieJar.mergeInto(res)
    return res
  }

  // Phase 0 security: a session revoked by a role change / staff password
  // reset must not change the password even while its access JWT is still
  // unexpired. `ppg_session_valid()` checks the profile epoch.
  const { data: sessionValid, error: sessionCheckError } = await sup.rpc('ppg_session_valid')
  if (sessionCheckError || sessionValid !== true) {
    const revoked = !sessionCheckError && sessionValid === false
    const res = jsonNoStore(
      { ok: false, detail: revoked ? 'session_revoked' : 'session_check_failed' },
      { status: revoked ? 401 : 503 },
    )
    cookieJar.mergeInto(res)
    if (revoked) {
      res.cookies.set('ppga_session', '', { path: '/', maxAge: 0 })
      res.cookies.set('ppga_refresh', '', { path: '/', maxAge: 0 })
    }
    return res
  }

  const verifiedUserId = jwtSubjectFromAccessToken(session.session.access_token)
  if (!verifiedUserId) {
    const res = jsonNoStore({ ok: false, detail: 'unauthorized' }, { status: 401 })
    cookieJar.mergeInto(res)
    return res
  }
  const userKey = `user:${verifiedUserId}`
  const blockedUser = limits.handle.check(userKey)
  if (blockedUser.limited) {
    const auditKey = `change-password:account:${userKey}`
    if (shouldAuditThrottle(auditKey, limits.handle.windowSeconds)) {
      await auditAuthEvent('change_password_throttled', req, {
        reason: 'account',
        retryAfterSeconds: blockedUser.retryAfterSeconds,
      })
    }
    const throttled = throttledResponse(blockedUser.retryAfterSeconds)
    cookieJar.mergeInto(throttled)
    return throttled
  }

  const viaHttp = await changePasswordViaSupaHttp(
    session.session.access_token,
    parsed.data.newPassword,
    parsed.data.currentPassword,
    session.session.user.email ?? undefined,
  )

  if (viaHttp.ok) {
    // Ticket #63: a successful swap clears the account + IP windows.
    limits.handle.reset(userKey)
    limits.ip.reset(ipKey)
  } else if (viaHttp.detail === 'current_password_invalid') {
    // SEC-06: only a wrong current password is a credential failure. Weak or
    // repeated passwords, and upstream/transport failures, never charge the
    // lockout counters or emit an invalid-credentials audit.
    const userState = limits.handle.recordFailure(userKey)
    const ipState = limits.ip.recordFailure(ipKey)
    await auditAuthEvent('change_password_failed', req, { reason: 'invalid_credentials' })
    const crossed = firstLimited([
      { scope: 'account', state: userState },
      { scope: 'ip', state: ipState },
    ])
    if (crossed) {
      const auditKey = `change-password:${crossed.scope}:${crossed.scope === 'ip' ? ipKey : userKey}`
      if (shouldAuditThrottle(auditKey, limits.handle.windowSeconds)) {
        await auditAuthEvent('change_password_throttled', req, {
          reason: crossed.scope,
          retryAfterSeconds: crossed.state.retryAfterSeconds,
        })
      }
      const throttled = throttledResponse(crossed.state.retryAfterSeconds)
      cookieJar.mergeInto(throttled)
      return throttled
    }
  }

  // Ticket #7 first-login force-change completion: the Auth service's PUT
  // landed the new password (the temp password is now spent — one-time by
  // construction), so the DATABASE's flag may clear too — the CALLER's own
  // JWT + the profiles' UPDATE policy (own-row) speaks the write (a
  // service-side smuggle can never clear someone else's flag; a denied read
  // is a 0-row UPDATE by the table itself, observable as `false` below). The
  // httpOnly flag cookie is cleared on the same success path so the
  // middleware's redirect can speak `/profile` verbatim from now on.
  if (!viaHttp.ok) {
    const res = jsonNoStore(viaHttp, { status: detailHttpStatus(viaHttp.detail) })
    cookieJar.mergeInto(res)
    return res
  }
  const res = withNoStore(NextResponse.json(viaHttp))
  cookieJar.mergeInto(res)
  if (viaHttp.ok) {
    // Phase 0 security: direct profile UPDATE is denied by RLS now; the
    // service-role-only RPC clears the flag only after this server route has
    // verified the current password and changed it through Auth.
    const serviceSup = createSupabaseServerClient()
    const clearError = serviceSup
      ? (
          await serviceSup.rpc('ppg_clear_must_change_password', {
            p_user: verifiedUserId,
          } as never)
        ).error
      : { message: 'service role not configured' }
    // A clear-read failure (RLS deny / a PostgREST error) never reverses the
    // PUT's success (the password IS the new one now) — the flag waits for the
    // next attempt; the next login's flag read below re-sends the redirect.
    // The cookie is cleared either way (the flag's `true` value is spent
    // regardless; the middleware re-reads the DATABASE on the next login).
    res.cookies.set('ppga_must_change_password', '', { path: '/', maxAge: 0 })
    if (clearError) {
      // Keep server-side details in the log only; the client receives a
      // stable token (the next login's flag read speaks the redirect again).
      console.error('[change-password] must-change flag clear failed:', clearError.message)
      const flagRes = withNoStore(NextResponse.json({ ...viaHttp, detail: 'flag_clear_failed' }))
      // The flag cookie is spent either way — even when the database clear
      // failed, the next login re-reads the DATABASE's flag.
      flagRes.cookies.set('ppga_must_change_password', '', { path: '/', maxAge: 0 })
      cookieJar.mergeInto(flagRes)
      return flagRes
    }
  }
  return res
}
