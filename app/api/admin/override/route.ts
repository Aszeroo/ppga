import { NextRequest, NextResponse } from 'next/server'
import { rejectCrossOrigin } from '../../../../lib/authGuard'

import {
  uuidSchema,
  unlockOverrideViaRpc,
} from '../../../../lib/sup/admin'
import { callerRoleGate, gateFailureResponse } from '../../../../lib/sup/roleGate'
import { adminMutationHttpStatus } from '../../../../lib/admin/actionResult'

import { z } from 'zod'

/**
 * Ticket #8 unlock-override: the admin console unlocks ONE learner past the
 * gate for an exception through the `ppg_prettest_unlock_override` RPC —
 * one call, one profile UPDATE + exactly one audit INSERT (every override
 * is audited, ADR-0002). The function's gate reads the request's JWT so a
 * learner/teacher smuggle the POST as `permission_denied`, never a
 * silently-0-row UPDATE. The gate function speaks the new flag; the
 * learner may now read gated content at the RLS level (the placeholder's
 * own policy). `force-dynamic` so `next build` never pre-render a POST.
 */
export const dynamic = 'force-dynamic'

const overrideFormSchema = z
  .object({
    target_id: uuidSchema,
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
  let body: { target_id?: string | null }
  // The console's override form posts form-encoded (the native submit); the
  // later export UIs may post JSON; both ride the same RPC gate.
  if (ct.includes('application/json')) {
    const raw = await req.json().catch(() => null)
    body = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as typeof body) : {}
  } else {
    const form = await req
      .formData()
      .catch(() => new FormData() as never)
    body = {
      target_id: form.get('target_id') as string | null,
    }
  }

  const parsed = overrideFormSchema.safeParse({
    target_id: body.target_id ?? undefined,
  })

  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, detail: 'invalid_input' },
      { status: 400 },
    )
  }

  const result = await unlockOverrideViaRpc(parsed.data.target_id)
  return NextResponse.json(result, { status: adminMutationHttpStatus(result) })
}
