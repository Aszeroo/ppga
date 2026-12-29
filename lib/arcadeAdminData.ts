import 'server-only'

import {
  isGameKey,
  type GameStartResult,
  type GameTemplate,
} from './games'
import * as gameCatalogModule from './sup/gameCatalog'
import * as gamesModule from './sup/games'

/**
 * UI-facing server boundary for the admin-only Learning Arcade preview.
 *
 * The preview reads draft AND published catalog rows and starts any game in
 * preview mode through the admin server helpers (`adminGameCatalog` /
 * `adminGameStart`, admin-only in the database; the admin role is also checked
 * by the page and by `lib/adminAccess`). This module keeps the helper calls
 * and row normalization in one place so the pages never render raw upstream
 * detail and a missing deployment export fails closed with the Thai error
 * state instead of throwing during render.
 */

export interface AdminArcadeCatalogRow {
  game_key: string
  chapter_key: string
  template?: GameTemplate | string
  title_th: string
  description_th: string
  publication_state: 'draft' | 'published' | string
}

export type AdminArcadeCatalogStatus =
  | 'ok'
  | 'empty'
  | 'error'
  | 'denied'
  | 'not-configured'
  | 'unauthorized'

export interface AdminArcadeCatalogState {
  status: AdminArcadeCatalogStatus
  games?: AdminArcadeCatalogRow[]
  detail?: string
}

const CATALOG_STATUSES = new Set<string>([
  'ok',
  'empty',
  'error',
  'denied',
  'not-configured',
  'unauthorized',
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function isNonBlankString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function toCatalogRow(value: unknown): AdminArcadeCatalogRow | null {
  if (!isRecord(value)) return null
  const { game_key, chapter_key, template, title_th, description_th, publication_state } = value
  if (typeof game_key !== 'string' || !isGameKey(game_key)) return null
  if (typeof chapter_key !== 'string' || !/^chapter-\d{2}$/.test(chapter_key)) return null
  if (typeof template !== 'string' || template.length === 0) return null
  if (!isNonBlankString(title_th) || !isNonBlankString(description_th)) return null
  if (publication_state !== 'draft' && publication_state !== 'published') return null
  return {
    game_key,
    chapter_key,
    template,
    title_th,
    description_th,
    publication_state,
  }
}

function normalizeCatalogResult(raw: unknown): AdminArcadeCatalogState {
  if (Array.isArray(raw)) {
    const rows = raw.map(toCatalogRow).filter((row): row is AdminArcadeCatalogRow => row !== null)
    if (rows.length === 0) return raw.length === 0 ? { status: 'empty' } : { status: 'error' }
    return { status: 'ok', games: rows }
  }
  if (!isRecord(raw)) return { status: 'error' }
  const rawStatus = typeof raw.status === 'string' ? raw.status : 'error'
  const status = CATALOG_STATUSES.has(rawStatus)
    ? (rawStatus as AdminArcadeCatalogStatus)
    : 'error'
  if (status !== 'ok') return { status }
  const list = Array.isArray(raw.games) ? raw.games : Array.isArray(raw.rows) ? raw.rows : null
  if (!list) return { status: 'error' }
  const rows = list.map(toCatalogRow).filter((row): row is AdminArcadeCatalogRow => row !== null)
  if (rows.length === 0) return list.length === 0 ? { status: 'empty' } : { status: 'error' }
  return { status: 'ok', games: rows }
}

function findFunction(modules: readonly object[], name: string): ((...args: never[]) => unknown) | null {
  for (const source of modules) {
    let candidate: unknown
    try {
      candidate = (source as Record<string, unknown>)[name]
    } catch {
      continue
    }
    if (typeof candidate === 'function') {
      return candidate as (...args: never[]) => unknown
    }
  }
  return null
}

/** Read draft + published admin catalog rows for the preview lobby. */
export async function readAdminArcadeCatalog(): Promise<AdminArcadeCatalogState> {
  const fn = findFunction([gameCatalogModule, gamesModule], 'adminGameCatalog')
  if (!fn) return { status: 'error' }
  try {
    return normalizeCatalogResult(await fn())
  } catch {
    return { status: 'error' }
  }
}

/** Start a game in preview mode (zero XP, no attempts/best writes). */
export async function readAdminArcadeStart(gameKey: string): Promise<GameStartResult> {
  if (!isGameKey(gameKey)) return { status: 'invalid_input', detail: 'invalid_game_key' }
  const fn = findFunction([gamesModule, gameCatalogModule], 'adminGameStart')
  if (!fn) return { status: 'error', detail: 'error' }
  try {
    const result = await (fn as unknown as (key: string) => Promise<unknown>)(gameKey)
    if (isRecord(result) && typeof result.status === 'string') {
      return result as unknown as GameStartResult
    }
    return { status: 'error', detail: 'error' }
  } catch {
    return { status: 'error', detail: 'error' }
  }
}
