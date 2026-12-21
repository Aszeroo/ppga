import { NextRequest } from 'next/server'

import { rejectCrossOrigin } from '../../../../../lib/authGuard'
import { jsonNoStore, okResultHttpStatus } from '../../../../../lib/apiResponse'
import { editLearnerSchema } from '../../../../../lib/provision/studentAdmin'
import { editLearner, staffGate } from '../../../../../lib/sup/studentAdmin'

/**
 * Teacher/Admin edit: change a learner's display name and login handle
 * (student ID). The caller's role comes from their PROFILE through the
 * session JWT (`staffGate`), never the body; the target's role is re-read
 * from the DB before any write, so a non-learner target is refused with
 * `forbidden_target`. The handle change also updates the synthetic auth email
 * (`<handle>@ppga.local`); a conflict changes nothing. Every success writes
 * exactly one `student_edit` audit row. See lib/sup/studentAdmin.ts for the
 * service-role justification (the same legitimate use as provisioning).
 */
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const crossOrigin = rejectCrossOrigin(req)
  if (crossOrigin) return crossOrigin

  const body = await req.json().catch(() => ({}) as never)
  const parsed = editLearnerSchema.safeParse(body)
  if (!parsed.success) {
    return jsonNoStore({ ok: false, detail: 'invalid_input' }, { status: 400 })
  }

  const gate = await staffGate()
  if (gate.kind !== 'ok') {
    return jsonNoStore(
      { ok: false, detail: gate.kind },
      {
        status:
          gate.kind === 'unauthorized' ? 401 : gate.kind === 'not-configured' ? 503 : 403,
      },
    )
  }

  const result = await editLearner(
    gate.role,
    gate.userId,
    parsed.data.target_id,
    parsed.data.student_id,
    parsed.data.full_name,
  )
  return jsonNoStore(
    { ok: result.ok, detail: result.detail, audit: result.audit },
    { status: okResultHttpStatus(result) },
  )
}
