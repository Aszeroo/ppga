/**
 * Pure Arcade lobby decisions (safe for server and client).
 *
 * The `/arcade` page is a Server Component; keeping the gate verdict, catalog
 * state mapping and cabinet summary here makes every branch unit-testable
 * without a database or a Next runtime. The database remains the authority:
 * these helpers only choose which Thai surface to render from the reads the
 * page already performed.
 */

export interface ArcadeLobbyGateLike {
  status: string
  consent?: boolean
  override?: boolean
  submitted?: boolean
}

export type ArcadeLobbyAccess =
  | 'staff'
  | 'home'
  | 'pretest'
  | 'unauthorized'
  | 'gate-error'
  | 'ok'

/** Decide the page access state from the caller's profile + gate reads.
 * An expired/missing session is sent to login; an upstream profile/gate read
 * failure (error / not-configured) gets the Thai error/retry surface instead
 * of misleading staff copy. Non-learners with a readable profile (including a
 * missing/empty profile row) get the Thai staff/unavailable surface; a learner
 * must have an open gate (consent AND submitted|override) or is sent to the
 * same dashboard/pre-test targets the middleware enforces. */
export function resolveArcadeLobbyAccess(input: {
  profileStatus: string
  role: string | null | undefined
  gate: ArcadeLobbyGateLike | null | undefined
}): ArcadeLobbyAccess {
  const { profileStatus, role, gate } = input
  if (profileStatus === 'unauthorized') return 'unauthorized'
  if (profileStatus === 'error' || profileStatus === 'not-configured') return 'gate-error'
  if (profileStatus !== 'ok' || role !== 'learner') return 'staff'
  if (!gate || gate.status === 'unauthorized') {
    return gate?.status === 'unauthorized' ? 'unauthorized' : 'gate-error'
  }
  if (gate.status !== 'ok') return 'gate-error'
  if (!gate.consent) return 'home'
  if (!gate.submitted && !gate.override) return 'pretest'
  return 'ok'
}

export type ArcadeLobbyCatalogState = 'ready' | 'empty' | 'error'

/** Map `listPublishedGames()` to the lobby surface: ready with rows, a
 * deliberate empty state, or an upstream error (raw detail never rendered). */
export function arcadeLobbyCatalogState(
  status: string,
  games: readonly unknown[] | null | undefined,
): ArcadeLobbyCatalogState {
  if (status === 'ok' && games && games.length > 0) return 'ready'
  if (status === 'empty' || (status === 'ok' && (!games || games.length === 0))) return 'empty'
  return 'error'
}

export interface ArcadeLobbySummaryGame {
  best?: { score: number; stars: number }
  attempts?: number
  cleared?: boolean
}

export interface ArcadeLobbySummary {
  total: number
  played: number
  cleared: number
  stars: number
  maxStars: number
}

/** Summarize the caller's real cabinet rows: played/cleared counts and the
 * earned stars out of 3 per cabinet. Unplayed cabinets contribute no stars. */
export function summarizeArcadeLobby(
  games: readonly ArcadeLobbySummaryGame[],
): ArcadeLobbySummary {
  let played = 0
  let cleared = 0
  let stars = 0
  for (const game of games) {
    const attempts =
      typeof game.attempts === 'number' && Number.isFinite(game.attempts)
        ? Math.max(0, Math.trunc(game.attempts))
        : 0
    if (attempts <= 0) continue
    played += 1
    if (game.cleared) cleared += 1
    const rawStars =
      game.best && typeof game.best.stars === 'number' && Number.isFinite(game.best.stars)
        ? Math.trunc(game.best.stars)
        : 0
    stars += Math.max(0, Math.min(3, rawStars))
  }
  return { total: games.length, played, cleared, stars, maxStars: games.length * 3 }
}

/** Order cabinet rows by chapter (chapter-01..chapter-09) then game_key so the
 * lobby and dashboard always read in curriculum order regardless of the
 * catalog's internal order_index (Gate 1-3 games were seeded after 4/6/8). */
export function orderArcadeGames<
  T extends { chapter_key?: string; game_key?: string },
>(games: readonly T[]): T[] {
  return games.slice().sort((left, right) => {
    const leftChapter = left.chapter_key ?? ''
    const rightChapter = right.chapter_key ?? ''
    if (leftChapter !== rightChapter) return leftChapter < rightChapter ? -1 : 1
    const leftKey = left.game_key ?? ''
    const rightKey = right.game_key ?? ''
    if (leftKey === rightKey) return 0
    return leftKey < rightKey ? -1 : 1
  })
}
