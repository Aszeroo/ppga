import { NextRequest } from 'next/server'

import { rejectCrossOrigin } from '../../../../lib/authGuard'
import { jsonNoStore } from '../../../../lib/apiResponse'
import { z } from '../../../../lib/zodSafe'
import {
  GAME_MAX_ANSWER_KEYS,
  GAME_MAX_ANSWER_LENGTH,
  hasGameAnswerControlChars,
  type GameCheckError,
  type GameCheckResult,
} from '../../../../lib/games'
import { checkGameItem } from '../../../../lib/sup/games'

/**
 * Learning Arcade immediate check route (Phase 3 Game Feel backend).
 *
 * The browser posts one game item's canonical answer; the database RPC
 * re-checks the active learner + content gate + publication state + answer
 * syntax and returns whether the item is correct plus its canonical answer and
 * Thai explanation. The call is read-only: no attempt or XP row is written.
 * The route only rejects foreign Origins, validates the request shape and maps
 * stable status tokens to HTTP statuses. No raw upstream error reaches the
 * client.
 */
export const dynamic = 'force-dynamic'

const bodySchema = z
  .object({
    game_key: z.string().regex(/^[a-z0-9][a-z0-9-]{2,63}$/),
    order_index: z.number().int().min(1).max(GAME_MAX_ANSWER_KEYS),
    answer: z
      .string()
      .min(1)
      .max(GAME_MAX_ANSWER_LENGTH)
      .refine((value) => value.trim().length > 0, { message: 'blank_answer' })
      .refine((value) => !hasGameAnswerControlChars(value), {
        message: 'invalid_answer_format',
      }),
  })
  .strict()

function failureHttpStatus(result: GameCheckError): number {
  if (result.status === 'invalid_input') return 400
  if (result.status === 'unauthorized') return 401
  if (result.status === 'denied') return 403
  if (result.status === 'not_found') return 404
  if (result.status === 'not-configured') return 503
  return 500
}

export async function POST(req: NextRequest) {
  const crossOrigin = rejectCrossOrigin(req)
  if (crossOrigin) return crossOrigin

  const mediaType = (req.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
  if (mediaType !== 'application/json') {
    return jsonNoStore({ ok: false, detail: 'unsupported_media_type' }, { status: 415 })
  }

  const raw = await req.json().catch(() => null)
  const parsed = bodySchema.safeParse(raw)
  if (!parsed.success) {
    return jsonNoStore({ ok: false, detail: 'invalid_input' }, { status: 400 })
  }

  const result: GameCheckResult = await checkGameItem({
    gameKey: parsed.data.game_key,
    orderIndex: parsed.data.order_index,
    answer: parsed.data.answer,
  })

  if (!result.ok) {
    return jsonNoStore({ ok: false, detail: result.detail }, { status: failureHttpStatus(result) })
  }

  return jsonNoStore(result, { status: 200 })
}
