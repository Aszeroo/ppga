import { type CSSProperties } from 'react'

import { Link, type AppHref } from '../lib/i18n/routing'
import { type StageState } from '../lib/courseStages'
import { Icon, type IconName } from './Icon'

/**
 * The StageNode primitive (#41 stage 3, ticket #44; V3-dressed by ticket #52)
 * — one Module on the Course Map's pixel stage road: the numeral badge, the
 * title, the summary and the state chip (`cleared | open | locked`). The
 * vocabulary is the shared stage-map language ticket #45 reuses:
 * `.ppg-stage-item` (the row), `.ppg-stage-connector` (the road segment +
 * its ↓ arrow), `.ppg-stage-node`, `.ppg-stage-numeral` (the gold MODULE
 * tile), `.ppg-stage-clear-mark`, `.ppg-stage-state-chip` + the
 * `data-ppg-stage-state` / `data-ppg-stage-current` markers (the glow on the
 * current stage + the road layout ride `app/globals.css`).
 *
 * State is NEVER colour-only: every node carries its state COPY in the chip,
 * an aria-hidden state ICON rides the copy (✓ | ▶️ | 🔒 — the gallery's tag
 * icons), the `aria-label` names it; a locked node is also `aria-disabled`,
 * wears the shipped `.ppg-state-locked` stripes and is rendered WITHOUT a
 * link — visible and semantically locked, never hidden, never fake-unlocked.
 * A cleared/open node links its title (keyboard-operable `.ppg-stage-link`,
 * the token focus ring via `app/globals.css`).
 *
 * Tokens only (the primitives' discipline): every colour resolves a
 * `var(--ppg-…)`. No hooks and no server APIs: the pure function renders in
 * the server Course page AND in the client gallery demo.
 */
export interface StageNodeProps {
  moduleKey: string
  orderIndex: number
  title: string
  summary: string
  /** The pre/post/mission status line — rendered on its OWN unclamped line
   * below the (clamped) description. Optional: the module/lesson
   * `ChallengeTrack` never passes it and keeps its current rendering. */
  progressText?: string
  state: StageState
  /** The localized state copy (the chip text — the non-colour cue). */
  stateCopy: string
  /** The real next-stage direction marker (the map's frontier node). */
  isNext?: boolean
  /** The localized "next stage" copy shown on the frontier chip. */
  nextCopy?: string
  /** The module route — set for cleared/open; a locked node has none. */
  href?: AppHref
  /** The chapter Knowledge Mission route — set for cleared/open nodes only. */
  missionHref?: AppHref
  /** The localized mission link copy (`course.missionLink`). */
  missionLabel?: string
  /** The first node skips the connector (nothing precedes it). */
  isFirst?: boolean
}

const BORDER_BY_STATE: Record<StageState, string> = {
  cleared: 'var(--ppg-status-success)',
  open: 'var(--ppg-pink-accent)',
  locked: 'var(--ppg-status-locked)',
}

/** The V3 stage fills (the gallery `#s-map` gradients, token-pure). The
 * LOCKED node keeps a flat surface colour: the `.ppg-state-locked` class
 * paints its stripes as a `background-image` — an inline gradient would
 * override the stripes (the locked cue must stay). */
const BG_BY_STATE: Record<StageState, string> = {
  cleared: 'var(--ppg-mint-tint)',
  open: 'var(--ppg-state-available-bg)',
  locked: 'var(--ppg-state-locked-bg)',
}

const GRADIENT_BY_STATE: Record<StageState, string | undefined> = {
  cleared: 'linear-gradient(135deg, var(--ppg-mint-tint), var(--ppg-bg-surface))',
  open: 'linear-gradient(135deg, var(--ppg-pink-100), var(--ppg-blue-100))',
  locked: undefined,
}

const CONNECTOR_BY_STATE: Record<StageState, string> = {
  cleared: 'var(--ppg-status-success)',
  open: 'var(--ppg-pink-accent)',
  locked: 'var(--ppg-status-locked)',
}

/** The gallery's per-state chip icons (aria-hidden decoration beside the
 * state COPY — the copy stays the authoritative non-colour cue). */
const STATE_ICON: Record<StageState, IconName> = {
  cleared: 'check',
  open: 'play',
  locked: 'lock',
}

/**
 * The stage vocabulary's TOKEN STYLES, exported for the #45 challenge
 * framing (`ChallengeTrack` / `MissionPanel` render the SAME pixel road on
 * the module pages): node, connector and chip surfaces per state, every
 * colour a `var(--ppg-…)`. Pure style — no rules, no state derivation.
 */
export function stageNodeStyle(state: StageState): CSSProperties {
  return {
    backgroundColor: BG_BY_STATE[state],
    backgroundImage: GRADIENT_BY_STATE[state],
    color: state === 'locked' ? 'var(--ppg-state-locked-fg)' : 'var(--ppg-fg-heading)',
    borderWidth: 'var(--ppg-border-2)',
    borderColor: BORDER_BY_STATE[state],
    borderStyle: 'solid',
    boxShadow: state === 'locked' ? 'none' : 'var(--ppg-shadow-pixel-2)',
    padding: 'var(--ppg-space-3)',
  }
}

export function stageConnectorStyle(state: StageState): CSSProperties {
  return {
    display: 'block',
    width: 'var(--ppg-border-3)',
    height: 'var(--ppg-space-4)',
    marginLeft: 'var(--ppg-space-3)',
    backgroundColor: CONNECTOR_BY_STATE[state],
  }
}

export function stageChipStyle(state: StageState): CSSProperties {
  return {
    display: 'inline-block',
    fontFamily: 'var(--font-ppg-display), var(--font-ppg-body)',
    fontSize: '0.8rem',
    backgroundColor: 'var(--ppg-blue-100)',
    color: 'var(--ppg-fg-heading)',
    borderWidth: 'var(--ppg-border-1)',
    borderColor: BORDER_BY_STATE[state],
    borderStyle: 'solid',
    boxShadow: 'var(--ppg-shadow-pixel-1)',
    padding: 'var(--ppg-space-1) var(--ppg-space-2)',
  }
}

export function StageNode({
  moduleKey,
  orderIndex,
  title,
  summary,
  progressText,
  state,
  stateCopy,
  isNext = false,
  nextCopy,
  href,
  missionHref,
  missionLabel,
  isFirst = false,
}: StageNodeProps) {
  const locked = state === 'locked'

  const nodeStyle = stageNodeStyle(state)
  const chipStyle = stageChipStyle(state)
  // The accessible name carries the same state + progress copy a sighted
  // reader sees (chip + pre/post/Mission line), so the name can never say
  // "passed" while the visible mission status says pending.
  const accessibleName = progressText
    ? `${stateCopy} — ${title} — ${progressText}`
    : `${stateCopy} — ${title}`

  return (
    <li className="ppg-stage-item">
      {isFirst ? null : (
        <span className="ppg-stage-connector" aria-hidden="true" style={stageConnectorStyle(state)} />
      )}
      <section
        role="group"
        className={locked ? 'ppg-stage-node ppg-state-locked' : 'ppg-stage-node'}
        data-ppg-stage-module={moduleKey}
        data-ppg-stage-state={state}
        data-ppg-stage-current={isNext ? 'true' : undefined}
        aria-disabled={locked ? 'true' : undefined}
        aria-label={accessibleName}
        style={nodeStyle}
      >
        <span className="ppg-xp-numeral ppg-stage-numeral">
          {String(orderIndex).padStart(2, '0')}
        </span>
        {state === 'cleared' ? (
          <span
            className="ppg-stage-clear-mark"
            aria-hidden="true"
          >
            <Icon name="check" size={14} />
          </span>
        ) : null}
        <h2 className="ppg-heading ppg-heading-text">
          {href ? (
            <Link
              href={href}
              className="ppg-stage-link"
              style={{ color: 'var(--ppg-fg-heading)', textDecoration: 'none' }}
            >
              {title}
            </Link>
          ) : (
            title
          )}
        </h2>
        <p className="ppg-card-text ppg-stage-description">{summary}</p>
        {progressText ? (
          <p className="ppg-card-text ppg-stage-progress">{progressText}</p>
        ) : null}
        <div className="ppg-stage-chips">
          <span className="ppg-stage-state-chip" data-ppg-stage-state={state} style={chipStyle}>
            <span aria-hidden="true">
              <Icon name={STATE_ICON[state]} size={12} className="ppg-inline-icon" />
            </span>{' '}
            {stateCopy}
          </span>
          {isNext && nextCopy ? (
            <span
              className="ppg-stage-next-chip"
              data-ppg-stage-chip="current"
              style={{
                ...chipStyle,
                marginInlineStart: 'var(--ppg-space-2)',
                borderColor: 'var(--ppg-pink-accent)',
              }}
            >
              {nextCopy}
            </span>
          ) : null}
        </div>
        {!locked && missionHref && missionLabel ? (
          <p className="ppg-stage-mission-link">
            <Link href={missionHref} className="ppg-link" aria-label={`${missionLabel}: ${title}`}>
              {missionLabel}
            </Link>
          </p>
        ) : null}
      </section>
    </li>
  )
}
