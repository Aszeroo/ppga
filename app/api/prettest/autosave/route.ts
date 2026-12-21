import { NextRequest } from 'next/server'
import { rejectCrossOrigin } from '../../../../lib/authGuard'
import { jsonNoStore, okResultHttpStatus } from '../../../../lib/apiResponse'

import {
  prettestFormSchema,
  upsupertAutosaveViaRpc,
} from '../../../../lib/sup/prettest'

/**
 * Ticket #8 autosave: the debounced save posts the `ppg_prettest_upsert`
 * RPC — the function's UPDATE of the CALLER's own response row under their
 * own JWT + RLS (a smuggled autosave value from the browser can never
 * write someone else's row). BEFORE a submit only: a post-submit upsupert
 * reaches `already_submitted`, never a silent overwrite (the immutable
 * trigger compares the row's own `submitted_at` the UPDATE's NEW cannot
 * smuggle away). `force-dynamic` so `next build` never pre-render a POST.
 */
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  // Ticket #63: reject a foreign Origin on every mutating handler.
  const crossOrigin = rejectCrossOrigin(req)
  if (crossOrigin) return crossOrigin

  const ct = req.headers.get('content-type') ?? ''
  let body: { autosave?: Record<string, unknown> | null; language?: string | null }
  if (ct.includes('application/json')) {
    body = await req
      .json()
      .catch(() => ({}) as never)
  } else {
    const form = await req
      .formData()
      .catch(() => new FormData() as never)
    body = {
      autosave: Object.fromEntries([...form]) as Record<string, unknown> | null,
      // The gated row start (PPGA #18) rides first inside the lib helper —
      // the taken language comes with the save so the row it creates records
      // it (ADR-0002; the DATABASE re-validates th|en).
      language: form.get('language') as string | null,
    }
  }

  const parsed = prettestFormSchema.safeParse({
    answers: undefined,
    autosave: body.autosave ?? undefined,
    language: body.language ?? undefined,
  })

  if (!parsed.success) {
    return jsonNoStore({ ok: false, detail: 'invalid_input' }, { status: 400 })
  }

  const result = await upsupertAutosaveViaRpc(parsed.data.autosave, parsed.data.language)
  return jsonNoStore(result, { status: okResultHttpStatus(result) })
}
