import { NextRequest, NextResponse } from 'next/server'

import { jsonNoStore, withNoStore } from '../../../../lib/apiResponse'
import {
  readAuditViaTable,
} from '../../../../lib/sup/admin'
import { callerRoleGate, gateStateResponse } from '../../../../lib/sup/roleGate'
import { adminStateHttpStatus } from '../../../../lib/admin/actionResult'
import { auditQuerySchema } from '../../../../lib/admin/query'

/**
 * Ticket #6 audit read: the console's audit stream, latest first, admin-only
 * at the DATABASE's level — the `ppg_audit_events_select` policy grants SELECT
 * to an admin alone; a teacher/learner reaches `permission denied for table`
 * at RLS, never a UI-only hide. The stream is append-only: the table grants
 * no UPDATE/DELETE policy, so every later operation (this ticket's role
 * changes; later provisioning/overrides/exports) rides the INSERT path.
 * `force-dynamic` so `next build` never pre-render someone else's audit log.
 */
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const gate = await callerRoleGate('admin')
  const denied = gateStateResponse(gate)
  if (denied) return denied

  const rawLimit = new URL(req.url).searchParams.get('limit')
  const parsed = auditQuerySchema.safeParse({ limit: rawLimit })
  if (!parsed.success) {
    return jsonNoStore({ status: 'error', detail: 'invalid_input' }, { status: 400 })
  }

  const state = await readAuditViaTable(parsed.data.limit)
  return withNoStore(NextResponse.json(state, { status: adminStateHttpStatus(state.status) }))
}
