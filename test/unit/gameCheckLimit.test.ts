import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import {
  GAME_CHECK_LIMIT_DEFAULTS,
  consumeGameCheckQuota,
  createGameCheckLimiter,
  gameCheckThrottleKey,
  getGameCheckLimiter,
  readGameCheckLimitConfig,
  resetGameCheckLimiter,
} from '../../lib/gameCheckLimit'

/**
 * Learning Arcade check-route throttle: the pure fixed-window policy is
 * exercised with an injected clock and store (no timers, no network). The
 * route wrapper's HTTP behavior lives in test/unit/gamesCheckRoute.test.ts.
 */
const fakeClock = (start = 1_000_000) => {
  let current = start
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms
    },
  }
}

const savedEnv = {
  max: process.env.PPGA_GAME_CHECK_MAX_CHECKS,
  window: process.env.PPGA_GAME_CHECK_WINDOW_SECONDS,
}

beforeEach(() => {
  delete process.env.PPGA_GAME_CHECK_MAX_CHECKS
  delete process.env.PPGA_GAME_CHECK_WINDOW_SECONDS
  resetGameCheckLimiter()
})

afterEach(() => {
  resetGameCheckLimiter()
  if (savedEnv.max === undefined) delete process.env.PPGA_GAME_CHECK_MAX_CHECKS
  else process.env.PPGA_GAME_CHECK_MAX_CHECKS = savedEnv.max
  if (savedEnv.window === undefined) delete process.env.PPGA_GAME_CHECK_WINDOW_SECONDS
  else process.env.PPGA_GAME_CHECK_WINDOW_SECONDS = savedEnv.window
})

describe('game check limit config', () => {
  test('defaults to 60 checks per 60 seconds and parses positive env overrides', () => {
    expect(GAME_CHECK_LIMIT_DEFAULTS).toEqual({ maxChecks: 60, windowSeconds: 60 })
    expect(readGameCheckLimitConfig({})).toEqual({ maxChecks: 60, windowSeconds: 60 })
    expect(
      readGameCheckLimitConfig({
        PPGA_GAME_CHECK_MAX_CHECKS: '120',
        PPGA_GAME_CHECK_WINDOW_SECONDS: '30',
      }),
    ).toEqual({ maxChecks: 120, windowSeconds: 30 })
  })

  test('invalid env values fall back to the safe defaults', () => {
    for (const value of ['', '0', '-5', 'abc', '1.5']) {
      expect(
        readGameCheckLimitConfig({
          PPGA_GAME_CHECK_MAX_CHECKS: value,
          PPGA_GAME_CHECK_WINDOW_SECONDS: value,
        }),
        value,
      ).toEqual({ maxChecks: 60, windowSeconds: 60 })
    }
  })

  test('throttle keys scope the bucket to the route and client IP', () => {
    expect(gameCheckThrottleKey('203.0.113.9')).toBe('games-check:ip:203.0.113.9')
    expect(gameCheckThrottleKey('203.0.113.9')).not.toBe(gameCheckThrottleKey('203.0.113.10'))
    expect(gameCheckThrottleKey('unknown')).toBe('games-check:ip:unknown')
  })
})

describe('consumeGameCheckQuota', () => {
  test('allows exactly maxChecks per fixed window, then denies with retryAfter', () => {
    const clock = fakeClock()
    const limiter = createGameCheckLimiter({
      maxChecks: 3,
      windowSeconds: 60,
      now: clock.now,
    })
    const key = gameCheckThrottleKey('203.0.113.9')

    expect(limiter.maxAttempts).toBe(3)
    expect(limiter.windowSeconds).toBe(60)
    expect(consumeGameCheckQuota(limiter, key)).toEqual({
      allowed: true,
      retryAfterSeconds: 0,
    })
    expect(consumeGameCheckQuota(limiter, key).allowed).toBe(true)
    expect(consumeGameCheckQuota(limiter, key).allowed).toBe(true)

    const denied = consumeGameCheckQuota(limiter, key)
    expect(denied.allowed).toBe(false)
    expect(denied.retryAfterSeconds).toBe(60)
  })

  test('the default 60-check budget allows 35 rapid checks and blocks the 61st', () => {
    const clock = fakeClock()
    const limiter = createGameCheckLimiter({ now: clock.now })
    const key = gameCheckThrottleKey('203.0.113.9')
    for (let index = 0; index < 35; index += 1) {
      expect(consumeGameCheckQuota(limiter, key).allowed, `check ${index + 1}`).toBe(true)
    }
    for (let index = 35; index < 60; index += 1) {
      expect(consumeGameCheckQuota(limiter, key).allowed, `check ${index + 1}`).toBe(true)
    }
    const blocked = consumeGameCheckQuota(limiter, key)
    expect(blocked.allowed).toBe(false)
    expect(blocked.retryAfterSeconds).toBe(60)
  })

  test('the window expires and the same IP can check again', () => {
    const clock = fakeClock()
    const limiter = createGameCheckLimiter({
      maxChecks: 2,
      windowSeconds: 30,
      now: clock.now,
    })
    const key = gameCheckThrottleKey('198.51.100.7')

    expect(consumeGameCheckQuota(limiter, key).allowed).toBe(true)
    expect(consumeGameCheckQuota(limiter, key).allowed).toBe(true)
    expect(consumeGameCheckQuota(limiter, key).allowed).toBe(false)

    clock.advance(29_000)
    const almost = consumeGameCheckQuota(limiter, key)
    expect(almost.allowed).toBe(false)
    expect(almost.retryAfterSeconds).toBe(1)

    clock.advance(1_000)
    expect(consumeGameCheckQuota(limiter, key).allowed).toBe(true)
    expect(consumeGameCheckQuota(limiter, key).allowed).toBe(true)
    expect(consumeGameCheckQuota(limiter, key).allowed).toBe(false)
  })

  test('buckets are independent per IP and reset clears a single bucket', () => {
    const clock = fakeClock()
    const limiter = createGameCheckLimiter({
      maxChecks: 1,
      windowSeconds: 60,
      now: clock.now,
    })
    const firstIp = gameCheckThrottleKey('203.0.113.1')
    const secondIp = gameCheckThrottleKey('203.0.113.2')

    expect(consumeGameCheckQuota(limiter, firstIp).allowed).toBe(true)
    expect(consumeGameCheckQuota(limiter, firstIp).allowed).toBe(false)
    expect(consumeGameCheckQuota(limiter, secondIp).allowed).toBe(true)

    limiter.reset(firstIp)
    expect(consumeGameCheckQuota(limiter, firstIp).allowed).toBe(true)
    expect(consumeGameCheckQuota(limiter, secondIp).allowed).toBe(false)
  })
})

describe('process-local limiter', () => {
  test('getGameCheckLimiter shares its bucket and resetGameCheckLimiter clears it', () => {
    process.env.PPGA_GAME_CHECK_MAX_CHECKS = '2'
    resetGameCheckLimiter()
    const key = gameCheckThrottleKey('203.0.113.50')

    const first = getGameCheckLimiter()
    expect(consumeGameCheckQuota(first, key).allowed).toBe(true)
    expect(consumeGameCheckQuota(getGameCheckLimiter(), key).allowed).toBe(true)
    expect(consumeGameCheckQuota(getGameCheckLimiter(), key).allowed).toBe(false)

    resetGameCheckLimiter()
    expect(consumeGameCheckQuota(getGameCheckLimiter(), key).allowed).toBe(true)
  })

  test('changing the configured limit rebuilds the limiter', () => {
    process.env.PPGA_GAME_CHECK_MAX_CHECKS = '1'
    resetGameCheckLimiter()
    const key = gameCheckThrottleKey('203.0.113.51')
    expect(consumeGameCheckQuota(getGameCheckLimiter(), key).allowed).toBe(true)
    expect(consumeGameCheckQuota(getGameCheckLimiter(), key).allowed).toBe(false)

    process.env.PPGA_GAME_CHECK_MAX_CHECKS = '2'
    // A fresh limiter for the new config (counters restart when limits change).
    expect(getGameCheckLimiter().maxAttempts).toBe(2)
    expect(consumeGameCheckQuota(getGameCheckLimiter(), key).allowed).toBe(true)
    expect(consumeGameCheckQuota(getGameCheckLimiter(), key).allowed).toBe(true)
    expect(consumeGameCheckQuota(getGameCheckLimiter(), key).allowed).toBe(false)
  })
})
