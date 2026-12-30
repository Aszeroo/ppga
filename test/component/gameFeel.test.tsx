/**
 * @vit-environment jsdom
 */
import { act, cleanup, render, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { GameConfetti } from '../../components/games/GameConfetti'
import { MascotReaction, type MascotMood } from '../../components/games/MascotReaction'
import { formatGameTimer } from '../../components/games/GamePlayer'
import {
  GAME_SOUND_STORAGE_KEY,
  readGameSoundMuted,
  useGameSound,
  type GameSoundName,
} from '../../components/games/useGameSound'
import { GAME_GRADE_CONTRACT, gameGradeForScore } from '../../lib/games'

interface FakeOscillator {
  type: string
  frequency: { value: number }
  connect: ReturnType<typeof vi.fn>
  start: ReturnType<typeof vi.fn>
  stop: ReturnType<typeof vi.fn>
}

interface FakeGain {
  gain: {
    setValueAtTime: ReturnType<typeof vi.fn>
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>
  }
  connect: ReturnType<typeof vi.fn>
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = []
  state = 'running'
  currentTime = 1
  destination = {}
  oscillators: FakeOscillator[] = []
  closed = false
  resume = vi.fn(() => Promise.resolve())
  close = vi.fn(() => {
    this.closed = true
    return Promise.resolve()
  })

  constructor() {
    FakeAudioContext.instances.push(this)
  }

  createOscillator(): FakeOscillator {
    const oscillator: FakeOscillator = {
      type: 'sine',
      frequency: { value: 0 },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    }
    this.oscillators.push(oscillator)
    return oscillator
  }

  createGain(): FakeGain {
    return {
      gain: {
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
    }
  }
}

function installAudioContext() {
  FakeAudioContext.instances = []
  ;(window as unknown as { AudioContext?: unknown }).AudioContext = FakeAudioContext
}

function removeAudioContext() {
  delete (window as unknown as { AudioContext?: unknown }).AudioContext
}

beforeEach(() => {
  window.localStorage.clear()
  removeAudioContext()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.localStorage.clear()
  removeAudioContext()
  FakeAudioContext.instances = []
})

describe('gameGradeForScore', () => {
  test('uses the shared grade contract and maps exact 700/800/900 boundaries with defensive fallbacks', () => {
    expect(GAME_GRADE_CONTRACT).toEqual({ sMinScore: 900, aMinScore: 800, bMinScore: 700 })
    expect(gameGradeForScore(1000)).toBe('S')
    expect(gameGradeForScore(900)).toBe('S')
    expect(gameGradeForScore(899)).toBe('A')
    expect(gameGradeForScore(800)).toBe('A')
    expect(gameGradeForScore(799)).toBe('B')
    expect(gameGradeForScore(700)).toBe('B')
    expect(gameGradeForScore(699)).toBe('C')
    expect(gameGradeForScore(600)).toBe('C')
    expect(gameGradeForScore(0)).toBe('C')
    expect(gameGradeForScore(Number.NaN)).toBe('C')
  })
})

describe('formatGameTimer', () => {
  test('formats seconds as mm:ss and clamps invalid values', () => {
    expect(formatGameTimer(0)).toBe('00:00')
    expect(formatGameTimer(5)).toBe('00:05')
    expect(formatGameTimer(59)).toBe('00:59')
    expect(formatGameTimer(60)).toBe('01:00')
    expect(formatGameTimer(120)).toBe('02:00')
    expect(formatGameTimer(-4)).toBe('00:00')
    expect(formatGameTimer(Number.NaN)).toBe('00:00')
    expect(formatGameTimer(65.9)).toBe('01:05')
  })
})

describe('MascotReaction', () => {
  test('renders every mood with a data marker, decorative image and Thai bubble', () => {
    const moods: MascotMood[] = ['idle', 'focus', 'happy', 'oops', 'win', 'lose']
    for (const mood of moods) {
      const { container, unmount } = render(
        <MascotReaction mood={mood} message="ข้อความทดสอบ" />,
      )
      const root = container.querySelector('[data-ppg-mascot-mood]')
      expect(root?.getAttribute('data-ppg-mascot-mood')).toBe(mood)
      expect(root?.className).toContain(`ppg-game-mascot-${mood}`)
      const img = container.querySelector('img')
      expect(img?.getAttribute('src')).toBe('/assets/v3-illustrations/mascot-power.png')
      expect(img?.getAttribute('aria-hidden')).toBe('true')
      expect(img?.getAttribute('alt')).toBe('')
      expect(container.querySelector('[data-ppg-mascot-bubble]')?.textContent).toBe('ข้อความทดสอบ')
      unmount()
    }
  })

  test('an explicit alt makes the image meaningful and omits the aria-hidden marker', () => {
    const { container } = render(<MascotReaction mood="win" alt="มาสคอตฉลองชัย" />)
    const img = container.querySelector('img')
    expect(img?.getAttribute('alt')).toBe('มาสคอตฉลองชัย')
    expect(img?.getAttribute('aria-hidden')).toBeNull()
    expect(container.querySelector('[data-ppg-mascot-bubble]')).toBeNull()
  })
})

describe('GameConfetti', () => {
  test('renders a decorative token-piece burst with deterministic inline positions', () => {
    const { container } = render(<GameConfetti />)
    const root = container.querySelector('[data-ppg-game-confetti]')
    expect(root?.getAttribute('aria-hidden')).toBe('true')
    const pieces = container.querySelectorAll('.ppg-game-confetti-piece')
    expect(pieces).toHaveLength(28)
    for (const piece of Array.from(pieces)) {
      expect((piece as HTMLElement).style.getPropertyValue('--ppg-confetti-x')).toMatch(/%$/)
      expect((piece as HTMLElement).style.getPropertyValue('--ppg-confetti-duration')).toMatch(/ms$/)
    }
  })
})

describe('useGameSound', () => {
  test('defaults to sound on, creates AudioContext lazily and plays synth tones', () => {
    installAudioContext()
    const { result } = renderHook(() => useGameSound())
    expect(result.current.muted).toBe(false)
    expect(FakeAudioContext.instances).toHaveLength(0)

    act(() => {
      result.current.play('correct')
    })
    expect(FakeAudioContext.instances).toHaveLength(1)
    const context = FakeAudioContext.instances[0]
    expect(context.oscillators.length).toBeGreaterThan(0)
    expect(context.oscillators.every((osc) => osc.start.mock.calls.length === 1)).toBe(true)

    const before = context.oscillators.length
    act(() => {
      result.current.play('wrong')
    })
    expect(FakeAudioContext.instances).toHaveLength(1)
    expect(context.oscillators.length).toBeGreaterThan(before)

    act(() => result.current.toggleMute())
    expect(result.current.muted).toBe(true)
    expect(window.localStorage.getItem(GAME_SOUND_STORAGE_KEY)).toBe('1')
    const mutedCount = context.oscillators.length
    act(() => {
      result.current.play('win')
    })
    expect(context.oscillators.length).toBe(mutedCount)

    act(() => result.current.toggleMute())
    expect(result.current.muted).toBe(false)
    expect(window.localStorage.getItem(GAME_SOUND_STORAGE_KEY)).toBe('0')
    act(() => {
      result.current.play('hurry')
    })
    expect(context.oscillators.length).toBeGreaterThan(mutedCount)
  })

  test('restores the stored mute preference after mount', () => {
    installAudioContext()
    window.localStorage.setItem(GAME_SOUND_STORAGE_KEY, '1')
    const { result } = renderHook(() => useGameSound())
    expect(result.current.muted).toBe(true)
    expect(readGameSoundMuted()).toBe(true)
    act(() => {
      result.current.play('correct')
    })
    expect(FakeAudioContext.instances).toHaveLength(0)
  })

  test('closes the AudioContext on unmount and ignores later play calls', () => {
    installAudioContext()
    const { result, unmount } = renderHook(() => useGameSound())
    act(() => {
      result.current.play('click')
    })
    const context = FakeAudioContext.instances[0]
    expect(context.closed).toBe(false)
    const oscillatorCount = context.oscillators.length
    unmount()
    expect(context.closed).toBe(true)
    act(() => {
      result.current.play('win')
    })
    expect(FakeAudioContext.instances).toHaveLength(1)
    expect(context.oscillators.length).toBe(oscillatorCount)
  })

  test('a play call after unmount never lazily creates an AudioContext', () => {
    installAudioContext()
    const { result, unmount } = renderHook(() => useGameSound())
    unmount()
    act(() => {
      result.current.play('correct')
    })
    expect(FakeAudioContext.instances).toHaveLength(0)
  })

  test('plays every sound name without throwing and survives missing or broken audio', () => {
    const names: GameSoundName[] = [
      'correct',
      'wrong',
      'click',
      'win',
      'lose',
      'timeout',
      'hurt',
      'fever',
      'hurry',
      'attack',
      'hit',
      'enemyAttack',
      'defeat',
    ]
    // Missing AudioContext: silent no-op.
    const silent = renderHook(() => useGameSound())
    for (const name of names) {
      expect(() =>
        act(() => {
          silent.result.current.play(name)
        }),
      ).not.toThrow()
    }
    silent.unmount()

    // Throwing constructor / storage: still no crash and mute toggles in memory.
    ;(window as unknown as { AudioContext?: unknown }).AudioContext = class {
      constructor() {
        throw new Error('blocked by policy')
      }
    }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage disabled')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage disabled')
    })
    const broken = renderHook(() => useGameSound())
    expect(broken.result.current.muted).toBe(false)
    expect(() =>
      act(() => {
        broken.result.current.play('win')
      }),
    ).not.toThrow()
    act(() => broken.result.current.toggleMute())
    expect(broken.result.current.muted).toBe(true)
    broken.unmount()
  })

  test('Arcade Rush cues schedule distinct timeout, hurt, fever and hurry tones and respect mute', () => {
    installAudioContext()
    const { result } = renderHook(() => useGameSound())
    const context = () => FakeAudioContext.instances[0]
    const playAndCapture = (name: GameSoundName) => {
      const before = context() ? context().oscillators.length : 0
      act(() => {
        result.current.play(name)
      })
      return context().oscillators.slice(before)
    }

    const timeout = playAndCapture('timeout')
    expect(timeout.length).toBeGreaterThan(0)
    expect(timeout[timeout.length - 1].frequency.value).toBe(220)
    const hurt = playAndCapture('hurt')
    expect(hurt.length).toBeGreaterThan(0)
    expect(hurt[hurt.length - 1].frequency.value).toBe(130.81)
    const fever = playAndCapture('fever')
    expect(fever.length).toBeGreaterThan(0)
    expect(fever[fever.length - 1].frequency.value).toBe(1318.51)
    const hurry = playAndCapture('hurry')
    expect(hurry.length).toBeGreaterThan(0)
    expect(hurry[hurry.length - 1].frequency.value).toBe(880)

    act(() => result.current.toggleMute())
    const mutedCount = context().oscillators.length
    act(() => {
      result.current.play('timeout')
      result.current.play('hurt')
      result.current.play('fever')
      result.current.play('hurry')
    })
    expect(context().oscillators.length).toBe(mutedCount)
  })

  test('battle cues schedule distinct attack, hit, enemyAttack and defeat tones and respect mute', () => {
    installAudioContext()
    const { result } = renderHook(() => useGameSound())
    const context = () => FakeAudioContext.instances[0]
    const playAndCapture = (name: GameSoundName) => {
      const before = context() ? context().oscillators.length : 0
      act(() => {
        result.current.play(name)
      })
      return context().oscillators.slice(before)
    }

    const attack = playAndCapture('attack')
    expect(attack.length).toBe(3)
    expect(attack[attack.length - 1].frequency.value).toBe(783.99)
    const hit = playAndCapture('hit')
    expect(hit.length).toBe(2)
    expect(hit[hit.length - 1].frequency.value).toBe(98)
    const enemyAttack = playAndCapture('enemyAttack')
    expect(enemyAttack.length).toBe(2)
    expect(enemyAttack[enemyAttack.length - 1].frequency.value).toBe(164.81)
    const defeat = playAndCapture('defeat')
    expect(defeat.length).toBe(3)
    expect(defeat[defeat.length - 1].frequency.value).toBe(146.83)

    act(() => result.current.toggleMute())
    const mutedCount = context().oscillators.length
    act(() => {
      result.current.play('attack')
      result.current.play('hit')
      result.current.play('enemyAttack')
      result.current.play('defeat')
    })
    expect(context().oscillators.length).toBe(mutedCount)
  })

  test('survives an oscillator that throws mid-tone', () => {
    ;(window as unknown as { AudioContext?: unknown }).AudioContext = class {
      state = 'suspended'
      currentTime = 0
      destination = {}
      resume = vi.fn(() => Promise.resolve())
      close = vi.fn(() => Promise.resolve())
      createOscillator() {
        return {
          type: 'sine',
          frequency: { value: 0 },
          connect: vi.fn(),
          start: vi.fn(() => {
            throw new Error('audio node failed')
          }),
          stop: vi.fn(),
        }
      }
      createGain() {
        return {
          gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
        }
      }
    }
    const { result } = renderHook(() => useGameSound())
    expect(() =>
      act(() => {
        result.current.play('lose')
      }),
    ).not.toThrow()
  })
})
