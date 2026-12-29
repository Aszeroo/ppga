import { Link, type AppHref } from '../../lib/i18n/routing'
import { Icon, type IconName } from '../Icon'
import { gameThemeFor, type GameTheme } from './gameIdentity'

/**
 * Learning Arcade cabinet card (Phase 3 Game Feel, Arcade Cabinet lobby).
 *
 * A server-friendly presentation component for one catalog row: a marquee
 * header (machine label + title + template icon), a glowing screen with the
 * caller's real cabinet stats (best score, earned/empty stars, attempts or
 * not-played copy, cleared badge) and a control deck with the description and
 * the big link into the game. Stars always pair the icon state with visible
 * text and an aria-label, never colour alone. `compact` is the dashboard
 * lobby preview; `full` is the `/arcade` page. Token-only CSS lives in
 * `app/styles/components.css`.
 */

export interface ArcadeCabinetGame {
  game_key: string
  chapter_key: string
  template?: string
  title_th: string
  description_th: string
  best?: { score: number; stars: number }
  attempts?: number
  cleared?: boolean
}

export interface ArcadeCabinetCopy {
  machineLabel: string
  screenLabel: string
  play: string
  playAria: string
  bestScore: string
  notPlayed: string
  attemptsCount: string
  clearedBadge: string
  starsEarned: string
  /** Optional translated theme labels keyed by game theme (slide_clinic,
   * chart_lab, stage_cue, storybook, command_deck, puzzle_lab, event_stage). */
  themeLabels?: Partial<Record<GameTheme, string>>
}

export type ArcadeCabinetVariant = 'full' | 'compact'

/** Optional admin-preview badge (draft/published) and preview link hooks. */
export interface ArcadeCabinetPreviewBadge {
  state: 'draft' | 'published'
  /** Visible badge text (DRAFT / PUBLISHED). */
  label: string
  /** Translated accessible description of the state. */
  ariaLabel?: string
}

const TEMPLATE_ICONS: Record<string, IconName> = {
  slide_clinic: 'palette',
  chart_lab: 'chart',
  stage_cue: 'clock',
  story_order: 'book',
  hotspot: 'target',
}

/** Fill `{name}` placeholders in the copy templates passed from the server
 * translator (keeps the component free of i18n hooks and serializable). */
export function fillArcadeCopy(
  template: string,
  values: Record<string, string | number>,
): string {
  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match,
  )
}

function readCabinetStats(game: ArcadeCabinetGame) {
  const attempts =
    typeof game.attempts === 'number' && Number.isFinite(game.attempts)
      ? Math.max(0, Math.trunc(game.attempts))
      : 0
  const played = attempts > 0
  const rawScore =
    game.best && typeof game.best.score === 'number' && Number.isFinite(game.best.score)
      ? Math.trunc(game.best.score)
      : 0
  const rawStars =
    game.best && typeof game.best.stars === 'number' && Number.isFinite(game.best.stars)
      ? Math.trunc(game.best.stars)
      : 0
  return {
    attempts,
    played,
    score: played ? Math.max(0, Math.min(1000, rawScore)) : 0,
    stars: played ? Math.max(0, Math.min(3, rawStars)) : 0,
    cleared: played && Boolean(game.cleared),
  }
}

export function ArcadeCabinet({
  game,
  machineNumber = 1,
  variant = 'full',
  copy,
  playHref,
  previewBadge,
}: {
  game: ArcadeCabinetGame
  machineNumber?: number
  variant?: ArcadeCabinetVariant
  copy: ArcadeCabinetCopy
  /** Optional custom play target (admin preview links to the preview player). */
  playHref?: AppHref
  /** Admin preview only: adds the publication badge + preview data attributes. */
  previewBadge?: ArcadeCabinetPreviewBadge
}) {
  const { attempts, played, score, stars, cleared } = readCabinetStats(game)
  const machine = String(Math.max(1, Math.trunc(machineNumber))).padStart(2, '0')
  const titleId = `ppg-cabinet-title-${game.game_key}`
  const machineText = fillArcadeCopy(copy.machineLabel, { number: machine })
  const screenLabel = fillArcadeCopy(copy.screenLabel, { title: game.title_th })
  const starsText = fillArcadeCopy(copy.starsEarned, { count: stars })
  const attemptsText = fillArcadeCopy(copy.attemptsCount, { count: attempts })
  const playAria = fillArcadeCopy(copy.playAria, { title: game.title_th })
  const state = played ? (cleared ? 'cleared' : 'played') : 'new'
  const icon = (game.template && TEMPLATE_ICONS[game.template]) || 'sparkles'
  const theme = gameThemeFor({
    template: game.template,
    gameKey: game.game_key,
    chapterKey: game.chapter_key,
  })
  const themeLabel = copy.themeLabels?.[theme]
  const href: AppHref =
    playHref ?? {
      pathname: '/course/[moduleKey]/game' as const,
      params: { moduleKey: game.chapter_key },
    }

  return (
    <article
      className={`ppg-cabinet ppg-cabinet--${variant}`}
      data-ppg-cabinet={game.game_key}
      data-ppg-game-card={game.game_key}
      data-ppg-cabinet-variant={variant}
      data-ppg-cabinet-state={state}
      data-ppg-cabinet-template={game.template}
      data-ppg-cabinet-theme={theme}
      data-ppg-admin-cabinet={previewBadge ? game.game_key : undefined}
      aria-labelledby={titleId}
    >
      <header className="ppg-cabinet-marquee">
        <div className="ppg-cabinet-marquee-main">
          <p className="ppg-cabinet-machine">{machineText}</p>
          <h3 id={titleId} className="ppg-cabinet-title">{game.title_th}</h3>
          {themeLabel ? (
            <p className="ppg-cabinet-theme" data-ppg-cabinet-theme-label={theme}>
              {themeLabel}
            </p>
          ) : null}
          {previewBadge ? (
            <p
              className={`ppg-cabinet-publication ppg-cabinet-publication--${previewBadge.state}`}
              data-ppg-admin-publication={previewBadge.state}
              aria-label={previewBadge.ariaLabel}
            >
              {previewBadge.label}
            </p>
          ) : null}
        </div>
        <span className="ppg-cabinet-icon" aria-hidden="true">
          <Icon name={icon} size={20} />
        </span>
      </header>

      <div
        className="ppg-cabinet-screen"
        role="group"
        aria-label={screenLabel}
        data-ppg-cabinet-screen="true"
        data-ppg-cabinet-played={played ? 'true' : 'false'}
      >
        <div className="ppg-cabinet-screen-score">
          <p className="ppg-cabinet-screen-label">{copy.bestScore}</p>
          <p className="ppg-cabinet-screen-value" data-ppg-cabinet-best={score}>
            {played ? (
              <>
                <span className="ppg-cabinet-score-num">{score}</span>
                <span className="ppg-cabinet-score-max"> / 1000</span>
              </>
            ) : (
              <span className="ppg-cabinet-score-empty" aria-hidden="true">{'\u2014'}</span>
            )}
          </p>
        </div>

        <span
          className="ppg-cabinet-stars"
          data-ppg-stars={stars}
          role="img"
          aria-label={starsText}
        >
          {[1, 2, 3].map((n) => (
            <span
              key={n}
              className={n <= stars ? 'ppg-cabinet-star ppg-cabinet-star-on' : 'ppg-cabinet-star'}
              aria-hidden="true"
            >
              <Icon name="star" size={16} />
            </span>
          ))}
          <span className="ppg-cabinet-stars-text" aria-hidden="true">{starsText}</span>
        </span>

        <div className="ppg-cabinet-screen-status">
          {played ? (
            <p className="ppg-cabinet-screen-meta" data-ppg-cabinet-attempts={attempts}>
              {attemptsText}
            </p>
          ) : (
            <p
              className="ppg-cabinet-screen-meta ppg-cabinet-screen-new"
              data-ppg-cabinet-not-played="true"
            >
              {copy.notPlayed}
            </p>
          )}
          {cleared ? (
            <p className="ppg-cabinet-cleared" data-ppg-cabinet-cleared="true">
              <span aria-hidden="true"><Icon name="check" size={12} /></span>
              {copy.clearedBadge}
            </p>
          ) : null}
        </div>
      </div>

      <footer className="ppg-cabinet-deck">
        <p className="ppg-cabinet-desc">{game.description_th}</p>
        <div className="ppg-cabinet-controls">
          <span className="ppg-cabinet-slot" aria-hidden="true" />
          <Link
            className="ppg-cabinet-play"
            data-ppg-game-link={game.game_key}
            data-ppg-admin-preview-link={previewBadge ? game.game_key : undefined}
            aria-label={playAria}
            href={href}
          >
            <span className="ppg-cabinet-play-icon" aria-hidden="true">
              <Icon name="play" size={14} />
            </span>
            <span className="ppg-cabinet-play-text">{copy.play}</span>
          </Link>
        </div>
      </footer>
    </article>
  )
}
