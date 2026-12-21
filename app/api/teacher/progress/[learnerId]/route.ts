import { NextRequest } from 'next/server'

import { jsonNoStore } from '../../../../../lib/apiResponse'
import { readLearnerChapterProgress } from '../../../../../lib/sup/chapterProgress'

/**
 * TEACH-01: lazy per-learner chapter detail for the teacher progress dialog.
 * The initial page ships only compact card summaries; opening a learner
 * dialog fetches its nine chapter rows from here. Staff-only through
 * `readLearnerChapterProgress` (profile role from the session JWT; target must
 * be a learner), and every read rides the caller's session JWT.
 */
export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ learnerId: string }> },
) {
  const { learnerId } = await params
  if (!UUID.test(learnerId)) {
    return jsonNoStore({ ok: false, code: 'invalid_learner' }, { status: 400 })
  }

  const result = await readLearnerChapterProgress(learnerId)
  if (result.status === 'ok') {
    return jsonNoStore({ ok: true, chapters: result.chapters ?? [] })
  }

  const status =
    result.status === 'unauthorized'
      ? 401
      : result.status === 'denied'
        ? 403
        : result.status === 'not-found'
          ? 404
          : result.status === 'not-configured'
            ? 503
            : 500
  return jsonNoStore({ ok: false, code: result.status }, { status })
}
