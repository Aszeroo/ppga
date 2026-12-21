import 'server-only'

import { createSupaSessionClient } from './sessionClient'
import { jwtSubjectFromAccessToken } from '../sessionIdentity'
import { staffGate } from './studentAdmin'
import { logUpstreamError } from '../apiErrors'
import {
  buildChapterProgress,
  type ChapterAttemptRow,
  type ChapterMeta,
  type MissionCompletionRow,
  type FinalTestResponseRow,
  type FinalTestRetryRow,
  type PhaseProgress,
} from '../chapterProgress'

/**
 * PPGA #86: the CAI loop's read-only table reads. Every read rides the
 * caller's session JWT, so the shipped RLS policies decide the rows: a
 * learner reads only their own chapter attempts, Mission completions and
 * Final Test responses; a teacher/admin reads the cohort (the progress view
 * filters per learner in the pure layer). No service-role key, no write.
 */
export interface ChapterMetaRow {
  module_key: string
  order_index: number
  title_th: string
  title_en: string
  course_key: string
}

export interface LearnerProfileRow {
  id: string
  student_id: string
  full_name: string
  role: string
}

export interface ChapterProgressData {
  status: 'ok' | 'error' | 'not-configured' | 'unauthorized'
  detail?: string
  uid?: string
  attempts?: ChapterAttemptRow[]
  missions?: MissionCompletionRow[]
  responses?: FinalTestResponseRow[]
  retries?: FinalTestRetryRow[]
  modules?: ChapterMetaRow[]
  learners?: LearnerProfileRow[]
}


export interface ChapterProgressReadOptions {
  /** A teacher/admin view filters every read to one learner; the learner's
   * own RLS already scopes the rows. */
  learnerId?: string
  /** The teacher/admin roster view needs the learner list + the Final Test
   * attempt stream (a learner's own state comes from `ppg_final_test_state`). */
  roster?: boolean
  /** The lazy per-learner dialog detail needs the chapter metadata only. */
  modules?: boolean
}

/**
 * Every row the chapter views need, in one call. A failed read returns the
 * error state, never a fabricated empty list; the page speaks the state.
 */
export async function readChapterProgressData(
  opts: ChapterProgressReadOptions = {},
): Promise<ChapterProgressData> {
  const sup = await createSupaSessionClient()
  if (!sup) return { status: 'not-configured', detail: 'not-configured' }

  const { data: session } = await sup.auth.getSession()
  const uid = jwtSubjectFromAccessToken(session?.session?.access_token)
  if (!session || !session.session || !uid) return { status: 'unauthorized', detail: 'unauthorized' }

  let attemptsQuery = sup
    .from('ppg_chapter_test_attempts')
    .select('learner_id, chapter_key, phase, attempt_seq, score, item_count, submitted_at')
    .order('chapter_key', { ascending: true })
    .order('attempt_seq', { ascending: true })
  let missionsQuery = sup
    .from('ppg_module_missions')
    .select('learner_id, module_key, status')
    .order('module_key', { ascending: true })
  if (opts.learnerId) {
    attemptsQuery = attemptsQuery.eq('learner_id', opts.learnerId)
    missionsQuery = missionsQuery.eq('learner_id', opts.learnerId)
  }

  const needsModules = opts.roster === true || opts.modules === true
  // One round-trip wave: every query is independent of the others.
  const [attempts, missions, modules, learners, responses, retries] = await Promise.all([
    attemptsQuery,
    missionsQuery,
    needsModules
      ? sup
        .from('ppg_modules')
        .select('module_key, order_index, title_th, title_en, course_key')
        .like('module_key', 'chapter-%')
        .order('order_index', { ascending: true })
      : Promise.resolve(null),
    opts.roster
      ? sup
        .from('ppg_profiles')
        .select('id, student_id, full_name, role')
        .eq('role', 'learner')
        .order('student_id', { ascending: true })
      : Promise.resolve(null),
    opts.roster
      ? sup
        .from('ppg_posttest_responses')
        .select('learner_id, instrument_version, score, submitted_at')
      : Promise.resolve(null),
    opts.roster
      ? sup
        .from('ppg_posttest_retry_attempts')
        .select('learner_id, attempt_no, score, submitted_at')
      : Promise.resolve(null),
  ])

  for (const q of [attempts, missions, modules, learners, responses, retries]) {
    if (q && q.error) {
      logUpstreamError('chapter progress read', q.error.message)
      return { status: 'error', detail: 'error' }
    }
  }

  const result: ChapterProgressData = {
    status: 'ok',
    uid,
    attempts: (attempts.data ?? []) as ChapterAttemptRow[],
    missions: (missions.data ?? []) as MissionCompletionRow[],
  }

  if (needsModules) {
    result.modules = (modules?.data ?? []) as ChapterMetaRow[]
  }
  if (opts.roster) {
    result.learners = (learners?.data ?? []) as LearnerProfileRow[]
    result.responses = (responses?.data ?? []) as FinalTestResponseRow[]
    result.retries = (retries?.data ?? []) as FinalTestRetryRow[]
  }

  return result
}

export interface LearnerChapterDetailPhase {
  submitted: boolean
  best_score: number | null
  item_count: number
  passed: boolean
}

export interface LearnerChapterDetailChapter {
  chapter_key: string
  order_index: number
  title_th: string
  title_en: string
  pre: LearnerChapterDetailPhase
  post: LearnerChapterDetailPhase
  mission_complete: boolean
}

export interface LearnerChapterProgressDetail {
  status: 'ok' | 'error' | 'not-found' | 'not-configured' | 'denied' | 'unauthorized'
  detail?: string
  chapters?: LearnerChapterDetailChapter[]
}

function phaseDetail(phase: PhaseProgress): LearnerChapterDetailPhase {
  return {
    submitted: phase.submitted,
    best_score: phase.best_score,
    item_count: phase.item_count,
    passed: phase.passed,
  }
}

/**
 * TEACH-01: the per-learner chapter detail the dialog fetches only on open.
 * Staff-only (profile role gate through the session JWT), and the target must
 * be a learner. No detail table rides the initial /teacher/progress HTML.
 */
export async function readLearnerChapterProgress(
  learnerId: string,
): Promise<LearnerChapterProgressDetail> {
  const gate = await staffGate()
  if (gate.kind !== 'ok') {
    return { status: gate.kind === 'not-configured' ? 'not-configured' : gate.kind }
  }
  const sup = await createSupaSessionClient()
  if (!sup) return { status: 'not-configured' }

  const { data: target, error: targetError } = await sup
    .from('ppg_profiles')
    .select('id')
    .eq('id', learnerId)
    .eq('role', 'learner')
    .limit(1)
  if (targetError) {
    logUpstreamError('chapter progress target read', targetError.message)
    return { status: 'error', detail: 'error' }
  }
  if (!target || target.length === 0) return { status: 'not-found' }

  const data = await readChapterProgressData({ learnerId, modules: true })
  if (data.status !== 'ok') return { status: data.status, detail: data.detail }

  const chaptersMeta: ChapterMeta[] = (data.modules ?? []).map((module) => ({
    chapter_key: module.module_key,
    order_index: module.order_index,
    title_th: module.title_th,
    title_en: module.title_en,
    open: true,
  }))
  const chapters = buildChapterProgress(
    learnerId,
    chaptersMeta,
    data.attempts ?? [],
    data.missions ?? [],
  )
  return {
    status: 'ok',
    chapters: chapters.map((chapter) => ({
      chapter_key: chapter.chapter_key,
      order_index: chapter.order_index,
      title_th: chapter.title_th,
      title_en: chapter.title_en,
      pre: phaseDetail(chapter.pre),
      post: phaseDetail(chapter.post),
      mission_complete: chapter.mission_complete,
    })),
  }
}
