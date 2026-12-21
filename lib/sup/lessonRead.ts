import 'server-only'

import { createSupaSessionClient } from './sessionClient'

import { isLessonKey, lessonModuleKey } from '../contentKeys'
import { jwtSubjectFromAccessToken } from '../sessionIdentity'
import { aggregatePhase, type ChapterAttemptRow } from '../chapterProgress'
import { isLessonReadCompleted } from '../lessonRead'
import { logUpstreamError } from '../apiErrors'

/**
 * PPGA #141 lesson read claim server read/write.
 *
 * `readOwnLessonReadAward` is the revisit read: the caller's OWN ledger row
 * (the `ppg_xp_ledger_select` policy limits it to the caller) for this
 * lesson. `claimLessonReadViaRpc` calls the database's definer; the RPC
 * re-checks the lesson's visibility, so a closed gate or a locked lesson is
 * denied there, never merely hidden in the UI.
 */

export interface LessonReadClaimResult {
  status: 'ok' | 'already' | 'denied' | 'unauthorized' | 'not-configured' | 'error'
  detail?: string
  awarded?: boolean
  amount?: number
  total?: number
}

export async function readOwnLessonReadAward(lessonKey: string): Promise<boolean> {
  if (!isLessonKey(lessonKey)) return false

  const sup = await createSupaSessionClient()
  if (!sup) return false

  const { data: session } = await sup.auth.getSession()
  const uid = jwtSubjectFromAccessToken(session?.session?.access_token)
  if (!uid) return false

  const { data, error } = await sup
    .from('ppg_xp_ledger')
    .select('event_ref')
    .eq('learner_id', uid)
    .eq('event_type', 'lesson_read')
    .eq('event_ref', lessonKey)
    .limit(1)

  if (error) {
    logUpstreamError('lesson read award', error.message)
    return false
  }
  return Array.isArray(data) && data.length > 0
}

type OwnedSessionClient = NonNullable<Awaited<ReturnType<typeof createSupaSessionClient>>>

/**
 * LEARN-05 (D2): whether the lesson belongs to a completed chapter/module.
 * A chapter counts as completed when its post-test passed (the 70% rule over
 * the caller's own attempt rows, or the `chapter_posttest_pass` ledger row);
 * a legacy module counts as completed when its own Mission row is `complete`.
 * Read-only, caller's JWT + RLS — no schema change and no backfill.
 */
async function readLessonCompletionRecorded(
  sup: OwnedSessionClient,
  uid: string,
  moduleKey: string,
): Promise<{ status: 'ok'; completed: boolean } | { status: 'error'; detail: string }> {
  if (/^chapter-\d{2}$/.test(moduleKey)) {
    const [reward, attempts] = await Promise.all([
      sup
        .from('ppg_xp_ledger')
        .select('event_type, event_ref')
        .eq('learner_id', uid)
        .in('event_type', ['chapter_posttest_pass', 'final_test_pass']),
      sup
        .from('ppg_chapter_test_attempts')
        .select('learner_id, chapter_key, phase, attempt_seq, score, item_count, submitted_at')
        .eq('learner_id', uid)
        .eq('chapter_key', moduleKey)
        .eq('phase', 'post'),
    ])
    if (reward.error) {
      logUpstreamError('lesson read completion reward', reward.error.message)
      return { status: 'error', detail: 'error' }
    }
    if (attempts.error) {
      logUpstreamError('lesson read completion attempts', attempts.error.message)
      return { status: 'error', detail: 'error' }
    }
    const rewardRows = (reward.data ?? []) as Array<{ event_type: string; event_ref: string }>
    const post = aggregatePhase((attempts.data ?? []) as ChapterAttemptRow[], 'post')
    return {
      status: 'ok',
      completed: isLessonReadCompleted({
        moduleKey,
        chapterPostPassed: post.passed,
        chapterRewardRecorded: rewardRows.some(
          (row) => row.event_type === 'chapter_posttest_pass' && row.event_ref === moduleKey,
        ),
        moduleMissionComplete: false,
        courseCompleted: rewardRows.some(
          (row) => row.event_type === 'final_test_pass' && row.event_ref === 'final-test',
        ),
      }),
    }
  }
  const [mission, finalTest] = await Promise.all([
    sup
      .from('ppg_module_missions')
      .select('module_key, status')
      .eq('learner_id', uid)
      .eq('module_key', moduleKey)
      .eq('status', 'complete')
      .limit(1),
    sup
      .from('ppg_xp_ledger')
      .select('event_ref')
      .eq('learner_id', uid)
      .eq('event_type', 'final_test_pass')
      .eq('event_ref', 'final-test')
      .limit(1),
  ])
  if (mission.error) {
    logUpstreamError('lesson read completion mission', mission.error.message)
    return { status: 'error', detail: 'error' }
  }
  if (finalTest.error) {
    logUpstreamError('lesson read completion final test', finalTest.error.message)
    return { status: 'error', detail: 'error' }
  }
  return {
    status: 'ok',
    completed: isLessonReadCompleted({
      moduleKey,
      chapterPostPassed: false,
      chapterRewardRecorded: false,
      moduleMissionComplete: Array.isArray(mission.data) && mission.data.length > 0,
      courseCompleted: Array.isArray(finalTest.data) && finalTest.data.length > 0,
    }),
  }
}

export async function claimLessonReadViaRpc(lessonKey: string): Promise<LessonReadClaimResult> {
  if (!isLessonKey(lessonKey))
    return { status: 'denied', detail: 'invalid_lesson_key' }

  const sup = await createSupaSessionClient()
  if (!sup) return { status: 'not-configured', detail: 'not-configured' }

  const { data: session } = await sup.auth.getSession()
  const uid = jwtSubjectFromAccessToken(session?.session?.access_token)
  if (!session?.session || !uid) return { status: 'unauthorized', detail: 'unauthorized' }

  // LEARN-05 (D2): an existing ledger row stays idempotent (the RPC answers
  // already=true); a NEW claim is closed once the lesson's chapter/module is
  // completed — no retroactive +20 XP. In-progress learners still claim.
  const prior = await sup
    .from('ppg_xp_ledger')
    .select('event_ref')
    .eq('learner_id', uid)
    .eq('event_type', 'lesson_read')
    .eq('event_ref', lessonKey)
    .limit(1)
  if (prior.error) {
    logUpstreamError('lesson read prior award', prior.error.message)
    return { status: 'error', detail: 'error' }
  }
  const alreadyRecorded = Array.isArray(prior.data) && prior.data.length > 0
  const moduleKey = lessonModuleKey(lessonKey)
  if (!alreadyRecorded && moduleKey) {
    const completion = await readLessonCompletionRecorded(sup, uid, moduleKey)
    if (completion.status === 'error') return { status: 'error', detail: 'error' }
    if (completion.completed) {
      return { status: 'denied', detail: 'lesson_completed' }
    }
  }

  const { data, error } = await sup.rpc(
    'ppg_mark_lesson_read',
    { p_lesson_key: lessonKey } as never,
  )

  if (error) {
    logUpstreamError('lesson read claim', error.message)
    const message = error.message.toLowerCase()
    if (message.includes('lesson_completed')) return { status: 'denied', detail: 'lesson_completed' }
    if (message.includes('gate_closed')) return { status: 'denied', detail: 'gate_closed' }
    if (message.includes('lesson_not_visible')) return { status: 'denied', detail: 'lesson_not_visible' }
    if (message.includes('lesson_denied')) return { status: 'denied', detail: 'lesson_denied' }
    if (message.includes('permission_denied')) return { status: 'denied', detail: 'forbidden' }
    return { status: 'error', detail: 'error' }
  }

  const payload = (data ?? {}) as {
    awarded?: boolean
    already?: boolean
    amount?: number
    total?: number
  }
  if (payload.awarded === true) {
    return { status: 'ok', awarded: true, amount: payload.amount ?? 20, total: payload.total }
  }
  if (payload.already === true) {
    return { status: 'already', awarded: false, amount: 0, total: payload.total }
  }
  logUpstreamError('lesson read claim', 'unexpected claim payload')
  return { status: 'error', detail: 'error' }
}
