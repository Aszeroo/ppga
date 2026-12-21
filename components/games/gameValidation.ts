import {
  GAME_MAX_ANSWER_KEYS,
  isGameKey,
  type GameChoiceOption,
  type GameFeedback,
  type GameItem,
  type GameRewardReason,
  type GameStartOk,
  type GameSubmitOk,
  type OrderUpCard,
} from '../../lib/games'

/**
 * Client-boundary guards for Learning Arcade payloads.
 *
 * The server already validates its RPC responses, but the player must never
 * crash or render a partial round when a malformed item list or success
 * payload slips through. Every helper is pure and fails closed: an item is
 * either fully playable or the whole game renders the Thai unavailable state.
 * Bounds mirror `lib/sup/games.ts` and the RPC contract (scores 0..1000,
 * accuracy 0..1, stars, item and feedback counts, unique order indexes).
 */

export type GameStartValidity = 'ok' | 'unsupported' | 'empty' | 'invalid'

const SUPPORTED_TEMPLATES = new Set(['slide_doctor', 'quick_match', 'order_up'])
const REWARD_REASONS: readonly GameRewardReason[] = [
  'first_clear',
  'replay',
  'daily_cap',
  'not_cleared',
]
const CHAPTER_KEY_RE = /^chapter-\d{2}$/
const MAX_REWARD_VALUE = 100000
const MAX_CHOICE_OPTIONS = 10
const MAX_SLIDE_LINES = 20

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isIntInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

function isSubmitStarCount(value: unknown): value is number {
  return isIntInRange(value, 1, 3)
}

export interface SlideShape {
  title: string
  lines: string[]
}

/** Strict slide extractor: non-empty title and 1..20 non-empty lines. */
export function readGameSlide(payload: unknown): SlideShape | null {
  if (!isRecord(payload)) return null
  const slide = payload.slide
  if (!isRecord(slide)) return null
  if (!isNonEmptyString(slide.title_th)) return null
  const rawLines = slide.lines
  if (!Array.isArray(rawLines) || rawLines.length === 0 || rawLines.length > MAX_SLIDE_LINES)
    return null
  if (!rawLines.every(isNonEmptyString)) return null
  return { title: slide.title_th, lines: rawLines }
}

/** Strict choice extractor: 2..10 options with unique non-empty keys and
 * non-empty Thai labels. */
export function readGameChoiceOptions(payload: unknown): GameChoiceOption[] | null {
  if (!isRecord(payload)) return null
  const raw = payload.options
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > MAX_CHOICE_OPTIONS) return null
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

/** Strict order_up extractor: 2..50 cards with unique non-empty keys and
 * non-empty Thai labels. */
export function readGameOrderCards(payload: unknown): OrderUpCard[] | null {
  if (!isRecord(payload)) return null
  const raw = payload.cards
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > GAME_MAX_ANSWER_KEYS) return null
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
  if (!isIntInRange(item.order_index, 1, GAME_MAX_ANSWER_KEYS)) return false
  if (template === 'slide_doctor') {
    return readGameSlide(item.payload) !== null && readGameChoiceOptions(item.payload) !== null
  }
  if (template === 'quick_match') return readGameChoiceOptions(item.payload) !== null
  if (template === 'order_up') return readGameOrderCards(item.payload) !== null
  return false
}

/** Validate the whole start payload before rendering or touching answers:
 * non-ok status, unsupported template, empty list, or any unplayable/duplicate
 * item rejects the whole game (never a half-playable round). Bounds mirror
 * the server start contract. */
export function validateGameStart(start: GameStartOk | null | undefined): GameStartValidity {
  const candidate = start as unknown
  if (!isRecord(candidate) || candidate.status !== 'ok') return 'invalid'
  if (!isRecord(candidate.game)) return 'invalid'
  const game = candidate.game
  if (!isNonEmptyString(game.game_key) || !isGameKey(game.game_key)) return 'invalid'
  if (!isNonEmptyString(game.chapter_key) || !CHAPTER_KEY_RE.test(game.chapter_key)) return 'invalid'
  if (!isNonEmptyString(game.title_th) || !isNonEmptyString(game.description_th)) return 'invalid'
  if (typeof game.template !== 'string') return 'invalid'
  if (!SUPPORTED_TEMPLATES.has(game.template)) return 'unsupported'
  // The intro also dereferences best/attempts/reward: reject a malformed
  // wrapper before rendering rather than crashing later.
  if (!isRecord(candidate.best) || !isRecord(candidate.reward)) return 'invalid'
  if (!isIntInRange(candidate.best.score, 0, 1000)) return 'invalid'
  if (!isIntInRange(candidate.best.stars, 0, 3)) return 'invalid'
  if (!isIntInRange(candidate.attempts, 0, Number.MAX_SAFE_INTEGER)) return 'invalid'
  if (
    !isIntInRange(candidate.reward.xp_per_clear, 0, MAX_REWARD_VALUE) ||
    !isIntInRange(candidate.reward.daily_cap, 0, MAX_REWARD_VALUE) ||
    !isIntInRange(candidate.reward.daily_xp, 0, MAX_REWARD_VALUE) ||
    typeof candidate.reward.cleared !== 'boolean'
  ) {
    return 'invalid'
  }
  if (!Array.isArray(candidate.items) || candidate.items.length === 0) return 'empty'
  if (candidate.items.length > GAME_MAX_ANSWER_KEYS) return 'invalid'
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
  if (!isIntInRange(value.order_index, 1, GAME_MAX_ANSWER_KEYS)) return false
  if (typeof value.correct !== 'boolean') return false
  if (!isNonEmptyString(value.correct_answer)) return false
  if (!isNonEmptyString(value.explanation_th)) return false
  return true
}

/** Whether the server feedback covers exactly the round's items (one entry
 * per item order index, no extra/missing entries). */
export function gameFeedbackCoversItems(
  feedback: readonly GameFeedback[],
  items: readonly GameItem[],
): boolean {
  if (!Array.isArray(feedback) || !Array.isArray(items) || items.length === 0) return false
  if (feedback.length !== items.length) return false
  const itemOrders = new Set<number>()
  for (const item of items) {
    if (!item || !isIntInRange(item.order_index, 1, GAME_MAX_ANSWER_KEYS)) return false
    if (itemOrders.has(item.order_index)) return false
    itemOrders.add(item.order_index)
  }
  const seenOrders = new Set<number>()
  for (const entry of feedback) {
    if (!isRecord(entry)) return false
    if (!isIntInRange(entry.order_index, 1, GAME_MAX_ANSWER_KEYS)) return false
    if (!itemOrders.has(entry.order_index) || seenOrders.has(entry.order_index)) return false
    seenOrders.add(entry.order_index)
  }
  return seenOrders.size === itemOrders.size
}

/** Full guard over the server result payload, mirroring the server helper's
 * contract: score 0..1000, accuracy 0..1, integer stars 1..3, item counts
 * bounded by total_items, 1..50 integer total_items, unique 1..50 feedback
 * order indexes with non-empty answer/explanation, feedback length equal to
 * total_items, integer best/reward values and an enum reward reason. */
export function isGameSubmitOkPayload(value: unknown): value is GameSubmitOk {
  if (!isRecord(value) || value.ok !== true) return false
  if (!isIntInRange(value.score, 0, 1000)) return false
  if (!isFiniteNumber(value.accuracy) || value.accuracy < 0 || value.accuracy > 1) return false
  if (!isSubmitStarCount(value.stars)) return false
  const totalItems = value.total_items
  if (!isIntInRange(totalItems, 1, GAME_MAX_ANSWER_KEYS)) return false
  if (!isIntInRange(value.correct_count, 0, totalItems)) return false
  if (!isIntInRange(value.longest_streak, 0, totalItems)) return false
  if (typeof value.passed !== 'boolean' || !Array.isArray(value.feedback)) return false
  if (value.feedback.length !== totalItems) return false
  const seenOrders = new Set<number>()
  for (const entry of value.feedback) {
    if (!isFeedback(entry)) return false
    if (seenOrders.has(entry.order_index)) return false
    seenOrders.add(entry.order_index)
  }
  if (!isRecord(value.best) || !isRecord(value.reward)) return false
  if (!isIntInRange(value.best.score, 0, 1000) || !isSubmitStarCount(value.best.stars)) return false
  if (typeof value.best.is_personal_best !== 'boolean') return false
  if (
    !isIntInRange(value.reward.xp_awarded, 0, MAX_REWARD_VALUE) ||
    !isIntInRange(value.reward.daily_xp, 0, MAX_REWARD_VALUE) ||
    !isIntInRange(value.reward.daily_cap, 0, MAX_REWARD_VALUE)
  ) {
    return false
  }
  if (typeof value.reward.reason !== 'string') return false
  if (!REWARD_REASONS.includes(value.reward.reason as GameRewardReason)) return false
  return true
}
