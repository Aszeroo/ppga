/**
 * Learning Arcade shared contracts (pure; safe for client and server).
 *
 * The database is the only scoring authority: `ppg_game_start` returns items
 * with client-safe payloads (never answer keys or explanations), and
 * `ppg_game_submit` recomputes correctness, score, stars, personal best and
 * rewards server-side. `ppg_game_check_item` provides a read-only immediate
 * per-item check for the HUD (it reveals only the item just submitted and
 * writes no attempt or XP). The helpers below mirror the documented D8/D9
 * provisional contract for the UI without duplicating any server decision.
 */

export const GAME_TEMPLATES = [
  'slide_clinic',
  'chart_lab',
  'stage_cue',
  'story_order',
  'hotspot',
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

/**
 * Result-screen letter-grade thresholds (Phase 3 Game Feel, Game Feel QA).
 * S >= 900, A >= 800, B >= 700, otherwise C. Presentation only: the grade is
 * never submitted, stored, or used for stars, pass state, or rewards.
 */
export const GAME_GRADE_CONTRACT = {
  sMinScore: 900,
  aMinScore: 800,
  bMinScore: 700,
} as const

export type GameGrade = 'S' | 'A' | 'B' | 'C'

/** Request bounds mirrored by the route Zod schema, server helper and RPC. */
export const GAME_MAX_ANSWER_KEYS = 50
export const GAME_MAX_ANSWER_LENGTH = 512

/**
 * Answer values are template-specific canonical strings: `z1=<tool>|z2=<tool>`
 * for slide_clinic, `type=<chart>|elements=<a+b>` for chart_lab,
 * `s1=<cue>|s2=<cue>|s3=<cue>` for stage_cue, `s1=<card>|s2=<card>|...` for
 * story_order, and `pick=<hotspot>` for hotspot. Reject C0 control characters
 * (including NUL, tab, newline) and DEL before any upstream JSONB round trip:
 * PostgREST/Postgres rejects NUL escapes with a 500-class error.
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

/**
 * Map a server score (contract 0..1000) to its result-screen letter grade
 * using `GAME_GRADE_CONTRACT`: S >= 900, A >= 800, B >= 700, otherwise C.
 * Presentation only; stars, pass state and rewards remain server-derived.
 *
 * Defensive out-of-range handling: non-finite values (NaN, +/-Infinity) fall
 * back to C; negative scores are below every threshold and return C; 1000 is
 * S, and values above 1000 stay S because the thresholds are the only
 * decision.
 */
export function gameGradeForScore(score: number): GameGrade {
  if (!Number.isFinite(score)) return 'C'
  if (score >= GAME_GRADE_CONTRACT.sMinScore) return 'S'
  if (score >= GAME_GRADE_CONTRACT.aMinScore) return 'A'
  if (score >= GAME_GRADE_CONTRACT.bMinScore) return 'B'
  return 'C'
}

export interface GameScoreProgress {
  correctCount: number
  totalItems: number
  answeredCount: number
  longestStreak: number
}

function clampProgressCount(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, Math.trunc(value)))
}

/**
 * Pure HUD score projection matching the server scoring formula in
 * `ppg_game_submit`:
 *
 *   round(1000 * (0.7 * correct/total + 0.2 * answered/total
 *                 + 0.1 * longestStreak/total))
 *
 * The server hard-codes completion = 1 because submit requires every item to
 * be answered; during play `answeredCount / totalItems` projects the same
 * formula and converges to the server score when every item is answered.
 * Uses exact integer arithmetic with half-up rounding (Postgres
 * round(numeric) on non-negative values) so known server outputs agree:
 * 6/6 answered/all-streak -> 1000; 0/6 answered -> 200; 3/6 with 3-streak ->
 * 600; 5/6 with 5-streak -> 867; 3/6 with 1-streak -> 567.
 *
 * Inputs are clamped defensively: answered to 0..total, correct to
 * 0..answered, longestStreak to 0..correct. A non-positive/non-finite total
 * returns 0. The result is always an integer 0..1000.
 */
export function gameScoreForProgress({
  correctCount,
  totalItems,
  answeredCount,
  longestStreak,
}: GameScoreProgress): number {
  if (!Number.isFinite(totalItems)) return 0
  const total = Math.trunc(totalItems)
  if (total <= 0) return 0
  const answered = clampProgressCount(answeredCount, 0, total)
  const correct = clampProgressCount(correctCount, 0, answered)
  const longest = clampProgressCount(longestStreak, 0, correct)
  // 1000 * (0.7*c/t + 0.2*a/t + 0.1*l/t) = (700*c + 200*a + 100*l) / t
  const numerator = 700 * correct + 200 * answered + 100 * longest
  const rounded = Math.floor((2 * numerator + total) / (2 * total))
  return Math.max(0, Math.min(1000, rounded))
}

// ---------------------------------------------------------------------------
// Canonical answer syntax + format/parse helpers.
// ---------------------------------------------------------------------------

const SLIDE_CLINIC_ANSWER_RE =
  /^z[1-9][0-9]*=[a-z0-9_]+(\|z[1-9][0-9]*=[a-z0-9_]+)*$/
const CHART_LAB_ANSWER_RE =
  /^type=[a-z0-9_]+\|elements=([a-z0-9_]+(\+[a-z0-9_]+)*)?$/
const STAGE_CUE_ANSWER_RE =
  /^s[1-9][0-9]*=[a-z0-9_]+(\|s[1-9][0-9]*=[a-z0-9_]+)*$/
const STORY_ORDER_ANSWER_RE =
  /^s[1-9][0-9]*=[a-z0-9_]+(\|s[1-9][0-9]*=[a-z0-9_]+)*$/
const HOTSPOT_ANSWER_RE = /^pick=[a-z0-9_]+$/

const ANCHOR_KEY_RE = /^[a-z0-9_]+$/
const ZONE_KEY_RE = /^z[1-9][0-9]*$/
const SLOT_KEY_RE = /^s[1-9][0-9]*$/

export const STAGE_CUE_EFFECTS = ['fade', 'slide', 'zoom', 'pop', 'pulse', 'exit'] as const
export type StageCueEffect = (typeof STAGE_CUE_EFFECTS)[number]

const STAGE_CUE_EFFECT_SET = new Set<string>(STAGE_CUE_EFFECTS)

/** True when `answer` matches the server-side syntax check for `template`. */
export function gameAnswerSyntaxValid(template: GameTemplate, answer: string): boolean {
  if (typeof answer !== 'string') return false
  const trimmed = answer.trim()
  if (template === 'slide_clinic') return SLIDE_CLINIC_ANSWER_RE.test(trimmed)
  if (template === 'chart_lab') return CHART_LAB_ANSWER_RE.test(trimmed)
  if (template === 'stage_cue') return STAGE_CUE_ANSWER_RE.test(trimmed)
  if (template === 'story_order') return STORY_ORDER_ANSWER_RE.test(trimmed)
  if (template === 'hotspot') return HOTSPOT_ANSWER_RE.test(trimmed)
  return false
}

function anchorSortNumber(key: string): number {
  const match = /(\d+)$/.exec(key)
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER
}

function compareAnchorKeys(left: string, right: string): number {
  const leftNumber = anchorSortNumber(left)
  const rightNumber = anchorSortNumber(right)
  if (leftNumber !== rightNumber) return leftNumber - rightNumber
  return left < right ? -1 : left > right ? 1 : 0
}

function formatAnchorAssignments(assignments: Record<string, string>): string {
  return Object.entries(assignments)
    .map(([key, value]) => [key.trim(), value.trim()] as const)
    .filter(([key, value]) => key.length > 0 && value.length > 0)
    .sort(([left], [right]) => compareAnchorKeys(left, right))
    .map(([key, value]) => `${key}=${value}`)
    .join('|')
}

function parseAnchorAssignments(answer: string): Record<string, string> {
  const parsed = new Map<string, string>()
  for (const token of answer.split('|')) {
    const trimmed = token.trim()
    const equalsAt = trimmed.indexOf('=')
    if (equalsAt <= 0) continue
    const key = trimmed.slice(0, equalsAt).trim()
    const value = trimmed.slice(equalsAt + 1).trim()
    if (key.length > 0 && value.length > 0) parsed.set(key, value)
  }
  const sorted = [...parsed.entries()].sort(([left], [right]) =>
    compareAnchorKeys(left, right),
  )
  const record: Record<string, string> = {}
  for (const [key, value] of sorted) record[key] = value
  return record
}

/** Canonical slide_clinic answer: `z1=<tool>|z2=<tool>`, sorted by zone key. */
export function formatSlideClinicAnswer(assignments: Record<string, string>): string {
  return formatAnchorAssignments(assignments)
}

/** Parse a slide_clinic answer into a zone -> tool record sorted by zone key. */
export function parseSlideClinicAnswer(answer: string): Record<string, string> {
  return parseAnchorAssignments(answer)
}

/** Canonical chart_lab answer: `type=<chart>|elements=<sorted + joined>` (empty allowed). */
export function formatChartLabAnswer(type: string, elements: readonly string[]): string {
  const chartType = type.trim()
  const sortedElements = Array.from(
    new Set(
      elements
        .map((element) => element.trim())
        .filter((element) => element.length > 0),
    ),
  ).sort()
  return `type=${chartType}|elements=${sortedElements.join('+')}`
}

/** Parse a chart_lab answer into its chart type and sorted element keys. */
export function parseChartLabAnswer(answer: string): { type: string; elements: string[] } {
  let type = ''
  let elements: string[] = []
  for (const token of answer.split('|')) {
    const trimmed = token.trim()
    if (trimmed.startsWith('type=')) {
      type = trimmed.slice('type='.length).trim()
    } else if (trimmed.startsWith('elements=')) {
      elements = Array.from(
        new Set(
          trimmed
            .slice('elements='.length)
            .split('+')
            .map((element) => element.trim())
            .filter((element) => element.length > 0),
        ),
      ).sort()
    }
  }
  return { type, elements }
}

/** Canonical stage_cue answer: `s1=<cue>|s2=<cue>|s3=<cue>`, sorted by slot key. */
export function formatStageCueAnswer(assignments: Record<string, string>): string {
  return formatAnchorAssignments(assignments)
}

/** Parse a stage_cue answer into a slot -> cue record sorted by slot key. */
export function parseStageCueAnswer(answer: string): Record<string, string> {
  return parseAnchorAssignments(answer)
}

/** Canonical story_order answer: `s1=<card>|s2=<card>|...`, sorted by slot key. */
export function formatStoryOrderAnswer(assignments: Record<string, string>): string {
  return formatAnchorAssignments(assignments)
}

/** Parse a story_order answer into a slot -> card record sorted by slot key. */
export function parseStoryOrderAnswer(answer: string): Record<string, string> {
  return parseAnchorAssignments(answer)
}

/** Canonical hotspot answer: `pick=<hotspotKey>`. */
export function formatHotspotAnswer(hotspotKey: string): string {
  return `pick=${hotspotKey.trim()}`
}

/** Parse a hotspot answer into its selected hotspot key (empty when absent). */
export function parseHotspotAnswer(answer: string): string {
  let pick = ''
  for (const token of answer.split('|')) {
    const trimmed = token.trim()
    if (trimmed.startsWith('pick=')) pick = trimmed.slice('pick='.length).trim()
  }
  return pick
}

// ---------------------------------------------------------------------------
// Item payload shapes (client-safe; stored in ppg_game_items.payload).
// ---------------------------------------------------------------------------

export interface SlideClinicSlide {
  title_th: string
  lines: string[]
}

export interface SlideClinicZone {
  key: string
  label_th: string
}

export interface SlideClinicTool {
  key: string
  label_th: string
}

export interface SlideClinicPayload {
  kind: 'slide_clinic'
  slide: SlideClinicSlide
  zones: SlideClinicZone[]
  tools: SlideClinicTool[]
}

export interface ChartLabData {
  labels: string[]
  values: number[]
}

export interface ChartLabOption {
  key: string
  label_th: string
}

export interface ChartLabPayload {
  kind: 'chart_lab'
  story_th: string
  /** Client-safe Thai preview labels (never chart-type names or answer hints). */
  title_th: string
  axis_x_th: string
  axis_y_th: string
  legend_th: string
  data: ChartLabData
  chartOptions: ChartLabOption[]
  elementOptions: ChartLabOption[]
}

export interface StageCueObject {
  key: string
  label_th: string
}

export interface StageCueScene {
  title_th: string
  objects: StageCueObject[]
}

export interface StageCueSlot {
  key: string
  label_th: string
  /** References one of `scene.objects[].key` so Play Preview animates it. */
  object_key: string
}

export interface StageCueCueOption {
  key: string
  label_th: string
  effect: StageCueEffect
}

export interface StageCuePayload {
  kind: 'stage_cue'
  scene: StageCueScene
  slots: StageCueSlot[]
  cueOptions: StageCueCueOption[]
}

export interface StoryOrderSlot {
  key: string
  label_th: string
}

export interface StoryOrderCard {
  key: string
  text_th: string
}

export interface StoryOrderPayload {
  kind: 'story_order'
  scene_title_th: string
  slots: StoryOrderSlot[]
  cards: StoryOrderCard[]
}

export const HOTSPOT_SURFACES = ['ribbon', 'smartart', 'table', 'delivery'] as const
export type HotspotSurface = (typeof HOTSPOT_SURFACES)[number]

export interface Hotspot {
  key: string
  label_th: string
}

export interface HotspotGroup {
  key: string
  label_th: string
  hotspots: Hotspot[]
}

export interface HotspotPayload {
  kind: 'hotspot'
  surface: HotspotSurface
  headline_th: string
  groups: HotspotGroup[]
}

export type GameItemPayload =
  | SlideClinicPayload
  | ChartLabPayload
  | StageCuePayload
  | StoryOrderPayload
  | HotspotPayload

export interface GameSummary {
  game_key: string
  chapter_key: string
  template: GameTemplate
  title_th: string
  description_th: string
}

/** Publication states surfaced by the admin preview catalog (archived excluded). */
export type GameAdminPublicationState = 'draft' | 'published'

/** Admin preview catalog row (`ppg_game_admin_catalog`): catalog columns + state. */
export interface GameAdminCatalogRow extends GameSummary {
  publication_state: GameAdminPublicationState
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
  /** Canonical answer string for the template (see format helpers above). */
  correct_answer: string
  explanation_th: string
}

export interface GameSubmitBest extends GameBest {
  is_personal_best: boolean
}

export type GameRewardReason =
  | 'first_clear'
  | 'replay'
  | 'daily_cap'
  | 'not_cleared'
  | 'preview'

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

export interface GameCheckRequest {
  game_key: string
  order_index: number
  answer: string
}

export interface GameCheckOk {
  ok: true
  correct: boolean
  /** Canonical answer string for the submitted item's template. */
  correct_answer: string
  explanation_th: string
}

export type GameCheckFailureStatus =
  | 'unauthorized'
  | 'denied'
  | 'invalid_input'
  | 'not_found'
  | 'not-configured'
  | 'error'

export interface GameCheckError {
  ok: false
  status: GameCheckFailureStatus
  detail: string
}

export type GameCheckResult = GameCheckOk | GameCheckError

/** Narrow the immediate-check success payload; malformed shapes fail closed. */
export function isGameCheckOkPayload(value: unknown): value is GameCheckOk {
  if (!isRecord(value) || value.ok !== true) return false
  return (
    typeof value.correct === 'boolean' &&
    isNonEmptyString(value.correct_answer) &&
    isNonEmptyString(value.explanation_th)
  )
}

// ---------------------------------------------------------------------------
// Payload guards (fail closed; mirrored by lib/sup/games.ts and the validator).
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isValidLabeledOptionList(
  value: unknown,
  keyRegex: RegExp,
  minimum: number,
  maximum: number,
): boolean {
  if (!Array.isArray(value) || value.length < minimum || value.length > maximum) return false
  const keys = new Set<string>()
  for (const entry of value) {
    if (!isRecord(entry)) return false
    if (typeof entry.key !== 'string' || !keyRegex.test(entry.key)) return false
    if (!isNonEmptyString(entry.label_th)) return false
    if (keys.has(entry.key)) return false
    keys.add(entry.key)
  }
  return true
}

function isValidChartOptionList(value: unknown, expectedKeys: readonly string[]): boolean {
  if (!Array.isArray(value) || value.length !== expectedKeys.length) return false
  const keys = new Set<string>()
  for (const entry of value) {
    if (!isRecord(entry)) return false
    if (typeof entry.key !== 'string' || !ANCHOR_KEY_RE.test(entry.key)) return false
    if (!isNonEmptyString(entry.label_th)) return false
    if (keys.has(entry.key)) return false
    keys.add(entry.key)
  }
  return expectedKeys.every((key) => keys.has(key)) && keys.size === expectedKeys.length
}

const CHART_LAB_CHART_KEYS = ['pie', 'column', 'line', 'scatter'] as const
const CHART_LAB_ELEMENT_KEYS = ['title', 'legend', 'data_labels', 'axis_titles'] as const

/** Validate and narrow a slide_clinic item payload; malformed payloads return null. */
export function gameSlideClinicPayload(payload: unknown): SlideClinicPayload | null {
  if (!isRecord(payload) || payload.kind !== 'slide_clinic') return null
  const { slide } = payload
  if (!isRecord(slide) || !isNonEmptyString(slide.title_th)) return null
  const lines = slide.lines
  if (
    !Array.isArray(lines) ||
    lines.length < 1 ||
    lines.length > 20 ||
    !lines.every((line) => isNonEmptyString(line))
  )
    return null
  if (!isValidLabeledOptionList(payload.zones, ZONE_KEY_RE, 2, 2)) return null
  if (!isValidLabeledOptionList(payload.tools, ANCHOR_KEY_RE, 4, 5)) return null
  return payload as unknown as SlideClinicPayload
}

/** Validate and narrow a chart_lab item payload; malformed payloads return null. */
export function gameChartLabPayload(payload: unknown): ChartLabPayload | null {
  if (!isRecord(payload) || payload.kind !== 'chart_lab') return null
  if (!isNonEmptyString(payload.story_th)) return null
  if (
    !isNonEmptyString(payload.title_th) ||
    !isNonEmptyString(payload.axis_x_th) ||
    !isNonEmptyString(payload.axis_y_th) ||
    !isNonEmptyString(payload.legend_th)
  )
    return null
  if (!isRecord(payload.data)) return null
  const { labels, values } = payload.data
  if (
    !Array.isArray(labels) ||
    !Array.isArray(values) ||
    labels.length === 0 ||
    labels.length > GAME_MAX_ANSWER_KEYS ||
    labels.length !== values.length ||
    !labels.every((label) => isNonEmptyString(label)) ||
    !values.every(isFiniteNumber)
  )
    return null
  if (!isValidChartOptionList(payload.chartOptions, CHART_LAB_CHART_KEYS)) return null
  if (!isValidChartOptionList(payload.elementOptions, CHART_LAB_ELEMENT_KEYS)) return null
  return payload as unknown as ChartLabPayload
}

/** Validate and narrow a story_order item payload; malformed payloads return null. */
export function gameStoryOrderPayload(payload: unknown): StoryOrderPayload | null {
  if (!isRecord(payload) || payload.kind !== 'story_order') return null
  if (!isNonEmptyString(payload.scene_title_th)) return null
  if (!isValidLabeledOptionList(payload.slots, SLOT_KEY_RE, 4, 6)) return null
  const slots = payload.slots as Array<{ key: string }>
  const cards = payload.cards
  if (!Array.isArray(cards) || cards.length !== slots.length) return null
  const cardKeys = new Set<string>()
  for (const card of cards) {
    if (!isRecord(card)) return null
    if (typeof card.key !== 'string' || !ANCHOR_KEY_RE.test(card.key)) return null
    if (!isNonEmptyString(card.text_th)) return null
    if (cardKeys.has(card.key)) return null
    cardKeys.add(card.key)
  }
  return payload as unknown as StoryOrderPayload
}

const HOTSPOT_SURFACE_SET = new Set<string>(HOTSPOT_SURFACES)

/** Validate and narrow a hotspot item payload; malformed payloads return null. */
export function gameHotspotPayload(payload: unknown): HotspotPayload | null {
  if (!isRecord(payload) || payload.kind !== 'hotspot') return null
  if (typeof payload.surface !== 'string' || !HOTSPOT_SURFACE_SET.has(payload.surface))
    return null
  if (!isNonEmptyString(payload.headline_th)) return null
  const groups = payload.groups
  if (!Array.isArray(groups) || groups.length < 1 || groups.length > 3) return null
  const groupKeys = new Set<string>()
  const hotspotKeys = new Set<string>()
  let hotspotCount = 0
  for (const group of groups) {
    if (!isRecord(group)) return null
    if (typeof group.key !== 'string' || !ANCHOR_KEY_RE.test(group.key)) return null
    if (!isNonEmptyString(group.label_th)) return null
    if (groupKeys.has(group.key)) return null
    groupKeys.add(group.key)
    const hotspots = group.hotspots
    if (!Array.isArray(hotspots) || hotspots.length < 1 || hotspots.length > 8) return null
    for (const hotspot of hotspots) {
      if (!isRecord(hotspot)) return null
      if (typeof hotspot.key !== 'string' || !ANCHOR_KEY_RE.test(hotspot.key)) return null
      if (!isNonEmptyString(hotspot.label_th)) return null
      if (hotspotKeys.has(hotspot.key)) return null
      hotspotKeys.add(hotspot.key)
      hotspotCount += 1
    }
  }
  if (hotspotCount < 4 || hotspotCount > 8) return null
  return payload as unknown as HotspotPayload
}

/** Validate and narrow a stage_cue item payload; malformed payloads return null. */
export function gameStageCuePayload(payload: unknown): StageCuePayload | null {
  if (!isRecord(payload) || payload.kind !== 'stage_cue') return null
  if (!isRecord(payload.scene)) return null
  if (!isNonEmptyString(payload.scene.title_th)) return null
  if (!isValidLabeledOptionList(payload.scene.objects, ANCHOR_KEY_RE, 1, 10)) return null
  if (!isValidLabeledOptionList(payload.slots, SLOT_KEY_RE, 3, 3)) return null
  const objectKeys = new Set(
    (payload.scene.objects as { key: string }[]).map((object) => object.key),
  )
  for (const slot of payload.slots as Record<string, unknown>[]) {
    if (typeof slot.object_key !== 'string' || !objectKeys.has(slot.object_key)) return null
  }
  const cueOptions = payload.cueOptions
  if (!Array.isArray(cueOptions) || cueOptions.length < 4 || cueOptions.length > 5) return null
  const cueKeys = new Set<string>()
  for (const cue of cueOptions) {
    if (!isRecord(cue)) return null
    if (typeof cue.key !== 'string' || !ANCHOR_KEY_RE.test(cue.key)) return null
    if (!isNonEmptyString(cue.label_th)) return null
    if (typeof cue.effect !== 'string' || !STAGE_CUE_EFFECT_SET.has(cue.effect)) return null
    if (cueKeys.has(cue.key)) return null
    cueKeys.add(cue.key)
  }
  return payload as unknown as StageCuePayload
}

// ---------------------------------------------------------------------------
// Challenge auto-finish placeholder answers.
// ---------------------------------------------------------------------------

const WRONG_PLACEHOLDER_BASE = '__wrong'

/**
 * Pick a sentinel option key that is not present among the payload's real
 * option keys, so the placeholder can never equal a valid canonical answer
 * (all option keys are lowercase `[a-z0-9_]+`).
 */
function wrongPlaceholderToken(usedKeys: readonly string[]): string {
  const used = new Set(usedKeys)
  let candidate = WRONG_PLACEHOLDER_BASE
  let suffix = 0
  while (used.has(candidate)) {
    suffix += 1
    candidate = `${WRONG_PLACEHOLDER_BASE}_${suffix}`
  }
  return candidate
}

/**
 * Build a syntactically valid canonical "wrong" answer for an unsubmitted
 * mission (Challenge timeout/heartbreak auto-finish). The server still scores
 * it as incorrect; the UI only needs a value that passes the template syntax
 * regex and cannot equal the item's real answer:
 *
 * - slide_clinic: `z1=<sentinel>|z2=<sentinel>` using the payload's zones
 * - chart_lab: `type=<sentinel>|elements=` (empty element list)
 * - stage_cue: `s1=<sentinel>|s2=<sentinel>|s3=<sentinel>` using the payload's slots
 * - story_order: every payload slot assigned the sentinel card (`s1=<sentinel>|...`)
 * - hotspot: `pick=<sentinel>`
 *
 * Returns null for an unsupported template or a malformed payload.
 */
export function gameWrongPlaceholderAnswer(
  template: GameTemplate,
  payload: unknown,
): string | null {
  if (template === 'slide_clinic') {
    const parsed = gameSlideClinicPayload(payload)
    if (!parsed) return null
    const token = wrongPlaceholderToken(parsed.tools.map((tool) => tool.key))
    const assignments: Record<string, string> = {}
    for (const zone of parsed.zones) assignments[zone.key] = token
    return formatSlideClinicAnswer(assignments)
  }
  if (template === 'chart_lab') {
    const parsed = gameChartLabPayload(payload)
    if (!parsed) return null
    const token = wrongPlaceholderToken(parsed.chartOptions.map((option) => option.key))
    return formatChartLabAnswer(token, [])
  }
  if (template === 'stage_cue') {
    const parsed = gameStageCuePayload(payload)
    if (!parsed) return null
    const token = wrongPlaceholderToken(parsed.cueOptions.map((cue) => cue.key))
    const assignments: Record<string, string> = {}
    for (const slot of parsed.slots) assignments[slot.key] = token
    return formatStageCueAnswer(assignments)
  }
  if (template === 'story_order') {
    const parsed = gameStoryOrderPayload(payload)
    if (!parsed) return null
    const token = wrongPlaceholderToken(parsed.cards.map((card) => card.key))
    const assignments: Record<string, string> = {}
    for (const slot of parsed.slots) assignments[slot.key] = token
    return formatStoryOrderAnswer(assignments)
  }
  if (template === 'hotspot') {
    const parsed = gameHotspotPayload(payload)
    if (!parsed) return null
    const usedKeys = parsed.groups.flatMap((group) => group.hotspots.map((hotspot) => hotspot.key))
    return formatHotspotAnswer(wrongPlaceholderToken(usedKeys))
  }
  return null
}
