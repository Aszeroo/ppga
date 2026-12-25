'use client'

import type { CSSProperties } from 'react'

/**
 * Token-only CSS confetti/sparkle burst for the result screen.
 *
 * Purely decorative (`aria-hidden`) and rendered only when the result passed
 * or set a new personal best. Pieces are deterministic so SSR/CSR markup is
 * stable; colours come from `--ppg-*` tokens via piece classes and the
 * reduced-motion media query hides the burst entirely.
 */
const PIECE_COUNT = 28

const PIECES = Array.from({ length: PIECE_COUNT }, (_, index) => ({
  x: (index * 37 + 11) % 100,
  delay: (index * 53) % 260,
  duration: 780 + ((index * 97) % 520),
  drift: ((index * 29) % 120) - 60,
  spin: 180 + ((index * 67) % 540),
  size: 6 + (index % 4) * 2,
}))

export function GameConfetti() {
  return (
    <div
      className="ppg-game-confetti"
      data-ppg-game-confetti="true"
      aria-hidden="true"
    >
      {PIECES.map((piece, index) => {
        const style = {
          '--ppg-confetti-x': `${piece.x}%`,
          '--ppg-confetti-delay': `${piece.delay}ms`,
          '--ppg-confetti-duration': `${piece.duration}ms`,
          '--ppg-confetti-drift': `${piece.drift}px`,
          '--ppg-confetti-spin': `${piece.spin}deg`,
          '--ppg-confetti-size': `${piece.size}px`,
        } as CSSProperties
        return (
          <span
            key={index}
            className={`ppg-game-confetti-piece ppg-game-confetti-piece-${index % 6}`}
            style={style}
          />
        )
      })}
    </div>
  )
}
