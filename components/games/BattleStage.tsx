'use client'

import { useEffect, useRef, type CSSProperties } from 'react'

import { useTranslations } from 'next-intl'

import type { GameTemplate } from '../../lib/games'
import { GameEnemy } from './GameEnemy'
import {
  gameEnemyForGame,
  gameThemeFor,
  type EnemyMood,
  type GameEnemyMeta,
} from './gameIdentity'

/**
 * Learning Arcade character battle stage (Phase 3 Battle layer).
 *
 * Presentational arena rendered above the mission during a round and on the
 * result screen. The battle is purely a client-side visual layer over the
 * authoritative check/submit flow: enemy HP is derived by the caller from the
 * checked correct count, and victory/defeat always follow the server's
 * `passed` flag. Motion (lunge/projectile/hit flash/damage floats) is CSS
 * driven with a timeout fallback in the player; reduced motion keeps the
 * state and disables movement/floats.
 */
export type HeroPose = 'idle' | 'attack' | 'hurt' | 'victory' | 'defeat'
export type BattleFxKind = 'attack' | 'enemyAttack'

export interface BattleFxView {
  id: number
  kind: BattleFxKind
  damage?: number
  critical?: boolean
  heartLost?: boolean
}

export interface BattleStageProps {
  template: GameTemplate
  /** Enemy HP derived from the checked correct count (0..100). */
  enemyHp: number
  /** Hero hearts for the round arena (omitted on the result banner). */
  hearts?: number
  enemyMood?: EnemyMood
  heroPose?: HeroPose
  fx?: BattleFxView | null
  fever?: boolean
  outcome?: 'victory' | 'defeat'
  finalBlow?: boolean
  onFxEnd?: () => void
  className?: string
  /** Per-game identity: chapter/game_key resolve the chapter boss. */
  gameKey?: string
  chapterKey?: string
  surface?: string
  enemy?: GameEnemyMeta
}

export const BATTLE_ENEMY_MAX_HP = 100

const ENEMY_MOOD_KEYS: Record<EnemyMood, string> = {
  idle: 'enemyMoodIdle',
  attack: 'enemyMoodAttack',
  hit: 'enemyMoodHit',
  defeated: 'enemyMoodDefeated',
}

function BattleHeartIcon({ full }: { full: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="ppg-game-battle-heart-icon" aria-hidden="true" focusable="false">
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

function BattleHearts({ hearts, label }: { hearts: number; label: string }) {
  return (
    <div
      className="ppg-game-battle-hearts"
      role="img"
      aria-label={label}
      data-ppg-battle-hearts={hearts}
    >
      {[1, 2, 3].map((n) => {
        const full = n <= hearts
        return (
          <span
            key={n}
            className={
              full
                ? 'ppg-game-battle-heart ppg-game-battle-heart--on'
                : 'ppg-game-battle-heart ppg-game-battle-heart--off'
            }
            data-ppg-battle-heart={n}
            data-ppg-battle-heart-state={full ? 'full' : 'empty'}
            aria-hidden="true"
          >
            <BattleHeartIcon full={full} />
          </span>
        )
      })}
    </div>
  )
}

export function BattleStage({
  template,
  enemyHp,
  hearts,
  enemyMood,
  heroPose,
  fx,
  fever = false,
  outcome,
  finalBlow = false,
  onFxEnd,
  className,
  gameKey,
  chapterKey,
  surface,
  enemy,
}: BattleStageProps) {
  const t = useTranslations('games')
  const tRaw = t as unknown as (key: string, values?: Record<string, string | number>) => string
  const meta =
    enemy ?? gameEnemyForGame({ template, gameKey, chapterKey, surface })
  const theme = gameThemeFor({ template, gameKey, chapterKey, surface })
  const enemyName = tRaw(meta.nameKey)
  const heroName = tRaw('heroName')
  const heroLevel = tRaw('heroLevel')
  const shownHp = Math.max(0, Math.min(BATTLE_ENEMY_MAX_HP, Math.round(enemyHp)))
  const effectiveEnemyMood: EnemyMood = outcome
    ? outcome === 'victory'
      ? 'defeated'
      : 'idle'
    : enemyMood ?? 'idle'
  const effectiveHeroPose: HeroPose = outcome
    ? outcome === 'victory'
      ? 'victory'
      : 'defeat'
    : heroPose ?? 'idle'
  const enemyLabel = tRaw('enemyStateAria', {
    name: enemyName,
    state: tRaw(ENEMY_MOOD_KEYS[effectiveEnemyMood]),
  })
  const rootLabel = outcome
    ? tRaw('battleResultLabel', { enemy: enemyName })
    : tRaw('battleArenaLabel', { enemy: enemyName })
  const classes = [
    'ppg-game-battle',
    outcome ? 'ppg-game-battle--result' : 'ppg-game-battle--round',
    className,
  ]
    .filter(Boolean)
    .join(' ')
  const showFinalBlow = outcome === 'victory' && finalBlow
  const hasTimedFloat = Boolean(
    fx &&
      ((fx.kind === 'attack' && typeof fx.damage === 'number') ||
        (fx.kind === 'enemyAttack' && fx.heartLost)),
  )
  const stageRef = useRef<HTMLDivElement>(null)
  const onFxEndRef = useRef(onFxEnd)
  useEffect(() => {
    onFxEndRef.current = onFxEnd
  })
  // Listen natively so the cleanup runs off the last float's animationend in
  // every browser (and under jsdom); React's synthetic animation event is
  // unreliable where AnimationEvent is unsupported. The player also arms a
  // timeout fallback, and reduced motion never mounts the fx layer.
  useEffect(() => {
    if (!fx) return
    const stage = stageRef.current
    if (!stage) return
    let finished = false
    const handleAnimationEnd = (event: Event) => {
      if (finished) return
      const target = event.target as HTMLElement | null
      const data = target?.dataset
      if (!data) return
      const isTimedFloat = data.ppgBattleFloat === 'damage' || data.ppgBattleFloat === 'heart'
      const isUntimedImpact = !hasTimedFloat && Boolean(data.ppgBattleImpact)
      if (!isTimedFloat && !isUntimedImpact) return
      finished = true
      onFxEndRef.current?.()
    }
    stage.addEventListener('animationend', handleAnimationEnd)
    return () => stage.removeEventListener('animationend', handleAnimationEnd)
  }, [fx, hasTimedFloat])
  return (
    <div
      className={classes}
      role="group"
      aria-label={rootLabel}
      data-ppg-game-battle="true"
      data-ppg-battle-mode={outcome ? 'result' : 'round'}
      data-ppg-battle-theme={theme}
      data-ppg-battle-enemy={meta.slug}
      data-ppg-battle-enemy-mood={effectiveEnemyMood}
      data-ppg-battle-hero-pose={effectiveHeroPose}
      data-ppg-battle-fx={fx?.kind ?? undefined}
      data-ppg-battle-fever={fever ? 'true' : undefined}
      data-ppg-battle-outcome={outcome}
      data-ppg-battle-final-blow={showFinalBlow ? 'true' : undefined}
    >
      <div ref={stageRef} className="ppg-game-battle-stage">
        <div className="ppg-game-battle-fighter ppg-game-battle-fighter--hero" data-ppg-battle-hero="true">
          <div className="ppg-game-battle-identity">
            <span className="ppg-game-battle-hero-name" data-ppg-battle-hero-name="true">
              {heroName}
            </span>
            <span className="ppg-game-battle-level" data-ppg-battle-hero-level="true">
              {heroLevel}
            </span>
          </div>
          <div className="ppg-game-battle-hero-row">
            <div
              className="ppg-game-battle-hero-wrap"
              data-ppg-battle-hero-pose={effectiveHeroPose}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- static illustration asset, no layout shift */}
              <img
                src="/assets/v3-illustrations/mascot-power.png"
                alt=""
                aria-hidden="true"
                width={72}
                height={82}
                className="ppg-game-battle-hero-img"
                decoding="async"
              />
            </div>
            {outcome ? null : (
              <BattleHearts
                hearts={typeof hearts === 'number' ? hearts : 0}
                label={tRaw('battleHeroHeartsLabel', { count: typeof hearts === 'number' ? hearts : 0 })}
              />
            )}
          </div>
        </div>

        <div className="ppg-game-battle-fighter ppg-game-battle-fighter--enemy" data-ppg-battle-enemy-side="true">
          <div className="ppg-game-battle-identity">
            <span className="ppg-game-battle-enemy-name" data-ppg-battle-enemy-name="true">
              {enemyName}
            </span>
          </div>
          <div className="ppg-game-battle-hp-row">
            <div
              className="ppg-game-battle-hp"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={BATTLE_ENEMY_MAX_HP}
              aria-valuenow={shownHp}
              aria-valuetext={tRaw('battleEnemyHpValue', { hp: shownHp })}
              aria-label={tRaw('battleEnemyHpLabel', { enemy: enemyName })}
              data-ppg-battle-enemy-hp={shownHp}
            >
              <span
                className="ppg-game-battle-hp-fill"
                style={{ '--ppg-battle-hp': `${shownHp}%` } as CSSProperties}
                aria-hidden="true"
              />
            </div>
            <span className="ppg-game-battle-hp-text" data-ppg-battle-hp-text="true">
              {tRaw('enemyHpText', { hp: shownHp })}
            </span>
          </div>
          <div className="ppg-game-battle-enemy-wrap">
            <GameEnemy
              template={template}
              enemy={meta}
              mood={effectiveEnemyMood}
              label={enemyLabel}
              className="ppg-game-battle-enemy-sprite"
            />
          </div>
        </div>

        <span className="ppg-game-battle-vs" aria-hidden="true">
          VS
        </span>

        {fx ? (
          <>
            <span
              key={`impact-${fx.id}`}
              className="ppg-game-battle-impact"
              data-ppg-battle-impact={fx.kind}
              aria-hidden="true"
            />
            <span
              key={`projectile-${fx.id}`}
              className="ppg-game-battle-projectile"
              data-ppg-battle-projectile={fx.kind}
              aria-hidden="true"
            />
            {fx.kind === 'attack' && typeof fx.damage === 'number' ? (
              <span
                key={`damage-${fx.id}`}
                className={
                  fx.critical
                    ? 'ppg-game-battle-float ppg-game-battle-float--damage ppg-game-battle-float--critical'
                    : 'ppg-game-battle-float ppg-game-battle-float--damage'
                }
                data-ppg-battle-float="damage"
                data-ppg-battle-damage={fx.damage}
                data-ppg-battle-critical={fx.critical ? 'true' : undefined}
                aria-hidden="true"
              >
                <strong className="ppg-game-battle-damage-value">-{fx.damage}</strong>
                {fx.critical ? (
                  <span className="ppg-game-battle-crit-label" data-ppg-battle-critical-label="true">
                    {t('battleCritical')}
                  </span>
                ) : null}
              </span>
            ) : null}
            {fx.kind === 'enemyAttack' && fx.heartLost ? (
              <span
                key={`heart-${fx.id}`}
                className="ppg-game-battle-float ppg-game-battle-float--heart"
                data-ppg-battle-float="heart"
                data-ppg-battle-heart-lost-float="true"
                aria-hidden="true"
              >
                {t('battleHeartFloat')}
              </span>
            ) : null}
          </>
        ) : null}
      </div>

      {showFinalBlow ? (
        <p className="ppg-game-battle-final-blow" data-ppg-battle-final-blow="true">
          {t('battleFinalBlow')}
        </p>
      ) : null}

      {outcome ? (
        <div className="ppg-game-battle-banner" data-ppg-battle-banner={outcome}>
          <strong className="ppg-game-battle-banner-title">
            {t(outcome === 'victory' ? 'battleVictoryTitle' : 'battleDefeatTitle')}
          </strong>{' '}
          <span className="ppg-game-battle-banner-body">
            {outcome === 'victory'
              ? tRaw('battleVictoryBody', { enemy: enemyName })
              : t('battleDefeatBody')}
          </span>
        </div>
      ) : null}
    </div>
  )
}
