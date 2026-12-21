import { NextRequest, NextResponse } from 'next/server'
import { rejectCrossOrigin } from '../../../../lib/authGuard'
import { jsonNoStore, withNoStore } from '../../../../lib/apiResponse'

import {
  uuidSchema,
  setConsentViaRpc,
} from '../../../../lib/sup/admin'
import { callerRoleGate, gateFailureResponse } from '../../../../lib/sup/roleGate'
import { adminMutationHttpStatus } from '../../../../lib/admin/actionResult'

import { z } from 'zod'

/**
 * Ticket #8 consent: the admin console sets the paper-consent flag for
 * someone else's profile through the `ppg_set_consent` RPC — one call, one
 * profile UPDATE + exactly one audit INSERT, same transaction. The
 * function's gate reads the request's JWT so a learner/teacher smuggle the
 * POST as `permission_denied` (never a silently-0-row UPDATE). The flag
 * takes effect immediately for the next request: the gate function + the
 * content policy speak at the request's JWT, not a cache. `force-dynamic`
 * so `next build` never pre-render a POST.
 */
export const dynamic = 'force-dynamic'

const consentFormSchema = z
  .object({
    target_id: uuidSchema,
    consent: z.enum(['true', 'false']),
  })
  .strict()

export async function POST(req: NextRequest) {
  // Ticket #63: reject a foreign Origin on every mutating handler.
  const crossOrigin = rejectCrossOrigin(req)
  if (crossOrigin) return crossOrigin

  const gate = await callerRoleGate('admin')
  const denied = gateFailureResponse(gate)
  if (denied) return denied

  const ct = req.headers.get('content-type') ?? ''
  let body: unknown
  // JSON callers send the exact schema shape (strict validation catches extra
  // fields); native form submissions build the schema object from FormData.
  if (ct.includes('application/json')) {
    body = await req.json().catch(() => null)
  } else {
    const form = await req.formData().catch(() => new FormData() as never)
    body = { target_id: form.get('target_id'), consent: form.get('consent') }
  }

  const parsed = consentFormSchema.safeParse(body)

  if (!parsed.success) {
    return jsonNoStore(
      { ok: false, detail: 'invalid_input' },
      { status: 400 },
    )
  }

  const result = await setConsentViaRpc(
    parsed.data.target_id,
    parsed.data.consent === 'true',
  )
  return withNoStore(NextResponse.json(result, { status: adminMutationHttpStatus(result) }))
}
