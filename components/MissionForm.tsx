/**
 * Knowledge Mission attempt form — pure presentation over the RPC's flat
 * question/option rows. The RPC returns one row per option with the question
 * stem repeated on every row; `groupMissionQuestions` groups by
 * `order_index` so the prompt renders ONCE per question inside a native
 * `<fieldset><legend>` (the legend names the radio group for assistive tech).
 *
 * The shipped form contract is unchanged: native POST to
 * `/api/mission/submit`, hidden `module_key`, radios named
 * `answer_<order_index>` with value `option_key` and ids
 * `answer_<order_index>_<option_key>`, plus `required` so the browser blocks
 * a partial submit. Keyboard semantics stay the native radio group's own
 * (arrow keys move within a question, Tab moves between questions).
 */
export interface MissionQuestionRow {
  module_key?: string
  order_index: number
  option_key: string
  prompt_th: string
  prompt_en: string
  option_th: string
  option_en: string
}

export interface MissionQuestionOption {
  optionKey: string
  optionTh: string
  optionEn: string
}

export interface MissionQuestionGroup {
  orderIndex: number
  promptTh: string
  promptEn: string
  options: MissionQuestionOption[]
}

/** Group the flat RPC rows by `order_index` (ordered by question, then option
 * key) with the prompt kept once from the group's first row. */
export function groupMissionQuestions(
  rows: readonly MissionQuestionRow[],
): MissionQuestionGroup[] {
  const sorted = [...rows].sort(
    (a, b) =>
      a.order_index - b.order_index ||
      (a.option_key < b.option_key ? -1 : a.option_key > b.option_key ? 1 : 0),
  )
  const byIndex = new Map<number, MissionQuestionGroup>()
  for (const row of sorted) {
    const option: MissionQuestionOption = {
      optionKey: row.option_key,
      optionTh: row.option_th,
      optionEn: row.option_en,
    }
    const group = byIndex.get(row.order_index)
    if (group) {
      group.options.push(option)
    } else {
      byIndex.set(row.order_index, {
        orderIndex: row.order_index,
        promptTh: row.prompt_th,
        promptEn: row.prompt_en,
        options: [option],
      })
    }
  }
  return [...byIndex.values()]
}

export interface MissionFormProps {
  moduleKey: string
  questions: readonly MissionQuestionRow[]
  locale: string
  /** The form's own accessible name (`mission.formLabel`). */
  formLabel: string
  /** The submit button's copy (`mission.submitLabel`). */
  submitLabel: string
}

export function MissionForm({
  moduleKey,
  questions,
  locale,
  formLabel,
  submitLabel,
}: MissionFormProps) {
  const pick = (th: string, en: string) => (locale === 'th' ? th || en : en || th)
  const groups = groupMissionQuestions(questions)
  return (
    <form
      method="POST"
      action="/api/mission/submit"
      className="ppg-mission-form"
      data-ppg-mission-form="mission"
      aria-label={formLabel}
    >
      <input name="module_key" defaultValue={moduleKey} hidden={true} />
      {groups.map((group) => (
        <fieldset
          key={group.orderIndex}
          className="ppg-sc-question-group ppg-mission-question"
          data-ppg-mission-question={group.orderIndex}
        >
          <legend className="ppg-sc-question ppg-mission-question-legend">
            <span className="ppg-xp-numeral ppg-stage-numeral" aria-hidden="true">
              {String(group.orderIndex).padStart(2, '0')}
            </span>{' '}
            {pick(group.promptTh, group.promptEn)}
          </legend>
          <div className="ppg-sc-options">
            {group.options.map((option) => {
              const optionId = `answer_${group.orderIndex}_${option.optionKey}`
              return (
                <label key={optionId} className="ppg-sc-opt" htmlFor={optionId}>
                  <input
                    type="radio"
                    id={optionId}
                    className="ppg-sc-opt-radio"
                    name={`answer_${group.orderIndex}`}
                    defaultValue={option.optionKey}
                    required
                  />
                  <span className="ppg-sc-opt-letter" aria-hidden="true">
                    {option.optionKey.toUpperCase()}
                  </span>
                  <span className="ppg-sc-opt-text">
                    {pick(option.optionTh, option.optionEn)}
                  </span>
                </label>
              )
            })}
          </div>
        </fieldset>
      ))}
      <div className="ppg-sc-cta-row">
        <button type="submit" className="ppg-cta" data-ppg-cta="primary">
          {submitLabel}
        </button>
      </div>
    </form>
  )
}
