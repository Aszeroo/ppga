import {
  GAME_DAILY_XP_CAP,
  GAME_MAX_ANSWER_KEYS,
  GAME_XP_PER_CLEAR,
  gameAnswerSyntaxValid,
  gameChartLabPayload,
  gameHotspotPayload,
  gamePassed,
  gameSlideClinicPayload,
  gameStageCuePayload,
  gameStarsForScore,
  gameStoryOrderPayload,
  isGameKey,
  parseChartLabAnswer,
  parseHotspotAnswer,
  parseSlideClinicAnswer,
  parseStageCueAnswer,
  parseStoryOrderAnswer,
  type GameFeedback,
  type GameItem,
  type GameItemPayload,
  type GameRewardReason,
  type GameStartOk,
  type GameSubmitOk,
  type GameTemplate,
} from '../../lib/games'

/**
 * Client-boundary guards for Learning Arcade payloads.
 *
 * The server already validates its RPC responses, but the player must never
 * crash or render a partial round when a malformed item list or success
 * payload slips through. Every helper is pure and fails closed: an item is
 * either fully playable or the whole game renders the Thai unavailable state.
 * Item payloads are validated by the shared `lib/games` guards so the client
 * and server agree on the interactive template contracts; answers are
 * canonical template strings checked with `gameAnswerSyntaxValid`. Bounds
 * mirror `lib/sup/games.ts` and the RPC contract (scores 0..1000, accuracy
 * 0..1, stars, item and feedback counts, unique order indexes).
 */

export type GameStartValidity = 'ok' | 'unsupported' | 'empty' | 'invalid'

/**
 * Arcade Rush (API mode `'challenge'`) rules: 15 seconds per mission, 3 hearts
 * per run, and Combo Fever at a 3-mission streak. Training (`'practice'`) has
 * no mission clock and keeps going at zero hearts.
 */
export const GAME_MISSION_SECONDS = 15
export const GAME_MAX_HEARTS = 3
export const GAME_FEVER_MIN_COMBO = 3
export const GAME_LOW_TIME_SECONDS = 5
/** READY/GO gate (JS fallback matches the 160ms + 180ms delay + 220ms CSS slam). */
export const GAME_READY_MS = 400
/** Hard ceiling for a single `/api/games/check` request so a hung request surfaces. */
export const GAME_CHECK_TIMEOUT_MS = 9000
/** Grace after the mission clock expires before an in-flight check is aborted. */
export const GAME_CHECK_EXPIRY_GRACE_MS = 1500

/**
 * Re-export the shared grade helper/contract from `lib/games.ts` so existing
 * client-boundary imports keep one source of truth (no duplicated thresholds
 * in the UI layer).
 */
export { gameGradeForScore, type GameGrade } from '../../lib/games'

const SUPPORTED_TEMPLATES = new Set([
  'slide_clinic',
  'chart_lab',
  'stage_cue',
  'story_order',
  'hotspot',
])
const REWARD_REASONS: readonly (GameRewardReason | 'preview')[] = [
  'first_clear',
  'replay',
  'daily_cap',
  'not_cleared',
  'preview',
]
const CHAPTER_KEY_RE = /^chapter-\d{2}$/
const MAX_REWARD_VALUE = 100000
// The RPC stores `round(accuracy, 4)`; exact ratios can differ from the
// rounded value by at most 0.00005. Allow a tiny float/rounding margin.
const ACCURACY_TOLERANCE = 0.0001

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

/** Narrow an item payload through the shared template guards; malformed or
 * mismatched payloads return null (the whole game becomes unavailable). */
export function readGamePayload(template: unknown, payload: unknown): GameItemPayload | null {
  if (template === 'slide_clinic') return gameSlideClinicPayload(payload)
  if (template === 'chart_lab') return gameChartLabPayload(payload)
  if (template === 'stage_cue') return gameStageCuePayload(payload)
  if (template === 'story_order') return gameStoryOrderPayload(payload)
  if (template === 'hotspot') return gameHotspotPayload(payload)
  return null
}

/** Whether a submitted answer is non-empty and matches the template's
 * canonical syntax (the server applies the same syntax check). */
export function isValidGameAnswer(template: GameTemplate, answer: unknown): answer is string {
  return (
    typeof answer === 'string' &&
    answer.trim().length > 0 &&
    gameAnswerSyntaxValid(template, answer)
  )
}

/**
 * Whether an item's stored answer is COMPLETE enough to submit. Items emit
 * canonical partial drafts while the learner is still working (so navigation
 * keeps partial progress), so the player must gate submission on completeness
 * rather than merely non-empty syntax:
 * - slide_clinic: every payload zone is assigned a known tool
 * - chart_lab: a chart type is selected and the canonical syntax is valid
 * - stage_cue: every payload slot is assigned a known cue
 * - story_order: every payload slot is assigned a known card key, each card
 *   used exactly once (a full permutation)
 * - hotspot: the picked key is one of the payload's hotspot keys
 * Malformed payloads fail closed. The server still validates syntax and
 * completeness on submit.
 */
export function isGameAnswerComplete(
  item: Pick<GameItem, 'payload'> | null | undefined,
  answer: unknown,
): boolean {
  if (!isRecord(item) || typeof answer !== 'string') return false
  const trimmed = answer.trim()
  if (trimmed.length === 0) return false
  const payload = (item as { payload?: unknown }).payload
  if (!isRecord(payload)) return false
  if (payload.kind === 'slide_clinic') {
    const parsedPayload = gameSlideClinicPayload(payload)
    if (!parsedPayload || !gameAnswerSyntaxValid('slide_clinic', trimmed)) return false
    const parsed = parseSlideClinicAnswer(trimmed)
    const toolKeys = new Set(parsedPayload.tools.map((tool) => tool.key))
    const zoneKeys = new Set(parsedPayload.zones.map((zone) => zone.key))
    if (Object.keys(parsed).some((key) => !zoneKeys.has(key))) return false
    return parsedPayload.zones.every((zone) => {
      const toolKey = parsed[zone.key]
      return typeof toolKey === 'string' && toolKeys.has(toolKey)
    })
  }
  if (payload.kind === 'chart_lab') {
    const parsedPayload = gameChartLabPayload(payload)
    if (!parsedPayload || !gameAnswerSyntaxValid('chart_lab', trimmed)) return false
    return parseChartLabAnswer(trimmed).type.length > 0
  }
  if (payload.kind === 'stage_cue') {
    const parsedPayload = gameStageCuePayload(payload)
    if (!parsedPayload || !gameAnswerSyntaxValid('stage_cue', trimmed)) return false
    const parsed = parseStageCueAnswer(trimmed)
    const cueKeys = new Set(parsedPayload.cueOptions.map((cue) => cue.key))
    const slotKeys = new Set(parsedPayload.slots.map((slot) => slot.key))
    if (Object.keys(parsed).some((key) => !slotKeys.has(key))) return false
    return parsedPayload.slots.every((slot) => {
      const cueKey = parsed[slot.key]
      return typeof cueKey === 'string' && cueKeys.has(cueKey)
    })
  }
  if (payload.kind === 'story_order') {
    const parsedPayload = gameStoryOrderPayload(payload)
    if (!parsedPayload || !gameAnswerSyntaxValid('story_order', trimmed)) return false
    const parsed = parseStoryOrderAnswer(trimmed)
    const slotKeys = new Set(parsedPayload.slots.map((slot) => slot.key))
    const cardKeys = new Set(parsedPayload.cards.map((card) => card.key))
    if (Object.keys(parsed).some((key) => !slotKeys.has(key))) return false
    const usedCards = new Set<string>()
    for (const slot of parsedPayload.slots) {
      const cardKey = parsed[slot.key]
      if (typeof cardKey !== 'string' || !cardKeys.has(cardKey) || usedCards.has(cardKey)) {
        return false
      }
      usedCards.add(cardKey)
    }
    return usedCards.size === parsedPayload.cards.length
  }
  if (payload.kind === 'hotspot') {
    const parsedPayload = gameHotspotPayload(payload)
    if (!parsedPayload || !gameAnswerSyntaxValid('hotspot', trimmed)) return false
    const pick = parseHotspotAnswer(trimmed)
    const hotspotKeys = new Set(
      parsedPayload.groups.flatMap((group) => group.hotspots.map((hotspot) => hotspot.key)),
    )
    return pick.length > 0 && hotspotKeys.has(pick)
  }
  return false
}

/** Whether one item is playable for the active template. */
export function itemIsPlayable(item: unknown, template: unknown): item is GameItem {
  if (!isRecord(item)) return false
  if (!isNonEmptyString(item.prompt_th)) return false
  if (!isIntInRange(item.order_index, 1, GAME_MAX_ANSWER_KEYS)) return false
  return readGamePayload(template, item.payload) !== null
}

/** Validate the whole start payload before rendering or touching answers:
 * non-ok status, unsupported template, empty list, or any unplayable/duplicate
 * item rejects the whole game (never a half-playable round). Bounds mirror
 * the server start contract. */
export function validateGameStart(
  start: GameStartOk | null | undefined,
  options: { preview?: boolean } = {},
): GameStartValidity {
  const preview = options.preview === true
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
  const best = candidate.best
  if (!isIntInRange(best.score, 0, 1000)) return 'invalid'
  if (!isIntInRange(best.stars, 0, 3)) return 'invalid'
  const attempts = candidate.attempts
  if (!isIntInRange(attempts, 0, Number.MAX_SAFE_INTEGER)) return 'invalid'
  // Server contract: no attempts => { score: 0, stars: 0 }; with attempts,
  // best.stars is derived from the best attempt's score (1..3).
  if (attempts === 0) {
    if (best.score !== 0 || best.stars !== 0) return 'invalid'
  } else if (best.stars < 1 || best.stars !== gameStarsForScore(best.score)) {
    return 'invalid'
  }
  // Admin preview starts are stateless: neutral best/attempts only.
  if (preview && (attempts !== 0 || best.score !== 0 || best.stars !== 0)) return 'invalid'
  const reward = candidate.reward
  if (
    !isIntInRange(reward.xp_per_clear, 0, MAX_REWARD_VALUE) ||
    !isIntInRange(reward.daily_cap, 0, MAX_REWARD_VALUE) ||
    !isIntInRange(reward.daily_xp, 0, MAX_REWARD_VALUE) ||
    typeof reward.cleared !== 'boolean'
  ) {
    return 'invalid'
  }
  // Admin preview starts carry zero XP and no saved stats; learner starts
  // keep the full reward contract strict.
  if (preview) {
    if (
      reward.xp_per_clear !== 0 ||
      reward.daily_cap !== GAME_DAILY_XP_CAP ||
      reward.daily_xp !== 0 ||
      reward.cleared !== false
    ) {
      return 'invalid'
    }
  } else if (
    reward.xp_per_clear !== GAME_XP_PER_CLEAR ||
    reward.daily_cap !== GAME_DAILY_XP_CAP ||
    reward.daily_xp > reward.daily_cap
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
 * contract and server-computed cross-field invariants: score 0..1000,
 * accuracy 0..1 matching correct_count/total_items (4-decimal rounding),
 * stars derived from score, passed derived from score, item counts bounded by
 * total_items, 1..50 integer total_items, feedback length equal to total_items
 * with unique order indexes in 1..50 (item order indexes may be sparse, so the
 * count must equal total_items rather than a contiguous 1..total_items range)
 * and non-empty answer/explanation whose correct count equals correct_count,
 * integer best/reward values with
 * best.stars derived from best.score, daily XP within the cap, xp_awarded
 * matching the reward reason/XP contract, and an enum reward reason consistent
 * with passed. */
export function isGameSubmitOkPayload(value: unknown): value is GameSubmitOk {
  if (!isRecord(value) || value.ok !== true) return false
  if (!isIntInRange(value.score, 0, 1000)) return false
  if (!isFiniteNumber(value.accuracy) || value.accuracy < 0 || value.accuracy > 1) return false
  if (!isSubmitStarCount(value.stars)) return false
  if (value.stars !== gameStarsForScore(value.score)) return false
  if (typeof value.passed !== 'boolean' || value.passed !== gamePassed(value.score)) return false
  const totalItems = value.total_items
  if (!isIntInRange(totalItems, 1, GAME_MAX_ANSWER_KEYS)) return false
  if (!isIntInRange(value.correct_count, 0, totalItems)) return false
  if (Math.abs(value.accuracy - value.correct_count / totalItems) > ACCURACY_TOLERANCE) return false
  if (!isIntInRange(value.longest_streak, 0, totalItems)) return false
  if (!Array.isArray(value.feedback)) return false
  if (value.feedback.length !== totalItems) return false
  const seenOrders = new Set<number>()
  let feedbackCorrect = 0
  for (const entry of value.feedback) {
    if (!isFeedback(entry)) return false
    if (entry.correct) feedbackCorrect++
    if (seenOrders.has(entry.order_index)) return false
    seenOrders.add(entry.order_index)
  }
  if (feedbackCorrect !== value.correct_count) return false
  if (!isRecord(value.best) || !isRecord(value.reward)) return false
  if (!isIntInRange(value.best.score, 0, 1000) || !isSubmitStarCount(value.best.stars)) return false
  if (value.best.stars !== gameStarsForScore(value.best.score)) return false
  if (typeof value.best.is_personal_best !== 'boolean') return false
  const reward = value.reward
  if (
    !isIntInRange(reward.xp_awarded, 0, MAX_REWARD_VALUE) ||
    !isIntInRange(reward.daily_xp, 0, MAX_REWARD_VALUE) ||
    !isIntInRange(reward.daily_cap, 0, MAX_REWARD_VALUE)
  ) {
    return false
  }
  if (reward.daily_cap !== GAME_DAILY_XP_CAP) return false
  if (reward.daily_xp > reward.daily_cap || reward.xp_awarded > reward.daily_xp) return false
  if (typeof reward.reason !== 'string') return false
  if (!REWARD_REASONS.includes(reward.reason as GameRewardReason | 'preview')) return false
  if (reward.reason === 'preview') {
    // Admin preview: no XP and no personal-best claim; pass/fail still follows
    // the server score like a learner round.
    if (reward.xp_awarded !== 0 || reward.daily_xp !== 0) return false
    if (value.best.is_personal_best !== false) return false
    return true
  }
  if (reward.reason === 'first_clear') {
    if (reward.xp_awarded !== GAME_XP_PER_CLEAR) return false
  } else if (reward.xp_awarded !== 0) {
    return false
  }
  if (reward.reason === 'not_cleared') {
    if (value.passed) return false
  } else if (!value.passed) {
    return false
  }
  return true
}
