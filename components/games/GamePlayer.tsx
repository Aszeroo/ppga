'use client'

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'

import { useRouter } from 'next/navigation'

import { useTranslations } from 'next-intl'

import { Link, type AppHref } from '../../lib/i18n/routing'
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
import {
  BattleStage,
  BATTLE_ENEMY_MAX_HP,
  type BattleFxView,
  type HeroPose,
} from './BattleStage'
import { ChartLabItem } from './ChartLabItem'
import { GameConfetti } from './GameConfetti'
import { GameEnemy } from './GameEnemy'
import { HotspotItem } from './HotspotItem'
import { MascotReaction, type MascotMood } from './MascotReaction'
import { SlideClinicItem } from './SlideClinicItem'
import { StageCueItem } from './StageCueItem'
import { StoryOrderItem } from './StoryOrderItem'
import {
  GAME_THEME_LABEL_KEYS,
  gameEnemyForGame,
  gameThemeFor,
  type EnemyMood,
  type GameTheme,
} from './gameIdentity'
import { describeGameAnswer } from './gameReview'
import { useGameSound } from './useGameSound'
import {
  GAME_CHECK_EXPIRY_GRACE_MS,
  GAME_CHECK_TIMEOUT_MS,
  GAME_FEVER_MIN_COMBO,
  GAME_LOW_TIME_SECONDS,
  GAME_MAX_HEARTS,
  GAME_MISSION_SECONDS,
  GAME_READY_MS,
  gameFeedbackCoversItems,
  isGameAnswerComplete,
  isGameSubmitOkPayload,
  validateGameStart,
} from './gameValidation'

/**
 * Learning Arcade player (GAME-03/GAME-04 + Phase 3 Game Feel + Arcade Rush).
 *
 * Phases: intro (arcade marquee + Arcade Rush / Training mode picker) -> round
 * (one linear mission at a time; answer -> immediate `/api/games/check` ->
 * feedback with explanation/correct answer -> next mission) -> submitting ->
 * result.
 *
 * The client NEVER computes or claims the final score: the HUD shows a
 * projection via the shared `gameScoreForProgress` helper (mirroring the
 * server scoring formula), and the result screen renders only the server
 * response from `/api/games/submit` with `{game_key, answers, mode,
 * duration_ms}`. Immediate checks are read-only (no attempt/XP row); errors
 * on a check keep the answer editable, leave hearts/combo untouched, and
 * offer retry.
 *
 * Arcade Rush (API mode `'challenge'`, the default): each mission opens with a
 * short READY/GO gate (<=400ms) that locks inputs; the 15-second countdown
 * starts when GO ends so the first mission gets its full window. If the clock
 * hits zero before a check resolves, the mission is marked as timed out: its
 * submitted answer becomes the template's `gameWrongPlaceholderAnswer`, one
 * heart is lost, the combo resets and the timeout feedback panel appears
 * before Next (or an immediate auto-finish when that was the last heart). A
 * check that is already in flight when the clock expires stays authoritative
 * within a short grace window; after that it is aborted and the timeout is
 * applied (a check also has a hard request ceiling so a hung request surfaces
 * as a retryable network error instead of stalling the round). Three hearts
 * per run; at zero hearts the run auto-finishes with every unchecked mission
 * filled with a placeholder (checked answers are never overwritten). A combo
 * of 3+ correct missions enters Combo Fever (purely celebratory). Training
 * (API mode `'practice'`) keeps an elapsed count-up, no mission limit and
 * continues at zero hearts.
 *
 * A client-side character battle layer visualizes each round above the
 * mission: the mascot hero fights the template's pixel-art boss, each correct
 * check damages the boss (ceil(100/total) per correct), a wrong answer or
 * timeout lets the boss hit the hero's hearts, and the result banner follows
 * the server's `passed` flag (with a final blow when the boss still had HP).
 * Scoring, rewards, hearts and submit authority are unchanged.
 *
 * Accessibility: the HUD carries hearts/combo/timer as text + aria labels
 * (never colour alone; compact mobile labels stay in aria/describedby), low
 * time is announced once per mission through the polite live region in
 * addition to audio, check feedback moves focus to its heading and announces
 * through a polite live region, the result heading receives focus, doubled
 * submits/checks are ignored, and reduced-motion disables CSS animation (the
 * count-up snaps to the final score; the mission timer keeps running).
 */
type Phase = 'intro' | 'round' | 'submitting' | 'result'
type ErrorScope = 'check' | 'submit'
type AutoFinishReason = 'hearts'
type FxKind = 'correct' | 'wrong' | 'timeout'

interface TimeoutCheckResult {
  ok: true
  timedOut: true
  correct: false
  correct_answer: ''
  explanation_th: ''
  heartLost: boolean
}

type ServerCheckEntry = GameCheckOk & { heartLost?: boolean }
type CheckEntry = ServerCheckEntry | TimeoutCheckResult

function isTimeoutEntry(entry: CheckEntry | undefined): entry is TimeoutCheckResult {
  return Boolean(entry && 'timedOut' in entry)
}

const MODE_OPTIONS: readonly GameMode[] = ['challenge', 'practice']

/** Deterministic spark positions for the screen-feedback burst and fever glow. */
const SPARKS = Array.from({ length: 10 }, (_, index) => ({
  x: 8 + ((index * 37) % 84),
  y: 14 + ((index * 53) % 68),
  delay: (index * 41) % 220,
  duration: 380 + ((index * 67) % 260),
  drift: ((index * 43) % 140) - 70,
  rise: -28 - ((index * 29) % 54),
  size: 5 + (index % 4) * 2,
}))

/** Wall-clock helper used by event/timer paths for round duration timing. */
function nowMs(): number {
  return Date.now()
}

/** Fallback ceiling for the battle attack/hit choreography (cleared on
 * animationend, next mission, replay and unmount). */
const BATTLE_FX_FALLBACK_MS = 950

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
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

function SparkField({ className }: { className: string }) {
  return (
    <>
      {SPARKS.map((spark, index) => {
        const style = {
          '--ppg-spark-x': `${spark.x}%`,
          '--ppg-spark-y': `${spark.y}%`,
          '--ppg-spark-delay': `${spark.delay}ms`,
          '--ppg-spark-duration': `${spark.duration}ms`,
          '--ppg-spark-drift': `${spark.drift}px`,
          '--ppg-spark-rise': `${spark.rise}px`,
          '--ppg-spark-size': `${spark.size}px`,
        } as CSSProperties
        return (
          <span
            key={index}
            className={`${className} ${className}-${index % 5}`}
            style={style}
          />
        )
      })}
    </>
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
  if (reason === 'preview') return 'rewardPreview'
  return 'rewardNotCleared'
}

/**
 * Accessible Arcade Rush / Training radiogroup: roving tabIndex (only the
 * checked radio is a tab stop), Arrow keys move selection + focus (wrapping),
 * and Home/End jump to the first/last option. Reused by the intro picker and
 * the compact replay-mode picker on the result screen.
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
        const title = t(option === 'practice' ? 'modePractice' : 'modeChallenge') as string
        const descId = `${labelId}-${option}-desc`
        const metaId = `${labelId}-${option}-meta`
        return (
          <button
            key={option}
            ref={(node) => {
              buttonsRef.current[option] = node
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={title}
            aria-describedby={compact ? metaId : `${descId} ${metaId}`}
            tabIndex={selected ? 0 : -1}
            className={
              compact
                ? 'ppg-game-mode-card ppg-game-mode-card--compact'
                : option === 'challenge'
                  ? 'ppg-game-mode-card ppg-game-mode-card--rush'
                  : 'ppg-game-mode-card ppg-game-mode-card--training'
            }
            data-ppg-game-mode-card={compact ? 'replay' : option}
            {...optionData}
            onClick={() => {
              if (!selected) onSelect(option)
            }}
            onKeyDown={(event) => handleKeyDown(event, option)}
          >
            <span className="ppg-game-mode-title">{title}</span>
            {compact ? null : (
              <span className="ppg-game-mode-desc" id={descId}>
                {t(option === 'practice' ? 'modePracticeDesc' : 'modeChallengeDesc')}
              </span>
            )}
            <span className="ppg-game-mode-meta" id={metaId}>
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
  /** Admin preview mode: checks/submits ride `/api/admin/arcade/*`, links
   * return to the preview lobby, and learner XP/high-score claims are hidden. */
  preview?: { backHref?: string }
}

/** Identity-keyed wrapper: a different game_key remounts the player, resetting
 * phase, answers, result and the round timer even when the route reuses the
 * component instance. */
export function GamePlayer(props: GamePlayerProps) {
  const start = props.start as Partial<GameStartOk> | null | undefined
  const key = typeof start?.game?.game_key === 'string' ? start.game.game_key : 'invalid'
  return <GamePlayerInner key={key} {...props} />
}

function GamePlayerInner({ start, chapterKey, preview }: GamePlayerProps) {
  const t = useTranslations('games')
  const tRaw = t as unknown as (key: string, values?: Record<string, string | number>) => string
  const router = useRouter()
  const isPreview = Boolean(preview)
  const previewBackHref = preview?.backHref ?? '/admin/arcade'
  const checkEndpoint = isPreview ? '/api/admin/arcade/check' : '/api/games/check'
  const submitEndpoint = isPreview ? '/api/admin/arcade/submit' : '/api/games/submit'
  const game = (start?.game ?? {}) as GameStartOk['game']
  const validation = validateGameStart(start, { preview: isPreview })
  const safeItems = Array.isArray(start?.items) ? start.items : []
  const orderedItems: GameItem[] =
    validation === 'ok'
      ? (safeItems as GameItem[]).slice().sort((left, right) => left.order_index - right.order_index)
      : []
  const backChapter = chapterKey ?? (typeof game.chapter_key === 'string' ? game.chapter_key : '')
  const total = orderedItems.length
  const gameSurface = (() => {
    for (const item of orderedItems) {
      if (item.payload.kind === 'hotspot') return item.payload.surface
    }
    return undefined
  })()

  const [phase, setPhase] = useState<Phase>('intro')
  // Arcade Rush is the default mode; its API value stays `'challenge'`.
  const [mode, setMode] = useState<GameMode>('challenge')
  const [replayMode, setReplayMode] = useState<GameMode>('challenge')
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [checkedResults, setCheckedResults] = useState<Record<string, CheckEntry>>({})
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
  const [missionRemaining, setMissionRemaining] = useState(GAME_MISSION_SECONDS)
  const [fx, setFx] = useState<{ kind: FxKind; id: number } | null>(null)
  const [battleFx, setBattleFx] = useState<BattleFxView | null>(null)
  const [autoFinish, setAutoFinish] = useState<AutoFinishReason | null>(null)
  const [missionReady, setMissionReady] = useState(false)
  const [timedOutOrders, setTimedOutOrders] = useState<Record<string, boolean>>({})
  const [heartbreakOrders, setHeartbreakOrders] = useState<Record<string, boolean>>({})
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
  const modeRef = useRef<GameMode>('challenge')
  const indexRef = useRef(0)
  const heartsRef = useRef(GAME_MAX_HEARTS)
  const comboRef = useRef(0)
  const longestStreakRef = useRef(0)
  const correctCountRef = useRef(0)
  const checkedCountRef = useRef(0)
  const feverRef = useRef(false)
  const answersRef = useRef<Record<string, string>>({})
  const checkedAnswersRef = useRef<Record<string, string>>({})
  const checkedResultsRef = useRef<Record<string, CheckEntry>>({})
  const timedOutOrdersRef = useRef<Record<string, boolean>>({})
  const pendingAutoFinishRef = useRef<AutoFinishReason | null>(null)
  const pendingTimeoutRef = useRef(false)
  const missionDeadlineRef = useRef<number | null>(null)
  const readyRef = useRef(false)
  const readyTimerRef = useRef<number | null>(null)
  const readyOverlayRef = useRef<HTMLDivElement>(null)
  const hurryPlayedRef = useRef(false)
  const fxTimerRef = useRef<number | null>(null)
  const fxSeqRef = useRef(0)
  const battleTimerRef = useRef<number | null>(null)
  const battleSeqRef = useRef(0)
  const itemsRef = useRef<GameItem[]>(orderedItems)
  const checkAbortRef = useRef<AbortController | null>(null)
  const checkSeqRef = useRef(0)
  const checkFetchTimerRef = useRef<number | null>(null)
  const checkGraceTimerRef = useRef<number | null>(null)
  const submitAbortRef = useRef<AbortController | null>(null)
  const questionRef = useRef<HTMLDivElement>(null)
  const feedbackRef = useRef<HTMLHeadingElement>(null)
  const resultRef = useRef<HTMLHeadingElement>(null)
  const errorRef = useRef<HTMLDivElement>(null)
  const triggerMissionTimeoutRef = useRef<() => void>(() => undefined)
  const expireCheckAfterGraceRef = useRef<() => void>(() => undefined)
  const armExpiryGraceRef = useRef<() => void>(() => undefined)

  const currentItem =
    validation === 'ok' && total > 0
      ? orderedItems[Math.min(index, Math.max(0, total - 1))]
      : undefined
  const currentKey = currentItem ? String(currentItem.order_index) : ''
  const currentFeedback = currentKey ? checkedResults[currentKey] : undefined
  const currentTimedOut = isTimeoutEntry(currentFeedback)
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
  const fever = combo >= GAME_FEVER_MIN_COMBO
  const enemyMeta = gameEnemyForGame({
    template: game.template,
    gameKey: game.game_key,
    chapterKey: game.chapter_key,
    surface: gameSurface,
  })
  const enemyName = tRaw(enemyMeta.nameKey)
  const enemyTaunt = tRaw(enemyMeta.tauntKey)
  const damagePerHit = total > 0 ? Math.ceil(BATTLE_ENEMY_MAX_HP / total) : 0
  const enemyHp = Math.max(0, BATTLE_ENEMY_MAX_HP - correctCount * damagePerHit)
  const enemyMood: EnemyMood =
    battleFx?.kind === 'attack'
      ? 'hit'
      : battleFx?.kind === 'enemyAttack'
        ? 'attack'
        : enemyHp <= 0
          ? 'defeated'
          : 'idle'
  const heroPose: HeroPose =
    battleFx?.kind === 'attack' ? 'attack' : battleFx?.kind === 'enemyAttack' ? 'hurt' : 'idle'
  const timerSeconds = mode === 'challenge' ? missionRemaining : elapsedSec
  const timerText =
    mode === 'challenge'
      ? tRaw('timerSecondsText', { time: timerSeconds })
      : formatGameTimer(elapsedSec)
  const timerLow =
    mode === 'challenge' &&
    !currentFeedback &&
    autoFinish === null &&
    timerSeconds > 0 &&
    timerSeconds <= GAME_LOW_TIME_SECONDS
  const timerLabel = tRaw(
    mode === 'challenge'
      ? timerLow
        ? 'timerLabelChallengeLow'
        : 'timerLabelChallenge'
      : 'timerLabelPractice',
    { time: timerText },
  )
  const timerAngle = `${Math.round(
    Math.max(0, Math.min(1, missionRemaining / GAME_MISSION_SECONDS)) * 360,
  )}deg`
  const showHurry = timerLow && phase === 'round'
  const themeKey = gameThemeFor({
    template: game.template,
    gameKey: game.game_key,
    chapterKey: game.chapter_key,
    surface: gameSurface,
  }) as GameTheme
  const themeLabelKey = GAME_THEME_LABEL_KEYS[themeKey]
  const feedbackMascotMessage = currentFeedback
    ? currentTimedOut
      ? t(currentFeedback.heartLost ? 'mascotCheckTimeout' : 'mascotCheckTimeoutNoHeart')
      : currentFeedback.correct
        ? t('mascotCheckCorrect')
        : t(currentFeedback.heartLost ? 'mascotCheckWrong' : 'mascotCheckWrongNoHeart')
    : ''

  const updatePhase = (next: Phase) => {
    phaseRef.current = next
    setPhase(next)
  }

  const clearCheckTimers = () => {
    if (checkFetchTimerRef.current !== null) {
      window.clearTimeout(checkFetchTimerRef.current)
      checkFetchTimerRef.current = null
    }
    if (checkGraceTimerRef.current !== null) {
      window.clearTimeout(checkGraceTimerRef.current)
      checkGraceTimerRef.current = null
    }
  }

  // Mount lifecycle + in-flight request cleanup: after unmount, late check or
  // submit responses are ignored and any AudioContext/sound work is skipped.
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      runIdRef.current += 1
      checkSeqRef.current += 1
      checkAbortRef.current?.abort()
      submitAbortRef.current?.abort()
      checkAbortRef.current = null
      submitAbortRef.current = null
      if (checkFetchTimerRef.current !== null) {
        window.clearTimeout(checkFetchTimerRef.current)
        checkFetchTimerRef.current = null
      }
      if (checkGraceTimerRef.current !== null) {
        window.clearTimeout(checkGraceTimerRef.current)
        checkGraceTimerRef.current = null
      }
      if (readyTimerRef.current !== null) {
        window.clearTimeout(readyTimerRef.current)
        readyTimerRef.current = null
      }
      if (fxTimerRef.current !== null) {
        window.clearTimeout(fxTimerRef.current)
        fxTimerRef.current = null
      }
      if (battleTimerRef.current !== null) {
        window.clearTimeout(battleTimerRef.current)
        battleTimerRef.current = null
      }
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

  const safeSoundPlay = useCallback(
    (name: Parameters<typeof soundPlay>[0]) => {
      if (mountedRef.current) soundPlay(name)
    },
    [soundPlay],
  )

  const releaseReady = useCallback(() => {
    if (readyTimerRef.current !== null) {
      window.clearTimeout(readyTimerRef.current)
      readyTimerRef.current = null
    }
    if (!mountedRef.current) return
    if (phaseRef.current !== 'round' || readyRef.current) return
    readyRef.current = true
    setMissionReady(true)
    if (modeRef.current === 'challenge') {
      // The mission clock starts after READY/GO so the first mission gets the
      // full 15 seconds and the HUD shows 15 until GO ends.
      missionDeadlineRef.current = nowMs() + GAME_MISSION_SECONDS * 1000
      setMissionRemaining(GAME_MISSION_SECONDS)
    }
  }, [])

  const clearFxTimer = () => {
    if (fxTimerRef.current !== null) {
      window.clearTimeout(fxTimerRef.current)
      fxTimerRef.current = null
    }
  }

  const triggerFx = (kind: FxKind) => {
    clearFxTimer()
    const id = fxSeqRef.current + 1
    fxSeqRef.current = id
    setFx({ kind, id })
    fxTimerRef.current = window.setTimeout(() => {
      fxTimerRef.current = null
      if (mountedRef.current) {
        setFx((current) => (current?.id === id ? null : current))
      }
    }, 650)
  }

  const clearBattleTimer = () => {
    if (battleTimerRef.current !== null) {
      window.clearTimeout(battleTimerRef.current)
      battleTimerRef.current = null
    }
  }

  const clearBattleFx = () => {
    clearBattleTimer()
    if (mountedRef.current) setBattleFx(null)
  }

  const triggerBattleFx = (next: Omit<BattleFxView, 'id'>) => {
    clearBattleTimer()
    if (prefersReducedMotion()) {
      // Reduced motion: HP/hearts state updates instantly with no motion frame.
      setBattleFx(null)
      return
    }
    const id = battleSeqRef.current + 1
    battleSeqRef.current = id
    setBattleFx({ ...next, id })
    battleTimerRef.current = window.setTimeout(() => {
      battleTimerRef.current = null
      if (mountedRef.current) {
        setBattleFx((current) => (current?.id === id ? null : current))
      }
    }, BATTLE_FX_FALLBACK_MS)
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
    resultsMap: Record<string, CheckEntry>,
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

  const autoFinishSubmitLive = () =>
    `${tRaw('autoFinishHearts')} ${tRaw('submitting')}`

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
      finishReason === null ? tRaw('submitting') : autoFinishSubmitLive(),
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
      const response = await fetch(submitEndpoint, requestInit)
      if (!mountedRef.current || runId !== runIdRef.current) return
      const payload: unknown = await response.json().catch(() => null)
      if (!mountedRef.current || runId !== runIdRef.current) return
      if (response.ok) {
        if (isGameSubmitOkPayload(payload) && gameFeedbackCoversItems(payload.feedback, orderedItems)) {
          setSubmittedAnswers({ ...finalAnswers })
          setResult(payload)
          if (!isPreview) setAttemptsCount((count) => count + 1)
          setError(null)
          setReplayMode(mode)
          clearBattleTimer()
          setBattleFx(null)
          updatePhase('result')
          // Refresh the Server Component Shell HUD so XP/reward totals update
          // without remounting this player; client round/result state stays.
          // Preview submits write no XP/attempts, so the Shell HUD stays put.
          if (!isPreview) router.refresh()
          setLiveText(
            `${tRaw('resultLive', { score: payload.score, stars: payload.stars })} ${tRaw(
              payload.passed ? 'battleLiveEnemyDefeated' : 'battleLiveDefeat',
            )}`,
          )
          safeSoundPlay(payload.passed ? 'win' : 'lose')
          if (!payload.passed) safeSoundPlay('defeat')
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
    // Track untouched missions filled with a placeholder by the heartbreak
    // auto-finish (timed-out missions carry their own timeout entry/flag).
    const autoFilledOrders: Record<string, boolean> = {}
    for (const item of orderedItems) {
      const key = String(item.order_index)
      if (!checkedResultsRef.current[key]) autoFilledOrders[key] = true
    }
    setHeartbreakOrders(autoFilledOrders)
    void runSubmit(finalAnswers, reason)
  }

  useEffect(() => {
    itemsRef.current = orderedItems
  })

  // READY/GO gate: inputs stay locked and the mission clock waits until the
  // overlay ends (animationend) or the <=400ms fallback timer fires.
  useEffect(() => {
    if (phase !== 'round' || missionReady) return
    if (autoFinish !== null && autoFinishedRef.current) return
    const runId = runIdRef.current
    const overlay = readyOverlayRef.current
    const handleAnimationEnd = (event: Event) => {
      const target = event.target as HTMLElement | null
      if (target?.classList?.contains('ppg-game-ready-word--go')) {
        if (runId === runIdRef.current) releaseReady()
      }
    }
    overlay?.addEventListener('animationend', handleAnimationEnd)
    if (readyTimerRef.current === null) {
      readyTimerRef.current = window.setTimeout(() => {
        readyTimerRef.current = null
        if (runId === runIdRef.current) releaseReady()
      }, GAME_READY_MS)
    }
    return () => {
      overlay?.removeEventListener('animationend', handleAnimationEnd)
      if (readyTimerRef.current !== null) {
        window.clearTimeout(readyTimerRef.current)
        readyTimerRef.current = null
      }
    }
  }, [phase, missionReady, index, mode, autoFinish, releaseReady])

  // Training elapsed timer: counts up forever (no mission limit, no
  // auto-finish). Reduced-motion never stops it.
  useEffect(() => {
    if (phase !== 'round' || mode !== 'practice' || !missionReady) return
    if (total > 0 && checkedCount >= total) return
    if (autoFinish !== null && autoFinishedRef.current) return
    const tick = () => {
      const startedAt = startedAtRef.current
      if (startedAt === null) return
      setElapsedSec(Math.max(0, Math.floor((nowMs() - startedAt) / 1000)))
    }
    const intervalId = window.setInterval(tick, 1000)
    return () => window.clearInterval(intervalId)
  }, [phase, mode, missionReady, total, checkedCount, autoFinish])

  // Arcade Rush per-mission countdown. Runs only after READY/GO while the
  // current mission is unanswered and a round is open; the deadline is reset
  // whenever a mission starts. Reduced-motion never stops it.
  useEffect(() => {
    if (phase !== 'round' || mode !== 'challenge' || !missionReady) return
    if (autoFinish !== null && autoFinishedRef.current) return
    if (currentFeedback) return
    const tick = () => {
      const deadline = missionDeadlineRef.current
      if (deadline === null) return
      const item = itemsRef.current[indexRef.current]
      const key = item ? String(item.order_index) : ''
      if (key && checkedResultsRef.current[key]) return
      const remaining = Math.max(0, Math.ceil((deadline - nowMs()) / 1000))
      setMissionRemaining(remaining)
      if (remaining > 0 && remaining <= GAME_LOW_TIME_SECONDS && !hurryPlayedRef.current) {
        // Entering low time once per mission: one hurry cue + one polite live
        // announcement (the visible hurry badge is decorative/redundant).
        hurryPlayedRef.current = true
        safeSoundPlay('hurry')
        setLiveText(tRaw('timerLowLive', { time: remaining }))
      }
      if (remaining > 0) return
      if (checkingRef.current) {
        // A check is already in flight: give its server result a short grace
        // window to stay authoritative, then abort and apply the timeout.
        pendingTimeoutRef.current = true
        armExpiryGraceRef.current()
        return
      }
      triggerMissionTimeoutRef.current()
    }
    const intervalId = window.setInterval(tick, 1000)
    return () => window.clearInterval(intervalId)
  }, [phase, mode, missionReady, currentFeedback, autoFinish, safeSoundPlay, tRaw])

  const startRound = (nextMode: GameMode) => {
    runIdRef.current += 1
    checkSeqRef.current += 1
    checkAbortRef.current?.abort()
    submitAbortRef.current?.abort()
    checkAbortRef.current = null
    submitAbortRef.current = null
    clearCheckTimers()
    if (readyTimerRef.current !== null) {
      window.clearTimeout(readyTimerRef.current)
      readyTimerRef.current = null
    }
    readyRef.current = false
    autoFinishedRef.current = false
    submittingRef.current = false
    checkingRef.current = false
    pendingAutoFinishRef.current = null
    pendingTimeoutRef.current = false
    hurryPlayedRef.current = false
    answersRef.current = {}
    checkedAnswersRef.current = {}
    checkedResultsRef.current = {}
    timedOutOrdersRef.current = {}
    modeRef.current = nextMode
    indexRef.current = 0
    heartsRef.current = GAME_MAX_HEARTS
    comboRef.current = 0
    longestStreakRef.current = 0
    correctCountRef.current = 0
    checkedCountRef.current = 0
    feverRef.current = false
    clearFxTimer()
    setFx(null)
    clearBattleTimer()
    setBattleFx(null)
    setMode(nextMode)
    setReplayMode(nextMode)
    setAnswers({})
    setCheckedResults({})
    setSubmittedAnswers({})
    setTimedOutOrders({})
    setHeartbreakOrders({})
    setMissionReady(false)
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
    setMissionRemaining(GAME_MISSION_SECONDS)
    setAutoFinish(null)
    updatePhase('round')
    const startedAt = nowMs()
    startedAtRef.current = startedAt
    // Challenge deadline starts when READY/GO ends (releaseReady).
    missionDeadlineRef.current = null
    setLiveText(tRaw('roundStarted', { current: 1, total }))
    safeSoundPlay('click')
  }

  const selectMode = (nextMode: GameMode, scope: 'intro' | 'replay') => {
    if (scope === 'intro') {
      if (phase !== 'intro' || nextMode === mode) return
      modeRef.current = nextMode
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
    if (phase !== 'round' || !readyRef.current || checking || checkingRef.current || currentFeedback) {
      return
    }
    const key = String(orderIndex)
    answersRef.current = { ...answersRef.current, [key]: answer }
    setAnswers((previous) => ({ ...previous, [key]: answer }))
  }

  const applyCheckSuccess = (checked: GameCheckOk, submittedAnswer: string) => {
    const item = itemsRef.current[indexRef.current]
    if (!item) return
    const key = String(item.order_index)
    const prevHearts = heartsRef.current
    const prevCombo = comboRef.current
    const prevFever = feverRef.current
    const nextCorrect = correctCountRef.current + (checked.correct ? 1 : 0)
    const nextCombo = checked.correct ? prevCombo + 1 : 0
    const nextLongest = Math.max(longestStreakRef.current, nextCombo)
    const nextHearts = checked.correct ? prevHearts : Math.max(0, prevHearts - 1)
    const nextCheckedCount = checkedCountRef.current + 1
    const nextFever = nextCombo >= GAME_FEVER_MIN_COMBO
    const heartLost = !checked.correct && nextHearts < prevHearts
    const storedEntry: ServerCheckEntry = heartLost ? { ...checked, heartLost: true } : checked
    const nextAnswers = { ...answersRef.current, [key]: submittedAnswer }
    const nextCheckedAnswers = { ...checkedAnswersRef.current, [key]: submittedAnswer }
    const nextCheckedResults = { ...checkedResultsRef.current, [key]: storedEntry }
    // A resolved check is authoritative: clear any deferred timeout.
    pendingTimeoutRef.current = false
    answersRef.current = nextAnswers
    checkedAnswersRef.current = nextCheckedAnswers
    checkedResultsRef.current = nextCheckedResults
    correctCountRef.current = nextCorrect
    comboRef.current = nextCombo
    longestStreakRef.current = nextLongest
    heartsRef.current = nextHearts
    checkedCountRef.current = nextCheckedCount
    feverRef.current = nextFever
    setAnswers(nextAnswers)
    setCheckedResults(nextCheckedResults)
    setCorrectCount(nextCorrect)
    setCombo(nextCombo)
    setLongestStreak(nextLongest)
    setHearts(nextHearts)
    setCheckedCount(nextCheckedCount)
    setError(null)
    let live = tRaw(checked.correct ? 'checkLiveCorrect' : 'checkLiveWrong', {
      current: indexRef.current + 1,
      total,
      combo: nextCombo,
      hearts: nextHearts,
    })
    if (nextFever && !prevFever) live = `${live} ${tRaw('feverStart')}`
    if (!checked.correct && prevFever) live = `${live} ${tRaw('feverEnd')}`
    const nextEnemyHp = Math.max(0, BATTLE_ENEMY_MAX_HP - nextCorrect * damagePerHit)
    if (checked.correct) {
      live = `${live} ${tRaw('battleLiveAttack', { enemy: enemyName, hp: nextEnemyHp })}`
      if (nextEnemyHp <= 0) live = `${live} ${tRaw('battleLiveEnemyDefeated')}`
    } else {
      live = `${live} ${tRaw('battleLiveEnemyAttack', { count: nextHearts })}`
    }
    setLiveText(live)
    if (checked.correct) {
      safeSoundPlay('attack')
      safeSoundPlay('hit')
      safeSoundPlay('correct')
      if (nextFever && !prevFever) safeSoundPlay('fever')
      triggerFx('correct')
      triggerBattleFx({
        kind: 'attack',
        damage: damagePerHit,
        critical: nextFever,
        heartLost: false,
      })
    } else {
      safeSoundPlay('enemyAttack')
      safeSoundPlay('wrong')
      if (heartLost) safeSoundPlay('hurt')
      triggerFx('wrong')
      triggerBattleFx({ kind: 'enemyAttack', heartLost })
    }
    if (modeRef.current === 'challenge' && nextHearts === 0) {
      // Hearts ran out: defer to handleCheck's finally so checkingRef is
      // already false, then fill unchecked missions with placeholders from
      // the synchronous refs (checked answers kept) and submit immediately.
      if (pendingAutoFinishRef.current === null) pendingAutoFinishRef.current = 'hearts'
    }
  }

  const handleMissionTimeout = () => {
    if (!mountedRef.current) return
    if (phaseRef.current !== 'round' || modeRef.current !== 'challenge') return
    if (autoFinishedRef.current || submittingRef.current) return
    if (checkingRef.current) {
      pendingTimeoutRef.current = true
      armExpiryGraceRef.current()
      return
    }
    const item = itemsRef.current[indexRef.current]
    if (!item) return
    const key = String(item.order_index)
    if (checkedResultsRef.current[key]) {
      pendingTimeoutRef.current = false
      return
    }
    const placeholder = gameWrongPlaceholderAnswer(game.template, item.payload)
    if (!placeholder) {
      pendingTimeoutRef.current = false
      setError({ scope: 'submit', code: 'generic' })
      setLiveText('')
      return
    }
    pendingTimeoutRef.current = false
    const prevHearts = heartsRef.current
    const prevFever = feverRef.current
    const nextHearts = Math.max(0, prevHearts - 1)
    const heartLost = nextHearts < prevHearts
    const nextCheckedCount = checkedCountRef.current + 1
    const timeoutEntry: TimeoutCheckResult = {
      ok: true,
      timedOut: true,
      correct: false,
      correct_answer: '',
      explanation_th: '',
      heartLost,
    }
    const nextAnswers = { ...answersRef.current, [key]: placeholder }
    const nextCheckedAnswers = { ...checkedAnswersRef.current, [key]: placeholder }
    const nextCheckedResults = { ...checkedResultsRef.current, [key]: timeoutEntry }
    const nextTimedOutOrders = { ...timedOutOrdersRef.current, [key]: true }
    answersRef.current = nextAnswers
    checkedAnswersRef.current = nextCheckedAnswers
    checkedResultsRef.current = nextCheckedResults
    timedOutOrdersRef.current = nextTimedOutOrders
    heartsRef.current = nextHearts
    comboRef.current = 0
    feverRef.current = false
    checkedCountRef.current = nextCheckedCount
    setAnswers(nextAnswers)
    setCheckedResults(nextCheckedResults)
    setTimedOutOrders(nextTimedOutOrders)
    setHearts(nextHearts)
    setCombo(0)
    setCheckedCount(nextCheckedCount)
    setMissionRemaining(0)
    setError(null)
    let live = tRaw('checkLiveTimeout', {
      current: indexRef.current + 1,
      total,
      hearts: nextHearts,
    })
    if (prevFever) live = `${live} ${tRaw('feverEnd')}`
    live = `${live} ${tRaw('battleLiveEnemyAttack', { count: nextHearts })}`
    setLiveText(live)
    safeSoundPlay('enemyAttack')
    safeSoundPlay('timeout')
    if (heartLost) safeSoundPlay('hurt')
    triggerFx('timeout')
    triggerBattleFx({ kind: 'enemyAttack', heartLost })
    if (nextHearts === 0) {
      // Last heart lost: auto-finish from the synchronous refs immediately.
      performAutoFinish('hearts')
    }
  }

  const expireCheckAfterGrace = () => {
    if (!mountedRef.current) return
    if (!checkingRef.current || !pendingTimeoutRef.current) return
    // The mission expired and the grace window elapsed without a result:
    // invalidate this check, abort it, and apply the timeout immediately so a
    // hung request can never leave the round stuck on "checking".
    checkSeqRef.current += 1
    checkingRef.current = false
    const controller = checkAbortRef.current
    checkAbortRef.current = null
    clearCheckTimers()
    pendingTimeoutRef.current = false
    setChecking(false)
    try {
      controller?.abort()
    } catch {
      // AbortController/abort unavailable: seq invalidation already ignores it.
    }
    triggerMissionTimeoutRef.current()
  }

  const armExpiryGrace = () => {
    if (checkGraceTimerRef.current !== null) return
    checkGraceTimerRef.current = window.setTimeout(() => {
      checkGraceTimerRef.current = null
      expireCheckAfterGraceRef.current()
    }, GAME_CHECK_EXPIRY_GRACE_MS)
  }

  useEffect(() => {
    triggerMissionTimeoutRef.current = handleMissionTimeout
    expireCheckAfterGraceRef.current = expireCheckAfterGrace
    armExpiryGraceRef.current = armExpiryGrace
  })

  const handleCheck = async () => {
    const item = itemsRef.current[indexRef.current]
    if (!item || phaseRef.current !== 'round' || !readyRef.current || checkingRef.current) return
    const key = String(item.order_index)
    if (checkedResultsRef.current[key]) return
    const answer = answersRef.current[key] ?? answers[key]
    if (
      typeof answer !== 'string' ||
      !isGameAnswerComplete(item, answer) ||
      !gameAnswerSyntaxValid(game.template, answer)
    ) {
      return
    }
    const runId = runIdRef.current
    const checkId = checkSeqRef.current + 1
    checkSeqRef.current = checkId
    checkingRef.current = true
    setChecking(true)
    setError(null)
    clearCheckTimers()
    const controller = typeof AbortController === 'function' ? new AbortController() : null
    checkAbortRef.current = controller
    const isCurrent = () =>
      mountedRef.current &&
      runId === runIdRef.current &&
      checkId === checkSeqRef.current &&
      !autoFinishedRef.current

    // Hard request ceiling: a check that never settles aborts and surfaces a
    // retryable network error (or the deferred timeout if the clock already
    // expired) instead of stalling the round on "checking".
    checkFetchTimerRef.current = window.setTimeout(() => {
      checkFetchTimerRef.current = null
      if (!isCurrent() || !checkingRef.current) return
      checkSeqRef.current += 1
      checkingRef.current = false
      const pendingExpiry = pendingTimeoutRef.current
      pendingTimeoutRef.current = false
      const pendingController = checkAbortRef.current
      checkAbortRef.current = null
      clearCheckTimers()
      setChecking(false)
      try {
        pendingController?.abort()
      } catch {
        // Ignore abort failures; the seq increment already ignores the result.
      }
      if (pendingExpiry) triggerMissionTimeoutRef.current()
      else failCheck('network')
    }, GAME_CHECK_TIMEOUT_MS)

    const requestInit: RequestInit = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        game_key: game.game_key,
        order_index: item.order_index,
        answer,
      }),
    }
    if (controller) requestInit.signal = controller.signal
    try {
      const response = await fetch(checkEndpoint, requestInit)
      if (!isCurrent()) return
      const payload: unknown = await response.json().catch(() => null)
      if (!isCurrent()) return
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
      if (isCurrent()) failCheck('network')
    } finally {
      if (checkSeqRef.current === checkId) {
        clearCheckTimers()
        if (checkAbortRef.current === controller) checkAbortRef.current = null
        checkingRef.current = false
        if (mountedRef.current && runId === runIdRef.current) {
          setChecking(false)
          const pendingReason = pendingAutoFinishRef.current
          if (pendingReason) {
            pendingAutoFinishRef.current = null
            pendingTimeoutRef.current = false
            performAutoFinish(pendingReason)
          } else if (pendingTimeoutRef.current) {
            // The mission clock expired while the check was in flight and the
            // check failed without resolving a result: apply the timeout now.
            pendingTimeoutRef.current = false
            triggerMissionTimeoutRef.current()
          }
        }
      }
    }
  }

  const handleNextFeedback = () => {
    if (phase !== 'round' || !currentFeedback || autoFinish !== null) return
    const currentIndex = indexRef.current
    setError(null)
    if (currentIndex >= total - 1) {
      if (Object.keys(checkedAnswersRef.current).length !== total) return
      void runSubmit({ ...checkedAnswersRef.current }, null)
      return
    }
    const next = currentIndex + 1
    indexRef.current = next
    pendingTimeoutRef.current = false
    clearCheckTimers()
    if (readyTimerRef.current !== null) {
      window.clearTimeout(readyTimerRef.current)
      readyTimerRef.current = null
    }
    readyRef.current = false
    setMissionReady(false)
    clearFxTimer()
    setFx(null)
    clearBattleTimer()
    setBattleFx(null)
    if (modeRef.current === 'challenge') {
      hurryPlayedRef.current = false
      // The next mission's clock starts when its READY/GO gate ends.
      missionDeadlineRef.current = null
      setMissionRemaining(GAME_MISSION_SECONDS)
    }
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

  const previewNotice = isPreview ? (
    <div className="ppg-game-preview-bar" data-ppg-game-preview="true" role="note">
      <p className="ppg-game-preview-text">{t('previewBanner')}</p>
      <Link
        className="ppg-link ppg-game-preview-back"
        data-ppg-game-preview-back="true"
        href={previewBackHref as AppHref}
      >
        {t('previewBackLink')}
      </Link>
    </div>
  ) : null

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
        {previewNotice}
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
      disabled:
        phase === 'submitting' ||
        checking ||
        Boolean(currentFeedback) ||
        autoFinish !== null ||
        !missionReady,
      idPrefix: `ppg-game-${game.game_key}-${item.order_index}`,
    }
    if (game.template === 'slide_clinic') return <SlideClinicItem key={item.order_index} {...common} />
    if (game.template === 'chart_lab') return <ChartLabItem key={item.order_index} {...common} />
    if (game.template === 'stage_cue') return <StageCueItem key={item.order_index} {...common} />
    if (game.template === 'story_order') return <StoryOrderItem key={item.order_index} {...common} />
    if (game.template === 'hotspot') return <HotspotItem key={item.order_index} {...common} />
    return null
  }

  const renderHud = () => (
    <div
      className="ppg-game-hud"
      data-ppg-game-hud="true"
      data-ppg-game-hud-mode={mode}
      data-ppg-game-fever={fever ? 'true' : 'false'}
    >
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
        data-ppg-game-combo-fever={fever ? 'true' : 'false'}
      >
        <span className="ppg-game-flame" aria-hidden="true">
          <FlameIcon />
        </span>
        <span className="ppg-game-combo-text ppg-game-combo-full" aria-hidden="true">
          {tRaw('comboLabel', { count: combo })}
        </span>
        <span className="ppg-game-combo-text ppg-game-combo-short" aria-hidden="true">
          {tRaw('comboShort', { count: combo })}
        </span>
      </div>
      {fever ? (
        <span
          className="ppg-game-fever-badge"
          data-ppg-game-fever-badge="true"
          role="img"
          aria-label={tRaw('feverAria', { count: combo })}
        >
          <span aria-hidden="true">{t('feverBadge')}</span>
        </span>
      ) : null}
      <HeartsMeter hearts={hearts} label={tRaw('heartsLabel', { count: hearts })} />
      <span
        className="ppg-game-timer"
        role="timer"
        aria-label={timerLabel}
        data-ppg-game-timer={timerSeconds}
        data-ppg-game-timer-kind={mode}
        data-ppg-game-timer-low={timerLow ? 'true' : undefined}
        data-ppg-game-hurry={showHurry ? 'true' : undefined}
      >
        {mode === 'challenge' ? (
          <span
            className="ppg-game-timer-ring"
            aria-hidden="true"
            data-ppg-game-timer-ring="true"
            style={{ '--ppg-game-timer-angle': timerAngle } as CSSProperties}
          >
            <span className="ppg-game-timer-ring-inner" />
          </span>
        ) : (
          <span className="ppg-game-timer-icon" aria-hidden="true">
            <Icon name="clock" size={16} />
          </span>
        )}
        <span className="ppg-game-timer-text">{timerText}</span>
        {showHurry ? (
          <span className="ppg-game-hurry" data-ppg-game-hurry-label="true" aria-hidden="true">
            {t('hurry')}
          </span>
        ) : null}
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
                {data.passed ? t('resultAutoFinishHeartsPassed') : t('resultAutoFinishHearts')}
              </p>
            ) : null}
          </div>
          <MascotReaction
            mood={mood}
            message={mood === 'win' ? t('mascotResultWin') : t('mascotResultLose')}
            className="ppg-game-result-mascot"
          />
        </div>
        <BattleStage
          template={game.template}
          enemyHp={data.passed ? 0 : enemyHp}
          enemyMood={data.passed ? 'defeated' : 'idle'}
          heroPose={data.passed ? 'victory' : 'defeat'}
          outcome={data.passed ? 'victory' : 'defeat'}
          finalBlow={data.passed && enemyHp > 0}
          enemy={enemyMeta}
          gameKey={game.game_key}
          chapterKey={game.chapter_key}
          surface={gameSurface}
        />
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
          {!isPreview && data.best.is_personal_best ? (
            <>
              {' '}
              <strong className="ppg-game-new-best" data-ppg-game-new-best="true">
                {t('newBest')}
              </strong>
            </>
          ) : null}
        </p>
        {!isPreview ? (
          <p className="ppg-card-text" data-ppg-game-attempts="true">
            {tRaw('attemptsLabel', { count: attemptsCount })}
          </p>
        ) : null}
        <div className="ppg-game-reward" data-ppg-game-reward={data.reward.reason}>
          {isPreview ? (
            <p data-ppg-game-preview-reward="true">{t('rewardPreview')}</p>
          ) : (
            <>
              <p>{tRaw(rewardKey, { xp: data.reward.xp_awarded, cap: data.reward.daily_cap })}</p>
              <p>{tRaw('dailyProgress', { daily: data.reward.daily_xp, cap: data.reward.daily_cap })}</p>
            </>
          )}
        </div>
        <p className="ppg-game-practice">{t('practiceNote')}</p>
        <p
          className="ppg-game-result-marquee"
          data-ppg-game-result-marquee="true"
          aria-hidden="true"
        >
          {t('pressStartAgain')}
        </p>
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
            className="ppg-game-btn ppg-game-btn-primary ppg-game-btn-replay"
            data-ppg-game-replay="true"
            data-ppg-game-replay-mode={replayMode}
            onClick={handleReplayClick}
          >
            {replayMode === 'challenge' ? t('replayArcade') : t('replayTraining')}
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
          <Link
            className="ppg-link"
            data-ppg-game-back-arcade="true"
            href={(isPreview ? previewBackHref : '/arcade') as AppHref}
          >
            {isPreview ? t('previewBackLink') : t('backToArcade')}
          </Link>
        </div>
        <h3 className="ppg-list-title">{t('reviewHeading')}</h3>
        <ol className="ppg-game-review-list" role="list">
          {feedback.map((entry, position) => {
            const item = itemsByOrder.get(entry.order_index)
            const submittedAnswer = submittedAnswers[String(entry.order_index)]
            const timedOut = timedOutOrders[String(entry.order_index)] === true
            const heartbreak = heartbreakOrders[String(entry.order_index)] === true
            return (
              <li
                key={`${entry.order_index}-${position}`}
                className="ppg-game-review-item"
                data-ppg-review-item={entry.order_index}
                data-ppg-review-correct={entry.correct ? 'true' : 'false'}
                data-ppg-review-timed-out={timedOut ? 'true' : undefined}
                data-ppg-review-heartbreak={heartbreak ? 'true' : undefined}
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
                      {timedOut ? (
                        <span>{t('timeoutAnswer')}</span>
                      ) : heartbreak ? (
                        <span>{t('heartbreakAnswer')}</span>
                      ) : item ? (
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
      data-ppg-game-theme={themeKey}
      data-ppg-game-mode={mode}
      data-ppg-game-fever={phase === 'round' ? (fever ? 'true' : 'false') : undefined}
      data-ppg-game-fx={phase === 'round' || phase === 'submitting' ? fx?.kind : undefined}
      data-ppg-game-auto-finish={autoFinish ?? undefined}
    >
      {header}
      {previewNotice}
      {phase === 'intro' && (
        <section
          className="ppg-game-intro"
          data-ppg-game-intro="true"
          data-ppg-game-theme={themeKey}
        >
          <div
            className="ppg-game-marquee"
            data-ppg-game-marquee="true"
            data-ppg-game-marquee-theme={themeKey}
          >
            <p className="ppg-game-marquee-strip" aria-hidden="true" />
            <p className="ppg-game-marquee-kicker" data-ppg-game-marquee-kicker="true">
              {t('arcadeRushKicker')}
            </p>
            <p className="ppg-game-marquee-title" data-ppg-game-marquee-title="true">
              {t('arcadeRushTitle')}
            </p>
            <div className="ppg-game-intro-hero">
              <MascotReaction mood="idle" message={t('mascotIntro')} />
              <div className="ppg-game-intro-copy">
                <h2 className="ppg-game-marquee-game ppg-heading ppg-heading-text">{game.title_th}</h2>
              </div>
            </div>
            <div
              className="ppg-game-boss-preview"
              data-ppg-game-boss={enemyMeta.slug}
              data-ppg-game-boss-enemy={enemyMeta.slug}
            >
              <GameEnemy
                template={game.template}
                enemy={enemyMeta}
                mood="idle"
                label={tRaw('enemyAria', { name: enemyName })}
                className="ppg-game-boss-preview-enemy"
              />
              <div className="ppg-game-boss-preview-copy">
                <p className="ppg-game-boss-preview-title">
                  <span className="ppg-game-boss-preview-kicker">{t('bossLabel')}</span>{' '}
                  <strong className="ppg-game-boss-preview-name">{enemyName}</strong>
                </p>
                <p className="ppg-game-boss-preview-taunt" data-ppg-game-boss-taunt="true">
                  {enemyTaunt}
                </p>
              </div>
            </div>
            <div className="ppg-game-intro-bar">
              <div className="ppg-game-highscore" data-ppg-game-highscore="true">
                <p className="ppg-game-highscore-label">{t('highScoreTag')}</p>
                <div className="ppg-game-stats">
                  {isPreview ? (
                    <p data-ppg-game-preview-highscore="true">{t('previewHighscoreNote')}</p>
                  ) : start.attempts > 0 ? (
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
              </div>
              <div className="ppg-game-intro-tools">
                <SoundToggleButton
                  muted={sound.muted}
                  onToggle={sound.toggleMute}
                  label={t('soundLabel')}
                  visible={sound.muted ? t('soundOffShort') : t('soundOnShort')}
                />
              </div>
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
            {mode === 'practice' ? (
              <p className="ppg-game-training-note" data-ppg-game-training-note="true">
                {t('trainingCardNote')}
              </p>
            ) : null}
          </div>
          <div className="ppg-game-actions ppg-game-intro-cta" data-ppg-game-intro-cta="true">
            <button
              type="button"
              className="ppg-game-btn ppg-game-btn-primary ppg-game-btn-start"
              data-ppg-game-start="true"
              data-ppg-game-start-mode={mode}
              onClick={handleStartClick}
            >
              {t('start')}
            </button>
            <span className="ppg-game-start-hint">{t('startHint')}</span>
            <Link
              className="ppg-link"
              data-ppg-game-back-arcade="true"
              href={(isPreview ? previewBackHref : '/arcade') as AppHref}
            >
              {isPreview ? t('previewBackLink') : t('backToArcade')}
            </Link>
          </div>
          <p className="ppg-card-text ppg-game-practice ppg-game-intro-practice" data-ppg-game-practice-note="true">
            {t('practiceNote')}
          </p>
          <details className="ppg-game-intro-more" data-ppg-game-intro-more="true">
            <summary className="ppg-game-intro-more-summary">
              {t('introMore')}
            </summary>
            <div className="ppg-game-intro-more-body">
              <p className="ppg-game-marquee-desc">{game.description_th}</p>
              <p className="ppg-game-marquee-tagline">{t('arcadeRushTagline')}</p>
              <p className="ppg-game-marquee-intro">{t('intro')}</p>
              <ul
                className="ppg-game-rule-chips"
                data-ppg-game-rules="true"
                aria-label={t('rulesLabel')}
                role="list"
              >
                <li className="ppg-game-rule-chip" data-ppg-game-rule="hearts">
                  {t('ruleHearts')}
                </li>
                <li className="ppg-game-rule-chip" data-ppg-game-rule="timer">
                  {t('ruleTimer')}
                </li>
                <li className="ppg-game-rule-chip" data-ppg-game-rule="fever">
                  {t('ruleFever')}
                </li>
              </ul>
              {isPreview ? (
                <p
                  className="ppg-game-reward"
                  data-ppg-game-reward-note="true"
                  data-ppg-game-preview-reward="true"
                >
                  {t('previewRewardNote')}
                </p>
              ) : (
                <>
                  <p className="ppg-game-reward" data-ppg-game-reward-note="true">
                    {tRaw('rewardNote', { xp: start.reward.xp_per_clear, cap: start.reward.daily_cap })}
                  </p>
                  <p className="ppg-card-text">
                    {tRaw('dailyProgress', { daily: start.reward.daily_xp, cap: start.reward.daily_cap })}
                  </p>
                  {start.reward.cleared ? <p className="ppg-card-text">{t('alreadyCleared')}</p> : null}
                </>
              )}
            </div>
          </details>
        </section>
      )}

      {(phase === 'round' || phase === 'submitting') && (
        <section
          className="ppg-game-round"
          data-ppg-game-round="true"
          data-ppg-game-theme={themeKey}
          data-ppg-game-fever={fever ? 'true' : 'false'}
          data-ppg-game-fx={fx?.kind}
          data-ppg-game-shake={fx && fx.kind !== 'correct' ? 'true' : undefined}
          data-ppg-game-hurry={showHurry ? 'true' : undefined}
          data-ppg-game-paused={
            Boolean(currentFeedback) || phase === 'submitting' || !missionReady ? 'true' : undefined
          }
          aria-busy={phase === 'submitting' ? 'true' : undefined}
        >
          {renderHud()}
          <BattleStage
            template={game.template}
            enemyHp={enemyHp}
            hearts={hearts}
            enemyMood={enemyMood}
            heroPose={heroPose}
            fx={battleFx}
            fever={fever}
            onFxEnd={clearBattleFx}
            enemy={enemyMeta}
            gameKey={game.game_key}
            chapterKey={game.chapter_key}
            surface={gameSurface}
          />
          <div
            className="ppg-game-theme-fx"
            data-ppg-game-theme-fx={themeKey}
            aria-hidden="true"
          >
            <span className="ppg-game-theme-grid" />
            <span className="ppg-game-theme-motion" />
            <span className="ppg-game-theme-accent" />
            <span className="ppg-game-theme-accent ppg-game-theme-accent--b" />
            <span className="ppg-game-theme-curtain ppg-game-theme-curtain--left" />
            <span className="ppg-game-theme-curtain ppg-game-theme-curtain--right" />
          </div>
          {fx ? (
            <div
              key={`fx-${fx.id}`}
              className={`ppg-game-fx ppg-game-fx--${fx.kind}`}
              data-ppg-game-fx-layer={fx.kind}
              aria-hidden="true"
            >
              {fx.kind === 'correct' ? <SparkField className="ppg-game-spark" /> : null}
            </div>
          ) : null}
          {fever ? (
            <div className="ppg-game-fever" data-ppg-game-fever-banner="true">
              <div className="ppg-game-fever-particles" aria-hidden="true">
                <SparkField className="ppg-game-fever-spark" />
              </div>
              <MascotReaction
                mood="happy"
                message={t('feverMascot')}
                className="ppg-game-fever-mascot"
              />
              <p className="ppg-game-fever-copy">
                <strong>{t('feverTitle')}</strong> {tRaw('feverDesc', { count: combo })}
              </p>
            </div>
          ) : null}
          <div
            key={`mission-${currentItem.order_index}`}
            className="ppg-game-mission"
            data-ppg-game-mission={currentItem.order_index}
            data-ppg-game-wave={index + 1}
          >
            {!missionReady ? (
              <div
                key={`${currentItem.order_index}-ready`}
                ref={readyOverlayRef}
                className="ppg-game-ready"
                data-ppg-game-ready="true"
                aria-hidden="true"
              >
                <span className="ppg-game-ready-word ppg-game-ready-word--ready">{t('ready')}</span>
                <span className="ppg-game-ready-word ppg-game-ready-word--go">{t('go')}</span>
              </div>
            ) : null}
            <div className="ppg-game-mission-meta">
              <span className="ppg-game-wave-tag" data-ppg-game-wave-tag={index + 1}>
                {tRaw('missionTag', { current: index + 1 })}
              </span>
              {themeLabelKey ? (
                <span className="ppg-game-theme-tag" data-ppg-game-theme-tag={themeKey}>
                  {tRaw(themeLabelKey)}
                </span>
              ) : null}
            </div>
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
                    isPreview
                      ? `previewErrors.${error.code}`
                      : `${error.scope === 'check' ? 'checkErrors' : 'errors'}.${error.code}`,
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
                    disabled={
                      !isCurrentComplete || checking || phase === 'submitting' || !missionReady
                    }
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
                data-ppg-game-feedback-timeout={currentTimedOut ? 'true' : undefined}
                data-ppg-game-heart-lost={currentFeedback.heartLost ? 'true' : undefined}
                aria-label={t('feedbackLabel')}
              >
                <div className="ppg-game-feedback-head">
                  <MascotReaction
                    mood={currentFeedback.correct ? 'happy' : 'oops'}
                    message={feedbackMascotMessage}
                    className="ppg-game-feedback-mascot"
                  />
                  <div className="ppg-game-feedback-copy">
                    <h2
                      ref={feedbackRef}
                      tabIndex={-1}
                      className="ppg-game-feedback-heading"
                    >
                      {t(
                        currentTimedOut
                          ? 'feedbackTimeoutTitle'
                          : currentFeedback.correct
                            ? 'feedbackCorrectTitle'
                            : 'feedbackWrongTitle',
                      )}
                    </h2>
                    <p className="ppg-card-text">
                      {t(
                        currentTimedOut
                          ? 'feedbackTimeoutBody'
                          : currentFeedback.correct
                            ? 'feedbackCorrectBody'
                            : 'feedbackWrongBody',
                      )}
                    </p>
                    {currentFeedback.heartLost ? (
                      <p className="ppg-game-heart-loss" data-ppg-game-heart-loss="true">
                        <span aria-hidden="true">
                          <Icon name="close" size={14} className="ppg-inline-icon" />
                        </span>{' '}
                        {t('heartLost')}
                      </p>
                    ) : null}
                  </div>
                </div>
                {currentTimedOut ? (
                  <p className="ppg-game-timeout-note" data-ppg-game-timeout-note="true">
                    {t('timeoutNote')}
                  </p>
                ) : (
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
                )}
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
