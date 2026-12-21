/**
 * Learning Arcade shared contracts (pure; safe for client and server).
 *
 * The database is the only scoring authority: `ppg_game_start` returns items
 * with client-safe payloads (never answer keys or explanations), and
 * `ppg_game_submit` recomputes correctness, score, stars, personal best and
 * rewards server-side. The helpers below mirror the documented D8/D9
 * provisional contract for the UI without duplicating any server decision.
 */

export const GAME_TEMPLATES = [
  'slide_doctor',
  'quick_match',
  'order_up',
  'scenario_branch',
] as const
export type GameTemplate = (typeof GAME_TEMPLATES)[number]

export const GAME_MODES = ['practice', 'challenge'] as const
export type GameMode = (typeof GAME_MODES)[number]

/** Provisional MVP game keys (D9; owner sign-off pending). */
export const MVP_GAME_KEYS = {
  textDoctor: 'chapter-04-text-doctor',
  chartMatch: 'chapter-06-chart-match',
  timingDirector: 'chapter-08-timing-director',
} as const
export type MvpGameKey = (typeof MVP_GAME_KEYS)[keyof typeof MVP_GAME_KEYS]

/** Provisional reward/scoring constants (D8; owner sign-off pending). */
export const GAME_REWARD_CONTRACT = {
  xpPerClear: 10,
  dailyCap: 50,
  passScore: 600,
  starTwoScore: 700,
  starThreeScore: 900,
} as const

export const GAME_PASS_SCORE = GAME_REWARD_CONTRACT.passScore
export const GAME_XP_PER_CLEAR = GAME_REWARD_CONTRACT.xpPerClear
export const GAME_DAILY_XP_CAP = GAME_REWARD_CONTRACT.dailyCap

/** Request bounds mirrored by the route Zod schema, server helper and RPC. */
export const GAME_MAX_ANSWER_KEYS = 50
export const GAME_MAX_ANSWER_LENGTH = 512

/**
 * Answer values are option keys or comma-joined card keys. Reject C0 control
 * characters (including NUL, tab, newline) and DEL before any upstream JSONB
 * round trip: PostgREST/Postgres rejects NUL escapes with a 500-class error.
 */
export function hasGameAnswerControlChars(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

const GAME_KEY_RE = /^[a-z0-9][a-z0-9-]{2,63}$/

export function isGameKey(value: unknown): value is string {
  return typeof value === 'string' && GAME_KEY_RE.test(value)
}

/** 3 stars at >=900, 2 at >=700, otherwise 1 (attempt scores are 0..1000). */
export function gameStarsForScore(score: number): 1 | 2 | 3 {
  if (score >= GAME_REWARD_CONTRACT.starThreeScore) return 3
  if (score >= GAME_REWARD_CONTRACT.starTwoScore) return 2
  return 1
}

export function gamePassed(score: number): boolean {
  return score >= GAME_PASS_SCORE
}

export type GameResultBand = 'not_cleared' | 'cleared' | 'two_stars' | 'three_stars'

/** Label-band contract for result screens (copy lives in messages/th.json). */
export function gameResultBand(score: number): GameResultBand {
  if (score >= GAME_REWARD_CONTRACT.starThreeScore) return 'three_stars'
  if (score >= GAME_REWARD_CONTRACT.starTwoScore) return 'two_stars'
  if (score >= GAME_PASS_SCORE) return 'cleared'
  return 'not_cleared'
}

/** Canonical order_up answer string: comma-joined card keys, no spaces. */
export function formatOrderAnswer(keys: readonly string[]): string {
  return keys.map((key) => key.trim()).filter((key) => key.length > 0).join(',')
}

/** Parse a canonical order_up answer into ordered card keys. */
export function parseOrderAnswer(answer: string): string[] {
  return answer
    .split(',')
    .map((key) => key.trim())
    .filter((key) => key.length > 0)
}

// ---------------------------------------------------------------------------
// Item payload shapes (client-safe; stored in ppg_game_items.payload).
// ---------------------------------------------------------------------------

export interface GameChoiceOption {
  key: string
  text_th: string
}

export interface SlideDoctorSlide {
  title_th: string
  lines: string[]
}

export interface SlideDoctorPayload {
  slide: SlideDoctorSlide
  options: GameChoiceOption[]
}

export interface QuickMatchPayload {
  options: GameChoiceOption[]
}

export interface OrderUpCard {
  key: string
  text_th: string
}

export interface OrderUpPayload {
  /** Cards in a non-answer presentation order; the player reorders them. */
  cards: OrderUpCard[]
}

export interface ScenarioBranchPayload {
  options: GameChoiceOption[]
}

export type GameItemPayload =
  | SlideDoctorPayload
  | QuickMatchPayload
  | OrderUpPayload
  | ScenarioBranchPayload

export interface GameSummary {
  game_key: string
  chapter_key: string
  template: GameTemplate
  title_th: string
  description_th: string
}

export interface GameItem {
  order_index: number
  prompt_th: string
  payload: GameItemPayload
}

export interface GameBest {
  score: number
  stars: number
}

export interface GameStartReward {
  xp_per_clear: number
  daily_cap: number
  daily_xp: number
  cleared: boolean
}

export interface GameStartOk {
  status: 'ok'
  game: GameSummary
  items: GameItem[]
  best: GameBest
  attempts: number
  reward: GameStartReward
}

export type GameStartFailureStatus =
  | 'unauthorized'
  | 'denied'
  | 'invalid_input'
  | 'not_found'
  | 'not-configured'
  | 'error'

export interface GameStartError {
  status: GameStartFailureStatus
  detail?: string
}

export type GameStartResult = GameStartOk | GameStartError

export interface GameSubmitRequest {
  game_key: string
  answers: Record<string, string>
  mode?: GameMode
  duration_ms?: number | null
}

export interface GameFeedback {
  order_index: number
  correct: boolean
  /** Option key for choice templates; canonical comma order for order_up. */
  correct_answer: string
  explanation_th: string
}

export interface GameSubmitBest extends GameBest {
  is_personal_best: boolean
}

export type GameRewardReason = 'first_clear' | 'replay' | 'daily_cap' | 'not_cleared'

export interface GameSubmitReward {
  xp_awarded: number
  daily_xp: number
  daily_cap: number
  reason: GameRewardReason
}

export interface GameSubmitOk {
  ok: true
  score: number
  accuracy: number
  stars: number
  correct_count: number
  total_items: number
  longest_streak: number
  passed: boolean
  feedback: GameFeedback[]
  best: GameSubmitBest
  reward: GameSubmitReward
}

export type GameSubmitFailureStatus =
  | 'unauthorized'
  | 'denied'
  | 'invalid_input'
  | 'not_found'
  | 'conflict'
  | 'too_many_requests'
  | 'not-configured'
  | 'error'

export interface GameSubmitError {
  ok: false
  status: GameSubmitFailureStatus
  detail: string
}

export type GameSubmitResult = GameSubmitOk | GameSubmitError

/** Type guard for a choice-template item payload. */
export function gameChoiceOptions(payload: unknown): GameChoiceOption[] {
  if (!payload || typeof payload !== 'object') return []
  const options = (payload as { options?: unknown }).options
  if (!Array.isArray(options)) return []
  return options.filter(
    (option): option is GameChoiceOption =>
      !!option &&
      typeof option === 'object' &&
      typeof (option as GameChoiceOption).key === 'string' &&
      typeof (option as GameChoiceOption).text_th === 'string',
  )
}

/** Type guard for an order_up item payload. */
export function gameOrderCards(payload: unknown): OrderUpCard[] {
  if (!payload || typeof payload !== 'object') return []
  const cards = (payload as { cards?: unknown }).cards
  if (!Array.isArray(cards)) return []
  return cards.filter(
    (card): card is OrderUpCard =>
      !!card &&
      typeof card === 'object' &&
      typeof (card as OrderUpCard).key === 'string' &&
      typeof (card as OrderUpCard).text_th === 'string',
  )
}
