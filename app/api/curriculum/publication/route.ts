import { NextRequest, NextResponse } from 'next/server'
import { rejectCrossOrigin } from '../../../../lib/authGuard'
import { jsonNoStore, withNoStore } from '../../../../lib/apiResponse'

import {
  contentKeySchema,
  publicationStateSchema,
  togglePublicationViaRpc,
} from '../../../../lib/sup/curriculum'
import { callerRoleGate, gateFailureResponse } from '../../../../lib/sup/roleGate'
import { adminMutationHttpStatus } from '../../../../lib/admin/actionResult'

import { z } from 'zod'

/**
 * Ticket #9 publication toggle: the admin console toggles a module/lesson's
 * publication state (draft/published/archived) through the
 * `ppg_set_publication` RPC — one call, one module/lesson UPDATE + exactly
 * one audit INSERT, same transaction. The function's gate reads the
 * request's JWT so a learner/teacher smuggle the POST as
 * `permission_denied` (never a silently-0-row UPDATE). The state takes
 * effect immediately for the next request: the visibility policies + the
 * map/lesson RPCs speak at the request's JWT, not a cache. `force-dynamic`
 * so `next build` never pre-render a POST.
 */
export const dynamic = 'force-dynamic'

const publicationFormSchema = z
  .object({
    target_key: contentKeySchema,
    new_state: publicationStateSchema,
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
    body = { target_key: form.get('target_key'), new_state: form.get('new_state') }
  }

  const parsed = publicationFormSchema.safeParse(body)

  if (!parsed.success) {
    return jsonNoStore(
      { ok: false, detail: 'invalid_input' },
      { status: 400 },
    )
  }

  const result = await togglePublicationViaRpc(
    parsed.data.target_key,
    parsed.data.new_state,
  )
  return withNoStore(NextResponse.json(result, { status: adminMutationHttpStatus(result) }))
}
