import 'server-only'

import { createSupaSessionClient } from './sessionClient'

import { z } from 'zod'

import { isChapterKey, isChapterTestPhase, type ChapterTestPhase } from '../chapterTest'
import { logUpstreamError, rpcErrorToken } from '../apiErrors'

/**
 * Ticket #74 Chapter pre/post-test server module: the screen state (both
 * banks, the caller's attempt scores, per-question feedback, the local
 * next-chapter unlock) and the submit both run here on the request's user
 * JWT. The browser never reaches the service-role key and never sees the
 * answer key: the read RPC returns prompts + options only, and the submit
 * RPC scores server-side. The pre-test is one attempt; the post-test allows
 * retries. The FIRST post-test score stays the research measure and the BEST
 * score decides the 70% unlock.
 */

export const chapterTestSubmitSchema = z
  .object({
    chapter_key: z.string().refine(isChapterKey, 'chapter key must look like chapter-NN'),
    phase: z.enum(['pre', 'post']),
    language: z.enum(['th', 'en']),
    // The RPC reads `p_answers ->> order_index`; the payload must stay a
    // JSON OBJECT end to end (the #18 seam lesson).
    answers: z.record(z.string(), z.string()).default({}),
  })
  .strict()

export interface ChapterTestQuestion {
  order_index: number
  objective_key: string
  prompt_th: string
  prompt_en: string
  options: Array<{ option_key: string; option_th: string; option_en: string }>
}

export interface ChapterTestFeedback {
  order_index: number
  chosen: string
  correct: boolean
}

export interface ChapterTestPhaseState {
  questions: ChapterTestQuestion[]
  total: number
  attempts: number
  first_score: number | null
  best_score: number | null
  last_score: number | null
  submitted_at: string | null
  feedback: ChapterTestFeedback[]
}

export interface ChapterTestState {
  status: 'ok' | 'empty' | 'error' | 'denied' | 'locked' | 'not-found' | 'not-configured' | 'unauthorized'
  detail?: string
  chapterKey?: string
  courseKey?: string
  title_th?: string
  title_en?: string
  pre?: ChapterTestPhaseState
  post?: ChapterTestPhaseState
  nextChapterKey?: string
  nextUnlocked?: boolean
}

export interface ChapterTestSubmitResult {
  ok: boolean
  detail?: string
  chapterKey?: string
  phase?: ChapterTestPhase
  attemptSeq?: number
  score?: number
  total?: number
  firstScore?: number | null
  bestScore?: number | null
  passed?: boolean
  nextChapterKey?: string
  nextUnlocked?: boolean
  /** Fixed XP granted by this submit (0 on a retry; never score-derived). */
  xpGranted?: number
  /** The chapter badges awarded by this submit (empty on a retry). */
  badgesGranted?: string[]
  feedback?: ChapterTestFeedback[]
}

/** The session client factory (the shipped #8/#15 pattern). Missing env
 * yields null so the page shows "not-configured" instead of crashing. */

function mapError(scope: string, message: string): { status: 'denied' | 'locked' | 'not-found' | 'error'; detail: string } {
  logUpstreamError(scope, message)
  const m = message.toLowerCase()
  if (m.includes('chapter_missing')) return { status: 'not-found', detail: 'chapter_missing' }
  if (m.includes('chapter_locked')) return { status: 'locked', detail: 'chapter_locked' }
  if (m.includes('gate_closed')) return { status: 'denied', detail: 'gate_closed' }
  if (m.includes('chapter_denied')) return { status: 'denied', detail: 'chapter_denied' }
  if (m.includes('permission_denied') || m.includes('row-level security')) {
    return { status: 'denied', detail: 'forbidden' }
  }
  return { status: 'error', detail: 'error' }
}

/**
 * The Chapter test screen state: learner-gated server-side (the RPC speaks
 * `gate_closed`/`chapter_denied`), both banks WITHOUT the key, the caller's
 * attempt scores and the latest per-question feedback. An unknown chapter or
 * a non-active chapter reaches `denied`, never a smuggled bank.
 */
export async function readChapterTestStateViaRpc(chapterKey: string): Promise<ChapterTestState> {
  const sup = await createSupaSessionClient()
  if (!sup) return { status: 'not-configured', detail: 'not-configured' }

  const { data: session } = await sup.auth.getSession()
  if (!session || !session.session) return { status: 'unauthorized', detail: 'unauthorized' }

  if (!isChapterKey(chapterKey))
    return { status: 'denied', detail: 'invalid_target' }

  const { data, error } = await sup.rpc('ppg_chapter_test_state', {
    p_chapter_key: chapterKey,
  } as never)

  if (error) return mapError('chapter test state', error.message)
  if (!data || typeof data !== 'object') return { status: 'empty', detail: 'no chapter state' }

  const row = data as Record<string, unknown>
  const phase = (value: unknown): ChapterTestPhaseState | undefined => {
    if (!value || typeof value !== 'object') return undefined
    return value as ChapterTestPhaseState
  }
  return {
    status: 'ok',
    chapterKey: row.chapter_key as string,
    courseKey: row.course_key as string,
    title_th: row.title_th as string,
    title_en: row.title_en as string,
    pre: phase(row.pre),
    post: phase(row.post),
    nextChapterKey: row.next_chapter_key as string,
    nextUnlocked: row.next_unlocked === true,
  }
}

/**
 * The submit: posts the caller's answers to the definer RPC. The score, the
 * attempt sequence and the 70% pass are all computed server-side; the
 * response carries per-question right/wrong only, never the answer key.
 */
export async function submitChapterTestViaRpc(
  chapterKey: string,
  phase: ChapterTestPhase,
  answers: Record<string, string>,
  language: 'th' | 'en',
): Promise<ChapterTestSubmitResult> {
  const sup = await createSupaSessionClient()
  if (!sup) return { ok: false, detail: 'not-configured' }

  const { data: session } = await sup.auth.getSession()
  if (!session || !session.session) return { ok: false, detail: 'unauthorized' }

  if (!isChapterKey(chapterKey) || !isChapterTestPhase(phase))
    return { ok: false, detail: 'invalid_input' }

  const { data, error } = await sup.rpc('ppg_chapter_test_submit', {
    p_chapter_key: chapterKey,
    p_phase: phase,
    p_language: language,
    p_answers: answers,
  } as never)

  if (error) {
    logUpstreamError('chapter test submit', error.message)
    return {
      ok: false,
      detail:
        rpcErrorToken(error.message, [
          'gate_closed',
          'pre_already_submitted',
          'chapter_missing',
          'chapter_denied',
          'chapter_locked',
          'phase_denied',
          'language_denied',
          'answers_denied',
          'bank_missing',
        ]) ?? 'error',
    }
  }

  if (!data || typeof data !== 'object') {
    logUpstreamError('chapter test submit', 'malformed submit payload')
    return { ok: false, detail: 'error' }
  }
  const row = data as Record<string, unknown>
  return {
    ok: true,
    chapterKey: row.chapter_key as string,
    phase: row.phase as ChapterTestPhase,
    attemptSeq: typeof row.attempt_seq === 'number' ? row.attempt_seq : undefined,
    score: typeof row.score === 'number' ? row.score : undefined,
    total: typeof row.total === 'number' ? row.total : undefined,
    firstScore: typeof row.first_score === 'number' ? row.first_score : null,
    bestScore: typeof row.best_score === 'number' ? row.best_score : null,
    passed: row.passed === true,
    nextChapterKey: row.next_chapter_key as string,
    nextUnlocked: row.next_unlocked === true,
    xpGranted: typeof row.xp_granted === 'number' ? row.xp_granted : 0,
    badgesGranted: Array.isArray(row.badges_granted)
      ? (row.badges_granted as string[])
      : [],
    feedback: Array.isArray(row.feedback) ? (row.feedback as ChapterTestFeedback[]) : [],
  }
}
