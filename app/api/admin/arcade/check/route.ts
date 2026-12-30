import { NextRequest } from 'next/server'

import { getClientIp, rejectCrossOrigin } from '../../../../../lib/authGuard'
import { jsonNoStore } from '../../../../../lib/apiResponse'
import {
  consumeGameCheckQuota,
  getGameCheckLimiter,
} from '../../../../../lib/gameCheckLimit'
import { z } from '../../../../../lib/zodSafe'
import {
  GAME_MAX_ANSWER_KEYS,
  GAME_MAX_ANSWER_LENGTH,
  hasGameAnswerControlChars,
  type GameCheckError,
  type GameCheckResult,
} from '../../../../../lib/games'
import { adminCheckGameItem } from '../../../../../lib/sup/games'
import { callerRoleGate, gateFailureResponse } from '../../../../../lib/sup/roleGate'

/**
 * Learning Arcade admin preview immediate check route.
 *
 * Admin-only counterpart to `POST /api/games/check` for previewing draft and
 * published games before publication. The route runs the shared admin role
 * gate (`callerRoleGate('admin')`), rejects foreign Origins, applies the
 * per-IP fixed-window check throttle (same limiter/env config as the learner
 * check route, its own bucket), requires a JSON content-type, validates the
 * strict body shape and calls `ppg_game_admin_check_item` on the caller's own
 * JWT. The RPC is read-only (no attempt/XP writes) and reveals only the
 * submitted item's canonical answer and Thai explanation to an admin. Stable
 * status tokens map to HTTP statuses; upstream errors are logged server-side
 * and never returned raw. No Cache-Control public caching.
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

function adminCheckThrottleKey(clientIp: string): string {
  return `admin-arcade-check:ip:${clientIp}`
}

export async function POST(req: NextRequest) {
  const crossOrigin = rejectCrossOrigin(req)
  if (crossOrigin) return crossOrigin

  const gate = await callerRoleGate('admin')
  const denied = gateFailureResponse(gate)
  if (denied) return denied

  // Cheap per-IP fixed-window throttle before body parsing and the read-only
  // RPC. Gate denials and cross-origin rejections do not consume a slot.
  const quota = consumeGameCheckQuota(
    getGameCheckLimiter(),
    adminCheckThrottleKey(getClientIp(req)),
  )
  if (!quota.allowed) {
    return jsonNoStore(
      { ok: false, detail: 'rate_limited' },
      {
        status: 429,
        headers: {
          'Retry-After': String(Math.max(1, Math.ceil(quota.retryAfterSeconds))),
        },
      },
    )
  }

  const mediaType = (req.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
  if (mediaType !== 'application/json') {
    return jsonNoStore({ ok: false, detail: 'unsupported_media_type' }, { status: 415 })
  }

  const raw = await req.json().catch(() => null)
  const parsed = bodySchema.safeParse(raw)
  if (!parsed.success) {
    return jsonNoStore({ ok: false, detail: 'invalid_input' }, { status: 400 })
  }

  const result: GameCheckResult = await adminCheckGameItem({
    gameKey: parsed.data.game_key,
    orderIndex: parsed.data.order_index,
    answer: parsed.data.answer,
  })

  if (!result.ok) {
    return jsonNoStore({ ok: false, detail: result.detail }, { status: failureHttpStatus(result) })
  }

  return jsonNoStore(result, { status: 200 })
}
