'use client'

import type { GameTemplate } from '../../lib/games'
import {
  gameEnemyForGame,
  gameEnemyForTemplate,
  type EnemyMood,
  type EnemySlug,
  type GameEnemyMeta,
} from './gameIdentity'

export { gameEnemyForGame, gameEnemyForTemplate }
export type { EnemyMood, EnemySlug, GameEnemyMeta }
export { GAME_ENEMY_BY_SLUG, GAME_ENEMY_BY_TEMPLATE } from './gameIdentity'

/**
 * Learning Arcade character battle: per-game pixel-art boss (Phase 3
 * Battle layer + GAME-05 chapter roster).
 *
 * Every boss is drawn inline with rect-based pixel art (no image assets) and
 * `shape-rendering: crispEdges`; all fills come from `--ppg-*` tokens via
 * classes in `components.css`. The original three templates keep bug/glitch/
 * phantom; the six chapter games add plot/cursor/clutter/diagram/fright,
 * resolved by chapter/game_key (template + surface fallback). The root is the
 * accessible image (`role="img"` + Thai name/mood label); the SVG geometry is
 * decorative (`aria-hidden`). Moods are CSS-driven (`idle`, `attack`, `hit`,
 * `defeated`) and respect `prefers-reduced-motion` and forced colors.
 */
export interface GameEnemyProps {
  template: GameTemplate
  mood?: EnemyMood
  /** Accessible name announced for the sprite (name + mood state). */
  label: string
  className?: string
  /** Optional explicit identity (already resolved by GamePlayer/BattleStage). */
  enemy?: GameEnemyMeta
  gameKey?: string
  chapterKey?: string
  surface?: string
}

export function GameEnemy({
  template,
  mood = 'idle',
  label,
  className,
  enemy,
  gameKey,
  chapterKey,
  surface,
}: GameEnemyProps) {
  const meta = enemy ?? gameEnemyForGame({ template, gameKey, chapterKey, surface })
  const classes = [
    'ppg-game-enemy',
    `ppg-game-enemy--${meta.slug}`,
    `ppg-game-enemy--${mood}`,
    className,
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <span
      className={classes}
      role="img"
      aria-label={label}
      data-ppg-enemy={meta.slug}
      data-ppg-enemy-mood={mood}
    >
      <svg
        className="ppg-game-enemy-svg"
        viewBox="0 0 48 48"
        aria-hidden="true"
        focusable="false"
        shapeRendering="crispEdges"
      >
        {meta.slug === 'bug' ? (
          <BugArt />
        ) : meta.slug === 'glitch' ? (
          <GlitchArt />
        ) : meta.slug === 'phantom' ? (
          <PhantomArt />
        ) : meta.slug === 'plot' ? (
          <PlotArt />
        ) : meta.slug === 'cursor' ? (
          <CursorArt />
        ) : meta.slug === 'clutter' ? (
          <ClutterArt />
        ) : meta.slug === 'diagram' ? (
          <DiagramArt />
        ) : (
          <FrightArt />
        )}
      </svg>
    </span>
  )
}

function BugArt() {
  return (
    <g className="ppg-game-enemy-art" aria-hidden="true">
      <rect x="12" y="2" width="4" height="4" className="ppg-game-enemy-part-glow" />
      <rect x="32" y="2" width="4" height="4" className="ppg-game-enemy-part-glow" />
      <rect x="14" y="6" width="4" height="6" className="ppg-game-enemy-part-dark" />
      <rect x="30" y="6" width="4" height="6" className="ppg-game-enemy-part-dark" />
      <rect x="4" y="20" width="4" height="8" className="ppg-game-enemy-part-dark" />
      <rect x="40" y="20" width="4" height="8" className="ppg-game-enemy-part-dark" />
      <rect x="6" y="34" width="5" height="6" className="ppg-game-enemy-part-dark" />
      <rect x="37" y="34" width="5" height="6" className="ppg-game-enemy-part-dark" />
      <rect x="8" y="10" width="32" height="24" className="ppg-game-enemy-part-body" />
      <rect x="6" y="14" width="36" height="14" className="ppg-game-enemy-part-body" />
      <rect x="10" y="28" width="28" height="8" className="ppg-game-enemy-part-alt" />
      <rect x="12" y="12" width="6" height="4" className="ppg-game-enemy-part-alt" />
      <rect x="34" y="30" width="4" height="4" className="ppg-game-enemy-part-glow" />
      <g className="ppg-game-enemy-eyes">
        <rect x="13" y="14" width="9" height="9" className="ppg-game-enemy-part-eye" />
        <rect x="16" y="17" width="4" height="4" className="ppg-game-enemy-part-pupil" />
        <rect x="27" y="15" width="8" height="7" className="ppg-game-enemy-part-eye" />
        <rect x="29" y="17" width="4" height="4" className="ppg-game-enemy-part-pupil" />
      </g>
      <g className="ppg-game-enemy-ko">
        <rect x="15" y="18" width="7" height="2" className="ppg-game-enemy-part-dark" />
        <rect x="17" y="16" width="2" height="7" className="ppg-game-enemy-part-dark" />
        <rect x="28" y="18" width="7" height="2" className="ppg-game-enemy-part-dark" />
        <rect x="30" y="16" width="2" height="7" className="ppg-game-enemy-part-dark" />
      </g>
      <g className="ppg-game-enemy-mouth-idle">
        <rect x="21" y="27" width="8" height="3" className="ppg-game-enemy-part-dark" />
      </g>
      <g className="ppg-game-enemy-mouth-open">
        <rect x="18" y="26" width="12" height="6" className="ppg-game-enemy-part-dark" />
        <rect x="20" y="27" width="8" height="2" className="ppg-game-enemy-part-glow" />
      </g>
      <rect x="2" y="8" width="3" height="3" className="ppg-game-enemy-part-glow ppg-game-enemy-bit" />
      <rect x="43" y="12" width="3" height="3" className="ppg-game-enemy-part-eye ppg-game-enemy-bit" />
    </g>
  )
}

function GlitchArt() {
  return (
    <g className="ppg-game-enemy-art" aria-hidden="true">
      <rect x="4" y="42" width="40" height="3" className="ppg-game-enemy-part-dark" />
      <rect x="7" y="26" width="8" height="16" className="ppg-game-enemy-part-alt" />
      <rect x="18" y="10" width="10" height="32" className="ppg-game-enemy-part-body" />
      <rect x="30" y="18" width="8" height="24" className="ppg-game-enemy-part-body" />
      <rect x="39" y="30" width="5" height="12" className="ppg-game-enemy-part-alt" />
      <rect x="16" y="8" width="6" height="4" className="ppg-game-enemy-part-glow" />
      <rect x="31" y="14" width="7" height="4" className="ppg-game-enemy-part-glow" />
      <g className="ppg-game-enemy-eyes">
        <rect x="20" y="15" width="6" height="6" className="ppg-game-enemy-part-eye" />
        <rect x="22" y="17" width="2" height="2" className="ppg-game-enemy-part-pupil" />
        <rect x="31" y="22" width="5" height="5" className="ppg-game-enemy-part-eye" />
        <rect x="32" y="23" width="2" height="2" className="ppg-game-enemy-part-pupil" />
      </g>
      <g className="ppg-game-enemy-ko">
        <rect x="20" y="18" width="6" height="2" className="ppg-game-enemy-part-dark" />
        <rect x="22" y="16" width="2" height="6" className="ppg-game-enemy-part-dark" />
        <rect x="31" y="23" width="5" height="2" className="ppg-game-enemy-part-dark" />
        <rect x="32" y="22" width="2" height="5" className="ppg-game-enemy-part-dark" />
      </g>
      <g className="ppg-game-enemy-mouth-idle">
        <rect x="20" y="26" width="6" height="2" className="ppg-game-enemy-part-dark" />
        <rect x="27" y="26" width="3" height="2" className="ppg-game-enemy-part-dark" />
        <rect x="23" y="29" width="5" height="2" className="ppg-game-enemy-part-dark" />
      </g>
      <g className="ppg-game-enemy-mouth-open">
        <rect x="19" y="25" width="11" height="6" className="ppg-game-enemy-part-dark" />
        <rect x="21" y="27" width="7" height="2" className="ppg-game-enemy-part-glow" />
      </g>
      <rect x="2" y="6" width="3" height="3" className="ppg-game-enemy-part-glow ppg-game-enemy-bit" />
      <rect x="42" y="4" width="3" height="3" className="ppg-game-enemy-part-eye ppg-game-enemy-bit" />
      <rect x="4" y="38" width="3" height="3" className="ppg-game-enemy-part-eye ppg-game-enemy-bit" />
    </g>
  )
}

function PhantomArt() {
  return (
    <g className="ppg-game-enemy-art" aria-hidden="true">
      <rect x="8" y="4" width="32" height="6" className="ppg-game-enemy-part-alt" />
      <rect x="12" y="2" width="8" height="4" className="ppg-game-enemy-part-glow" />
      <rect x="28" y="2" width="8" height="4" className="ppg-game-enemy-part-glow" />
      <rect x="14" y="8" width="20" height="6" className="ppg-game-enemy-part-body" />
      <rect x="10" y="12" width="28" height="8" className="ppg-game-enemy-part-body" />
      <rect x="6" y="18" width="36" height="18" className="ppg-game-enemy-part-body" />
      <rect x="8" y="34" width="6" height="8" className="ppg-game-enemy-part-body" />
      <rect x="16" y="34" width="6" height="5" className="ppg-game-enemy-part-body" />
      <rect x="24" y="34" width="6" height="8" className="ppg-game-enemy-part-body" />
      <rect x="32" y="34" width="6" height="5" className="ppg-game-enemy-part-body" />
      <rect x="10" y="16" width="4" height="8" className="ppg-game-enemy-part-alt" />
      <g className="ppg-game-enemy-eyes">
        <rect x="15" y="18" width="7" height="9" className="ppg-game-enemy-part-eye" />
        <rect x="18" y="21" width="3" height="4" className="ppg-game-enemy-part-pupil" />
        <rect x="26" y="18" width="7" height="9" className="ppg-game-enemy-part-eye" />
        <rect x="28" y="21" width="3" height="4" className="ppg-game-enemy-part-pupil" />
      </g>
      <g className="ppg-game-enemy-ko">
        <rect x="16" y="21" width="6" height="2" className="ppg-game-enemy-part-dark" />
        <rect x="18" y="19" width="2" height="6" className="ppg-game-enemy-part-dark" />
        <rect x="27" y="21" width="6" height="2" className="ppg-game-enemy-part-dark" />
        <rect x="29" y="19" width="2" height="6" className="ppg-game-enemy-part-dark" />
      </g>
      <g className="ppg-game-enemy-mouth-idle">
        <rect x="21" y="29" width="6" height="4" className="ppg-game-enemy-part-dark" />
      </g>
      <g className="ppg-game-enemy-mouth-open">
        <rect x="18" y="28" width="12" height="6" className="ppg-game-enemy-part-dark" />
        <rect x="21" y="29" width="6" height="2" className="ppg-game-enemy-part-glow" />
      </g>
      <rect x="40" y="20" width="3" height="3" className="ppg-game-enemy-part-glow ppg-game-enemy-bit" />
      <rect x="2" y="26" width="3" height="3" className="ppg-game-enemy-part-eye ppg-game-enemy-bit" />
    </g>
  )
}

/** Scroll/book outline monster: rolled pages, bookmark ribbon, jagged hem. */
function PlotArt() {
  return (
    <g className="ppg-game-enemy-art" aria-hidden="true">
      <rect x="10" y="2" width="28" height="4" className="ppg-game-enemy-part-alt" />
      <rect x="6" y="6" width="36" height="5" className="ppg-game-enemy-part-body" />
      <rect x="10" y="11" width="28" height="26" className="ppg-game-enemy-part-body" />
      <rect x="12" y="13" width="24" height="4" className="ppg-game-enemy-part-alt" />
      <rect x="21" y="6" width="6" height="14" className="ppg-game-enemy-part-glow" />
      <rect x="21" y="18" width="6" height="3" className="ppg-game-enemy-part-dark" />
      <rect x="10" y="37" width="6" height="6" className="ppg-game-enemy-part-body" />
      <rect x="18" y="37" width="5" height="4" className="ppg-game-enemy-part-alt" />
      <rect x="25" y="37" width="5" height="6" className="ppg-game-enemy-part-body" />
      <rect x="32" y="37" width="6" height="4" className="ppg-game-enemy-part-alt" />
      <rect x="6" y="42" width="36" height="4" className="ppg-game-enemy-part-alt" />
      <rect x="4" y="12" width="4" height="18" className="ppg-game-enemy-part-dark" />
      <rect x="40" y="12" width="4" height="18" className="ppg-game-enemy-part-dark" />
      <g className="ppg-game-enemy-eyes">
        <rect x="13" y="20" width="8" height="8" className="ppg-game-enemy-part-eye" />
        <rect x="16" y="22" width="3" height="4" className="ppg-game-enemy-part-pupil" />
        <rect x="27" y="20" width="8" height="8" className="ppg-game-enemy-part-eye" />
        <rect x="29" y="22" width="3" height="4" className="ppg-game-enemy-part-pupil" />
      </g>
      <g className="ppg-game-enemy-ko">
        <rect x="13" y="23" width="8" height="2" className="ppg-game-enemy-part-dark" />
        <rect x="16" y="21" width="2" height="7" className="ppg-game-enemy-part-dark" />
        <rect x="27" y="23" width="8" height="2" className="ppg-game-enemy-part-dark" />
        <rect x="30" y="21" width="2" height="7" className="ppg-game-enemy-part-dark" />
      </g>
      <g className="ppg-game-enemy-mouth-idle">
        <rect x="19" y="31" width="10" height="3" className="ppg-game-enemy-part-dark" />
      </g>
      <g className="ppg-game-enemy-mouth-open">
        <rect x="17" y="30" width="14" height="6" className="ppg-game-enemy-part-dark" />
        <rect x="20" y="31" width="8" height="2" className="ppg-game-enemy-part-glow" />
      </g>
      <rect x="3" y="4" width="3" height="3" className="ppg-game-enemy-part-glow ppg-game-enemy-bit" />
      <rect x="42" y="8" width="3" height="3" className="ppg-game-enemy-part-eye ppg-game-enemy-bit" />
    </g>
  )
}

/** Giant pixel arrow cursor with a ribbon-tab crown. */
function CursorArt() {
  return (
    <g className="ppg-game-enemy-art" aria-hidden="true">
      <rect x="8" y="2" width="32" height="5" className="ppg-game-enemy-part-alt" />
      <rect x="14" y="7" width="8" height="4" className="ppg-game-enemy-part-glow" />
      <rect x="26" y="7" width="8" height="4" className="ppg-game-enemy-part-glow" />
      <rect x="9" y="10" width="9" height="10" className="ppg-game-enemy-part-body" />
      <rect x="14" y="18" width="9" height="8" className="ppg-game-enemy-part-body" />
      <rect x="19" y="24" width="9" height="8" className="ppg-game-enemy-part-body" />
      <rect x="24" y="30" width="9" height="8" className="ppg-game-enemy-part-body" />
      <rect x="29" y="36" width="8" height="6" className="ppg-game-enemy-part-alt" />
      <rect x="24" y="38" width="6" height="6" className="ppg-game-enemy-part-body" />
      <rect x="10" y="12" width="4" height="4" className="ppg-game-enemy-part-alt" />
      <rect x="36" y="18" width="6" height="4" className="ppg-game-enemy-part-alt" />
      <rect x="38" y="24" width="4" height="6" className="ppg-game-enemy-part-alt" />
      <g className="ppg-game-enemy-eyes">
        <rect x="12" y="13" width="5" height="5" className="ppg-game-enemy-part-eye" />
        <rect x="13" y="14" width="2" height="3" className="ppg-game-enemy-part-pupil" />
        <rect x="20" y="26" width="5" height="5" className="ppg-game-enemy-part-eye" />
        <rect x="22" y="27" width="2" height="3" className="ppg-game-enemy-part-pupil" />
      </g>
      <g className="ppg-game-enemy-ko">
        <rect x="12" y="15" width="5" height="2" className="ppg-game-enemy-part-dark" />
        <rect x="14" y="13" width="2" height="5" className="ppg-game-enemy-part-dark" />
        <rect x="20" y="28" width="5" height="2" className="ppg-game-enemy-part-dark" />
        <rect x="22" y="26" width="2" height="5" className="ppg-game-enemy-part-dark" />
      </g>
      <g className="ppg-game-enemy-mouth-idle">
        <rect x="15" y="20" width="6" height="2" className="ppg-game-enemy-part-dark" />
      </g>
      <g className="ppg-game-enemy-mouth-open">
        <rect x="14" y="19" width="8" height="5" className="ppg-game-enemy-part-dark" />
        <rect x="16" y="20" width="4" height="2" className="ppg-game-enemy-part-glow" />
      </g>
      <rect x="41" y="4" width="3" height="3" className="ppg-game-enemy-part-glow ppg-game-enemy-bit" />
      <rect x="3" y="24" width="3" height="3" className="ppg-game-enemy-part-eye ppg-game-enemy-bit" />
      <rect x="39" y="39" width="3" height="3" className="ppg-game-enemy-part-eye ppg-game-enemy-bit" />
    </g>
  )
}

/** Pile of overlapping slide objects and selection handles. */
function ClutterArt() {
  return (
    <g className="ppg-game-enemy-art" aria-hidden="true">
      <rect x="4" y="26" width="24" height="16" className="ppg-game-enemy-part-alt" />
      <rect x="4" y="26" width="6" height="4" className="ppg-game-enemy-part-glow" />
      <rect x="22" y="38" width="6" height="4" className="ppg-game-enemy-part-glow" />
      <rect x="18" y="14" width="26" height="20" className="ppg-game-enemy-part-body" />
      <rect x="22" y="18" width="8" height="4" className="ppg-game-enemy-part-alt" />
      <rect x="32" y="18" width="8" height="4" className="ppg-game-enemy-part-glow" />
      <rect x="22" y="24" width="14" height="8" className="ppg-game-enemy-part-alt" />
      <rect x="42" y="14" width="4" height="4" className="ppg-game-enemy-part-glow" />
      <rect x="18" y="30" width="4" height="4" className="ppg-game-enemy-part-glow" />
      <rect x="6" y="6" width="16" height="14" className="ppg-game-enemy-part-body" />
      <rect x="9" y="9" width="10" height="8" className="ppg-game-enemy-part-alt" />
      <rect x="4" y="4" width="4" height="4" className="ppg-game-enemy-part-glow" />
      <rect x="20" y="4" width="4" height="4" className="ppg-game-enemy-part-glow" />
      <rect x="4" y="18" width="4" height="4" className="ppg-game-enemy-part-glow" />
      <g className="ppg-game-enemy-eyes">
        <rect x="26" y="20" width="5" height="4" className="ppg-game-enemy-part-eye" />
        <rect x="27" y="21" width="2" height="2" className="ppg-game-enemy-part-pupil" />
        <rect x="34" y="20" width="5" height="4" className="ppg-game-enemy-part-eye" />
        <rect x="35" y="21" width="2" height="2" className="ppg-game-enemy-part-pupil" />
      </g>
      <g className="ppg-game-enemy-ko">
        <rect x="26" y="21" width="5" height="2" className="ppg-game-enemy-part-dark" />
        <rect x="34" y="21" width="5" height="2" className="ppg-game-enemy-part-dark" />
      </g>
      <g className="ppg-game-enemy-mouth-idle">
        <rect x="29" y="26" width="7" height="2" className="ppg-game-enemy-part-dark" />
      </g>
      <g className="ppg-game-enemy-mouth-open">
        <rect x="27" y="25" width="11" height="5" className="ppg-game-enemy-part-dark" />
        <rect x="29" y="26" width="7" height="2" className="ppg-game-enemy-part-glow" />
      </g>
      <rect x="42" y="10" width="3" height="3" className="ppg-game-enemy-part-eye ppg-game-enemy-bit" />
      <rect x="1" y="38" width="3" height="3" className="ppg-game-enemy-part-glow ppg-game-enemy-bit" />
    </g>
  )
}

/** Connected SmartArt node monster with a centre face. */
function DiagramArt() {
  return (
    <g className="ppg-game-enemy-art" aria-hidden="true">
      <rect x="16" y="2" width="16" height="8" className="ppg-game-enemy-part-alt" />
      <rect x="22" y="10" width="4" height="6" className="ppg-game-enemy-part-glow" />
      <rect x="4" y="16" width="14" height="10" className="ppg-game-enemy-part-body" />
      <rect x="30" y="16" width="14" height="10" className="ppg-game-enemy-part-body" />
      <rect x="18" y="14" width="12" height="22" className="ppg-game-enemy-part-body" />
      <rect x="12" y="19" width="6" height="4" className="ppg-game-enemy-part-glow" />
      <rect x="30" y="19" width="6" height="4" className="ppg-game-enemy-part-glow" />
      <rect x="21" y="36" width="6" height="6" className="ppg-game-enemy-part-alt" />
      <rect x="10" y="36" width="10" height="8" className="ppg-game-enemy-part-alt" />
      <rect x="28" y="36" width="10" height="8" className="ppg-game-enemy-part-alt" />
      <rect x="14" y="10" width="4" height="4" className="ppg-game-enemy-part-glow" />
      <rect x="30" y="10" width="4" height="4" className="ppg-game-enemy-part-glow" />
      <g className="ppg-game-enemy-eyes">
        <rect x="20" y="18" width="3" height="5" className="ppg-game-enemy-part-eye" />
        <rect x="21" y="20" width="2" height="2" className="ppg-game-enemy-part-pupil" />
        <rect x="25" y="18" width="3" height="5" className="ppg-game-enemy-part-eye" />
        <rect x="26" y="20" width="2" height="2" className="ppg-game-enemy-part-pupil" />
      </g>
      <g className="ppg-game-enemy-ko">
        <rect x="20" y="20" width="3" height="2" className="ppg-game-enemy-part-dark" />
        <rect x="25" y="20" width="3" height="2" className="ppg-game-enemy-part-dark" />
      </g>
      <g className="ppg-game-enemy-mouth-idle">
        <rect x="21" y="28" width="6" height="2" className="ppg-game-enemy-part-dark" />
      </g>
      <g className="ppg-game-enemy-mouth-open">
        <rect x="19" y="27" width="10" height="5" className="ppg-game-enemy-part-dark" />
        <rect x="21" y="28" width="6" height="2" className="ppg-game-enemy-part-glow" />
      </g>
      <rect x="3" y="6" width="3" height="3" className="ppg-game-enemy-part-glow ppg-game-enemy-bit" />
      <rect x="43" y="34" width="3" height="3" className="ppg-game-enemy-part-eye ppg-game-enemy-bit" />
    </g>
  )
}

/** Stage-curtain ghost with a spotlight forehead and scalloped hem. */
function FrightArt() {
  return (
    <g className="ppg-game-enemy-art" aria-hidden="true">
      <rect x="12" y="3" width="24" height="3" className="ppg-game-enemy-part-glow" />
      <rect x="16" y="1" width="16" height="3" className="ppg-game-enemy-part-glow" />
      <rect x="8" y="6" width="32" height="6" className="ppg-game-enemy-part-alt" />
      <rect x="10" y="12" width="28" height="8" className="ppg-game-enemy-part-body" />
      <rect x="6" y="20" width="36" height="18" className="ppg-game-enemy-part-body" />
      <rect x="4" y="26" width="4" height="12" className="ppg-game-enemy-part-alt" />
      <rect x="40" y="26" width="4" height="12" className="ppg-game-enemy-part-alt" />
      <rect x="8" y="38" width="7" height="7" className="ppg-game-enemy-part-alt" />
      <rect x="16" y="38" width="7" height="5" className="ppg-game-enemy-part-body" />
      <rect x="24" y="38" width="7" height="7" className="ppg-game-enemy-part-alt" />
      <rect x="32" y="38" width="8" height="5" className="ppg-game-enemy-part-body" />
      <rect x="12" y="14" width="5" height="4" className="ppg-game-enemy-part-alt" />
      <g className="ppg-game-enemy-eyes">
        <rect x="14" y="20" width="8" height="8" className="ppg-game-enemy-part-eye" />
        <rect x="17" y="23" width="3" height="4" className="ppg-game-enemy-part-pupil" />
        <rect x="26" y="20" width="8" height="8" className="ppg-game-enemy-part-eye" />
        <rect x="28" y="23" width="3" height="4" className="ppg-game-enemy-part-pupil" />
      </g>
      <g className="ppg-game-enemy-ko">
        <rect x="14" y="23" width="8" height="2" className="ppg-game-enemy-part-dark" />
        <rect x="17" y="21" width="2" height="7" className="ppg-game-enemy-part-dark" />
        <rect x="26" y="23" width="8" height="2" className="ppg-game-enemy-part-dark" />
        <rect x="29" y="21" width="2" height="7" className="ppg-game-enemy-part-dark" />
      </g>
      <g className="ppg-game-enemy-mouth-idle">
        <rect x="20" y="31" width="8" height="3" className="ppg-game-enemy-part-dark" />
      </g>
      <g className="ppg-game-enemy-mouth-open">
        <rect x="17" y="30" width="14" height="6" className="ppg-game-enemy-part-dark" />
        <rect x="20" y="31" width="8" height="2" className="ppg-game-enemy-part-glow" />
      </g>
      <rect x="2" y="8" width="3" height="3" className="ppg-game-enemy-part-glow ppg-game-enemy-bit" />
      <rect x="43" y="12" width="3" height="3" className="ppg-game-enemy-part-eye ppg-game-enemy-bit" />
    </g>
  )
}
