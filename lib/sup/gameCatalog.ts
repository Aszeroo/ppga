import 'server-only'

import { createSupaSessionClient } from './sessionClient'
import { logUpstreamError, rpcErrorToken } from '../apiErrors'
import { isChapterKey } from '../chapterTest'
import { GAME_TEMPLATES, type GameTemplate } from '../games'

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
 */

export interface GameCatalogRow {
  game_key: string
  chapter_key: string
  template: GameTemplate
  title_th: string
  description_th: string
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

const TEMPLATE_SET = new Set<string>(GAME_TEMPLATES)

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function toCatalogRow(value: unknown): GameCatalogRow | null {
  if (!isRecord(value)) return null
  const { game_key, chapter_key, template, title_th, description_th } = value
  if (typeof game_key !== 'string' || typeof chapter_key !== 'string') return null
  if (typeof template !== 'string' || !TEMPLATE_SET.has(template)) return null
  if (typeof title_th !== 'string' || typeof description_th !== 'string') return null
  return {
    game_key,
    chapter_key,
    template: template as GameTemplate,
    title_th,
    description_th,
  }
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
  logUpstreamError('game catalog read', message)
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
  const rows = Array.isArray(data) ? data : []
  const game = rows.map(toCatalogRow).find((row): row is GameCatalogRow => row !== null)
  if (!game) return { status: 'empty', detail: 'no published game for chapter' }
  return { status: 'ok', game }
}

/** Every playable game in catalog order (dashboard arcade section). */
export async function listPublishedGames(): Promise<GameCatalogState> {
  const ready = await readyClient()
  if (!ready.ok) return ready.state

  const { data, error } = await ready.sup.rpc('ppg_game_catalog', {
    p_chapter_key: null,
  } as never)

  if (error) return mapReadError(error.message)
  const rows = Array.isArray(data) ? data : []
  const games = rows
    .map(toCatalogRow)
    .filter((row): row is GameCatalogRow => row !== null)
  if (games.length === 0) return { status: 'empty', detail: 'no published games' }
  return { status: 'ok', games }
}
