import type { GameItem } from '../../lib/games'

/** Shared props for the three Learning Arcade item templates.
 * `value` is the canonical submitted answer for this item: the selected
 * option key for choice templates, or the comma-joined card order for
 * `order_up`. `idPrefix` is unique per item so radio ids/names never collide. */
export interface GameTemplateItemProps {
  item: GameItem
  value: string | undefined
  onChange: (answer: string) => void
  disabled?: boolean
  idPrefix: string
}
