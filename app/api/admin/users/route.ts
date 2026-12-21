import { NextRequest, NextResponse } from 'next/server'

import { jsonNoStore, withNoStore } from '../../../../lib/apiResponse'
import {
  listUsersViaRpc,
  usersPageSchema,
} from '../../../../lib/sup/admin'
import { callerRoleGate, gateStateResponse } from '../../../../lib/sup/roleGate'
import { adminStateHttpStatus } from '../../../../lib/admin/actionResult'

/**
 * Ticket #6 user list: the admin console's roster, paginated (page-20, ordered
 * by student_id). The RPC's own gate reads the request's JWT so a learner/
 * teacher reaches PostgREST as `permission_denied` — the denial is a RLS/Fn
 * outcome, never a UI-only hide. `force-dive` so `next build` never
 * pre-render someone else's roster snapshot.
 */
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const gate = await callerRoleGate('admin')
  const denied = gateStateResponse(gate)
  if (denied) return denied

  const rawPage = new URL(req.url).searchParams.get('page')
  const pageText = rawPage === null ? '0' : rawPage.trim()
  const parsed = usersPageSchema.safeParse({
    page: /^\d+$/.test(pageText) ? Number(pageText) : NaN,
  })

  if (!parsed.success) {
    return jsonNoStore(
      { status: 'error', detail: 'invalid_input' },
      { status: 400 },
    )
  }

  const state = await listUsersViaRpc(parsed.data.page)
  return withNoStore(NextResponse.json(state, { status: adminStateHttpStatus(state.status) }))
}
