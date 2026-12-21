import 'server-only'

import { createSupaSessionClient } from './sessionClient'
import { logUpstreamError, rpcErrorToken } from '../apiErrors'
import {
  isGameKey,
  type GameMode,
  type GameStartFailureStatus,
  type GameStartOk,
  type GameStartResult,
  type GameSubmitError,
  type GameSubmitFailureStatus,
  type GameSubmitOk,
  type GameSubmitResult,
} from '../games'

/**
 * Learning Arcade server helpers (GAME-02 backend).
 *
 * Both calls run on the request's own user JWT through the session client
 * (never service_role). The security-definer RPCs re-check the active learner
 * role, the consent/Pre-Test gate, publication state, answer formats and
 * scoring; these helpers only guard the transport shape and map stable
 * tokens. Upstream errors are logged server-side and never returned raw.
 */

type OwnedSessionClient = NonNullable<Awaited<ReturnType<typeof createSupaSessionClient>>>

const START_FAILURE_STATUSES = new Set<GameStartFailureStatus>([
  'unauthorized',
  'denied',
  'invalid_input',
  'not_found',
  'not-configured',
  'error',
])

const SUBMIT_FAILURE_STATUSES = new Set<GameSubmitFailureStatus>([
  'unauthorized',
  'denied',
  'invalid_input',
  'not_found',
  'conflict',
  'too_many_requests',
  'not-configured',
  'error',
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isStartOk(value: unknown): value is GameStartOk {
  if (!isRecord(value) || value.status !== 'ok') return false
  if (!isRecord(value.game)) return false
  if (typeof value.game.game_key !== 'string' || typeof value.game.chapter_key !== 'string')
    return false
  if (typeof value.game.template !== 'string' || typeof value.game.title_th !== 'string')
    return false
  if (!Array.isArray(value.items)) return false
  if (!isRecord(value.best) || !isFiniteNumber(value.best.score) || !isFiniteNumber(value.best.stars))
    return false
  if (!isFiniteNumber(value.attempts)) return false
  if (!isRecord(value.reward)) return false
  return true
}

function isSubmitOk(value: unknown): value is GameSubmitOk {
  if (!isRecord(value) || value.ok !== true) return false
  if (!isFiniteNumber(value.score) || !isFiniteNumber(value.accuracy)) return false
  if (!isFiniteNumber(value.stars) || !isFiniteNumber(value.correct_count)) return false
  if (!isFiniteNumber(value.total_items) || !isFiniteNumber(value.longest_streak)) return false
  if (typeof value.passed !== 'boolean' || !Array.isArray(value.feedback)) return false
  if (!isRecord(value.best) || !isRecord(value.reward)) return false
  if (!isFiniteNumber(value.best.score) || !isFiniteNumber(value.best.stars)) return false
  if (typeof value.best.is_personal_best !== 'boolean') return false
  if (!isFiniteNumber(value.reward.xp_awarded) || !isFiniteNumber(value.reward.daily_xp))
    return false
  if (!isFiniteNumber(value.reward.daily_cap) || typeof value.reward.reason !== 'string')
    return false
  return true
}

function upstreamFailure(error: unknown, scope: string): GameSubmitError {
  logUpstreamError(scope, error)
  return { ok: false, status: 'error', detail: 'error' }
}

function mapStartError(message: string): GameStartResult {
  const lower = message.toLowerCase()
  if (lower.includes('gate_closed')) return { status: 'denied', detail: 'gate_closed' }
  if (lower.includes('game_not_found')) return { status: 'not_found', detail: 'game_not_found' }
  if (rpcErrorToken(message, []) === 'forbidden')
    return { status: 'denied', detail: 'forbidden' }
  return { status: 'error', detail: 'error' }
}

function mapSubmitError(message: string): GameSubmitError {
  const lower = message.toLowerCase()
  if (lower.includes('gate_closed')) return { ok: false, status: 'denied', detail: 'gate_closed' }
  if (lower.includes('game_not_found')) return { ok: false, status: 'not_found', detail: 'game_not_found' }
  if (rpcErrorToken(message, []) === 'forbidden')
    return { ok: false, status: 'denied', detail: 'forbidden' }
  return { ok: false, status: 'error', detail: 'error' }
}

async function requireSession(
  sup: OwnedSessionClient | null,
): Promise<
  | { kind: 'ok'; sup: OwnedSessionClient }
  | { kind: 'not-configured' }
  | { kind: 'unauthorized' }
> {
  if (!sup) return { kind: 'not-configured' }
  const { data: session } = await sup.auth.getSession()
  if (!session?.session?.access_token) return { kind: 'unauthorized' }
  return { kind: 'ok', sup }
}

/**
 * Read a published game for the gated learner. The RPC returns `status: 'ok'`
 * with catalog + client-safe items only (no answer keys, no explanations), or
 * a stable failure status (`unauthorized` / `denied` / `invalid_input` /
 * `not_found`).
 */
export async function readGameStart(gameKey: string): Promise<GameStartResult> {
  if (!isGameKey(gameKey)) return { status: 'invalid_input', detail: 'invalid_game_key' }

  const sup = await createSupaSessionClient()
  const session = await requireSession(sup)
  if (session.kind === 'not-configured')
    return { status: 'not-configured', detail: 'not-configured' }
  if (session.kind === 'unauthorized') return { status: 'unauthorized', detail: 'unauthorized' }

  const { data, error } = await session.sup.rpc('ppg_game_start', {
    p_game_key: gameKey,
  } as never)

  if (error) {
    logUpstreamError('games start', error.message)
    return mapStartError(error.message)
  }

  if (isStartOk(data)) return data
  if (isRecord(data) && typeof data.status === 'string') {
    const status = START_FAILURE_STATUSES.has(data.status as GameStartFailureStatus)
      ? (data.status as GameStartFailureStatus)
      : 'error'
    const detail =
      typeof data.detail === 'string' && data.detail.length > 0 ? data.detail : status
    return { status, detail }
  }

  logUpstreamError('games start', 'malformed start payload')
  return { status: 'error', detail: 'error' }
}

export interface SubmitGameInput {
  gameKey: string
  answers: Record<string, string>
  mode?: GameMode
  durationMs?: number | null
}

function validateSubmitInput(
  input: SubmitGameInput,
): GameSubmitError | null {
  if (!isGameKey(input.gameKey))
    return { ok: false, status: 'invalid_input', detail: 'invalid_game_key' }
  if (input.mode !== undefined && input.mode !== 'practice' && input.mode !== 'challenge')
    return { ok: false, status: 'invalid_input', detail: 'invalid_mode' }
  if (
    input.durationMs !== undefined &&
    input.durationMs !== null &&
    (!Number.isInteger(input.durationMs) || input.durationMs < 0 || input.durationMs > 2147483647)
  )
    return { ok: false, status: 'invalid_input', detail: 'invalid_duration' }
  if (!isRecord(input.answers) || Array.isArray(input.answers))
    return { ok: false, status: 'invalid_input', detail: 'invalid_answers' }
  for (const [key, value] of Object.entries(input.answers)) {
    if (!/^\d+$/.test(key) || typeof value !== 'string')
      return { ok: false, status: 'invalid_input', detail: 'invalid_answer_format' }
  }
  return null
}

/**
 * Submit answers for server-side scoring. `answers` is a plain JSON object
 * mapping each item `order_index` (as a string key) to the player's answer
 * string (choice option key, or comma-joined card keys for order_up). Any
 * client-supplied score is absent from this contract and ignored by the RPC.
 */
export async function submitGame(input: SubmitGameInput): Promise<GameSubmitResult> {
  const invalid = validateSubmitInput(input)
  if (invalid) return invalid

  const sup = await createSupaSessionClient()
  const session = await requireSession(sup)
  if (session.kind === 'not-configured')
    return { ok: false, status: 'not-configured', detail: 'not-configured' }
  if (session.kind === 'unauthorized')
    return { ok: false, status: 'unauthorized', detail: 'unauthorized' }

  const { data, error } = await session.sup.rpc('ppg_game_submit', {
    p_game_key: input.gameKey,
    // Keep this a plain JSON object: supabase-js serialises a plain object as
    // jsonb object; stringifying it would bind a jsonb scalar and fail.
    p_answers: input.answers as never,
    p_mode: input.mode ?? 'practice',
    p_duration_ms: input.durationMs ?? null,
  } as never)

  if (error) {
    logUpstreamError('games submit', error.message)
    return mapSubmitError(error.message)
  }

  if (isSubmitOk(data)) return data

  if (isRecord(data) && data.ok === false) {
    const rawStatus = typeof data.status === 'string' ? data.status : 'error'
    const status = SUBMIT_FAILURE_STATUSES.has(rawStatus as GameSubmitFailureStatus)
      ? (rawStatus as GameSubmitFailureStatus)
      : 'error'
    const detail =
      typeof data.detail === 'string' && data.detail.length > 0 ? data.detail : status
    return { ok: false, status, detail }
  }

  return upstreamFailure('malformed submit payload', 'games submit')
}
