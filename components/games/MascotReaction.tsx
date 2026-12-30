'use client'

/**
 * Arcade mascot reaction (Phase 3 Game Feel).
 *
 * Renders the existing `/assets/v3-illustrations/mascot-power.png` with a
 * data-driven mood (CSS transforms/animations only; reduced motion turns the
 * movement off). The image is decorative by default (`aria-hidden` + empty
 * alt); pass `alt` when the illustration carries meaning on its own. The
 * optional Thai speech bubble is plain visible text beside the image.
 */
export type MascotMood = 'idle' | 'focus' | 'happy' | 'oops' | 'win' | 'lose'

export interface MascotReactionProps {
  mood: MascotMood
  message?: string
  alt?: string
  className?: string
}

export function MascotReaction({ mood, message, alt, className }: MascotReactionProps) {
  const classes = ['ppg-game-mascot', `ppg-game-mascot-${mood}`, className]
    .filter(Boolean)
    .join(' ')
  return (
    <div className={classes} data-ppg-mascot-mood={mood}>
      {message ? (
        <p className="ppg-game-mascot-bubble" data-ppg-mascot-bubble="true">
          {message}
        </p>
      ) : null}
      {/* eslint-disable-next-line @next/next/no-img-element -- static illustration asset, no layout shift */}
      <img
        src="/assets/v3-illustrations/mascot-power.png"
        alt={alt ?? ''}
        aria-hidden={alt ? undefined : true}
        width={96}
        height={110}
        className="ppg-game-mascot-img"
        decoding="async"
      />
    </div>
  )
}
