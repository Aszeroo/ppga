import 'server-only'

import { createSupaSessionClient } from './sessionClient'
import { logUpstreamError, rpcErrorToken } from '../apiErrors'
import { isChapterKey } from '../chapterTest'
import {
  gameStarsForScore,
  isGameKey,
  type GameBest,
  type GameTemplate,
} from '../games'

/**
 * Learning Arcade catalog reads (GAME-04 entry points).
 *
 * Reads go through the `ppg_game_catalog` RPC on the request's session client:
 * it exposes a row only when the game is published, its chapter module is
 * published, the chapter's course is active, and the caller is an active
 * gated learner or teacher/admin. The `ppg_games_select` RLS policy applies the
 * same availability rule to direct SELECTs, so draft/archived games, draft or
 * archived chapters, and inactive courses never reach a page. Chapter unlock
 * is deliberately NOT required (games are optional practice). Answer keys and
 * explanations live in `ppg_game_items` and are never read here; the route
 * page uses `readGameStart` (the gated RPC) for the playable items.
 *
 * Catalog rows are re-validated before reaching UI: keys must match the
 * database formats, the chapter must match the requested chapter when one is
 * given, title/description must be non-blank, and only templates with a
 * shipped player (slide_clinic, chart_lab, stage_cue, story_order, hotspot)
 * are surfaced. scenario_branch stays hidden until its player exists. Game Feel cabinet
 * stats (`best`, `attempts`, `cleared`) are validated when present and passed
 * through for the calling learner; they are scoped to auth.uid() in the RPC
 * and staff receive neutral zeros. `cleared` is a pass-based badge (the RPC
 * sets it when any attempt reached score >= 600 or a game_clear ledger row
 * exists), so the client never recomputes it from `best` or `attempts`. A
 * non-array RPC payload is treated as an
 * upstream error (logged), not as an empty catalog.
 */

export interface GameCatalogRow {
  game_key: string
  chapter_key: string
  template: GameTemplate
  title_th: string
  description_th: string
  /**
   * Per-caller cabinet stats from ppg_game_catalog (Game Feel upgrade).
   * Always present on live RPC rows; optional here only so older fixtures and
   * call sites without stats keep type-checking.
   */
  best?: GameBest
  attempts?: number
  cleared?: boolean
}

export type GameCatalogStatus =
  | 'ok'
  | 'empty'
  | 'error'
  | 'denied'
  | 'not-configured'
  | 'unauthorized'

export interface GameCatalogState {
  status: GameCatalogStatus
  detail?: string
  game?: GameCatalogRow
  games?: GameCatalogRow[]
}

// Templates that have a shipped UI player; scenario_branch is deferred.
const UI_TEMPLATES = new Set<string>([
  'slide_clinic',
  'chart_lab',
  'stage_cue',
  'story_order',
  'hotspot',
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function isNonBlankString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isIntInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

interface CatalogStats {
  best: GameBest
  attempts: number
  cleared: boolean
}

function readCatalogStats(value: Record<string, unknown>): CatalogStats | null | 'absent' {
  const hasBest = value.best !== undefined
  const hasAttempts = value.attempts !== undefined
  const hasCleared = value.cleared !== undefined
  if (!hasBest && !hasAttempts && !hasCleared) return 'absent'
  if (!hasBest || !hasAttempts || !hasCleared) return null
  const { best, attempts, cleared } = value
  if (!isRecord(best)) return null
  if (!isIntInRange(best.score, 0, 1000) || !isIntInRange(best.stars, 0, 3)) return null
  if (!isIntInRange(attempts, 0, Number.MAX_SAFE_INTEGER)) return null
  if (typeof cleared !== 'boolean') return null
  if (attempts === 0) {
    if (best.score !== 0 || best.stars !== 0) return null
  } else if (best.stars < 1 || best.stars !== gameStarsForScore(best.score)) {
    return null
  }
  return {
    best: { score: best.score, stars: best.stars },
    attempts,
    cleared,
  }
}

function toCatalogRow(value: unknown, expectedChapterKey?: string): GameCatalogRow | null {
  if (!isRecord(value)) return null
  const { game_key, chapter_key, template, title_th, description_th } = value
  if (typeof game_key !== 'string' || !isGameKey(game_key)) return null
  if (typeof chapter_key !== 'string' || !isChapterKey(chapter_key)) return null
  if (expectedChapterKey !== undefined && chapter_key !== expectedChapterKey) return null
  if (typeof template !== 'string' || !UI_TEMPLATES.has(template)) return null
  if (!isNonBlankString(title_th) || !isNonBlankString(description_th)) return null
  const stats = readCatalogStats(value)
  if (stats === null) return null
  const row: GameCatalogRow = {
    game_key,
    chapter_key,
    template: template as GameTemplate,
    title_th,
    description_th,
  }
  if (stats !== 'absent') {
    row.best = stats.best
    row.attempts = stats.attempts
    row.cleared = stats.cleared
  }
  return row
}

const CATALOG_SCOPE = 'game catalog read'

function logMalformedPayload(): GameCatalogState {
  logUpstreamError(CATALOG_SCOPE, 'malformed catalog payload')
  return { status: 'error', detail: 'error' }
}

function parseCatalogRows(
  data: unknown[],
  expectedChapterKey?: string,
): GameCatalogRow[] {
  const rows: GameCatalogRow[] = []
  let dropped = 0
  for (const entry of data) {
    const row = toCatalogRow(entry, expectedChapterKey)
    if (row) rows.push(row)
    else dropped += 1
  }
  if (dropped > 0) {
    logUpstreamError(
      CATALOG_SCOPE,
      rows.length === 0
        ? `malformed catalog payload: all ${dropped} row(s) rejected`
        : `dropped ${dropped} malformed catalog row(s)`,
    )
  }
  return rows
}

type OwnedSessionClient = NonNullable<Awaited<ReturnType<typeof createSupaSessionClient>>>

async function readyClient(): Promise<
  | { ok: true; sup: OwnedSessionClient }
  | { ok: false; state: GameCatalogState }
> {
  const sup = await createSupaSessionClient()
  if (!sup) return { ok: false, state: { status: 'not-configured', detail: 'not-configured' } }
  const { data: session } = await sup.auth.getSession()
  if (!session?.session) return { ok: false, state: { status: 'unauthorized', detail: 'unauthorized' } }
  return { ok: true, sup }
}

function mapReadError(message: string): GameCatalogState {
  logUpstreamError(CATALOG_SCOPE, message)
  if (rpcErrorToken(message, []) === 'forbidden') return { status: 'denied', detail: 'forbidden' }
  return { status: 'error', detail: 'error' }
}

/**
 * The playable game mapped to one chapter (lowest order_index wins). The RPC
 * already filters published game + published chapter + active course and
 * orders deterministically; the row is re-validated here before it reaches UI.
 */
export async function readPublishedGameForChapter(chapterKey: string): Promise<GameCatalogState> {
  if (!isChapterKey(chapterKey)) return { status: 'empty', detail: 'invalid_chapter_key' }

  const ready = await readyClient()
  if (!ready.ok) return ready.state

  const { data, error } = await ready.sup.rpc('ppg_game_catalog', {
    p_chapter_key: chapterKey,
  } as never)

  if (error) return mapReadError(error.message)
  if (!Array.isArray(data)) return logMalformedPayload()
  if (data.length === 0) return { status: 'empty', detail: 'no published game for chapter' }
  const rows = parseCatalogRows(data, chapterKey)
  if (rows.length === 0) return { status: 'error', detail: 'error' }
  return { status: 'ok', game: rows[0] }
}

/** Every playable game in catalog order (dashboard arcade section). */
export async function listPublishedGames(): Promise<GameCatalogState> {
  const ready = await readyClient()
  if (!ready.ok) return ready.state

  const { data, error } = await ready.sup.rpc('ppg_game_catalog', {
    p_chapter_key: null,
  } as never)

  if (error) return mapReadError(error.message)
  if (!Array.isArray(data)) return logMalformedPayload()
  if (data.length === 0) return { status: 'empty', detail: 'no published games' }
  const games = parseCatalogRows(data)
  if (games.length === 0) return { status: 'error', detail: 'error' }
  return { status: 'ok', games }
}
