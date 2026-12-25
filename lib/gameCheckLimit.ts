import 'server-only'

import { createRateLimiter, type RateLimitEntry, type RateLimiter } from './rateLimit'

/**
 * Per-IP fixed-window throttle for the Learning Arcade immediate check route
 * (`POST /api/games/check`, Phase 3 Game Feel QA).
 *
 * The check RPC is read-only, but it reveals the submitted item's canonical
 * answer and explanation, so an unthrottled endpoint lets a learner probe
 * answers quickly. Every allowed check consumes one slot in the caller's IP
 * bucket (default 60 checks per 60-second fixed window); the request that
 * would exceed the budget is rejected before body parsing and before the RPC.
 * Normal play stays far below the budget (six checks per game round, with a
 * few retries after transient check errors), and a 35-call rapid QA burst fits
 * comfortably.
 *
 * Limitations (also documented in the design doc and operations runbook):
 * - The default store is per-process memory. On a serverless/multi-instance
 *   deployment each instance counts independently, so the effective global
 *   limit is `instances * maxChecks`. `createRateLimiter` accepts an injectable
 *   store so a shared backend can be added without touching the route.
 * - This is a coarse abuse guard keyed on the client IP, not a per-learner
 *   answer quota. The submit RPC's per-learner attempt throttle remains the
 *   authoritative attempt/reward limit.
 * - The IP key comes from `getClientIp` (first `x-forwarded-for` hop, else
 *   `x-real-ip`, else one shared `unknown` bucket).
 */

export interface GameCheckLimitConfig {
  maxChecks: number
  windowSeconds: number
}

export const GAME_CHECK_LIMIT_DEFAULTS: Readonly<GameCheckLimitConfig> = {
  maxChecks: 60,
  windowSeconds: 60,
}

function positiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback
  const trimmed = value.trim()
  if (!/^\d+$/.test(trimmed)) return fallback
  const parsed = Number.parseInt(trimmed, 10)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback
}

/** String-map environment shape; makes the parser easy to unit-test. */
export type GameCheckLimitEnv = Record<string, string | undefined>

/** Read the throttle limits from the environment; safe defaults when absent/invalid. */
export function readGameCheckLimitConfig(
  env: GameCheckLimitEnv = process.env,
): GameCheckLimitConfig {
  return {
    maxChecks: positiveInt(env.PPGA_GAME_CHECK_MAX_CHECKS, GAME_CHECK_LIMIT_DEFAULTS.maxChecks),
    windowSeconds: positiveInt(
      env.PPGA_GAME_CHECK_WINDOW_SECONDS,
      GAME_CHECK_LIMIT_DEFAULTS.windowSeconds,
    ),
  }
}

export interface GameCheckLimiterOptions extends Partial<GameCheckLimitConfig> {
  /** Injectable clock (milliseconds since epoch). */
  now?: () => number
  /** Injectable store; defaults to a fresh `Map`. */
  store?: Map<string, RateLimitEntry>
}

/** Build a check limiter with optional injected limits, clock and store. */
export function createGameCheckLimiter(options: GameCheckLimiterOptions = {}): RateLimiter {
  const defaults = readGameCheckLimitConfig()
  return createRateLimiter({
    maxAttempts: options.maxChecks ?? defaults.maxChecks,
    windowSeconds: options.windowSeconds ?? defaults.windowSeconds,
    now: options.now,
    store: options.store,
  })
}

/** Fixed-window bucket key scoped to the route and client IP. */
export function gameCheckThrottleKey(clientIp: string): string {
  return `games-check:ip:${clientIp}`
}

export interface GameCheckQuotaDecision {
  allowed: boolean
  /** Whole seconds until the current window resets (0 when allowed). */
  retryAfterSeconds: number
}

/**
 * Consume one check from the caller's fixed-window bucket. The first
 * `maxChecks` calls in a window are allowed and the next one is denied.
 * `check` runs first so the boundary call is allowed (the limiter's
 * `recordFailure` counts and reports the Nth attempt as limited); this pair
 * runs synchronously on the event loop with no await between them.
 */
export function consumeGameCheckQuota(
  limiter: RateLimiter,
  key: string,
): GameCheckQuotaDecision {
  const before = limiter.check(key)
  if (before.limited) {
    return { allowed: false, retryAfterSeconds: before.retryAfterSeconds }
  }
  limiter.recordFailure(key)
  return { allowed: true, retryAfterSeconds: 0 }
}

let defaultLimiter: { config: GameCheckLimitConfig; limiter: RateLimiter } | null = null

/**
 * Process-local limiter, rebuilt when the configured limits change. Module
 * state is per-instance only (documented in the design doc and runbook).
 */
export function getGameCheckLimiter(): RateLimiter {
  const config = readGameCheckLimitConfig()
  if (
    !defaultLimiter ||
    defaultLimiter.config.maxChecks !== config.maxChecks ||
    defaultLimiter.config.windowSeconds !== config.windowSeconds
  ) {
    defaultLimiter = { config, limiter: createGameCheckLimiter(config) }
  }
  return defaultLimiter.limiter
}

/** Clear the process-local limiter (tests and hot reload). */
export function resetGameCheckLimiter(): void {
  defaultLimiter = null
}
