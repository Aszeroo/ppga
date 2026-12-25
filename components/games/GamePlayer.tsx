'use client'

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'

import { useTranslations } from 'next-intl'

import { Link } from '../../lib/i18n/routing'
import {
  gameAnswerSyntaxValid,
  gameGradeForScore,
  gameResultBand,
  gameScoreForProgress,
  gameWrongPlaceholderAnswer,
  isGameCheckOkPayload,
  type GameCheckOk,
  type GameItem,
  type GameMode,
  type GameStartOk,
  type GameSubmitOk,
  type GameTemplate,
} from '../../lib/games'
import { Icon } from '../Icon'
import { ChartLabItem } from './ChartLabItem'
import { GameConfetti } from './GameConfetti'
import { MascotReaction, type MascotMood } from './MascotReaction'
import { SlideClinicItem } from './SlideClinicItem'
import { StageCueItem } from './StageCueItem'
import { describeGameAnswer } from './gameReview'
import { useGameSound } from './useGameSound'
import {
  GAME_CHALLENGE_SECONDS,
  GAME_MAX_HEARTS,
  gameFeedbackCoversItems,
  isGameAnswerComplete,
  isGameSubmitOkPayload,
  validateGameStart,
} from './gameValidation'

/**
 * Learning Arcade player (GAME-03/GAME-04 + Phase 3 Game Feel).
 *
 * Phases: intro (mascot + practice/challenge mode picker) -> round (one linear
 * mission at a time; answer -> immediate `/api/games/check` -> feedback with
 * explanation/correct answer -> next mission) -> submitting -> result.
 *
 * The client NEVER computes or claims the final score: the HUD shows a
 * projection via the shared `gameScoreForProgress` helper (mirroring the
 * server scoring formula), and the result screen renders only the server
 * response from `/api/games/submit` with `{game_key, answers, mode,
 * duration_ms}`. Immediate checks are read-only (no attempt/XP row); errors
 * on a check keep the answer editable, leave hearts/combo untouched, and
 * offer retry. In Challenge mode three hearts and a 120s countdown apply:
 * running out of hearts or time auto-finishes the run: every unchecked
 * mission is filled with `gameWrongPlaceholderAnswer` (checked answers are
 * never overwritten) and submitted immediately.
 *
 * Accessibility: the HUD carries hearts/combo/timer as text + aria labels
 * (never colour alone), check feedback moves focus to its heading and
 * announces through a polite live region, the result heading receives focus,
 * doubled submits/checks are ignored, and reduced-motion disables CSS
 * animation (the count-up snaps to the final score; the challenge timer keeps
 * running).
 */
type Phase = 'intro' | 'round' | 'submitting' | 'result'
type ErrorScope = 'check' | 'submit'
type AutoFinishReason = 'hearts' | 'time'

/** Wall-clock helper used by event/timer paths for round duration timing. */
function nowMs(): number {
  return Date.now()
}

interface RoundError {
  scope: ErrorScope
  code: string
}

/** Map the submit/check HTTP status / stable token to a copy code (never raw detail). */
export function gameSubmitErrorKey(status: number, detail: unknown): string {
  const token = typeof detail === 'string' ? detail : ''
  if (status === 401 || token === 'unauthorized') return 'unauthorized'
  if (token === 'gate_closed') return 'gateClosed'
  if (status === 403 || token === 'forbidden') return 'denied'
  if (status === 415 || token === 'unsupported_media_type') return 'invalid'
  if (status === 400 || token === 'invalid_input' || token === 'incomplete_answers' || token === 'invalid_answer_format')
    return 'invalid'
  if (status === 404 || token === 'game_not_found' || token === 'game_empty') return 'notFound'
  if (status === 409 || token === 'conflict' || token === 'already_submitted') return 'conflict'
  if (status === 429 || token === 'rate_limited' || token === 'too_many_requests') return 'rateLimited'
  if (status === 503 || token === 'not-configured' || token === 'not_configured') return 'notConfigured'
  return 'generic'
}

/** Format seconds as mm:ss for the HUD timer (clamped at zero). */
export function formatGameTimer(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0
  const minutes = Math.floor(safe / 60)
  const remainder = safe % 60
  return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
}

function GameStars({ stars, label }: { stars: number; label: string }) {
  return (
    <span className="ppg-game-stars" data-ppg-stars={stars} role="img" aria-label={label}>
      {[1, 2, 3].map((n) => (
        <span
          key={n}
          className={n <= stars ? 'ppg-game-star ppg-game-star-on' : 'ppg-game-star'}
          aria-hidden="true"
        >
          <Icon name="star" size={18} />
        </span>
      ))}
      <span className="ppg-game-stars-text" aria-hidden="true">{label}</span>
    </span>
  )
}

function HeartIcon({ full }: { full: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="ppg-game-heart-icon" aria-hidden="true" focusable="false">
      <path
        d="M12 20.3l-1.4-1.3C5.4 14.2 2.5 11.5 2.5 8.2 2.5 5.5 4.6 3.5 7.2 3.5c1.5 0 3 .7 4.8 2.4 1.8-1.7 3.3-2.4 4.8-2.4 2.6 0 4.7 2 4.7 4.7 0 3.3-2.9 6-8.1 10.8L12 20.3z"
        fill={full ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {full ? null : (
        <path d="M8 9l8 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      )}
    </svg>
  )
}

function HeartsMeter({ hearts, label }: { hearts: number; label: string }) {
  return (
    <div
      className="ppg-game-hearts"
      role="img"
      aria-label={label}
      data-ppg-game-hearts={hearts}
    >
      {[1, 2, 3].map((n) => {
        const full = n <= hearts
        return (
          <span
            key={n}
            className={full ? 'ppg-game-heart ppg-game-heart-on' : 'ppg-game-heart ppg-game-heart-off'}
            data-ppg-heart={n}
            data-ppg-heart-state={full ? 'full' : 'empty'}
            aria-hidden="true"
          >
            <HeartIcon full={full} />
          </span>
        )
      })}
    </div>
  )
}

function FlameIcon() {
  return (
    <svg viewBox="0 0 24 24" className="ppg-game-flame-icon" aria-hidden="true" focusable="false">
      <path
        d="M12 2c1.8 3.2 5.5 4.9 5.5 9.2A5.5 5.5 0 0 1 12 16.7a5.5 5.5 0 0 1-5.5-5.5C6.5 8.5 8.8 7 10 5c.4 1.6 1 2.4 2 3 .3-2 .2-4 0-6z"
        fill="currentColor"
      />
      <path
        d="M12 21.5a3.3 3.3 0 0 1-3.3-3.3c0-1.7 1.2-2.7 2.4-4 .5 1 1 1.4 1.8 1.9.5.3.9.9.9 1.8a3.3 3.3 0 0 1-1.8 3.6z"
        fill="currentColor"
      />
    </svg>
  )
}

function SpeakerIcon({ muted }: { muted: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="ppg-game-sound-icon" aria-hidden="true" focusable="false">
      <path d="M4 9h3l4-3v12l-4-3H4z" fill="currentColor" />
      {muted ? (
        <path
          d="M15 9l5 5M20 9l-5 5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      ) : (
        <path
          d="M15 8.5a5 5 0 0 1 0 7M18 6a8 8 0 0 1 0 12"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      )}
    </svg>
  )
}

function SoundToggleButton({
  muted,
  onToggle,
  label,
  visible,
}: {
  muted: boolean
  onToggle: () => void
  label: string
  visible: string
}) {
  return (
    <button
      type="button"
      className="ppg-game-sound-toggle"
      data-ppg-game-sound-toggle="true"
      data-ppg-game-sound-muted={muted ? 'true' : 'false'}
      aria-pressed={!muted}
      aria-label={label}
      onClick={onToggle}
    >
      <SpeakerIcon muted={muted} />
      <span className="ppg-game-sound-text" aria-hidden="true">
        {visible}
      </span>
    </button>
  )
}

/** Animated result score: counts up unless reduced motion is preferred (or
 * `matchMedia`/rAF are unavailable, in which case it renders the final value). */
function ScoreCountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(0)
  useLayoutEffect(() => {
    const hasMatchMedia = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    const reduced = hasMatchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const raf = typeof window !== 'undefined' ? window.requestAnimationFrame : undefined
    if (!hasMatchMedia || reduced || typeof raf !== 'function') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- snap to the final score before paint when animation is unavailable or reduced
      setShown(value)
      return
    }
    const duration = 700
    let startedAt: number | null = null
    let frame = 0
    const tick = (timestamp: number) => {
      if (startedAt === null) startedAt = timestamp
      const progress = Math.min(1, Math.max(0, (timestamp - startedAt) / duration))
      const eased = 1 - Math.pow(1 - progress, 3)
      setShown(Math.round(value * eased))
      if (progress < 1) frame = window.requestAnimationFrame(tick)
      else setShown(value)
    }
    frame = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(frame)
  }, [value])
  return <strong data-ppg-game-score-value={shown}>{shown}</strong>
}

function ReviewAnswer({
  item,
  template,
  answer,
  emptyLabel,
  unknownLabel,
}: {
  item: GameItem
  template: GameTemplate
  answer: string | undefined
  emptyLabel: string
  unknownLabel: string
}) {
  const t = useTranslations('games')
  if (typeof answer !== 'string' || answer.trim().length === 0) return <span>{emptyLabel}</span>
  // Decode only complete canonical answers; a partial draft or malformed
  // server string falls to the safe Thai unknown copy.
  if (!isGameAnswerComplete(item, answer)) return <span>{unknownLabel}</span>
  const display = describeGameAnswer(item, template, answer)
  if (display.kind === 'empty') return <span>{emptyLabel}</span>
  if (display.kind === 'unknown') return <span>{unknownLabel}</span>
  if (display.kind === 'chart') {
    return (
      <span className="ppg-game-review-chart">
        <span className="ppg-game-review-chart-type">{display.typeLabel}</span>
        {display.elementLabels.length > 0 ? (
          <ul className="ppg-game-review-chart-elements" role="list">
            {display.elementLabels.map((label, index) => (
              <li key={`${label}-${index}`}>{label}</li>
            ))}
          </ul>
        ) : (
          <span className="ppg-game-review-chart-none">{t('chartElementsNone')}</span>
        )}
      </span>
    )
  }
  return (
    <ul className="ppg-game-review-pairs" role="list">
      {display.pairs.map((pair) => (
        <li key={pair.key}>
          <span className="ppg-game-review-pair-label">{pair.label}</span>
          <span className="ppg-game-review-pair-value">{pair.value}</span>
        </li>
      ))}
    </ul>
  )
}

function rewardCopyKey(reason: string): string {
  if (reason === 'first_clear') return 'rewardFirstClear'
  if (reason === 'replay') return 'rewardReplay'
  if (reason === 'daily_cap') return 'rewardDailyCap'
  return 'rewardNotCleared'
}

const MODE_OPTIONS: readonly GameMode[] = ['practice', 'challenge']

/**
 * Accessible practice/challenge radiogroup: roving tabIndex (only the checked
 * radio is a tab stop), Arrow keys move selection + focus (wrapping), and
 * Home/End jump to the first/last option. Reused by the intro picker and the
 * compact replay-mode picker on the result screen.
 */
function GameModeGroup({
  mode,
  onSelect,
  variant = 'full',
  labelId,
}: {
  mode: GameMode
  onSelect: (mode: GameMode) => void
  variant?: 'full' | 'compact'
  labelId: string
}) {
  const t = useTranslations('games')
  const buttonsRef = useRef<Record<GameMode, HTMLButtonElement | null>>({
    practice: null,
    challenge: null,
  })
  const compact = variant === 'compact'

  const handleKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    current: GameMode,
  ) => {
    if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      return
    }
    event.preventDefault()
    const index = MODE_OPTIONS.indexOf(current)
    let nextIndex = index
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (index + 1) % MODE_OPTIONS.length
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (index - 1 + MODE_OPTIONS.length) % MODE_OPTIONS.length
    } else if (event.key === 'Home') {
      nextIndex = 0
    } else if (event.key === 'End') {
      nextIndex = MODE_OPTIONS.length - 1
    }
    const next = MODE_OPTIONS[nextIndex]
    buttonsRef.current[next]?.focus()
    if (next !== mode) onSelect(next)
  }

  return (
    <div
      className={compact ? 'ppg-game-modes ppg-game-modes--compact' : 'ppg-game-modes'}
      role="radiogroup"
      aria-labelledby={labelId}
      data-ppg-game-mode-group={compact ? 'replay' : 'intro'}
    >
      {MODE_OPTIONS.map((option) => {
        const selected = mode === option
        const optionData = compact
          ? { 'data-ppg-game-replay-mode-option': option }
          : { 'data-ppg-game-mode-option': option }
        return (
          <button
            key={option}
            ref={(node) => {
              buttonsRef.current[option] = node
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            className={
              compact
                ? 'ppg-game-mode-card ppg-game-mode-card--compact'
                : 'ppg-game-mode-card'
            }
            {...optionData}
            onClick={() => {
              if (!selected) onSelect(option)
            }}
            onKeyDown={(event) => handleKeyDown(event, option)}
          >
            <span className="ppg-game-mode-title">
              {t(option === 'practice' ? 'modePractice' : 'modeChallenge')}
            </span>
            {compact ? null : (
              <span className="ppg-game-mode-desc">
                {t(option === 'practice' ? 'modePracticeDesc' : 'modeChallengeDesc')}
              </span>
            )}
            <span className="ppg-game-mode-meta">
              {t(option === 'practice' ? 'modePracticeMeta' : 'modeChallengeMeta')}
            </span>
          </button>
        )
      })}
    </div>
  )
}

export interface GamePlayerProps {
  start: GameStartOk
  /** Chapter route the back link targets (defaults to the game's chapter). */
  chapterKey?: string
}

/** Identity-keyed wrapper: a different game_key remounts the player, resetting
 * phase, answers, result and the round timer even when the route reuses the
 * component instance. */
export function GamePlayer(props: GamePlayerProps) {
  const start = props.start as Partial<GameStartOk> | null | undefined
  const key = typeof start?.game?.game_key === 'string' ? start.game.game_key : 'invalid'
  return <GamePlayerInner key={key} {...props} />
}

function GamePlayerInner({ start, chapterKey }: GamePlayerProps) {
  const t = useTranslations('games')
  const tRaw = t as unknown as (key: string, values?: Record<string, string | number>) => string
  const game = (start?.game ?? {}) as GameStartOk['game']
  const validation = validateGameStart(start)
  const safeItems = Array.isArray(start?.items) ? start.items : []
  const orderedItems: GameItem[] =
    validation === 'ok'
      ? (safeItems as GameItem[]).slice().sort((left, right) => left.order_index - right.order_index)
      : []
  const backChapter = chapterKey ?? (typeof game.chapter_key === 'string' ? game.chapter_key : '')
  const total = orderedItems.length

  const [phase, setPhase] = useState<Phase>('intro')
  const [mode, setMode] = useState<GameMode>('practice')
  const [replayMode, setReplayMode] = useState<GameMode>('practice')
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [checkedResults, setCheckedResults] = useState<Record<string, GameCheckOk>>({})
  const [submittedAnswers, setSubmittedAnswers] = useState<Record<string, string>>({})
  const [result, setResult] = useState<GameSubmitOk | null>(null)
  const [error, setError] = useState<RoundError | null>(null)
  const [liveText, setLiveText] = useState('')
  const [checking, setChecking] = useState(false)
  const [hearts, setHearts] = useState(GAME_MAX_HEARTS)
  const [combo, setCombo] = useState(0)
  const [longestStreak, setLongestStreak] = useState(0)
  const [correctCount, setCorrectCount] = useState(0)
  const [checkedCount, setCheckedCount] = useState(0)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [autoFinish, setAutoFinish] = useState<AutoFinishReason | null>(null)
  const [attemptsCount, setAttemptsCount] = useState(
    typeof start?.attempts === 'number' ? start.attempts : 0,
  )

  const sound = useGameSound()
  const soundPlay = sound.play

  const startedAtRef = useRef<number | null>(null)
  const submittingRef = useRef(false)
  const checkingRef = useRef(false)
  const autoFinishedRef = useRef(false)
  const runIdRef = useRef(0)
  const mountedRef = useRef(false)
  const didFocusRef = useRef(false)
  const phaseRef = useRef<Phase>('intro')
  const answersRef = useRef<Record<string, string>>({})
  const checkedAnswersRef = useRef<Record<string, string>>({})
  const checkedResultsRef = useRef<Record<string, GameCheckOk>>({})
  const pendingAutoFinishRef = useRef<AutoFinishReason | null>(null)
  const checkAbortRef = useRef<AbortController | null>(null)
  const submitAbortRef = useRef<AbortController | null>(null)
  const questionRef = useRef<HTMLDivElement>(null)
  const feedbackRef = useRef<HTMLHeadingElement>(null)
  const resultRef = useRef<HTMLHeadingElement>(null)
  const errorRef = useRef<HTMLDivElement>(null)
  const triggerAutoFinishRef = useRef<(reason: AutoFinishReason) => void>(() => undefined)

  const currentItem =
    validation === 'ok' && total > 0
      ? orderedItems[Math.min(index, Math.max(0, total - 1))]
      : undefined
  const currentKey = currentItem ? String(currentItem.order_index) : ''
  const currentFeedback = currentKey ? checkedResults[currentKey] : undefined
  const answerValue = currentKey ? answers[currentKey] : undefined
  const isCurrentComplete =
    Boolean(currentItem) &&
    typeof answerValue === 'string' &&
    isGameAnswerComplete(currentItem, answerValue) &&
    gameAnswerSyntaxValid(game.template, answerValue)
  const projection = gameScoreForProgress({
    correctCount,
    totalItems: total,
    answeredCount: checkedCount,
    longestStreak,
  })
  const timerSeconds =
    mode === 'challenge' ? Math.max(0, GAME_CHALLENGE_SECONDS - elapsedSec) : elapsedSec
  const timerText = formatGameTimer(timerSeconds)
  const timerLabel = tRaw(mode === 'challenge' ? 'timerLabelChallenge' : 'timerLabelPractice', {
    time: timerText,
  })

  const updatePhase = (next: Phase) => {
    phaseRef.current = next
    setPhase(next)
  }

  // Mount lifecycle + in-flight request cleanup: after unmount, late check or
  // submit responses are ignored and any AudioContext/sound work is skipped.
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      runIdRef.current += 1
      checkAbortRef.current?.abort()
      submitAbortRef.current?.abort()
      checkAbortRef.current = null
      submitAbortRef.current = null
    }
  }, [])

  // Focus management: errors win, then result, then an open check feedback
  // panel, otherwise the current mission's question surface.
  useEffect(() => {
    if (!didFocusRef.current) {
      didFocusRef.current = true
      return
    }
    if (error) {
      errorRef.current?.focus()
      return
    }
    if (phase === 'result') {
      resultRef.current?.focus()
      return
    }
    if (phase === 'intro') return
    if (currentFeedback) {
      feedbackRef.current?.focus()
      return
    }
    if (phase === 'round' || phase === 'submitting') questionRef.current?.focus()
  }, [phase, index, error, currentFeedback])

  const safeSoundPlay = (name: Parameters<typeof soundPlay>[0]) => {
    if (mountedRef.current) soundPlay(name)
  }

  const failSubmit = (errorKey: string) => {
    // Clear the polite live region so it never stays stuck on "submitting";
    // the visible role="alert" error box announces the failure, and a retry
    // re-announces the submitting state as a fresh change.
    setResult(null)
    setError({ scope: 'submit', code: errorKey })
    setLiveText('')
    updatePhase('round')
  }

  const failCheck = (errorKey: string) => {
    // A failed check mutates nothing: answer stays editable, hearts, combo,
    // streak and checked state are untouched, and the alert offers retry.
    setError({ scope: 'check', code: errorKey })
    setLiveText('')
  }

  const buildFinalAnswers = (
    resultsMap: Record<string, GameCheckOk>,
    checkedAnswerMap: Record<string, string>,
  ): Record<string, string> | null => {
    const finalAnswers: Record<string, string> = {}
    for (const item of orderedItems) {
      const key = String(item.order_index)
      if (resultsMap[key]) {
        const answer = checkedAnswerMap[key] ?? answersRef.current[key]
        if (
          typeof answer !== 'string' ||
          answer.trim().length === 0 ||
          !gameAnswerSyntaxValid(game.template, answer)
        ) {
          return null
        }
        finalAnswers[key] = answer
      } else {
        const placeholder = gameWrongPlaceholderAnswer(game.template, item.payload)
        if (!placeholder) return null
        finalAnswers[key] = placeholder
      }
    }
    return finalAnswers
  }

  const autoFinishSubmitLive = (reason: AutoFinishReason) =>
    `${tRaw(reason === 'hearts' ? 'autoFinishHearts' : 'autoFinishTime')} ${tRaw('submitting')}`

  const runSubmit = async (
    finalAnswers: Record<string, string>,
    finishReason: AutoFinishReason | null,
  ) => {
    if (submittingRef.current) return
    if (Object.keys(finalAnswers).length !== total || total === 0) {
      setError({ scope: 'submit', code: 'generic' })
      return
    }
    submittingRef.current = true
    setError(null)
    updatePhase('submitting')
    setLiveText(
      finishReason === null ? tRaw('submitting') : autoFinishSubmitLive(finishReason),
    )
    const startedAt = startedAtRef.current
    const durationMs = startedAt === null ? null : Math.max(0, nowMs() - startedAt)
    const runId = runIdRef.current
    const controller = typeof AbortController === 'function' ? new AbortController() : null
    submitAbortRef.current = controller
    const requestInit: RequestInit = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        game_key: game.game_key,
        answers: finalAnswers,
        mode,
        duration_ms: durationMs,
      }),
    }
    if (controller) requestInit.signal = controller.signal
    try {
      const response = await fetch('/api/games/submit', requestInit)
      if (!mountedRef.current || runId !== runIdRef.current) return
      const payload: unknown = await response.json().catch(() => null)
      if (!mountedRef.current || runId !== runIdRef.current) return
      if (response.ok) {
        if (isGameSubmitOkPayload(payload) && gameFeedbackCoversItems(payload.feedback, orderedItems)) {
          setSubmittedAnswers({ ...finalAnswers })
          setResult(payload)
          setAttemptsCount((count) => count + 1)
          setError(null)
          setReplayMode(mode)
          updatePhase('result')
          setLiveText(tRaw('resultLive', { score: payload.score, stars: payload.stars }))
          safeSoundPlay(payload.passed ? 'win' : 'lose')
          return
        }
        // A 2xx with a malformed/partial result (or feedback that does not
        // cover every item) is never rendered: fall to the generic Thai error
        // path with retry.
        failSubmit('generic')
        return
      }
      const detail =
        payload && typeof payload === 'object' && 'detail' in payload
          ? (payload as { detail?: unknown }).detail
          : null
      failSubmit(gameSubmitErrorKey(response.status, detail))
    } catch {
      if (mountedRef.current && runId === runIdRef.current) failSubmit('network')
    } finally {
      submittingRef.current = false
      if (submitAbortRef.current === controller) submitAbortRef.current = null
    }
  }

  const performAutoFinish = (reason: AutoFinishReason) => {
    if (!mountedRef.current) return
    if (phaseRef.current !== 'round' || autoFinishedRef.current || submittingRef.current) return
    if (checkingRef.current) {
      // A check is still resolving: keep the checked answer authoritative,
      // finish the check first, then auto-finish from the synchronous refs.
      if (pendingAutoFinishRef.current === null) pendingAutoFinishRef.current = reason
      return
    }
    const finalAnswers = buildFinalAnswers(checkedResultsRef.current, checkedAnswersRef.current)
    if (!finalAnswers) {
      setError({ scope: 'submit', code: 'generic' })
      setLiveText('')
      return
    }
    autoFinishedRef.current = true
    pendingAutoFinishRef.current = null
    setAutoFinish(reason)
    setError(null)
    setChecking(false)
    answersRef.current = finalAnswers
    setAnswers(finalAnswers)
    void runSubmit(finalAnswers, reason)
  }

  useEffect(() => {
    triggerAutoFinishRef.current = performAutoFinish
  })

  // Challenge countdown / practice elapsed timer. Runs while a round is open
  // and not every mission has been checked; reduced-motion never stops it.
  useEffect(() => {
    if (phase !== 'round') return
    if (total > 0 && checkedCount >= total) return
    if (autoFinish !== null && autoFinishedRef.current) return
    const tick = () => {
      const startedAt = startedAtRef.current
      if (startedAt === null) return
      const elapsed = Math.max(0, Math.floor((nowMs() - startedAt) / 1000))
      setElapsedSec(elapsed)
      if (mode === 'challenge' && elapsed >= GAME_CHALLENGE_SECONDS) {
        triggerAutoFinishRef.current('time')
      }
    }
    const intervalId = window.setInterval(tick, 1000)
    return () => window.clearInterval(intervalId)
  }, [phase, mode, total, checkedCount, autoFinish])

  const startRound = (nextMode: GameMode) => {
    runIdRef.current += 1
    checkAbortRef.current?.abort()
    submitAbortRef.current?.abort()
    checkAbortRef.current = null
    submitAbortRef.current = null
    autoFinishedRef.current = false
    submittingRef.current = false
    checkingRef.current = false
    pendingAutoFinishRef.current = null
    answersRef.current = {}
    checkedAnswersRef.current = {}
    checkedResultsRef.current = {}
    setMode(nextMode)
    setReplayMode(nextMode)
    setAnswers({})
    setCheckedResults({})
    setSubmittedAnswers({})
    setIndex(0)
    setResult(null)
    setError(null)
    setChecking(false)
    setHearts(GAME_MAX_HEARTS)
    setCombo(0)
    setLongestStreak(0)
    setCorrectCount(0)
    setCheckedCount(0)
    setElapsedSec(0)
    setAutoFinish(null)
    updatePhase('round')
    startedAtRef.current = nowMs()
    setLiveText(tRaw('roundStarted', { current: 1, total }))
    safeSoundPlay('click')
  }

  const selectMode = (nextMode: GameMode, scope: 'intro' | 'replay') => {
    if (scope === 'intro') {
      if (phase !== 'intro' || nextMode === mode) return
      setMode(nextMode)
    } else {
      if (phase !== 'result' || nextMode === replayMode) return
      setReplayMode(nextMode)
    }
    setLiveText(
      tRaw('modeSelectedLive', {
        mode: t(nextMode === 'practice' ? 'modePractice' : 'modeChallenge') as string,
      }),
    )
    safeSoundPlay('click')
  }

  const setAnswer = (orderIndex: number, answer: string) => {
    if (phase !== 'round' || checking || checkingRef.current || currentFeedback) return
    const key = String(orderIndex)
    answersRef.current = { ...answersRef.current, [key]: answer }
    setAnswers((previous) => ({ ...previous, [key]: answer }))
  }

  const applyCheckSuccess = (checked: GameCheckOk, submittedAnswer: string) => {
    if (!currentItem) return
    const key = String(currentItem.order_index)
    const nextCorrect = correctCount + (checked.correct ? 1 : 0)
    const nextCombo = checked.correct ? combo + 1 : 0
    const nextLongest = Math.max(longestStreak, nextCombo)
    const nextHearts = checked.correct ? hearts : Math.max(0, hearts - 1)
    const nextCheckedCount = checkedCount + 1
    const nextAnswers = { ...answersRef.current, [key]: submittedAnswer }
    const nextCheckedAnswers = { ...checkedAnswersRef.current, [key]: submittedAnswer }
    const nextCheckedResults = { ...checkedResultsRef.current, [key]: checked }
    answersRef.current = nextAnswers
    checkedAnswersRef.current = nextCheckedAnswers
    checkedResultsRef.current = nextCheckedResults
    setAnswers(nextAnswers)
    setCheckedResults(nextCheckedResults)
    setCorrectCount(nextCorrect)
    setCombo(nextCombo)
    setLongestStreak(nextLongest)
    setHearts(nextHearts)
    setCheckedCount(nextCheckedCount)
    setError(null)
    setLiveText(
      tRaw(checked.correct ? 'checkLiveCorrect' : 'checkLiveWrong', {
        current: index + 1,
        total,
        combo: nextCombo,
        hearts: nextHearts,
      }),
    )
    safeSoundPlay(checked.correct ? 'correct' : 'wrong')
    if (mode === 'challenge' && nextHearts === 0) {
      // Hearts ran out: defer to handleCheck's finally so checkingRef is
      // already false, then fill unchecked missions with placeholders from
      // the synchronous refs (checked answers kept) and submit immediately.
      if (pendingAutoFinishRef.current === null) pendingAutoFinishRef.current = 'hearts'
    }
  }

  const handleCheck = async () => {
    if (!currentItem || phase !== 'round' || checkingRef.current) return
    if (checkedResultsRef.current[String(currentItem.order_index)]) return
    const answer =
      answersRef.current[String(currentItem.order_index)] ??
      answers[String(currentItem.order_index)]
    if (
      typeof answer !== 'string' ||
      !isGameAnswerComplete(currentItem, answer) ||
      !gameAnswerSyntaxValid(game.template, answer)
    ) {
      return
    }
    const runId = runIdRef.current
    checkingRef.current = true
    setChecking(true)
    setError(null)
    const controller = typeof AbortController === 'function' ? new AbortController() : null
    checkAbortRef.current = controller
    const requestInit: RequestInit = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        game_key: game.game_key,
        order_index: currentItem.order_index,
        answer,
      }),
    }
    if (controller) requestInit.signal = controller.signal
    try {
      const response = await fetch('/api/games/check', requestInit)
      if (!mountedRef.current || runId !== runIdRef.current || autoFinishedRef.current) return
      const payload: unknown = await response.json().catch(() => null)
      if (!mountedRef.current || runId !== runIdRef.current || autoFinishedRef.current) return
      if (response.ok) {
        if (isGameCheckOkPayload(payload)) {
          applyCheckSuccess(payload, answer)
          return
        }
        failCheck('generic')
        return
      }
      const detail =
        payload && typeof payload === 'object' && 'detail' in payload
          ? (payload as { detail?: unknown }).detail
          : null
      failCheck(gameSubmitErrorKey(response.status, detail))
    } catch {
      if (
        mountedRef.current &&
        runId === runIdRef.current &&
        !autoFinishedRef.current
      ) {
        failCheck('network')
      }
    } finally {
      checkingRef.current = false
      if (checkAbortRef.current === controller) checkAbortRef.current = null
      if (mountedRef.current && runId === runIdRef.current) {
        setChecking(false)
        const pendingReason = pendingAutoFinishRef.current
        if (pendingReason) {
          pendingAutoFinishRef.current = null
          performAutoFinish(pendingReason)
        }
      }
    }
  }

  const handleNextFeedback = () => {
    if (phase !== 'round' || !currentFeedback || autoFinish !== null) return
    setError(null)
    if (index >= total - 1) {
      if (Object.keys(checkedAnswersRef.current).length !== total) return
      void runSubmit({ ...checkedAnswersRef.current }, null)
      return
    }
    const next = index + 1
    safeSoundPlay('click')
    setIndex(next)
    setLiveText(tRaw('progress', { current: next + 1, total }))
  }

  const handleRetry = () => {
    if (!error) return
    const scope = error.scope
    setError(null)
    if (scope === 'check') {
      void handleCheck()
      return
    }
    if (autoFinish !== null) {
      void runSubmit({ ...answersRef.current }, autoFinish)
      return
    }
    void runSubmit({ ...checkedAnswersRef.current }, null)
  }

  const handleStartClick = () => {
    startRound(mode)
  }

  const handleReplayClick = () => {
    startRound(replayMode)
  }

  const handleCheckClick = () => {
    void handleCheck()
  }

  const header = (
    <>
      <p className="ppg-game-sr-only" role="status" aria-live="polite" data-ppg-game-live="true">
        {liveText}
      </p>
    </>
  )

  if (validation !== 'ok' || !currentItem) {
    const messageKey =
      validation === 'unsupported'
        ? 'unsupportedTemplate'
        : validation === 'empty'
          ? 'emptyGame'
          : 'itemUnavailable'
    return (
      <section
        className="ppg-game-player"
        aria-label={t('playerLabel')}
        data-ppg-game-player={game.game_key}
        data-ppg-game-phase="unavailable"
        data-ppg-game-unavailable={validation}
        data-ppg-game-template={game.template}
      >
        {header}
        <p
          className="ppg-state-line"
          role="alert"
          data-ppg-game-unsupported={validation === 'unsupported' ? 'true' : undefined}
        >
          {t(messageKey as never)}
        </p>
        <nav className="ppg-game-actions" aria-label={t('playerLabel')}>
          {backChapter ? (
            <Link
              className="ppg-link"
              data-ppg-game-unavailable-chapter="true"
              href={{ pathname: '/course/[moduleKey]' as const, params: { moduleKey: backChapter } }}
            >
              {t('backToChapter')}
            </Link>
          ) : null}
          <Link className="ppg-link" data-ppg-game-unavailable-map="true" href="/course">
            {t('backToMap')}
          </Link>
        </nav>
      </section>
    )
  }

  const renderItem = (item: GameItem) => {
    const common = {
      item,
      value: answers[String(item.order_index)],
      onChange: (answer: string) => setAnswer(item.order_index, answer),
      disabled: phase === 'submitting' || checking || Boolean(currentFeedback) || autoFinish !== null,
      idPrefix: `ppg-game-${game.game_key}-${item.order_index}`,
    }
    if (game.template === 'slide_clinic') return <SlideClinicItem key={item.order_index} {...common} />
    if (game.template === 'chart_lab') return <ChartLabItem key={item.order_index} {...common} />
    if (game.template === 'stage_cue') return <StageCueItem key={item.order_index} {...common} />
    return null
  }

  const renderHud = () => (
    <div className="ppg-game-hud" data-ppg-game-hud="true" data-ppg-game-hud-mode={mode}>
      <div className="ppg-game-hud-mission">
        <p className="ppg-game-hud-mission-text" data-ppg-game-progress="true">
          {tRaw('missionProgress', { current: index + 1, total })}
        </p>
        <div className="ppg-game-dots" role="group" aria-label={t('dotsLabel')}>
          {orderedItems.map((item, position) => {
            const entry = checkedResults[String(item.order_index)]
            const dotState = entry
              ? entry.correct
                ? 'correct'
                : 'wrong'
              : position === index
                ? 'current'
                : 'upcoming'
            const dotLabel = tRaw(
              dotState === 'correct'
                ? 'dotCorrect'
                : dotState === 'wrong'
                  ? 'dotWrong'
                  : dotState === 'current'
                    ? 'dotCurrent'
                    : 'dotUpcoming',
              { current: position + 1 },
            )
            return (
              <span
                key={item.order_index}
                className="ppg-game-dot"
                role="img"
                aria-label={dotLabel}
                data-ppg-game-dot={position + 1}
                data-ppg-game-dot-state={dotState}
              >
                <span className="ppg-game-dot-mark" aria-hidden="true">
                  {dotState === 'correct' ? (
                    <Icon name="check" size={12} />
                  ) : dotState === 'wrong' ? (
                    <Icon name="close" size={12} />
                  ) : (
                    position + 1
                  )}
                </span>
              </span>
            )
          })}
        </div>
      </div>
      <p
        className="ppg-game-hud-score"
        data-ppg-game-score-projection={projection}
      >
        <span className="ppg-game-hud-label">{t('scoreProjection')}</span>{' '}
        <strong className="ppg-game-hud-value">{projection}</strong>
      </p>
      <div
        className="ppg-game-combo"
        role="img"
        aria-label={tRaw('comboAria', { count: combo })}
        data-ppg-game-combo={combo}
        data-active={combo > 0 ? 'true' : 'false'}
      >
        <span className="ppg-game-flame" aria-hidden="true">
          <FlameIcon />
        </span>
        <span className="ppg-game-combo-text" aria-hidden="true">
          {tRaw('comboLabel', { count: combo })}
        </span>
      </div>
      <HeartsMeter hearts={hearts} label={tRaw('heartsLabel', { count: hearts })} />
      <span
        className="ppg-game-timer"
        role="timer"
        aria-label={timerLabel}
        data-ppg-game-timer={timerSeconds}
        data-ppg-game-timer-kind={mode}
        data-ppg-game-timer-low={
          mode === 'challenge' && timerSeconds <= 10 ? 'true' : undefined
        }
      >
        <span className="ppg-game-timer-icon" aria-hidden="true">
          <Icon name="clock" size={16} />
        </span>
        <span className="ppg-game-timer-text">{timerText}</span>
      </span>
      <SoundToggleButton
        muted={sound.muted}
        onToggle={sound.toggleMute}
        label={t('soundLabel')}
        visible={sound.muted ? t('soundOffShort') : t('soundOnShort')}
      />
    </div>
  )

  const renderResult = (data: GameSubmitOk) => {
    const band = gameResultBand(data.score)
    const grade = gameGradeForScore(data.score)
    const mood: MascotMood = data.passed ? 'win' : 'lose'
    const showConfetti = data.passed
    const modeLabel = mode === 'challenge' ? t('modeChallenge') : t('modePractice')
    const itemsByOrder = new Map(orderedItems.map((item) => [item.order_index, item]))
    const feedback = data.feedback.slice().sort((a, b) => a.order_index - b.order_index)
    const rewardKey = rewardCopyKey(data.reward.reason)
    const unknownLabel = t('unknownAnswer')
    return (
      <section
        className="ppg-game-result"
        data-ppg-game-result="true"
        data-ppg-game-result-mode={mode}
        data-ppg-game-passed={data.passed ? 'true' : 'false'}
        data-ppg-game-auto-finish={autoFinish ?? undefined}
      >
        {showConfetti ? <GameConfetti /> : null}
        <div className="ppg-game-result-head">
          <div className="ppg-game-result-headline">
            <h2 ref={resultRef} tabIndex={-1} className="ppg-heading ppg-heading-text">
              {t('resultTitle')}
            </h2>
            <p className="ppg-game-band" data-ppg-game-band={band}>
              {tRaw(`resultBands.${band}`)}
            </p>
            <p
              className="ppg-game-grade"
              data-ppg-game-grade={grade}
              role="img"
              aria-label={tRaw('gradeLabel', { grade })}
            >
              <span className="ppg-game-grade-letter" aria-hidden="true">{grade}</span>
              <span className="ppg-game-grade-caption" aria-hidden="true">
                {tRaw('gradeLabel', { grade })}
              </span>
            </p>
            <p className="ppg-game-result-mode" data-ppg-game-result-mode-label="true">
              {t('resultModeLabel')}: {modeLabel}
            </p>
            {autoFinish ? (
              <p className="ppg-game-auto-note" data-ppg-game-auto-note={autoFinish}>
                {data.passed
                  ? t(
                      autoFinish === 'hearts'
                        ? 'resultAutoFinishHeartsPassed'
                        : 'resultAutoFinishTimePassed',
                    )
                  : t(autoFinish === 'hearts' ? 'resultAutoFinishHearts' : 'resultAutoFinishTime')}
              </p>
            ) : null}
          </div>
          <MascotReaction
            mood={mood}
            message={mood === 'win' ? t('mascotResultWin') : t('mascotResultLose')}
            className="ppg-game-result-mascot"
          />
        </div>
        <div className="ppg-game-score-row">
          <p className="ppg-game-score" data-ppg-game-score={data.score}>
            <span className="ppg-game-score-label">{t('scoreLabel')}</span>{' '}
            <ScoreCountUp value={data.score} />
            {' '}/ 1000
          </p>
          <GameStars stars={data.stars} label={tRaw('starsLabel', { count: data.stars })} />
        </div>
        <p className="ppg-card-text" data-ppg-game-correct="true">
          {tRaw('correctCount', { correct: data.correct_count, total: data.total_items })}
        </p>
        <p className="ppg-card-text" data-ppg-game-best="true">
          {t('bestLabel')}: {data.best.score} / 1000
          {data.best.is_personal_best ? (
            <>
              {' '}
              <strong className="ppg-game-new-best" data-ppg-game-new-best="true">
                {t('newBest')}
              </strong>
            </>
          ) : null}
        </p>
        <p className="ppg-card-text" data-ppg-game-attempts="true">
          {tRaw('attemptsLabel', { count: attemptsCount })}
        </p>
        <div className="ppg-game-reward" data-ppg-game-reward={data.reward.reason}>
          <p>{tRaw(rewardKey, { xp: data.reward.xp_awarded, cap: data.reward.daily_cap })}</p>
          <p>{tRaw('dailyProgress', { daily: data.reward.daily_xp, cap: data.reward.daily_cap })}</p>
        </div>
        <p className="ppg-game-practice">{t('practiceNote')}</p>
        <div className="ppg-game-replay-mode" data-ppg-game-replay-mode-picker="true">
          <p className="ppg-game-section-label" id="ppg-game-replay-mode-label">
            {t('replayModeLabel')}
          </p>
          <GameModeGroup
            mode={replayMode}
            onSelect={(nextMode) => selectMode(nextMode, 'replay')}
            variant="compact"
            labelId="ppg-game-replay-mode-label"
          />
        </div>
        <div className="ppg-game-actions">
          <button
            type="button"
            className="ppg-game-btn ppg-game-btn-primary"
            data-ppg-game-replay="true"
            data-ppg-game-replay-mode={replayMode}
            onClick={handleReplayClick}
          >
            {t('replay')}
          </button>
          {backChapter ? (
            <Link
              className="ppg-link"
              data-ppg-game-back="true"
              href={{ pathname: '/course/[moduleKey]' as const, params: { moduleKey: backChapter } }}
            >
              {t('backToChapter')}
            </Link>
          ) : null}
          <Link className="ppg-link" data-ppg-game-back-arcade="true" href="/arcade">
            {t('backToArcade')}
          </Link>
        </div>
        <h3 className="ppg-list-title">{t('reviewHeading')}</h3>
        <ol className="ppg-game-review-list" role="list">
          {feedback.map((entry, position) => {
            const item = itemsByOrder.get(entry.order_index)
            const submittedAnswer = submittedAnswers[String(entry.order_index)]
            return (
              <li
                key={`${entry.order_index}-${position}`}
                className="ppg-game-review-item"
                data-ppg-review-item={entry.order_index}
                data-ppg-review-correct={entry.correct ? 'true' : 'false'}
              >
                <div className="ppg-game-review-head">
                  <p className="ppg-game-review-prompt">
                    <span className="ppg-game-review-num">
                      {tRaw('questionOf', { current: position + 1, total: data.total_items })}
                    </span>{' '}
                    {item?.prompt_th ?? ''}
                  </p>
                  <span className="ppg-game-review-verdict">
                    <span aria-hidden="true">
                      <Icon name={entry.correct ? 'check' : 'close'} size={14} className="ppg-inline-icon" />
                    </span>{' '}
                    {entry.correct ? t('reviewCorrect') : t('reviewIncorrect')}
                  </span>
                </div>
                <dl className="ppg-game-review-answers">
                  <div>
                    <dt>{t('yourAnswer')}</dt>
                    <dd>
                      {item ? (
                        <ReviewAnswer
                          item={item}
                          template={game.template}
                          answer={submittedAnswer}
                          emptyLabel={t('noAnswer')}
                          unknownLabel={unknownLabel}
                        />
                      ) : submittedAnswer ? (
                        <span>{unknownLabel}</span>
                      ) : (
                        <span>{t('noAnswer')}</span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>{t('correctAnswer')}</dt>
                    <dd>
                      {item ? (
                        <ReviewAnswer
                          item={item}
                          template={game.template}
                          answer={entry.correct_answer}
                          emptyLabel={t('noAnswer')}
                          unknownLabel={unknownLabel}
                        />
                      ) : entry.correct_answer ? (
                        <span>{unknownLabel}</span>
                      ) : (
                        <span>{t('noAnswer')}</span>
                      )}
                    </dd>
                  </div>
                </dl>
                <p className="ppg-game-review-explanation">
                  <strong>{t('explanation')}:</strong> {entry.explanation_th}
                </p>
              </li>
            )
          })}
        </ol>
      </section>
    )
  }

  return (
    <section
      className="ppg-game-player"
      aria-label={t('playerLabel')}
      data-ppg-game-player={game.game_key}
      data-ppg-game-phase={phase}
      data-ppg-game-template={game.template}
      data-ppg-game-mode={mode}
      data-ppg-game-auto-finish={autoFinish ?? undefined}
    >
      {header}
      {phase === 'intro' && (
        <section className="ppg-game-intro" data-ppg-game-intro="true">
          <div className="ppg-game-intro-hero">
            <MascotReaction mood="idle" message={t('mascotIntro')} />
            <div className="ppg-game-intro-copy">
              <h2 className="ppg-heading ppg-heading-text">{game.title_th}</h2>
              <p className="ppg-card-text">{game.description_th}</p>
              <p className="ppg-card-text">{t('intro')}</p>
            </div>
          </div>
          <div className="ppg-game-mode-section">
            <p className="ppg-game-section-label" id="ppg-game-mode-label">
              {t('modeLabel')}
            </p>
            <GameModeGroup
              mode={mode}
              onSelect={(nextMode) => selectMode(nextMode, 'intro')}
              labelId="ppg-game-mode-label"
            />
          </div>
          <div className="ppg-game-intro-tools">
            <SoundToggleButton
              muted={sound.muted}
              onToggle={sound.toggleMute}
              label={t('soundLabel')}
              visible={sound.muted ? t('soundOffShort') : t('soundOnShort')}
            />
          </div>
          <p className="ppg-card-text ppg-game-practice">{t('practiceNote')}</p>
          <div className="ppg-game-stats">
            {start.attempts > 0 ? (
              <>
                <p>
                  {t('bestLabel')}: <strong>{start.best.score} / 1000</strong>
                </p>
                <GameStars stars={start.best.stars} label={tRaw('starsLabel', { count: start.best.stars })} />
                <p>{tRaw('attemptsLabel', { count: start.attempts })}</p>
              </>
            ) : (
              <p>{t('notPlayedYet')}</p>
            )}
          </div>
          <p className="ppg-game-reward" data-ppg-game-reward-note="true">
            {tRaw('rewardNote', { xp: start.reward.xp_per_clear, cap: start.reward.daily_cap })}
          </p>
          <p className="ppg-card-text">
            {tRaw('dailyProgress', { daily: start.reward.daily_xp, cap: start.reward.daily_cap })}
          </p>
          {start.reward.cleared ? <p className="ppg-card-text">{t('alreadyCleared')}</p> : null}
          <div className="ppg-game-actions">
            <button
              type="button"
              className="ppg-game-btn ppg-game-btn-primary"
              data-ppg-game-start="true"
              onClick={handleStartClick}
            >
              {t('start')}
            </button>
            <Link className="ppg-link" data-ppg-game-back-arcade="true" href="/arcade">
              {t('backToArcade')}
            </Link>
          </div>
        </section>
      )}

      {(phase === 'round' || phase === 'submitting') && (
        <section
          className="ppg-game-round"
          data-ppg-game-round="true"
          aria-busy={phase === 'submitting' ? 'true' : undefined}
        >
          {renderHud()}
          <div
            key={currentItem.order_index}
            className="ppg-game-mission"
            data-ppg-game-mission={currentItem.order_index}
          >
            <div
              ref={questionRef}
              tabIndex={-1}
              role="group"
              aria-label={`${tRaw('questionOf', { current: index + 1, total })}: ${currentItem.prompt_th}`}
              className="ppg-game-question"
              data-ppg-game-question={currentItem.order_index}
            >
              {renderItem(currentItem)}
            </div>

            {error ? (
              <div
                ref={errorRef}
                tabIndex={-1}
                role="alert"
                className="ppg-game-error"
                data-ppg-game-error={error.code}
                data-ppg-game-error-scope={error.scope}
              >
                <p>
                  {tRaw(
                    `${error.scope === 'check' ? 'checkErrors' : 'errors'}.${error.code}`,
                  )}
                </p>
                <button
                  type="button"
                  className="ppg-game-btn"
                  data-ppg-game-retry="true"
                  onClick={handleRetry}
                  disabled={phase === 'submitting' || checking}
                >
                  {error.scope === 'check' ? t('checkRetry') : t('retry')}
                </button>
              </div>
            ) : null}

            {!currentFeedback && autoFinish === null ? (
              <>
                {!isCurrentComplete && phase !== 'submitting' ? (
                  <p className="ppg-game-hint">{t('checkHint')}</p>
                ) : null}
                <div className="ppg-game-actions">
                  <button
                    type="button"
                    className="ppg-game-btn ppg-game-btn-primary"
                    data-ppg-game-check="true"
                    onClick={handleCheckClick}
                    disabled={!isCurrentComplete || checking || phase === 'submitting'}
                    aria-busy={checking ? 'true' : undefined}
                  >
                    {checking ? t('checking') : t('check')}
                  </button>
                </div>
              </>
            ) : null}

            {phase === 'submitting' && !currentFeedback ? (
              <p className="ppg-game-submitting" data-ppg-game-submitting="true" role="status">
                {t('submitting')}
              </p>
            ) : null}

            {currentFeedback ? (
              <section
                className="ppg-game-feedback"
                data-ppg-game-feedback="true"
                data-ppg-game-feedback-correct={currentFeedback.correct ? 'true' : 'false'}
                aria-label={t('feedbackLabel')}
              >
                <div className="ppg-game-feedback-head">
                  <MascotReaction
                    mood={currentFeedback.correct ? 'happy' : 'oops'}
                    message={
                      currentFeedback.correct
                        ? t('mascotCheckCorrect')
                        : t('mascotCheckWrong')
                    }
                    className="ppg-game-feedback-mascot"
                  />
                  <div className="ppg-game-feedback-copy">
                    <h2
                      ref={feedbackRef}
                      tabIndex={-1}
                      className="ppg-game-feedback-heading"
                    >
                      {t(
                        currentFeedback.correct
                          ? 'feedbackCorrectTitle'
                          : 'feedbackWrongTitle',
                      )}
                    </h2>
                    <p className="ppg-card-text">
                      {t(
                        currentFeedback.correct
                          ? 'feedbackCorrectBody'
                          : 'feedbackWrongBody',
                      )}
                    </p>
                  </div>
                </div>
                <dl className="ppg-game-feedback-answers">
                  <div>
                    <dt>{t('correctAnswer')}</dt>
                    <dd>
                      <ReviewAnswer
                        item={currentItem}
                        template={game.template}
                        answer={currentFeedback.correct_answer}
                        emptyLabel={t('noAnswer')}
                        unknownLabel={t('unknownAnswer')}
                      />
                    </dd>
                  </div>
                  <div>
                    <dt>{t('explanation')}</dt>
                    <dd className="ppg-game-feedback-explanation">
                      {currentFeedback.explanation_th}
                    </dd>
                  </div>
                </dl>
                {phase === 'submitting' ? (
                  <p className="ppg-game-submitting" data-ppg-game-submitting="true" role="status">
                    {t('submitting')}
                  </p>
                ) : null}
                {autoFinish === null ? (
                  <div className="ppg-game-actions">
                    <button
                      type="button"
                      className="ppg-game-btn ppg-game-btn-primary"
                      data-ppg-game-feedback-next="true"
                      data-ppg-game-submit={index >= total - 1 ? 'true' : undefined}
                      onClick={handleNextFeedback}
                      disabled={phase === 'submitting'}
                      aria-busy={phase === 'submitting' ? 'true' : undefined}
                    >
                      {phase === 'submitting'
                        ? t('submitting')
                        : index >= total - 1
                          ? t('feedbackFinish')
                          : t('feedbackNext')}
                    </button>
                  </div>
                ) : null}
              </section>
            ) : null}
          </div>
        </section>
      )}

      {phase === 'result' && result ? renderResult(result) : null}
    </section>
  )
}
