import { NextRequest } from 'next/server'

import { rejectCrossOrigin } from '../../../../../lib/authGuard'
import { jsonNoStore, okResultHttpStatus } from '../../../../../lib/apiResponse'
import { targetLearnerSchema } from '../../../../../lib/provision/studentAdmin'
import { deleteLearner, staffGate } from '../../../../../lib/sup/studentAdmin'

/**
 * Teacher/Admin delete: permanently remove a learner's auth user. The
 * profile and every answer/XP/award row cascade from `auth.users` (the
 * dialog states this plainly). The caller must be staff by their session JWT
 * profile, and the target must be a `learner` — a staff account is never
 * deletable here. Every success writes one `student_delete` audit row.
 */
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const crossOrigin = rejectCrossOrigin(req)
  if (crossOrigin) return crossOrigin

  const body = await req.json().catch(() => ({}) as never)
  const parsed = targetLearnerSchema.safeParse(body)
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

  const result = await deleteLearner(
    gate.role,
    gate.userId,
    parsed.data.target_id,
  )
  return jsonNoStore(
    { ok: result.ok, detail: result.detail, audit: result.audit },
    { status: okResultHttpStatus(result) },
  )
}
