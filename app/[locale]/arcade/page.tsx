import type { Metadata } from 'next'

import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'

import { Link } from '../../../lib/i18n/routing'
import { readOwnProfile } from '../../../lib/sup/profile'
import { readGateViaTable } from '../../../lib/sup/prettest'
import { listPublishedGames, type GameCatalogRow } from '../../../lib/sup/gameCatalog'
import {
  ArcadeCabinet,
  type ArcadeCabinetCopy,
} from '../../../components/games/ArcadeCabinet'
import {
  arcadeLobbyCatalogState,
  orderArcadeGames,
  resolveArcadeLobbyAccess,
  summarizeArcadeLobby,
} from '../../../components/games/arcadeLobby'

/**
 * Learning Arcade lobby (`/arcade`).
 *
 * A gated learner gets the cabinet room: hero with the mascot, practice-only
 * note, the caller's own summary counts and one full `ArcadeCabinet` per
 * published game (best score, stars, attempts, cleared state from
 * `ppg_game_catalog`). The page is defensive about its gate: an expired or
 * missing session goes to `/login`, an unconsented learner goes home, a
 * consented learner with the Pre-Test pending goes to `/pre-test`, a profile
 * or gate read failure gets the Thai error/retry surface, and a readable
 * non-learner gets the Thai staff/unavailable surface instead of the learner
 * lobby. The middleware enforces the same gates before render; the database
 * RLS/RPC remains the authority for the catalog rows. Catalog error and empty
 * states are Thai surfaces with retry and back links. `force-dynamic` because
 * every read carries the session JWT.
 */
export const dynamic = 'force-dynamic'

function ArcadeStateSurface({
  state,
  title,
  body,
  retry,
  backHome,
  backCourse,
  backLabel,
  adminEntry,
}: {
  state: 'staff' | 'empty' | 'error'
  title: string
  body: string
  retry?: string
  backHome: string
  backCourse: string
  backLabel: string
  adminEntry?: { label: string; note: string }
}) {
  return (
    <section
      className="ppg-page-wrap ppg-arcade-page ppg-arcade-state"
      aria-label={title}
      data-ppg-arcade={state}
    >
      <header className="ppg-chapter-head">
        <h1 className="ppg-heading ppg-heading-text">{title}</h1>
      </header>
      <p className="ppg-card-text" role={state === 'error' ? 'alert' : undefined}>{body}</p>
      {adminEntry ? (
        <div className="ppg-admin-preview-entry" data-ppg-admin-preview-entry-box="true">
          <p className="ppg-game-card-note">{adminEntry.note}</p>
          <Link
            className="ppg-arcade-enter"
            data-ppg-admin-preview-entry="true"
            href="/admin/arcade"
          >
            <span>{adminEntry.label}</span>
            <span aria-hidden="true" className="ppg-arcade-enter-arrow">{'\u2192'}</span>
          </Link>
        </div>
      ) : null}
      <nav className="ppg-arcade-back-links" aria-label={backLabel}>
        {retry ? (
          <Link className="ppg-link" href="/arcade" data-ppg-arcade-retry="true">
            {retry}
          </Link>
        ) : null}
        <Link className="ppg-link" href="/" data-ppg-arcade-back-home="true">
          {backHome}
        </Link>
        <Link className="ppg-link" href="/course" data-ppg-arcade-back-course="true">
          {backCourse}
        </Link>
      </nav>
    </section>
  )
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('metadata')
  return {
    title: t('pages.arcade.title'),
    description: t('pages.arcade.description'),
  }
}

async function ArcadeLobby() {
  const t = await getTranslations('games')
  const profile = await readOwnProfile()
  const role = profile.status === 'ok' ? profile.row?.role : undefined
  const gate = profile.status === 'ok' && role === 'learner' ? await readGateViaTable() : null
  const access = resolveArcadeLobbyAccess({ profileStatus: profile.status, role, gate })
  const stateCopy = {
    retry: t('arcadeRetry'),
    backHome: t('arcadeBackHome'),
    backCourse: t('arcadeBackCourse'),
    backLabel: t('arcadeBackLabel'),
  }

  if (access === 'unauthorized') redirect('/login')
  if (access === 'home') redirect('/')
  if (access === 'pretest') redirect('/pre-test')
  if (access === 'staff') {
    const adminEntry =
      role === 'admin'
        ? { label: t('adminPreviewEntry'), note: t('adminPreviewEntryNote') }
        : undefined
    return (
      <ArcadeStateSurface
        state="staff"
        title={t('arcadeStaffTitle')}
        body={t('arcadeStaffBody')}
        backHome={stateCopy.backHome}
        backCourse={stateCopy.backCourse}
        backLabel={stateCopy.backLabel}
        adminEntry={adminEntry}
      />
    )
  }
  if (access === 'gate-error') {
    return (
      <ArcadeStateSurface
        state="error"
        title={t('arcadeTitle')}
        body={t('arcadeError')}
        retry={stateCopy.retry}
        backHome={stateCopy.backHome}
        backCourse={stateCopy.backCourse}
        backLabel={stateCopy.backLabel}
      />
    )
  }

  const catalog = await listPublishedGames()
  const games: readonly GameCatalogRow[] = catalog.status === 'ok' ? catalog.games ?? [] : []
  const catalogState = arcadeLobbyCatalogState(catalog.status, games)
  if (catalogState === 'empty') {
    return (
      <ArcadeStateSurface
        state="empty"
        title={t('arcadeTitle')}
        body={t('arcadeEmpty')}
        retry={stateCopy.retry}
        backHome={stateCopy.backHome}
        backCourse={stateCopy.backCourse}
        backLabel={stateCopy.backLabel}
      />
    )
  }
  if (catalogState === 'error') {
    return (
      <ArcadeStateSurface
        state="error"
        title={t('arcadeTitle')}
        body={t('arcadeError')}
        retry={stateCopy.retry}
        backHome={stateCopy.backHome}
        backCourse={stateCopy.backCourse}
        backLabel={stateCopy.backLabel}
      />
    )
  }

  const orderedGames = orderArcadeGames(games)
  const summary = summarizeArcadeLobby(orderedGames)
  const cabinetCopy: ArcadeCabinetCopy = {
    machineLabel: t('machineLabel'),
    screenLabel: t('cabinetScreenLabel'),
    play: t('play'),
    playAria: t('playAria'),
    bestScore: t('bestScore'),
    notPlayed: t('notPlayed'),
    attemptsCount: t('attemptsCount'),
    clearedBadge: t('clearedBadge'),
    starsEarned: t('starsEarned'),
    themeLabels: {
      slide_clinic: t('themeSlideClinic'),
      chart_lab: t('themeChartLab'),
      stage_cue: t('themeStageCue'),
      storybook: t('themeStorybook'),
      command_deck: t('themeCommandDeck'),
      puzzle_lab: t('themePuzzleLab'),
      event_stage: t('themeEventStage'),
    },
  }

  return (
    <div className="ppg-page-wrap ppg-arcade-page" data-ppg-arcade="lobby">
      <section
        className="ppg-arcade-hero"
        aria-labelledby="ppg-arcade-title"
        data-ppg-arcade-hero="true"
      >
        <div className="ppg-arcade-hero-copy">
          <h1 id="ppg-arcade-title" className="ppg-heading ppg-heading-text ppg-arcade-title">
            {t('arcadeTitle')}
          </h1>
          <p className="ppg-card-text ppg-arcade-intro">{t('arcadeIntro')}</p>
          <p
            className="ppg-game-card-note ppg-arcade-practice"
            data-ppg-arcade-practice-note="true"
          >
            {t('arcadePracticeNote')}
          </p>
          <div
            className="ppg-arcade-summary"
            role="group"
            aria-label={t('arcadeSummaryLabel')}
          >
            <p className="ppg-arcade-summary-chip" data-ppg-arcade-summary="total">
              {t('arcadeSummaryTotal', { total: String(summary.total) })}
            </p>
            <p className="ppg-arcade-summary-chip" data-ppg-arcade-summary="played">
              {t('arcadeSummaryPlayed', {
                played: String(summary.played),
                total: String(summary.total),
              })}
            </p>
            <p className="ppg-arcade-summary-chip" data-ppg-arcade-summary="cleared">
              {t('arcadeSummaryCleared', { cleared: String(summary.cleared) })}
            </p>
            <p className="ppg-arcade-summary-chip" data-ppg-arcade-summary="stars">
              {t('arcadeSummaryStars', {
                stars: String(summary.stars),
                maxStars: String(summary.maxStars),
              })}
            </p>
          </div>
          <nav className="ppg-arcade-back-links" aria-label={t('arcadeBackLabel')}>
            <Link className="ppg-link" href="/" data-ppg-arcade-back-home="true">
              {t('arcadeBackHome')}
            </Link>
            <Link className="ppg-link" href="/course" data-ppg-arcade-back-course="true">
              {t('arcadeBackCourse')}
            </Link>
          </nav>
        </div>
        <div className="ppg-arcade-hero-mascot" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element -- static illustration asset, no layout shift */}
          <img
            src="/assets/v3-illustrations/mascot-power.png"
            alt=""
            width={140}
            height={160}
            decoding="async"
            className="ppg-arcade-mascot-img"
          />
        </div>
      </section>

      <section
        className="ppg-arcade-cabinets"
        aria-labelledby="ppg-arcade-cabinets-title"
        data-ppg-arcade-cabinets="true"
      >
        <h2
          id="ppg-arcade-cabinets-title"
          className="ppg-heading ppg-heading-text ppg-arcade-cabinets-title"
        >
          {t('arcadeCabinetsHeading')}
        </h2>
        <ul
          className="ppg-arcade-grid"
          role="list"
          aria-label={t('arcadeCabinetsHeading')}
          data-ppg-arcade-grid="true"
        >
          {orderedGames.map((game, index) => (
            <li key={game.game_key} className="ppg-arcade-grid-item">
              <ArcadeCabinet
                game={game}
                machineNumber={index + 1}
                variant="full"
                copy={cabinetCopy}
              />
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

export default async function ArcadePage() {
  return <ArcadeLobby />
}
