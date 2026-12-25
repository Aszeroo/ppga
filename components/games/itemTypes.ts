import type { GameItem } from '../../lib/games'

/** Shared props for the three Learning Arcade interactive item templates.
 * `value` is the canonical submitted answer for this item (`z1=..|z2=..`
 * for slide_clinic, `type=..|elements=..` for chart_lab, `s1=..|s2=..|s3=..`
 * for stage_cue). `idPrefix` is unique per item so control ids/labels never
 * collide. */
export interface GameTemplateItemProps {
  item: GameItem
  value: string | undefined
  onChange: (answer: string) => void
  disabled?: boolean
  idPrefix: string
}
