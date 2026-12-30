import { Link } from '../../lib/i18n/routing'
import { canShowArcadeHub, type ArcadeGateLike, type ArcadeRole } from '../../lib/arcadeAccess'
import {
  ArcadeCabinet,
  type ArcadeCabinetCopy,
  type ArcadeCabinetGame,
} from './ArcadeCabinet'
import { orderArcadeGames } from './arcadeLobby'

export type ArcadeHubGame = ArcadeCabinetGame

export interface ArcadeHubCopy {
  heading: string
  intro: string
  enterLabel: string
  practiceNote: string
  cabinet: ArcadeCabinetCopy
}

/**
 * The learner dashboard's arcade lobby preview: compact cabinet cards for all
 * published games in catalog order (nine chapters; with the caller's real
 * cabinet stats) plus the prominent link into the full `/arcade` lobby. It
 * renders ONLY for a learner whose gate is open, and only when at least one
 * published game exists, so an unconsented or Pre-Test-pending learner never
 * sees links that would dead-end. The section keeps `data-ppg-hub="games"`
 * and is NOT a nav item.
 */
export function ArcadeHubSection({
  gate,
  role,
  games,
  copy,
}: {
  gate: ArcadeGateLike | null | undefined
  role: ArcadeRole
  games: readonly ArcadeHubGame[]
  copy: ArcadeHubCopy
}) {
  if (!canShowArcadeHub(gate, role) || games.length === 0) return null
  const orderedGames = orderArcadeGames(games)
  return (
    <section aria-label={copy.heading} className="ppg-hub-games" data-ppg-hub="games">
      <div className="ppg-arcade-preview-head">
        <div className="ppg-arcade-preview-copy">
          <h2 className="ppg-heading ppg-heading-text ppg-hub-status-title">{copy.heading}</h2>
          <p className="ppg-card-text">{copy.intro}</p>
          <p className="ppg-game-card-note">{copy.practiceNote}</p>
        </div>
        <Link className="ppg-arcade-enter" data-ppg-arcade-link="true" href="/arcade">
          <span>{copy.enterLabel}</span>
          <span aria-hidden="true" className="ppg-arcade-enter-arrow">{'\u2192'}</span>
        </Link>
      </div>
      <ul className="ppg-arcade-grid ppg-arcade-grid--compact" role="list">
        {orderedGames.map((game, index) => (
          <li key={game.game_key} className="ppg-arcade-grid-item">
            <ArcadeCabinet
              game={game}
              machineNumber={index + 1}
              variant="compact"
              copy={copy.cabinet}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}
