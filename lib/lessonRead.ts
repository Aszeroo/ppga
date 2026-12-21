/**
 * PPGA #141 lesson read claim: pure state logic.
 *
 * The player starts in `awarded` when the server already found the caller's
 * `lesson_read` ledger row for this lesson (`readAwarded`), so a revisit shows
 * "already claimed" without a click. A claim click moves idle -> pending ->
 * awarded | already | error. Nothing here writes; the route's RPC is the
 * authority and the state only reflects its answer.
 */

export type LessonReadClaimState = 'awarded' | 'pending' | 'idle' | 'already' | 'error'

/**
 * LEARN-05 (decision D2): whether the player may offer the +20 read claim.
 * A completed lesson closes the claim without touching the ledger: no
 * retroactive XP is backfilled, while an existing ledger row stays "already
 * claimed" (idempotent) and an in-progress learner keeps the normal claim.
 */
export type LessonReadPolicy = 'staff' | 'claimed' | 'closed' | 'open'

export interface LessonReadPolicyInput {
  isLearner: boolean
  readAwarded: boolean
  lessonCompleted: boolean
}

export function deriveLessonReadPolicy(input: LessonReadPolicyInput): LessonReadPolicy {
  if (!input.isLearner) return 'staff'
  if (input.readAwarded) return 'claimed'
  if (input.lessonCompleted) return 'closed'
  return 'open'
}

export interface LessonCompletionSignals {
  moduleKey: string
  /** The chapter's post-test has passed (the 70% rule on attempt rows). */
  chapterPostPassed: boolean
  /** The learner's own `chapter_posttest_pass` ledger row exists. */
  chapterRewardRecorded: boolean
  /** The legacy module's own Mission completion row exists. */
  moduleMissionComplete: boolean
  /** The learner's own `final_test_pass` ledger row exists (course complete). */
  courseCompleted?: boolean
}

/** A lesson counts as completed when its chapter post-test passed (either the
 * attempt read or the reward ledger proves it), the learner completed the
 * Final Test, or — for the legacy module spine — when the module's Mission
 * row is complete. Mission completion alone does NOT close a chapter's
 * lessons: the chapter loop still runs the post-test after the Mission. */
export function isLessonReadCompleted(signals: LessonCompletionSignals): boolean {
  if (signals.courseCompleted === true) return true
  if (/^chapter-\d{2}$/.test(signals.moduleKey)) {
    return signals.chapterPostPassed || signals.chapterRewardRecorded
  }
  return signals.moduleMissionComplete
}

export interface LessonReadResponse {
  ok?: boolean
  awarded?: boolean
  already?: boolean
  amount?: number
  total?: number
  detail?: string
}

/** The initial state: a server-side ledger row means "already claimed". */
export function initialLessonReadState(readAwarded: boolean): LessonReadClaimState {
  return readAwarded ? 'already' : 'idle'
}

/** Map the route/RPC response to the visible state. `ok:false` and a
 * malformed body both land on `error`; only an explicit `awarded`/`already`
 * answer leaves the pending state. */
export function lessonReadStateFromResponse(
  responseOk: boolean,
  data: LessonReadResponse | null | undefined,
): LessonReadClaimState {
  if (!responseOk || !data || data.ok !== true) return 'error'
  if (data.awarded === true) return 'awarded'
  if (data.already === true) return 'already'
  return 'error'
}

/** The copy key the player should speak for a state (keeps the component's
 * render table small and the mapping testable). */
export function lessonReadCopyKey(
  state: LessonReadClaimState,
): 'button' | 'pending' | 'awarded' | 'already' | 'error' {
  if (state === 'pending') return 'pending'
  if (state === 'awarded') return 'awarded'
  if (state === 'already') return 'already'
  if (state === 'error') return 'error'
  return 'button'
}
