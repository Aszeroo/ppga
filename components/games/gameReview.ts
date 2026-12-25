import {
  gameAnswerSyntaxValid,
  gameChartLabPayload,
  gameSlideClinicPayload,
  gameStageCuePayload,
  parseChartLabAnswer,
  parseSlideClinicAnswer,
  parseStageCueAnswer,
  type GameItem,
  type GameTemplate,
} from '../../lib/games'

/**
 * Pure review decoder for Learning Arcade answers.
 *
 * The server returns canonical template answer strings for both the learner's
 * submitted answer and `feedback.correct_answer`. The result screen must show
 * the Thai labels the learner saw (from the item payload), never raw keys or
 * answer codes. Any malformed syntax or unknown key falls to `unknown`, which
 * the player renders as the Thai `unknownAnswer` copy.
 */
export type ReviewAnswerDisplay =
  | { kind: 'empty' }
  | { kind: 'unknown' }
  | { kind: 'pairs'; pairs: Array<{ key: string; label: string; value: string }> }
  | { kind: 'chart'; typeLabel: string; elementLabels: string[] }

export function describeGameAnswer(
  item: Pick<GameItem, 'payload'> | undefined,
  template: GameTemplate,
  answer: string | undefined,
): ReviewAnswerDisplay {
  if (!item) return { kind: 'unknown' }
  if (typeof answer !== 'string' || answer.trim().length === 0) return { kind: 'empty' }
  const trimmed = answer.trim()
  if (!gameAnswerSyntaxValid(template, trimmed)) return { kind: 'unknown' }

  if (template === 'slide_clinic') {
    const payload = gameSlideClinicPayload(item.payload)
    if (!payload) return { kind: 'unknown' }
    const parsed = parseSlideClinicAnswer(trimmed)
    const zoneMap = new Map(payload.zones.map((zone) => [zone.key, zone.label_th]))
    const toolMap = new Map(payload.tools.map((tool) => [tool.key, tool.label_th]))
    const parsedKeys = Object.keys(parsed)
    if (parsedKeys.length === 0) return { kind: 'unknown' }
    if (parsedKeys.some((key) => !zoneMap.has(key))) return { kind: 'unknown' }
    const pairs: Array<{ key: string; label: string; value: string }> = []
    for (const zone of payload.zones) {
      const toolKey = parsed[zone.key]
      if (!toolKey) continue
      const toolLabel = toolMap.get(toolKey)
      if (!toolLabel) return { kind: 'unknown' }
      pairs.push({ key: zone.key, label: zone.label_th, value: toolLabel })
    }
    if (pairs.length === 0) return { kind: 'unknown' }
    return { kind: 'pairs', pairs }
  }

  if (template === 'chart_lab') {
    const payload = gameChartLabPayload(item.payload)
    if (!payload) return { kind: 'unknown' }
    const parsed = parseChartLabAnswer(trimmed)
    const typeLabel = payload.chartOptions.find((option) => option.key === parsed.type)?.label_th
    if (!typeLabel) return { kind: 'unknown' }
    const elementMap = new Map(
      payload.elementOptions.map((option) => [option.key, option.label_th]),
    )
    for (const key of parsed.elements) {
      if (!elementMap.has(key)) return { kind: 'unknown' }
    }
    const elementLabels = payload.elementOptions
      .filter((option) => parsed.elements.includes(option.key))
      .map((option) => option.label_th)
    return { kind: 'chart', typeLabel, elementLabels }
  }

  if (template === 'stage_cue') {
    const payload = gameStageCuePayload(item.payload)
    if (!payload) return { kind: 'unknown' }
    const parsed = parseStageCueAnswer(trimmed)
    const slotMap = new Map(payload.slots.map((slot) => [slot.key, slot.label_th]))
    const cueMap = new Map(payload.cueOptions.map((cue) => [cue.key, cue.label_th]))
    const parsedKeys = Object.keys(parsed)
    if (parsedKeys.length === 0) return { kind: 'unknown' }
    if (parsedKeys.some((key) => !slotMap.has(key))) return { kind: 'unknown' }
    const pairs: Array<{ key: string; label: string; value: string }> = []
    for (const slot of payload.slots) {
      const cueKey = parsed[slot.key]
      if (!cueKey) continue
      const cueLabel = cueMap.get(cueKey)
      if (!cueLabel) return { kind: 'unknown' }
      pairs.push({ key: slot.key, label: slot.label_th, value: cueLabel })
    }
    if (pairs.length === 0) return { kind: 'unknown' }
    return { kind: 'pairs', pairs }
  }

  return { kind: 'unknown' }
}
