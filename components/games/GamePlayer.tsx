'use client'

import { useEffect, useRef, useState } from 'react'

import { useTranslations } from 'next-intl'

import { Link } from '../../lib/i18n/routing'
import {
  gameAnswerSyntaxValid,
  gameResultBand,
  type GameItem,
  type GameStartOk,
  type GameSubmitOk,
  type GameTemplate,
} from '../../lib/games'
import { Icon } from '../Icon'
import { ChartLabItem } from './ChartLabItem'
import { SlideClinicItem } from './SlideClinicItem'
import { StageCueItem } from './StageCueItem'
import { describeGameAnswer } from './gameReview'
import {
  gameFeedbackCoversItems,
  isGameAnswerComplete,
  isGameSubmitOkPayload,
  validateGameStart,
} from './gameValidation'

/**
 * Learning Arcade player (GAME-03/GAME-04).
 *
 * Phases: intro -> round (one item at a time, previous/next, answers kept
 * when moving back) -> submitting -> result. The client NEVER computes or
 * claims a score: it posts `{game_key, answers, mode:'practice', duration_ms}`
 * to `/api/games/submit` and renders the server response only. Error copy is
 * mapped from the HTTP status / stable token; raw `detail` text is never
 * rendered. Result feedback decodes both the learner's answer and the
 * server's `correct_answer` canonical string into the Thai payload labels
 * the player saw (never raw keys), and shows the explanation for every item.
 *
 * The start payload and result payload are validated at the client boundary:
 * an empty/malformed item list renders one whole-game Thai unavailable state
 * with back links instead of a half-playable round, and a malformed success
 * response falls to the generic Thai error path.
 *
 * Accessibility: progress and result are in a polite live region, the
 * submitting state announces itself and keeps focus on the question, the
 * question/result/error surfaces receive focus when they change, doubled
 * submits are ignored, and every state is carried by text (never colour
 * alone). Reduced-motion is handled in the stylesheet.
 */
type Phase = 'intro' | 'round' | 'submitting' | 'result'

/** Map the submit HTTP status / stable token to a copy code (never raw detail). */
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
  const items: GameItem[] = validation === 'ok' ? (safeItems as GameItem[]) : []
  const backChapter = chapterKey ?? (typeof game.chapter_key === 'string' ? game.chapter_key : '')

  const [phase, setPhase] = useState<Phase>('intro')
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [submittedAnswers, setSubmittedAnswers] = useState<Record<string, string>>({})
  const [result, setResult] = useState<GameSubmitOk | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [liveText, setLiveText] = useState('')

  const startedAtRef = useRef<number | null>(null)
  const submittingRef = useRef(false)
  const mountedRef = useRef(false)
  const questionRef = useRef<HTMLDivElement>(null)
  const resultRef = useRef<HTMLHeadingElement>(null)
  const errorRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true
      return
    }
    if (error) {
      errorRef.current?.focus()
      return
    }
    if (phase === 'round' || phase === 'submitting') questionRef.current?.focus()
    else if (phase === 'result') resultRef.current?.focus()
  }, [phase, index, error])

  const total = items.length
  const currentItem =
    validation === 'ok' && total > 0 ? items[Math.min(index, Math.max(0, total - 1))] : undefined
  const allAnswered =
    validation === 'ok' &&
    total > 0 &&
    items.every((item) => {
      if (!item || typeof item !== 'object') return false
      const value = answers[String(item.order_index)]
      return (
        isGameAnswerComplete(item, value) &&
        typeof value === 'string' &&
        gameAnswerSyntaxValid(game.template, value)
      )
    })

  const startRound = () => {
    setAnswers({})
    setSubmittedAnswers({})
    setIndex(0)
    setResult(null)
    setError(null)
    setPhase('round')
    startedAtRef.current = Date.now()
    setLiveText(tRaw('roundStarted', { current: 1, total }))
  }

  const goTo = (target: number) => {
    if (phase === 'submitting' || total === 0) return
    const next = Math.max(0, Math.min(total - 1, target))
    setError(null)
    setIndex(next)
    setLiveText(tRaw('progress', { current: next + 1, total }))
  }

  const setAnswer = (orderIndex: number, answer: string) => {
    setAnswers((prev) => ({ ...prev, [String(orderIndex)]: answer }))
  }

  const failSubmit = (errorKey: string) => {
    // Clear the polite live region so it never stays stuck on "submitting";
    // the visible role="alert" error box announces the failure, and a retry
    // re-announces the submitting state as a fresh change.
    setResult(null)
    setError(errorKey)
    setLiveText('')
    setPhase('round')
  }

  const handleSubmit = async () => {
    if (submittingRef.current || phase === 'submitting') return
    if (!allAnswered) return
    submittingRef.current = true
    setError(null)
    setPhase('submitting')
    setLiveText(tRaw('submitting'))
    const startedAt = startedAtRef.current
    const durationMs = startedAt === null ? null : Math.max(0, Date.now() - startedAt)
    try {
      const response = await fetch('/api/games/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          game_key: game.game_key,
          answers,
          mode: 'practice',
          duration_ms: durationMs,
        }),
      })
      const payload: unknown = await response.json().catch(() => null)
      if (response.ok) {
        if (isGameSubmitOkPayload(payload) && gameFeedbackCoversItems(payload.feedback, items)) {
          setSubmittedAnswers({ ...answers })
          setResult(payload)
          setError(null)
          setPhase('result')
          setLiveText(tRaw('resultLive', { score: payload.score, stars: payload.stars }))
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
      failSubmit('network')
    } finally {
      submittingRef.current = false
    }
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
      disabled: phase === 'submitting',
      idPrefix: `ppg-game-${game.game_key}-${item.order_index}`,
    }
    if (game.template === 'slide_clinic') return <SlideClinicItem key={item.order_index} {...common} />
    if (game.template === 'chart_lab') return <ChartLabItem key={item.order_index} {...common} />
    if (game.template === 'stage_cue') return <StageCueItem key={item.order_index} {...common} />
    return null
  }

  const renderResult = (data: GameSubmitOk) => {
    const band = gameResultBand(data.score)
    const itemsByOrder = new Map(items.map((item) => [item.order_index, item]))
    const feedback = data.feedback.slice().sort((a, b) => a.order_index - b.order_index)
    const rewardKey = rewardCopyKey(data.reward.reason)
    const unknownLabel = t('unknownAnswer')
    return (
      <section className="ppg-game-result" data-ppg-game-result="true">
        <h2 ref={resultRef} tabIndex={-1} className="ppg-heading ppg-heading-text">
          {t('resultTitle')}
        </h2>
        <p className="ppg-game-band" data-ppg-game-band={band}>
          {tRaw(`resultBands.${band}`)}
        </p>
        <div className="ppg-game-score-row">
          <p className="ppg-game-score" data-ppg-game-score={data.score}>
            <span className="ppg-game-score-label">{t('scoreLabel')}</span>{' '}
            <strong>{data.score}</strong> / 1000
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
        <div className="ppg-game-reward" data-ppg-game-reward={data.reward.reason}>
          <p>{tRaw(rewardKey, { xp: data.reward.xp_awarded, cap: data.reward.daily_cap })}</p>
          <p>{tRaw('dailyProgress', { daily: data.reward.daily_xp, cap: data.reward.daily_cap })}</p>
        </div>
        <p className="ppg-game-practice">{t('practiceNote')}</p>
        <div className="ppg-game-actions">
          <button
            type="button"
            className="ppg-game-btn ppg-game-btn-primary"
            data-ppg-game-replay="true"
            onClick={startRound}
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
    >
      {header}
      {phase === 'intro' && (
        <section className="ppg-game-intro" data-ppg-game-intro="true">
          <h2 className="ppg-heading ppg-heading-text">{game.title_th}</h2>
          <p className="ppg-card-text">{game.description_th}</p>
          <p className="ppg-card-text">{t('intro')}</p>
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
              onClick={startRound}
            >
              {t('start')}
            </button>
          </div>
        </section>
      )}

      {(phase === 'round' || phase === 'submitting') && (
        <section className="ppg-game-round" data-ppg-game-round="true">
          <p className="ppg-game-progress" data-ppg-game-progress="true">
            {tRaw('progress', { current: index + 1, total })}
          </p>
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
              data-ppg-game-error={error}
            >
              <p>{tRaw(`errors.${error}`)}</p>
              <button
                type="button"
                className="ppg-game-btn"
                data-ppg-game-retry="true"
                onClick={() => {
                  setError(null)
                  void handleSubmit()
                }}
                disabled={phase === 'submitting'}
              >
                {t('retry')}
              </button>
            </div>
          ) : null}
          {!allAnswered ? <p className="ppg-game-hint">{t('submitHint')}</p> : null}
          <div className="ppg-game-actions">
            <button
              type="button"
              className="ppg-game-btn"
              data-ppg-game-prev="true"
              onClick={() => goTo(index - 1)}
              disabled={index === 0 || phase === 'submitting'}
            >
              {t('previous')}
            </button>
            <button
              type="button"
              className="ppg-game-btn"
              data-ppg-game-next="true"
              onClick={() => goTo(index + 1)}
              disabled={index >= total - 1 || phase === 'submitting'}
            >
              {t('next')}
            </button>
            <button
              type="button"
              className="ppg-game-btn ppg-game-btn-primary"
              data-ppg-game-submit="true"
              onClick={() => void handleSubmit()}
              disabled={!allAnswered || phase === 'submitting'}
              aria-busy={phase === 'submitting' ? 'true' : undefined}
            >
              {phase === 'submitting' ? t('submitting') : t('submit')}
            </button>
          </div>
        </section>
      )}

      {phase === 'result' && result ? renderResult(result) : null}
    </section>
  )
}
