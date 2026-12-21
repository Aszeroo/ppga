import 'server-only'

import { createSupaSessionClient } from './sessionClient'

import { isLessonKey } from '../contentKeys'
import type { LessonStepRow } from '../lessonSteps'
import { logUpstreamError, rpcErrorToken } from '../apiErrors'

/**
 * PPGA #75 CAI lesson-step server module: the read (steps a SEE-ABLE Lesson
 * shows) and the formative mini-check grade. Both run on the request's own
 * user JWT; the browser never reaches the service-role key and never sees
 * the answer key. The read RPC projects prompts + options only; the grade
 * RPC compares server-side and returns correctness + explanation only.
 *
 * This module deliberately does not touch `lib/sup/xp.ts` or the Self-Check
 * submit path: a mini-check is formative, so it cannot gate progression or
 * award XP.
 */

export type LessonStepsStatus =
  | 'ok'
  | 'empty'
  | 'error'
  | 'denied'
  | 'not-configured'
  | 'unauthorized'

export interface LessonStepsState {
  status: LessonStepsStatus
  detail?: string
  steps?: LessonStepRow[]
}

export interface MiniCheckGradeState {
  ok: boolean
  detail?: string
  correct?: boolean
  explanation_th?: string
  explanation_en?: string
}


/**
 * The step read: the caller's JWT decides visibility in the definer RPC
 * (published + gate + module open for a learner; every row for
 * teacher/admin). A locked/draft Lesson returns `[]` server-side; the page
 * then falls back to the legacy prose adapter.
 */
export async function readLessonStepsViaRpc(lessonKey: string): Promise<LessonStepsState> {
  const sup = await createSupaSessionClient()
  if (!sup) return { status: 'not-configured', detail: 'not-configured' }

  const { data: session } = await sup.auth.getSession()
  if (!session || !session.session) return { status: 'unauthorized', detail: 'unauthorized' }

  if (!isLessonKey(lessonKey))
    return { status: 'denied', detail: 'invalid_input' }

  const { data, error } = await sup.rpc('ppg_lesson_steps', {
    p_lesson_key: lessonKey,
  } as never)

  if (error) {
    logUpstreamError('lesson steps read', error.message)
    if (rpcErrorToken(error.message, []) === 'forbidden')
      return { status: 'denied', detail: 'forbidden' }
    return { status: 'error', detail: 'error' }
  }

  if (!data || !Array.isArray(data) || data.length === 0)
    return { status: 'empty', detail: 'no step rows (the lesson is locked, unseen, or legacy)' }
  return { status: 'ok', steps: data as LessonStepRow[] }
}

/**
 * Grade one mini-check: the RPC compares the chosen option server-side and
 * returns correctness + the bilingual explanation. Nothing is written by
 * this call (no attempt, no XP, no unlock), and no `is_correct`/answer-key
 * field is ever returned.
 */
export async function gradeMiniCheckViaRpc(
  lessonKey: string,
  orderIndex: number,
  optionKey: string,
): Promise<MiniCheckGradeState> {
  const sup = await createSupaSessionClient()
  if (!sup) return { ok: false, detail: 'not-configured' }

  const { data: session } = await sup.auth.getSession()
  if (!session || !session.session) return { ok: false, detail: 'unauthorized' }

  if (!isLessonKey(lessonKey)) return { ok: false, detail: 'invalid_input' }
  if (!Number.isInteger(orderIndex) || orderIndex < 1 || orderIndex > 20)
    return { ok: false, detail: 'invalid_input' }
  if (!/^[a-d]$/.test(optionKey)) return { ok: false, detail: 'invalid_input' }

  const { data, error } = await sup.rpc('ppg_grade_mini_check', {
    p_lesson_key: lessonKey,
    p_order_index: orderIndex,
    p_option_key: optionKey,
  } as never)

  if (error) {
    logUpstreamError('lesson mini-check grade', error.message)
    return {
      ok: false,
      detail: rpcErrorToken(error.message, ['check_not_found', 'option_not_found']) ?? 'error',
    }
  }

  if (!data || typeof data !== 'object') {
    logUpstreamError('lesson mini-check grade', 'malformed grade payload')
    return { ok: false, detail: 'error' }
  }
  const row = data as Record<string, unknown>
  return {
    ok: true,
    correct: row.correct === true,
    explanation_th: typeof row.explanation_th === 'string' ? row.explanation_th : undefined,
    explanation_en: typeof row.explanation_en === 'string' ? row.explanation_en : undefined,
  }
}
