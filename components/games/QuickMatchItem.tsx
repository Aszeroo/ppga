'use client'

import { useTranslations } from 'next-intl'

import { Icon } from '../Icon'
import { readGameChoiceOptions } from './gameValidation'
import type { GameTemplateItemProps } from './itemTypes'

/**
 * Quick Match template (GAME-03): a prompt plus an accessible radio group of
 * options (key + Thai text). The fieldset is named by the prompt id; every
 * option row meets the 44px target in CSS. A malformed payload renders the
 * Thai unavailable line rather than crashing.
 */
export function QuickMatchItem({ item, value, onChange, disabled, idPrefix }: GameTemplateItemProps) {
  const t = useTranslations('games')
  const options = readGameChoiceOptions(item.payload)

  if (!options) {
    return (
      <div className="ppg-game-item" data-ppg-game-template="quick_match">
        <p className="ppg-state-line" role="alert">{t('itemUnavailable')}</p>
      </div>
    )
  }

  const promptId = `${idPrefix}-prompt`
  const groupName = `${idPrefix}-choice`

  return (
    <div className="ppg-game-item" data-ppg-game-template="quick_match">
      <p id={promptId} className="ppg-game-prompt">{item.prompt_th}</p>
      <fieldset className="ppg-game-fieldset" aria-labelledby={promptId}>
        <legend className="ppg-game-legend">{t('chooseOne')}</legend>
        <div className="ppg-game-options ppg-game-options-grid">
          {options.map((option) => {
            const optionId = `${idPrefix}-opt-${option.key}`
            return (
              <label
                key={option.key}
                htmlFor={optionId}
                className="ppg-game-option"
                data-ppg-game-option={option.key}
              >
                <input
                  type="radio"
                  id={optionId}
                  name={groupName}
                  value={option.key}
                  checked={value === option.key}
                  onChange={() => onChange(option.key)}
                  disabled={disabled}
                  className="ppg-game-radio"
                />
                <span className="ppg-game-option-key" aria-hidden="true">{option.key.toUpperCase()}</span>
                <span
                  className="ppg-game-option-marker"
                  aria-hidden="true"
                  data-ppg-option-marker={value === option.key ? 'selected' : 'unselected'}
                >
                  {value === option.key ? <Icon name="check" size={14} /> : null}
                </span>
                <span className="ppg-game-option-text">{option.text_th}</span>
              </label>
            )
          })}
        </div>
      </fieldset>
    </div>
  )
}
