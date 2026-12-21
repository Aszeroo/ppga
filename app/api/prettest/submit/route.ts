import { NextRequest, NextResponse } from 'next/server'
import { rejectCrossOrigin } from '../../../../lib/authGuard'
import { jsonNoStore, okResultHttpStatus, withNoStore } from '../../../../lib/apiResponse'

import {
  prettestFormSchema,
  submitViaRpc,
} from '../../../../lib/sup/prettest'

/**
 * Ticket #8 submit: the Learner's single submit posts the
 * `ppg_prettest_submit` RPC — the score is computed SERVER-side from the
 * answer key (never client-decided), `submitted_at` stamps atomically,
 * same transaction. The function's gate reads the request's JWT so a
 * teacher/admin/learner-without-consent smuggle the POST as
 * `consent_not_yet` or `permission_denied` (never a silently-overwritten
 * row); a second submit reaches `already_submitted_or_missing`, never a
 * silent resubmission. `force-dynamic` so `next build` never pre-render a
 * POST.
 *
 * Phase 0 LEARN-01: the browser's native form POST answers with a 303 to
 * `/course` (same pattern as the chapter-test submit) and refreshes the gate
 * cookies with the session lifetime, instead of dumping JSON at the learner;
 * a failed form submit redirects cleanly back to `/pre-test`. A JSON caller
 * keeps the JSON result object.
 */
export const dynamic = 'force-dynamic'

/** Phase 0 LEARN-01: gate cookies live as long as the 7-day session. */
const gateCookieAttrs = {
  path: '/',
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  maxAge: 60 * 60 * 24 * 7,
} as const

export async function POST(req: NextRequest) {
  // Ticket #63: reject a foreign Origin on every mutating handler.
  const crossOrigin = rejectCrossOrigin(req)
  if (crossOrigin) return crossOrigin

  const ct = req.headers.get('content-type') ?? ''
  const isJson = ct.includes('application/json')
  let body: { answers?: Record<string, string> | null; language?: string | null }
  // The console's submit form posts form-encoded (the native submit); the
  // later export UIs may post JSON; both ride the same RPC gate.
  if (isJson) {
    body = await req
      .json()
      .catch(() => ({}) as never)
  } else {
    const form = await req
      .formData()
      .catch(() => new FormData() as never)
    body = {
      answers: Object.fromEntries(
        [...form].filter(([k]) => k.startsWith('item_')),
      ) as Record<string, string> | null,
      // The hidden language field records the taken language with the row
      // (ADR-0002) — the DATABASE re-validates th|en in the gated row start.
      language: form.get('language') as string | null,
    }
  }

  const parsed = prettestFormSchema.safeParse({
    answers: body.answers ?? undefined,
    autosave: undefined,
    language: body.language ?? undefined,
  })

  if (!parsed.success) {
    if (!isJson) {
      // A relative 303 keeps the browser on its own origin (the same #99
      // lesson as the chapter-test submit).
      return withNoStore(new NextResponse(null, { status: 303, headers: { Location: '/pre-test' } }))
    }
    return jsonNoStore({ ok: false, detail: 'invalid_input' }, { status: 400 })
  }

  const result = await submitViaRpc(parsed.data.answers, parsed.data.language)

  if (!isJson) {
    if (!result.ok) {
      return withNoStore(new NextResponse(null, { status: 303, headers: { Location: '/pre-test' } }))
    }
    const res = withNoStore(
      new NextResponse(null, { status: 303, headers: { Location: '/course' } }),
    )
    // Phase 0 LEARN-01: refresh the gate cookies on the success response
    // itself (7-day session lifetime) so the next request is never re-gated
    // even before the middleware's fresh DB state read. Consent is implied by
    // a successful gated submit; the middleware re-reads override from the DB.
    res.cookies.set('ppga_pretest_submitted', '1', gateCookieAttrs)
    res.cookies.set('ppga_consent', '1', gateCookieAttrs)
    return res
  }
  if (!result.ok) return jsonNoStore(result, { status: okResultHttpStatus(result) })
  return withNoStore(NextResponse.json(result))
}
