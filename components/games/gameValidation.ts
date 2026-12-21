import type {
  GameChoiceOption,
  GameFeedback,
  GameItem,
  GameRewardReason,
  GameStartOk,
  GameSubmitOk,
  OrderUpCard,
} from '../../lib/games'

/**
 * Client-boundary guards for Learning Arcade payloads.
 *
 * The server already validates its RPC responses, but the player must never
 * crash or render a partial round when a malformed item list or success
 * payload slips through. Every helper is pure and fails closed: an item is
 * either fully playable or the whole game renders the Thai unavailable state.
 */

export type GameStartValidity = 'ok' | 'unsupported' | 'empty' | 'invalid'

const SUPPORTED_TEMPLATES = new Set(['slide_doctor', 'quick_match', 'order_up'])
const REWARD_REASONS: readonly GameRewardReason[] = [
  'first_clear',
  'replay',
  'daily_cap',
  'not_cleared',
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isStarCount(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value) && value >= 1 && value <= 3
}

export interface SlideShape {
  title: string
  lines: string[]
}

/** Strict slide extractor: non-empty title and at least one non-empty line. */
export function readGameSlide(payload: unknown): SlideShape | null {
  if (!isRecord(payload)) return null
  const slide = payload.slide
  if (!isRecord(slide)) return null
  if (!isNonEmptyString(slide.title_th)) return null
  const rawLines = slide.lines
  if (!Array.isArray(rawLines) || rawLines.length === 0) return null
  if (!rawLines.every(isNonEmptyString)) return null
  return { title: slide.title_th, lines: rawLines }
}

/** Strict choice extractor: at least two options with unique non-empty keys
 * and non-empty Thai labels. */
export function readGameChoiceOptions(payload: unknown): GameChoiceOption[] | null {
  if (!isRecord(payload)) return null
  const raw = payload.options
  if (!Array.isArray(raw) || raw.length < 2) return null
  const keys = new Set<string>()
  const options: GameChoiceOption[] = []
  for (const entry of raw) {
    if (!isRecord(entry)) return null
    if (!isNonEmptyString(entry.key) || !isNonEmptyString(entry.text_th)) return null
    const key = entry.key
    if (keys.has(key)) return null
    keys.add(key)
    options.push({ key, text_th: entry.text_th })
  }
  return options
}

/** Strict order_up extractor: at least two cards with unique non-empty keys
 * and non-empty Thai labels. */
export function readGameOrderCards(payload: unknown): OrderUpCard[] | null {
  if (!isRecord(payload)) return null
  const raw = payload.cards
  if (!Array.isArray(raw) || raw.length < 2) return null
  const keys = new Set<string>()
  const cards: OrderUpCard[] = []
  for (const entry of raw) {
    if (!isRecord(entry)) return null
    if (!isNonEmptyString(entry.key) || !isNonEmptyString(entry.text_th)) return null
    const key = entry.key
    if (keys.has(key)) return null
    keys.add(key)
    cards.push({ key, text_th: entry.text_th })
  }
  return cards
}

/** Whether one item is playable for the active template. */
export function itemIsPlayable(item: unknown, template: unknown): item is GameItem {
  if (!isRecord(item)) return false
  if (!isNonEmptyString(item.prompt_th)) return false
  if (!isFiniteNumber(item.order_index) || !Number.isInteger(item.order_index) || item.order_index < 0) {
    return false
  }
  if (template === 'slide_doctor') {
    return readGameSlide(item.payload) !== null && readGameChoiceOptions(item.payload) !== null
  }
  if (template === 'quick_match') return readGameChoiceOptions(item.payload) !== null
  if (template === 'order_up') return readGameOrderCards(item.payload) !== null
  return false
}

/** Validate the whole start payload before rendering or touching answers:
 * unsupported template, empty list, or any unplayable/duplicate item rejects
 * the whole game (never a half-playable round). */
export function validateGameStart(start: GameStartOk | null | undefined): GameStartValidity {
  const candidate = start as unknown
  if (!isRecord(candidate) || !isRecord(candidate.game)) return 'invalid'
  const game = candidate.game
  if (!isNonEmptyString(game.game_key) || !isNonEmptyString(game.title_th)) return 'invalid'
  if (typeof game.description_th !== 'string') return 'invalid'
  if (typeof game.template !== 'string') return 'invalid'
  if (!SUPPORTED_TEMPLATES.has(game.template)) return 'unsupported'
  // The intro also dereferences best/attempts/reward: reject a malformed
  // wrapper before rendering rather than crashing later.
  if (!isRecord(candidate.best) || !isFiniteNumber(candidate.best.score)) return 'invalid'
  if (!isFiniteNumber(candidate.best.stars)) return 'invalid'
  if (!isFiniteNumber(candidate.attempts)) return 'invalid'
  if (!isRecord(candidate.reward)) return 'invalid'
  if (
    !isFiniteNumber(candidate.reward.xp_per_clear) ||
    !isFiniteNumber(candidate.reward.daily_cap) ||
    !isFiniteNumber(candidate.reward.daily_xp) ||
    typeof candidate.reward.cleared !== 'boolean'
  ) {
    return 'invalid'
  }
  if (!Array.isArray(candidate.items) || candidate.items.length === 0) return 'empty'
  const seenOrders = new Set<number>()
  for (const item of candidate.items) {
    if (!itemIsPlayable(item, game.template)) return 'invalid'
    if (seenOrders.has(item.order_index)) return 'invalid'
    seenOrders.add(item.order_index)
  }
  return 'ok'
}

function isFeedback(value: unknown): value is GameFeedback {
  if (!isRecord(value)) return false
  if (!isFiniteNumber(value.order_index)) return false
  if (typeof value.correct !== 'boolean') return false
  if (typeof value.correct_answer !== 'string') return false
  if (typeof value.explanation_th !== 'string') return false
  return true
}

/** Full guard over the server result payload: every field the result screen
 * dereferences is checked (finite numbers, stars 1-3, enum reason, typed
 * feedback entries and boolean flags). */
export function isGameSubmitOkPayload(value: unknown): value is GameSubmitOk {
  if (!isRecord(value) || value.ok !== true) return false
  if (!isFiniteNumber(value.score) || !isFiniteNumber(value.accuracy)) return false
  if (!isStarCount(value.stars)) return false
  if (!isFiniteNumber(value.correct_count) || !isFiniteNumber(value.total_items)) return false
  if (!isFiniteNumber(value.longest_streak)) return false
  if (typeof value.passed !== 'boolean') return false
  if (!Array.isArray(value.feedback) || !value.feedback.every(isFeedback)) return false
  if (!isRecord(value.best)) return false
  if (!isFiniteNumber(value.best.score) || !isStarCount(value.best.stars)) return false
  if (typeof value.best.is_personal_best !== 'boolean') return false
  if (!isRecord(value.reward)) return false
  if (!isFiniteNumber(value.reward.xp_awarded) || !isFiniteNumber(value.reward.daily_xp)) return false
  if (!isFiniteNumber(value.reward.daily_cap)) return false
  if (typeof value.reward.reason !== 'string') return false
  if (!REWARD_REASONS.includes(value.reward.reason as GameRewardReason)) return false
  return true
}
