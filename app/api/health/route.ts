import { NextResponse } from 'next/server'

import { PUBLIC_NO_STORE, withNoStore } from '../../../lib/apiResponse'
import { checkDatabaseConnectivity } from '../../../lib/sup/health'

/**
 * The result is a live Postgres probe, never a build-time snapshot —
 * `force-dynamic` so `next build` does not pre-render this GET and the
 * deployment then serves the frozen status for every request.
 */
export const dynamic = 'force-dynamic'
/** Keep the probe next to the database where the plan allows it. */
export const preferredRegion = 'sin1'

export async function GET() {
  const result = await checkDatabaseConnectivity()
  return withNoStore(
    NextResponse.json({ status: result.status, detail: result.detail }),
    PUBLIC_NO_STORE,
  )
}