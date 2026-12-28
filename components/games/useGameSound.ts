'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Tiny Web Audio synthesizer for Learning Arcade game feel.
 *
 * No external audio assets are loaded: every cue is a short oscillator tone
 * envelope scheduled on a lazily-created `AudioContext` (only after a user
 * gesture triggers the first sound). Audio is best-effort: browsers without
 * Web Audio, blocked autoplay policies, and closed contexts are swallowed so
 * gameplay never breaks. The mute preference persists in localStorage under
 * `ppg-game-sound-muted` (`'1'` = muted); storage access is guarded for
 * private mode / SSR and defaults to sound ON.
 */
export type GameSoundName =
  | 'correct'
  | 'wrong'
  | 'click'
  | 'win'
  | 'lose'
  | 'timeout'
  | 'hurt'
  | 'fever'
  | 'hurry'
  | 'attack'
  | 'hit'
  | 'enemyAttack'
  | 'defeat'

export const GAME_SOUND_STORAGE_KEY = 'ppg-game-sound-muted'

interface Tone {
  freq: number
  start: number
  duration: number
  type: OscillatorType
  gain: number
}

const SOUND_TONES: Record<GameSoundName, Tone[]> = {
  correct: [
    { freq: 523.25, start: 0, duration: 0.12, type: 'triangle', gain: 0.08 },
    { freq: 659.25, start: 0.09, duration: 0.12, type: 'triangle', gain: 0.08 },
    { freq: 783.99, start: 0.18, duration: 0.2, type: 'triangle', gain: 0.09 },
  ],
  wrong: [
    { freq: 196, start: 0, duration: 0.16, type: 'sawtooth', gain: 0.06 },
    { freq: 146.83, start: 0.12, duration: 0.26, type: 'sawtooth', gain: 0.06 },
  ],
  click: [{ freq: 660, start: 0, duration: 0.05, type: 'square', gain: 0.04 }],
  win: [
    { freq: 523.25, start: 0, duration: 0.14, type: 'triangle', gain: 0.08 },
    { freq: 659.25, start: 0.12, duration: 0.14, type: 'triangle', gain: 0.08 },
    { freq: 783.99, start: 0.24, duration: 0.14, type: 'triangle', gain: 0.08 },
    { freq: 1046.5, start: 0.36, duration: 0.32, type: 'triangle', gain: 0.1 },
  ],
  lose: [
    { freq: 392, start: 0, duration: 0.2, type: 'sawtooth', gain: 0.06 },
    { freq: 329.63, start: 0.18, duration: 0.2, type: 'sawtooth', gain: 0.06 },
    { freq: 246.94, start: 0.36, duration: 0.34, type: 'sawtooth', gain: 0.06 },
  ],
  timeout: [
    { freq: 440, start: 0, duration: 0.12, type: 'square', gain: 0.07 },
    { freq: 330, start: 0.13, duration: 0.14, type: 'square', gain: 0.07 },
    { freq: 220, start: 0.28, duration: 0.26, type: 'sawtooth', gain: 0.06 },
  ],
  hurt: [
    { freq: 174.61, start: 0, duration: 0.14, type: 'sawtooth', gain: 0.06 },
    { freq: 130.81, start: 0.1, duration: 0.2, type: 'sawtooth', gain: 0.06 },
  ],
  fever: [
    { freq: 659.25, start: 0, duration: 0.1, type: 'triangle', gain: 0.07 },
    { freq: 783.99, start: 0.09, duration: 0.1, type: 'triangle', gain: 0.07 },
    { freq: 987.77, start: 0.18, duration: 0.12, type: 'triangle', gain: 0.08 },
    { freq: 1318.51, start: 0.3, duration: 0.26, type: 'square', gain: 0.06 },
  ],
  hurry: [{ freq: 880, start: 0, duration: 0.07, type: 'square', gain: 0.04 }],
  attack: [
    { freq: 392, start: 0, duration: 0.08, type: 'square', gain: 0.05 },
    { freq: 587.33, start: 0.06, duration: 0.09, type: 'square', gain: 0.05 },
    { freq: 783.99, start: 0.13, duration: 0.12, type: 'triangle', gain: 0.06 },
  ],
  hit: [
    { freq: 130.81, start: 0, duration: 0.1, type: 'sawtooth', gain: 0.07 },
    { freq: 98, start: 0.06, duration: 0.16, type: 'sawtooth', gain: 0.06 },
  ],
  enemyAttack: [
    { freq: 220, start: 0, duration: 0.12, type: 'sawtooth', gain: 0.05 },
    { freq: 164.81, start: 0.1, duration: 0.2, type: 'sawtooth', gain: 0.05 },
  ],
  defeat: [
    { freq: 293.66, start: 0, duration: 0.16, type: 'triangle', gain: 0.06 },
    { freq: 220, start: 0.14, duration: 0.18, type: 'triangle', gain: 0.06 },
    { freq: 146.83, start: 0.3, duration: 0.38, type: 'sawtooth', gain: 0.05 },
  ],
}

type AudioContextCtor = new () => AudioContext

function audioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null
  const scope = window as Window & {
    AudioContext?: AudioContextCtor
    webkitAudioContext?: AudioContextCtor
  }
  return scope.AudioContext ?? scope.webkitAudioContext ?? null
}

export function readGameSoundMuted(): boolean {
  try {
    if (typeof window === 'undefined') return false
    return window.localStorage.getItem(GAME_SOUND_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function writeGameSoundMuted(muted: boolean): void {
  try {
    if (typeof window === 'undefined') return
    window.localStorage.setItem(GAME_SOUND_STORAGE_KEY, muted ? '1' : '0')
  } catch {
    // Private mode / storage disabled: keep the in-memory preference only.
  }
}

export interface GameSoundControls {
  muted: boolean
  toggleMute: () => void
  play: (name: GameSoundName) => void
}

export function useGameSound(): GameSoundControls {
  const [muted, setMuted] = useState(false)
  const mutedRef = useRef(false)
  const aliveRef = useRef(false)
  const audioRef = useRef<AudioContext | null>(null)

  useEffect(() => {
    aliveRef.current = true
    const stored = readGameSoundMuted()
    mutedRef.current = stored
    // Storage is only readable after mount so SSR and the first client render
    // agree; the mute toggle reflects the saved preference from then on.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- post-mount preference restore keeps hydration deterministic
    setMuted(stored)
    return () => {
      aliveRef.current = false
      const context = audioRef.current
      audioRef.current = null
      if (!context) return
      try {
        void Promise.resolve(context.close()).catch(() => undefined)
      } catch {
        // Context already closed or unavailable.
      }
    }
  }, [])

  const ensureContext = useCallback((): AudioContext | null => {
    if (!aliveRef.current) return null
    if (audioRef.current) return audioRef.current
    const Ctor = audioContextCtor()
    if (!Ctor) return null
    try {
      const context = new Ctor()
      audioRef.current = context
      return context
    } catch {
      return null
    }
  }, [])

  const play = useCallback((name: GameSoundName) => {
    if (!aliveRef.current || mutedRef.current) return
    const tones = SOUND_TONES[name]
    if (!tones) return
    try {
      const context = ensureContext()
      if (!context) return
      if (context.state === 'suspended' && typeof context.resume === 'function') {
        void Promise.resolve(context.resume()).catch(() => undefined)
      }
      const base = typeof context.currentTime === 'number' ? context.currentTime : 0
      for (const tone of tones) {
        const oscillator = context.createOscillator()
        const gain = context.createGain()
        if (!oscillator || !gain) continue
        oscillator.type = tone.type
        oscillator.frequency.value = tone.freq
        const startsAt = base + tone.start
        const endsAt = startsAt + tone.duration
        const gainParam = gain.gain
        if (gainParam && typeof gainParam.setValueAtTime === 'function') {
          gainParam.setValueAtTime(tone.gain, startsAt)
          if (typeof gainParam.exponentialRampToValueAtTime === 'function') {
            gainParam.exponentialRampToValueAtTime(0.0001, endsAt)
          }
        }
        oscillator.connect(gain)
        gain.connect(context.destination)
        oscillator.start(startsAt)
        oscillator.stop(endsAt + 0.02)
      }
    } catch {
      // Sound is decorative: never let an audio failure interrupt the game.
    }
  }, [ensureContext])

  const toggleMute = useCallback(() => {
    setMuted((previous) => {
      const next = !previous
      mutedRef.current = next
      writeGameSoundMuted(next)
      return next
    })
  }, [])

  return { muted, toggleMute, play }
}
