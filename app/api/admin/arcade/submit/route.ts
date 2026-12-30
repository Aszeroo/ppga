import { NextRequest } from 'next/server'

import { rejectCrossOrigin } from '../../../../../lib/authGuard'
import { jsonNoStore } from '../../../../../lib/apiResponse'
import { z } from '../../../../../lib/zodSafe'
import {
  GAME_MAX_ANSWER_KEYS,
  GAME_MAX_ANSWER_LENGTH,
  hasGameAnswerControlChars,
  type GameSubmitError,
  type GameSubmitResult,
} from '../../../../../lib/games'
import { adminSubmitGame } from '../../../../../lib/sup/games'
import { callerRoleGate, gateFailureResponse } from '../../../../../lib/sup/roleGate'

/**
 * Learning Arcade admin preview submit route.
 *
 * Admin-only counterpart to `POST /api/games/submit` for previewing draft and
 * published games before publication. Runs the shared admin role gate,
 * rejects foreign Origins, requires a JSON content-type, validates the same
 * strict body shape as the learner submit route and calls
 * `ppg_game_admin_submit` on the caller's own JWT. The RPC scores/feeds back
 * identically to `ppg_game_submit` but is read-only: no attempts, XP ledger or
 * reward writes. Stable status tokens map to HTTP statuses; upstream errors
 * are logged server-side and never returned raw.
 */
export const dynamic = 'force-dynamic'

const answersSchema = z
  .record(z.string(), z.string().min(1).max(GAME_MAX_ANSWER_LENGTH))
  .refine((answers) => Object.keys(answers).length <= GAME_MAX_ANSWER_KEYS, {
    message: 'too_many_answers',
  })
  .refine((answers) => Object.keys(answers).every((key) => /^\d+$/.test(key)), {
    message: 'invalid_answer_key',
  })
  .refine((answers) => Object.values(answers).every((value) => value.trim().length > 0), {
    message: 'blank_answer',
  })
  .refine(
    (answers) => Object.values(answers).every((value) => !hasGameAnswerControlChars(value)),
    { message: 'invalid_answer_format' },
  )

const bodySchema = z
  .object({
    game_key: z.string().regex(/^[a-z0-9][a-z0-9-]{2,63}$/),
    answers: answersSchema,
    mode: z.enum(['practice', 'challenge']).optional(),
    duration_ms: z.number().int().min(0).max(2147483647).nullable().optional(),
  })
  .strict()

function failureHttpStatus(result: GameSubmitError): number {
  if (result.status === 'invalid_input') return 400
  if (result.status === 'unauthorized') return 401
  if (result.status === 'denied') return 403
  if (result.status === 'not_found') return 404
  if (result.status === 'conflict') return 409
  if (result.status === 'too_many_requests') return 429
  if (result.status === 'not-configured') return 503
  if (result.detail === 'conflict' || result.detail === 'already_submitted') return 409
  if (result.detail === 'rate_limited' || result.detail === 'too_many_requests') return 429
  return 500
}

export async function POST(req: NextRequest) {
  const crossOrigin = rejectCrossOrigin(req)
  if (crossOrigin) return crossOrigin

  const gate = await callerRoleGate('admin')
  const denied = gateFailureResponse(gate)
  if (denied) return denied

  const mediaType = (req.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
  if (mediaType !== 'application/json') {
    return jsonNoStore({ ok: false, detail: 'unsupported_media_type' }, { status: 415 })
  }

  const raw = await req.json().catch(() => null)
  const parsed = bodySchema.safeParse(raw)
  if (!parsed.success) {
    return jsonNoStore({ ok: false, detail: 'invalid_input' }, { status: 400 })
  }

  const durationMs = parsed.data.duration_ms
  const result: GameSubmitResult = await adminSubmitGame({
    gameKey: parsed.data.game_key,
    answers: parsed.data.answers,
    mode: parsed.data.mode,
    durationMs: durationMs ?? null,
  })

  if (!result.ok) {
    return jsonNoStore({ ok: false, detail: result.detail }, { status: failureHttpStatus(result) })
  }

  return jsonNoStore(result, { status: 200 })
}
