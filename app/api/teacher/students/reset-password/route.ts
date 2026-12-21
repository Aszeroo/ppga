import { NextRequest } from 'next/server'

import { rejectCrossOrigin } from '../../../../../lib/authGuard'
import { jsonNoStore, okResultHttpStatus } from '../../../../../lib/apiResponse'
import { targetLearnerSchema } from '../../../../../lib/provision/studentAdmin'
import { resetLearnerPassword, staffGate } from '../../../../../lib/sup/studentAdmin'

/**
 * Teacher/Admin reset: set a fresh one-time temp password + the DB
 * `must_change_password` flag so the learner's next login lands on
 * /change-password. The caller role comes from the session JWT profile; the
 * target must be a `learner`. The temp password rides this response ONLY —
 * never the audit stream — and every success writes one audit row.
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

  const result = await resetLearnerPassword(
    gate.role,
    gate.userId,
    parsed.data.target_id,
  )
  return jsonNoStore(
    {
      ok: result.ok,
      detail: result.detail,
      audit: result.audit,
      sessions_revoked: result.sessions_revoked,
      // Shown once in the UI; only on a successful reset.
      ...(result.ok && result.temp_password ? { temp_password: result.temp_password } : {}),
    },
    { status: okResultHttpStatus(result) },
  )
}
