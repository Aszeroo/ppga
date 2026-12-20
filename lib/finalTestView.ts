/**
 * PPGA LEARN-03: pure view state for the Final Test screen and the course-map
 * close links. Nothing here reaches the database or alters a backend rule; it
 * only names the state the server reads already answered so the page copy,
 * the form visibility and the receipt agree with the submit/retry semantics:
 *
 * - The first submitted attempt is the research measure (immutable), later
 *   submits append retry attempts and the best score is displayed.
 * - The form is shown only when the learner is unlocked AND the 50 items were
 *   read; locked / unavailable states show copy, never a live form.
 * - A submitted learner sees the receipt (first, best, attempts) and, when
 *   items are available, the clearly labelled retry form (next attempt_no).
 */

export interface PosttestStateLike {
  status: 'ok' | 'error' | 'denied' | 'not-configured' | 'unauthorized'
  unlocked?: boolean
  submitted?: boolean
  score?: number
}

export interface FinalTestStateLike {
  completed?: boolean
  first_score?: number | null
  best_score?: number | null
  attempts?: number
}

export interface PosttestItemsStateLike {
  status: 'ok' | 'empty' | 'error' | 'denied' | 'not-configured' | 'unauthorized'
  items?: ReadonlyArray<unknown>
}

export type PosttestFormMode = 'locked' | 'unavailable' | 'first' | 'retry'

export interface PosttestView {
  showForm: boolean
  mode: PosttestFormMode
  submitted: boolean
  unlocked: boolean
  /** The attempt number the visible form will submit (1, or attempts + 1). */
  attemptNumber: number | null
  /** Number of items in the read instrument; 0 when unavailable. */
  itemCount: number
  /** Score strings include the item total when the items read succeeded. */
  firstScoreDisplay: string
  bestScoreDisplay: string
  attempts: number
  firstScore: number | null
  bestScore: number | null
}

const formatScore = (score: number | null, itemCount: number): string => {
  if (score === null) return '-'
  if (itemCount > 0) return `${score}/${itemCount}`
  return String(score)
}

export function derivePosttestView(input: {
  state: PosttestStateLike
  finalState: FinalTestStateLike | null
  itemsState: PosttestItemsStateLike
}): PosttestView {
  const { state, finalState, itemsState } = input
  const itemCount =
    itemsState.status === 'ok' ? itemsState.items?.length ?? 0 : 0
  const itemsReady = itemsState.status === 'ok' && itemCount > 0
  const unlocked = state.status === 'ok' && Boolean(state.unlocked)
  const submitted = state.status === 'ok' && Boolean(state.submitted)

  let mode: PosttestFormMode
  if (state.status !== 'ok') mode = 'unavailable'
  else if (!unlocked) mode = 'locked'
  else if (!itemsReady) mode = 'unavailable'
  else mode = submitted ? 'retry' : 'first'

  const showForm = mode === 'first' || mode === 'retry'
  const attempts = submitted ? Math.max(1, finalState?.attempts ?? 1) : 0
  const firstScore = submitted
    ? finalState?.first_score ?? state.score ?? null
    : null
  const bestScore = submitted ? finalState?.best_score ?? firstScore : null
  const attemptNumber = showForm ? (mode === 'retry' ? attempts + 1 : 1) : null

  return {
    showForm,
    mode,
    submitted,
    unlocked,
    attemptNumber,
    itemCount,
    firstScoreDisplay: formatScore(firstScore, itemCount),
    bestScoreDisplay: formatScore(bestScore, itemCount),
    attempts,
    firstScore,
    bestScore,
  }
}

/** The Thai state key for the items read; null when items are usable. */
export function posttestItemsIssueKey(
  status: PosttestItemsStateLike['status'],
  itemCount: number,
): 'itemsEmpty' | 'itemsError' | 'denied' | 'unauthorized' | 'notConfigured' | null {
  if (status === 'ok') return itemCount === 0 ? 'itemsEmpty' : null
  if (status === 'empty') return 'itemsEmpty'
  if (status === 'error') return 'itemsError'
  if (status === 'denied') return 'denied'
  if (status === 'unauthorized') return 'unauthorized'
  if (status === 'not-configured') return 'notConfigured'
  return null
}

export type CourseCloseLinkState = 'submitted' | 'unlocked' | 'locked' | 'unavailable'

export interface CourseCloseLinks {
  finalTest: CourseCloseLinkState
  survey: CourseCloseLinkState
}

/**
 * State-aware labels for the course-map links to the Final Test and the
 * Survey. The database reads are the authority; a locked destination is
 * still reachable (the route itself gates), its label says it is locked.
 */
export function deriveCourseCloseLinks(input: {
  finalTest?: { completed?: boolean } | null
  posttest?: { status?: string; unlocked?: boolean; submitted?: boolean } | null
  survey?: { status?: string; unlocked?: boolean; submitted?: boolean } | null
}): CourseCloseLinks {
  const posttestOk = input.posttest?.status === 'ok'
  const surveyOk = input.survey?.status === 'ok'
  const finalTestCompleted =
    Boolean(input.finalTest?.completed) ||
    (posttestOk && Boolean(input.posttest?.submitted))

  let finalTest: CourseCloseLinkState
  if (finalTestCompleted) finalTest = 'submitted'
  else if (posttestOk && input.posttest?.unlocked) finalTest = 'unlocked'
  else if (posttestOk) finalTest = 'locked'
  else finalTest = 'unavailable'

  let survey: CourseCloseLinkState
  if (surveyOk && input.survey?.submitted) survey = 'submitted'
  else if (surveyOk && input.survey?.unlocked) survey = 'unlocked'
  else if (!surveyOk && finalTestCompleted) survey = 'unlocked'
  else if (surveyOk) survey = 'locked'
  else survey = 'unavailable'

  return { finalTest, survey }
}
