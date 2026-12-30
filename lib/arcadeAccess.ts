/**
 * Learning Arcade entry visibility (pure; safe for server and client).
 *
 * The learner dashboard hub and the chapter overview card must agree with the
 * server-side gates the game route enforces: a learner behind the consent or
 * Pre-Test gate would only hit dead ends, and staff never play learner games.
 * Keeping the decision here makes the two entry points unit-testable without a
 * database.
 */

export interface ArcadeGateLike {
  status: string
  consent?: boolean
  override?: boolean
  submitted?: boolean
}

export type ArcadeRole = string | null | undefined

/** The dashboard arcade hub is visible only to a learner whose gate is open:
 * the gate read answered `ok`, the learner has consented, AND the learner
 * submitted the Pre-Test or has an audited override — the same
 * `consent AND (submitted OR override)` rule as `ppg_learner_gated`. */
export function canShowArcadeHub(gate: ArcadeGateLike | null | undefined, role: ArcadeRole): boolean {
  if (role !== 'learner') return false
  if (!gate || gate.status !== 'ok') return false
  if (!gate.consent) return false
  return Boolean(gate.submitted || gate.override)
}

/** The chapter overview game card is visible only to a learner on a chapter
 * whose server state is `ok` (accessible), never on a locked chapter or for
 * staff/teacher roles. */
export function canShowChapterGame(input: {
  chapterStatus: string
  role: ArcadeRole
}): boolean {
  return input.role === 'learner' && input.chapterStatus === 'ok'
}

/** Whether a learner's consent/Pre-Test gate is closed on a readable gate
 * (`status === 'ok'`). The catalog RPC hides every game from a gated learner,
 * so a direct game URL sees an empty catalog; this distinguishes that closed
 * gate from a genuinely missing/unpublished game. Staff roles and non-ok gate
 * reads are never treated as a closed gate here. */
export function isArcadeGateClosedForLearner(
  gate: ArcadeGateLike | null | undefined,
  role: ArcadeRole,
): boolean {
  if (role !== 'learner') return false
  if (!gate || gate.status !== 'ok') return false
  return !canShowArcadeHub(gate, role)
}
