import 'server-only'

import { createSupaSessionClient } from './sessionClient'
import { logUpstreamError, rpcErrorToken } from '../apiErrors'
import {
  GAME_DAILY_XP_CAP,
  GAME_MAX_ANSWER_KEYS,
  GAME_MAX_ANSWER_LENGTH,
  GAME_TEMPLATES,
  GAME_XP_PER_CLEAR,
  gameChartLabPayload,
  gameHotspotPayload,
  gamePassed,
  gameSlideClinicPayload,
  gameStageCuePayload,
  gameStoryOrderPayload,
  gameStarsForScore,
  hasGameAnswerControlChars,
  isGameCheckOkPayload,
  isGameKey,
  type GameAdminCatalogRow,
  type GameAdminPublicationState,
  type GameCheckError,
  type GameCheckFailureStatus,
  type GameCheckResult,
  type GameMode,
  type GameRewardReason,
  type GameStartFailureStatus,
  type GameStartOk,
  type GameStartResult,
  type GameSubmitError,
  type GameSubmitFailureStatus,
  type GameSubmitOk,
  type GameSubmitResult,
} from '../games'

/**
 * Learning Arcade server helpers (GAME-02 backend + admin preview).
 *
 * Both learner calls run on the request's own user JWT through the session
 * client (never service_role). The security-definer RPCs re-check the active
 * learner role, the consent/Pre-Test gate, publication state, answer formats
 * and scoring; these helpers only guard the transport shape and map stable
 * tokens. Answer values reject control characters before reaching PostgREST.
 * Upstream errors are logged server-side and never returned raw.
 *
 * The `admin*` helpers call the admin-only preview RPCs (`ppg_game_admin_*`)
 * on the same session client. Those RPCs allow draft/published games without
 * the learner gate or chapter availability and never write attempts/XP; the
 * helpers validate the preview shapes (`xp_per_clear: 0`, neutral best/
 * attempts, reward reason `preview`) strictly so learner reward validation
 * stays unchanged.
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

const CHECK_FAILURE_STATUSES = new Set<GameCheckFailureStatus>([
  'unauthorized',
  'denied',
  'invalid_input',
  'not_found',
  'not-configured',
  'error',
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isIntInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

const TEMPLATE_SET = new Set<string>(GAME_TEMPLATES)
const REWARD_REASONS = new Set<string>(['first_clear', 'replay', 'daily_cap', 'not_cleared', 'preview'])
const ADMIN_PUBLICATION_STATES = new Set<string>(['draft', 'published'])
const CHAPTER_KEY_RE = /^chapter-\d{2}$/
const MAX_REWARD_VALUE = 100000
// The RPC stores `round(accuracy, 4)`; exact ratios can differ from the
// rounded value by at most 0.00005. Allow a tiny float/rounding margin,
// matching the client guard in components/games/gameValidation.ts.
const ACCURACY_TOLERANCE = 0.0001

function isValidPayloadForTemplate(template: string, payload: unknown): boolean {
  if (template === 'slide_clinic') return gameSlideClinicPayload(payload) !== null
  if (template === 'chart_lab') return gameChartLabPayload(payload) !== null
  if (template === 'stage_cue') return gameStageCuePayload(payload) !== null
  if (template === 'story_order') return gameStoryOrderPayload(payload) !== null
  if (template === 'hotspot') return gameHotspotPayload(payload) !== null
  return false
}

interface StartValidationOptions {
  /** Admin preview start: neutral progress and reward xp_per_clear 0. */
  preview?: boolean
}

function isStartOk(
  value: unknown,
  expectedGameKey?: string,
  options: StartValidationOptions = {},
): value is GameStartOk {
  if (!isRecord(value) || value.status !== 'ok') return false
  if (!isRecord(value.game)) return false
  const { game } = value
  if (!isNonEmptyString(game.game_key) || !isGameKey(game.game_key)) return false
  if (expectedGameKey !== undefined && game.game_key !== expectedGameKey) return false
  if (!isNonEmptyString(game.chapter_key) || !CHAPTER_KEY_RE.test(game.chapter_key)) return false
  if (typeof game.template !== 'string' || !TEMPLATE_SET.has(game.template)) return false
  if (!isNonEmptyString(game.title_th) || !isNonEmptyString(game.description_th)) return false
  if (!Array.isArray(value.items) || value.items.length === 0 || value.items.length > GAME_MAX_ANSWER_KEYS)
    return false
  const orderIndexes = new Set<number>()
  for (const item of value.items) {
    if (!isRecord(item)) return false
    // The start payload is client-safe: reject any accidental answer/explanation
    // leak on an item before it reaches the UI.
    if ('check_answer_key' in item || 'explanation_th' in item) return false
    if (!isIntInRange(item.order_index, 1, GAME_MAX_ANSWER_KEYS)) return false
    if (orderIndexes.has(item.order_index)) return false
    orderIndexes.add(item.order_index)
    if (!isNonEmptyString(item.prompt_th)) return false
    if (!isValidPayloadForTemplate(game.template, item.payload)) return false
  }
  if (!isRecord(value.best)) return false
  if (!isIntInRange(value.best.score, 0, 1000) || !isIntInRange(value.best.stars, 0, 3))
    return false
  if (!isIntInRange(value.attempts, 0, Number.MAX_SAFE_INTEGER)) return false
  // Server contract: no attempts => { score: 0, stars: 0 }; with attempts,
  // best.stars is derived from the best attempt's score (1..3).
  if (value.attempts === 0) {
    if (value.best.score !== 0 || value.best.stars !== 0) return false
  } else if (value.best.stars < 1 || value.best.stars !== gameStarsForScore(value.best.score)) {
    return false
  }
  if (!isRecord(value.reward)) return false
  if (
    !isIntInRange(value.reward.xp_per_clear, 0, MAX_REWARD_VALUE) ||
    !isIntInRange(value.reward.daily_cap, 0, MAX_REWARD_VALUE) ||
    !isIntInRange(value.reward.daily_xp, 0, MAX_REWARD_VALUE) ||
    typeof value.reward.cleared !== 'boolean'
  )
    return false
  if (options.preview) {
    // Admin preview is stateless: no attempts/best, no XP, not cleared.
    if (value.attempts !== 0) return false
    if (
      value.reward.xp_per_clear !== 0 ||
      value.reward.daily_cap !== GAME_DAILY_XP_CAP ||
      value.reward.daily_xp !== 0 ||
      value.reward.cleared !== false
    ) {
      return false
    }
  } else if (
    value.reward.xp_per_clear !== GAME_XP_PER_CLEAR ||
    value.reward.daily_cap !== GAME_DAILY_XP_CAP ||
    value.reward.daily_xp > value.reward.daily_cap
  ) {
    return false
  }
  return true
}

function isFeedbackEntry(value: unknown): boolean {
  if (!isRecord(value)) return false
  return (
    isIntInRange(value.order_index, 1, GAME_MAX_ANSWER_KEYS) &&
    typeof value.correct === 'boolean' &&
    isNonEmptyString(value.correct_answer) &&
    isNonEmptyString(value.explanation_th)
  )
}

interface SubmitValidationOptions {
  /** Admin preview submit: allow the read-only `preview` reward reason. */
  allowPreview?: boolean
  /** Admin preview submit: only the `preview` reward reason is valid. */
  requirePreview?: boolean
}

function isSubmitOk(
  value: unknown,
  options: SubmitValidationOptions = {},
): value is GameSubmitOk {
  if (!isRecord(value) || value.ok !== true) return false
  if (!isIntInRange(value.score, 0, 1000) || !isFiniteNumber(value.accuracy)) return false
  if (value.accuracy < 0 || value.accuracy > 1) return false
  if (!isIntInRange(value.stars, 1, 3)) return false
  if (value.stars !== gameStarsForScore(value.score)) return false
  if (typeof value.passed !== 'boolean' || value.passed !== gamePassed(value.score)) return false
  if (!isIntInRange(value.total_items, 1, GAME_MAX_ANSWER_KEYS)) return false
  if (!isIntInRange(value.correct_count, 0, value.total_items)) return false
  if (Math.abs(value.accuracy - value.correct_count / value.total_items) > ACCURACY_TOLERANCE)
    return false
  if (!isIntInRange(value.longest_streak, 0, value.total_items)) return false
  if (!Array.isArray(value.feedback)) return false
  if (value.feedback.length !== value.total_items) return false
  const seenOrders = new Set<number>()
  let feedbackCorrect = 0
  for (const entry of value.feedback) {
    if (!isFeedbackEntry(entry)) return false
    if ((entry as Record<string, unknown>).correct === true) feedbackCorrect += 1
    const order = (entry as Record<string, unknown>).order_index as number
    if (seenOrders.has(order)) return false
    seenOrders.add(order)
  }
  if (feedbackCorrect !== value.correct_count) return false
  if (!isRecord(value.best) || !isRecord(value.reward)) return false
  if (!isIntInRange(value.best.score, 0, 1000) || !isIntInRange(value.best.stars, 1, 3))
    return false
  if (value.best.stars !== gameStarsForScore(value.best.score)) return false
  if (typeof value.best.is_personal_best !== 'boolean') return false
  if (
    !isIntInRange(value.reward.xp_awarded, 0, MAX_REWARD_VALUE) ||
    !isIntInRange(value.reward.daily_xp, 0, MAX_REWARD_VALUE) ||
    !isIntInRange(value.reward.daily_cap, 0, MAX_REWARD_VALUE)
  )
    return false
  if (value.reward.daily_cap !== GAME_DAILY_XP_CAP) return false
  if (
    value.reward.daily_xp > value.reward.daily_cap ||
    value.reward.xp_awarded > value.reward.daily_xp
  )
    return false
  if (typeof value.reward.reason !== 'string' || !REWARD_REASONS.has(value.reward.reason))
    return false
  const reason = value.reward.reason as GameRewardReason
  if (reason === 'preview' && !options.allowPreview) return false
  if (options.requirePreview && reason !== 'preview') return false
  if (reason === 'first_clear') {
    if (value.reward.xp_awarded !== GAME_XP_PER_CLEAR) return false
  } else if (reason === 'preview') {
    // Admin preview never awards XP: zero awarded, zero daily total, cap 50.
    if (value.reward.xp_awarded !== 0 || value.reward.daily_xp !== 0) return false
  } else if (value.reward.xp_awarded !== 0) {
    return false
  }
  if (reason === 'not_cleared') {
    if (value.passed) return false
  } else if (reason === 'preview') {
    // Preview is stateless: `passed` is still derived from the preview score,
    // but the reward reason does not depend on it.
  } else if (!value.passed) {
    return false
  }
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

function mapCheckError(message: string): GameCheckError {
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

  if (isStartOk(data, gameKey)) return data
  if (
    isRecord(data) &&
    typeof data.status === 'string' &&
    START_FAILURE_STATUSES.has(data.status as GameStartFailureStatus)
  ) {
    const status = data.status as GameStartFailureStatus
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
  const entries = Object.entries(input.answers)
  if (entries.length > GAME_MAX_ANSWER_KEYS)
    return { ok: false, status: 'invalid_input', detail: 'invalid_answers' }
  for (const [key, value] of entries) {
    if (
      !/^\d+$/.test(key) ||
      typeof value !== 'string' ||
      value.length > GAME_MAX_ANSWER_LENGTH ||
      value.trim().length === 0 ||
      hasGameAnswerControlChars(value)
    )
      return { ok: false, status: 'invalid_input', detail: 'invalid_answer_format' }
  }
  return null
}

/**
 * Submit answers for server-side scoring. `answers` is a plain JSON object
 * mapping each item `order_index` (as a string key) to the player's canonical
 * answer string for the game template (`z1=<tool>|z2=<tool>`,
 * `type=<chart>|elements=<a+b>`, `s1=<cue>|s2=<cue>|s3=<cue>`,
 * `s1=<card>|s2=<card>|...`, or `pick=<hotspot>`). Any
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

export interface CheckGameItemInput {
  gameKey: string
  orderIndex: number
  answer: string
}

function validateCheckInput(input: CheckGameItemInput): GameCheckError | null {
  if (!isGameKey(input.gameKey))
    return { ok: false, status: 'invalid_input', detail: 'invalid_game_key' }
  if (!isIntInRange(input.orderIndex, 1, GAME_MAX_ANSWER_KEYS))
    return { ok: false, status: 'invalid_input', detail: 'invalid_item' }
  if (
    typeof input.answer !== 'string' ||
    input.answer.length > GAME_MAX_ANSWER_LENGTH ||
    input.answer.trim().length === 0 ||
    hasGameAnswerControlChars(input.answer)
  )
    return { ok: false, status: 'invalid_input', detail: 'invalid_answer_format' }
  return null
}

/**
 * Immediate per-item check for the learner HUD. Read-only in the database:
 * `ppg_game_check_item` applies the same caller/gate/publication checks as
 * start/submit and the same answer validation as submit, returning the
 * canonical answer and Thai explanation for the submitted item only. It never
 * writes an attempt or XP ledger row. Failures use the same stable status and
 * detail tokens as submit; upstream errors are logged and never returned raw.
 */
export async function checkGameItem(input: CheckGameItemInput): Promise<GameCheckResult> {
  const invalid = validateCheckInput(input)
  if (invalid) return invalid

  const sup = await createSupaSessionClient()
  const session = await requireSession(sup)
  if (session.kind === 'not-configured')
    return { ok: false, status: 'not-configured', detail: 'not-configured' }
  if (session.kind === 'unauthorized')
    return { ok: false, status: 'unauthorized', detail: 'unauthorized' }

  const { data, error } = await session.sup.rpc('ppg_game_check_item', {
    p_game_key: input.gameKey,
    p_order_index: input.orderIndex,
    p_answer: input.answer,
  } as never)

  if (error) {
    logUpstreamError('games check', error.message)
    return mapCheckError(error.message)
  }

  if (isGameCheckOkPayload(data)) return data

  if (isRecord(data) && data.ok === false) {
    const rawStatus = typeof data.status === 'string' ? data.status : 'error'
    const status = CHECK_FAILURE_STATUSES.has(rawStatus as GameCheckFailureStatus)
      ? (rawStatus as GameCheckFailureStatus)
      : 'error'
    const detail =
      typeof data.detail === 'string' && data.detail.length > 0 ? data.detail : status
    return { ok: false, status, detail }
  }

  logUpstreamError('games check', 'malformed check payload')
  return { ok: false, status: 'error', detail: 'error' }
}

// ---------------------------------------------------------------------------
// Admin-only preview helpers (draft + published, stateless; never write).
// ---------------------------------------------------------------------------

/** Result state for the admin preview catalog read (`ppg_game_admin_catalog`). */
export interface GameAdminCatalogState {
  status: 'ok' | 'empty' | 'denied' | 'not-configured' | 'unauthorized' | 'error'
  detail?: string
  games?: GameAdminCatalogRow[]
}

function toAdminCatalogRow(value: unknown): GameAdminCatalogRow | null {
  if (!isRecord(value)) return null
  const { game_key, chapter_key, template, title_th, description_th, publication_state } =
    value
  if (typeof game_key !== 'string' || !isGameKey(game_key)) return null
  if (typeof chapter_key !== 'string' || !CHAPTER_KEY_RE.test(chapter_key)) return null
  if (typeof template !== 'string' || !TEMPLATE_SET.has(template)) return null
  if (!isNonEmptyString(title_th) || !isNonEmptyString(description_th)) return null
  if (
    typeof publication_state !== 'string' ||
    !ADMIN_PUBLICATION_STATES.has(publication_state)
  )
    return null
  return {
    game_key,
    chapter_key,
    template: template as GameAdminCatalogRow['template'],
    title_th,
    description_th,
    publication_state: publication_state as GameAdminPublicationState,
  }
}

const ADMIN_CATALOG_SCOPE = 'games admin catalog'

/**
 * Read every draft/published arcade game (archived excluded) for the admin
 * preview surface. Rows carry catalog columns + publication_state only (no
 * stats) and are ordered by the RPC. Requires an admin session: the RPC raises
 * permission_denied for other roles, mapped to `denied`/`forbidden`.
 */
export async function adminGameCatalog(): Promise<GameAdminCatalogState> {
  const sup = await createSupaSessionClient()
  const session = await requireSession(sup)
  if (session.kind === 'not-configured')
    return { status: 'not-configured', detail: 'not-configured' }
  if (session.kind === 'unauthorized') return { status: 'unauthorized', detail: 'unauthorized' }

  const { data, error } = await session.sup.rpc('ppg_game_admin_catalog', {} as never)

  if (error) {
    logUpstreamError(ADMIN_CATALOG_SCOPE, error.message)
    if (rpcErrorToken(error.message, []) === 'forbidden')
      return { status: 'denied', detail: 'forbidden' }
    return { status: 'error', detail: 'error' }
  }

  if (!Array.isArray(data)) {
    logUpstreamError(ADMIN_CATALOG_SCOPE, 'malformed catalog payload')
    return { status: 'error', detail: 'error' }
  }

  const games: GameAdminCatalogRow[] = []
  let dropped = 0
  for (const entry of data) {
    const row = toAdminCatalogRow(entry)
    if (row) games.push(row)
    else dropped += 1
  }
  if (dropped > 0) {
    logUpstreamError(
      ADMIN_CATALOG_SCOPE,
      games.length === 0
        ? `malformed catalog payload: all ${dropped} row(s) rejected`
        : `dropped ${dropped} malformed catalog row(s)`,
    )
  }
  if (data.length > 0 && games.length === 0) return { status: 'error', detail: 'error' }
  if (games.length === 0) return { status: 'empty', detail: 'no games' }
  return { status: 'ok', games }
}

/**
 * Admin preview start payload for a draft or published game. Same client-safe
 * shape as `readGameStart` (items never include answer keys/explanations), but
 * progress is neutral (`best` 0/0, `attempts` 0) and reward uses the preview
 * contract (`xp_per_clear` 0, `daily_xp` 0, `cleared` false). No learner gate
 * or chapter/course availability is required; the RPC enforces admin-only.
 */
export async function adminGameStart(gameKey: string): Promise<GameStartResult> {
  if (!isGameKey(gameKey)) return { status: 'invalid_input', detail: 'invalid_game_key' }

  const sup = await createSupaSessionClient()
  const session = await requireSession(sup)
  if (session.kind === 'not-configured')
    return { status: 'not-configured', detail: 'not-configured' }
  if (session.kind === 'unauthorized') return { status: 'unauthorized', detail: 'unauthorized' }

  const { data, error } = await session.sup.rpc('ppg_game_admin_start', {
    p_game_key: gameKey,
  } as never)

  if (error) {
    logUpstreamError('games admin start', error.message)
    return mapStartError(error.message)
  }

  if (isStartOk(data, gameKey, { preview: true })) return data
  if (
    isRecord(data) &&
    typeof data.status === 'string' &&
    START_FAILURE_STATUSES.has(data.status as GameStartFailureStatus)
  ) {
    const status = data.status as GameStartFailureStatus
    const detail =
      typeof data.detail === 'string' && data.detail.length > 0 ? data.detail : status
    return { status, detail }
  }

  logUpstreamError('games admin start', 'malformed start payload')
  return { status: 'error', detail: 'error' }
}

/**
 * Admin preview per-item check. Same validation/response as `checkGameItem`
 * (`{ok:true, correct, correct_answer, explanation_th}` or
 * `{ok:false, status, detail}`), read-only, for draft or published games.
 */
export async function adminCheckGameItem(input: CheckGameItemInput): Promise<GameCheckResult> {
  const invalid = validateCheckInput(input)
  if (invalid) return invalid

  const sup = await createSupaSessionClient()
  const session = await requireSession(sup)
  if (session.kind === 'not-configured')
    return { ok: false, status: 'not-configured', detail: 'not-configured' }
  if (session.kind === 'unauthorized')
    return { ok: false, status: 'unauthorized', detail: 'unauthorized' }

  const { data, error } = await session.sup.rpc('ppg_game_admin_check_item', {
    p_game_key: input.gameKey,
    p_order_index: input.orderIndex,
    p_answer: input.answer,
  } as never)

  if (error) {
    logUpstreamError('games admin check', error.message)
    return mapCheckError(error.message)
  }

  if (isGameCheckOkPayload(data)) return data

  if (isRecord(data) && data.ok === false) {
    const rawStatus = typeof data.status === 'string' ? data.status : 'error'
    const status = CHECK_FAILURE_STATUSES.has(rawStatus as GameCheckFailureStatus)
      ? (rawStatus as GameCheckFailureStatus)
      : 'error'
    const detail =
      typeof data.detail === 'string' && data.detail.length > 0 ? data.detail : status
    return { ok: false, status, detail }
  }

  logUpstreamError('games admin check', 'malformed check payload')
  return { ok: false, status: 'error', detail: 'error' }
}

/**
 * Admin preview submit. Same validation, scoring, stars, pass state and
 * feedback as `submitGame`, but the RPC performs no attempts/XP writes and
 * returns `best: {score, stars, is_personal_best:false}` and
 * `reward: {xp_awarded:0, daily_xp:0, daily_cap:50, reason:'preview'}`.
 */
export async function adminSubmitGame(input: SubmitGameInput): Promise<GameSubmitResult> {
  const invalid = validateSubmitInput(input)
  if (invalid) return invalid

  const sup = await createSupaSessionClient()
  const session = await requireSession(sup)
  if (session.kind === 'not-configured')
    return { ok: false, status: 'not-configured', detail: 'not-configured' }
  if (session.kind === 'unauthorized')
    return { ok: false, status: 'unauthorized', detail: 'unauthorized' }

  const { data, error } = await session.sup.rpc('ppg_game_admin_submit', {
    p_game_key: input.gameKey,
    // Plain JSON object binds as jsonb object; stringifying would bind a scalar.
    p_answers: input.answers as never,
    p_mode: input.mode ?? 'practice',
    p_duration_ms: input.durationMs ?? null,
  } as never)

  if (error) {
    logUpstreamError('games admin submit', error.message)
    return mapSubmitError(error.message)
  }

  if (isSubmitOk(data, { allowPreview: true, requirePreview: true })) return data

  if (isRecord(data) && data.ok === false) {
    const rawStatus = typeof data.status === 'string' ? data.status : 'error'
    const status = SUBMIT_FAILURE_STATUSES.has(rawStatus as GameSubmitFailureStatus)
      ? (rawStatus as GameSubmitFailureStatus)
      : 'error'
    const detail =
      typeof data.detail === 'string' && data.detail.length > 0 ? data.detail : status
    return { ok: false, status, detail }
  }

  return upstreamFailure('malformed submit payload', 'games admin submit')
}
