import { NextRequest, NextResponse } from 'next/server'
import { rejectCrossOrigin } from '../../../../lib/authGuard'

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
  let body: { target_id?: string | null; consent?: string | null }
  // The console's consent form posts form-encoded (the native submit); the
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
      consent: form.get('consent') as string | null,
    }
  }

  const parsed = consentFormSchema.safeParse({
    target_id: body.target_id ?? undefined,
    consent: body.consent ?? undefined,
  })

  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, detail: 'invalid_input' },
      { status: 400 },
    )
  }

  const result = await setConsentViaRpc(
    parsed.data.target_id,
    parsed.data.consent === 'true',
  )
  return NextResponse.json(result, { status: adminMutationHttpStatus(result) })
}
