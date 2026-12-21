import { Link } from '../../lib/i18n/routing'
import { canShowArcadeHub, type ArcadeGateLike, type ArcadeRole } from '../../lib/arcadeAccess'

export interface ArcadeHubGame {
  game_key: string
  chapter_key: string
  title_th: string
  description_th: string
}

export interface ArcadeHubCopy {
  heading: string
  intro: string
  cta: string
}

/**
 * The learner dashboard's arcade catalog list (catalog-only: no daily
 * progress, no per-game stats). It renders ONLY for a learner whose gate is
 * open, and only when at least one published game exists, so an unconsented
 * or Pre-Test-pending learner never sees links that would dead-end.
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
  return (
    <section aria-label={copy.heading} className="ppg-hub-games" data-ppg-hub="games">
      <h2 className="ppg-heading ppg-heading-text ppg-hub-status-title">{copy.heading}</h2>
      <p className="ppg-card-text">{copy.intro}</p>
      <ul className="ppg-game-list" role="list">
        {games.map((game) => (
          <li key={game.game_key} className="ppg-game-list-item">
            <Link
              className="ppg-game-list-link"
              data-ppg-game-link={game.game_key}
              href={{
                pathname: '/course/[moduleKey]/game' as const,
                params: { moduleKey: game.chapter_key },
              }}
            >
              <span className="ppg-game-list-title">{game.title_th}</span>
              <span className="ppg-game-list-desc">{game.description_th}</span>
              <span className="ppg-game-list-cta" aria-hidden="true">
                {copy.cta} →
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
