import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'

import { Link } from '../../../../lib/i18n/routing'
import { readOwnProfile } from '../../../../lib/sup/profile'
import { readAdminArcadeCatalog } from '../../../../lib/arcadeAdminData'
import {
  normalizeAdminPublicationState,
  resolveAdminCatalogState,
  resolveAdminPreviewAccess,
} from '../../../../lib/admin/arcadePreview'
import { ArcadeCabinet, type ArcadeCabinetCopy } from '../../../../components/games/ArcadeCabinet'
import { orderArcadeGames } from '../../../../components/games/arcadeLobby'

/**
 * Admin-only Learning Arcade preview lobby (`/admin/arcade`).
 *
 * Lists every game in the admin catalog (draft AND published) in chapter
 * order, each cabinet linking into the preview player (`/admin/arcade/[gameKey]`)
 * with its publication badge. Nothing here is visible to learners or teachers:
 * the middleware and admin layout gate the path by role and this page repeats
 * the explicit admin check before any catalog read. Draft games are only
 * playable through the admin preview player, which never writes XP, attempts,
 * or best scores. `force-dynamic` because every read carries the session JWT.
 */
export const dynamic = 'force-dynamic'

function PreviewStateSurface({
  state,
  title,
  body,
  retry,
  backList,
  backListLabel,
  backHome,
  backHomeLabel,
  signIn,
  signInLabel,
}: {
  state: 'empty' | 'error' | 'denied' | 'unauthorized' | 'not-configured'
  title: string
  body: string
  retry?: boolean
  backList?: boolean
  backListLabel: string
  backHome: string
  backHomeLabel: string
  signIn?: boolean
  signInLabel: string
}) {
  return (
    <section
      className="ppg-page-wrap ppg-arcade-page ppg-admin-arcade"
      aria-labelledby="ppg-admin-arcade-state-title"
      data-ppg-admin-arcade={state}
    >
      <header className="ppg-chapter-head">
        <h1 id="ppg-admin-arcade-state-title" className="ppg-heading ppg-heading-text">
          {title}
        </h1>
      </header>
      <p className="ppg-card-text" role={state === 'empty' ? 'status' : 'alert'}>
        {body}
      </p>
      <nav className="ppg-arcade-back-links" aria-label={backHomeLabel}>
        {retry ? (
          <Link className="ppg-link" href="/admin/arcade" data-ppg-admin-arcade-retry="true">
            {backListLabel}
          </Link>
        ) : null}
        {signIn ? (
          <Link className="ppg-link" href="/login" data-ppg-admin-arcade-signin="true">
            {signInLabel}
          </Link>
        ) : null}
        {backList ? (
          <Link className="ppg-link" href="/admin/arcade" data-ppg-admin-arcade-back="true">
            {backListLabel}
          </Link>
        ) : null}
        <Link className="ppg-link" href="/" data-ppg-admin-arcade-back-home="true">
          {backHome}
        </Link>
      </nav>
    </section>
  )
}

async function AdminArcadeContent() {
  const t = await getTranslations('admin')
  const tGames = await getTranslations('games')
  const profile = await readOwnProfile()
  const role = profile.status === 'ok' ? profile.row?.role : undefined
  const access = resolveAdminPreviewAccess(profile.status, role)
  const tRaw = t as unknown as (key: string) => string
  const tg = tGames as unknown as (key: string) => string
  const copy = (key: string) => tRaw(`arcadePreview.${key}`)
  const backHome = tRaw('gate.backHome')
  const backListLabel = copy('backList')

  if (access === 'unauthorized') redirect('/login')
  if (access === 'gate-error') {
    return (
      <PreviewStateSurface
        state="error"
        title={copy('title')}
        body={copy('error')}
        retry
        backListLabel={backListLabel}
        backHome={backHome}
        backHomeLabel={backHome}
        signInLabel={copy('signIn')}
      />
    )
  }
  if (access === 'denied') {
    return (
      <PreviewStateSurface
        state="denied"
        title={copy('title')}
        body={copy('denied')}
        backListLabel={backListLabel}
        backHome={backHome}
        backHomeLabel={backHome}
        signInLabel={copy('signIn')}
      />
    )
  }

  const catalog = await readAdminArcadeCatalog()
  const catalogState = resolveAdminCatalogState(catalog.status, catalog.games)
  if (catalogState === 'unauthorized') {
    return (
      <PreviewStateSurface
        state="unauthorized"
        title={copy('title')}
        body={copy('unauthorized')}
        signIn
        backList={false}
        backListLabel={backListLabel}
        backHome={backHome}
        backHomeLabel={backHome}
        signInLabel={copy('signIn')}
      />
    )
  }
  if (catalogState === 'denied') {
    return (
      <PreviewStateSurface
        state="denied"
        title={copy('title')}
        body={copy('denied')}
        backListLabel={backListLabel}
        backHome={backHome}
        backHomeLabel={backHome}
        signInLabel={copy('signIn')}
      />
    )
  }
  if (catalogState === 'not-configured') {
    return (
      <PreviewStateSurface
        state="not-configured"
        title={copy('title')}
        body={copy('notConfigured')}
        backListLabel={backListLabel}
        backHome={backHome}
        backHomeLabel={backHome}
        signInLabel={copy('signIn')}
      />
    )
  }
  if (catalogState === 'empty') {
    return (
      <PreviewStateSurface
        state="empty"
        title={copy('title')}
        body={copy('empty')}
        backListLabel={backListLabel}
        backHome={backHome}
        backHomeLabel={backHome}
        signInLabel={copy('signIn')}
      />
    )
  }
  if (catalogState === 'error') {
    return (
      <PreviewStateSurface
        state="error"
        title={copy('title')}
        body={copy('error')}
        retry
        backListLabel={backListLabel}
        backHome={backHome}
        backHomeLabel={backHome}
        signInLabel={copy('signIn')}
      />
    )
  }

  const orderedGames = orderArcadeGames(catalog.games ?? [])
  const cabinetCopy: ArcadeCabinetCopy = {
    machineLabel: tg('machineLabel'),
    screenLabel: tg('cabinetScreenLabel'),
    play: copy('play'),
    playAria: copy('playAria'),
    bestScore: tg('bestScore'),
    notPlayed: copy('notPlayed'),
    attemptsCount: tg('attemptsCount'),
    clearedBadge: tg('clearedBadge'),
    starsEarned: tg('starsEarned'),
    themeLabels: {
      slide_clinic: tg('themeSlideClinic'),
      chart_lab: tg('themeChartLab'),
      stage_cue: tg('themeStageCue'),
      storybook: tg('themeStorybook'),
      command_deck: tg('themeCommandDeck'),
      puzzle_lab: tg('themePuzzleLab'),
      event_stage: tg('themeEventStage'),
    },
  }

  return (
    <div className="ppg-page-wrap ppg-admin-arcade" data-ppg-admin-arcade="ready">
      <section
        className="ppg-admin-arcade-banner"
        aria-labelledby="ppg-admin-arcade-title"
        data-ppg-admin-arcade-banner="true"
      >
        <h1
          id="ppg-admin-arcade-title"
          className="ppg-heading ppg-heading-text ppg-arcade-title"
        >
          {copy('title')}
        </h1>
        <p className="ppg-admin-arcade-note" data-ppg-admin-arcade-note="true">
          {copy('note')}
        </p>
        <nav className="ppg-arcade-back-links" aria-label={backHome}>
          <Link className="ppg-link" href="/arcade" data-ppg-admin-arcade-back-arcade="true">
            {copy('backArcade')}
          </Link>
          <Link className="ppg-link" href="/" data-ppg-admin-arcade-back-home="true">
            {backHome}
          </Link>
        </nav>
      </section>

      <section
        className="ppg-arcade-cabinets"
        aria-labelledby="ppg-admin-arcade-cabinets-title"
        data-ppg-admin-arcade-cabinets="true"
      >
        <h2
          id="ppg-admin-arcade-cabinets-title"
          className="ppg-heading ppg-heading-text ppg-arcade-cabinets-title"
        >
          {copy('cabinetsHeading')}
        </h2>
        <ul
          className="ppg-arcade-grid"
          role="list"
          aria-label={copy('cabinetsHeading')}
          data-ppg-arcade-grid="true"
        >
          {orderedGames.map((game, index) => {
            const pubState = normalizeAdminPublicationState(game.publication_state)
            return (
              <li key={game.game_key} className="ppg-arcade-grid-item">
                <ArcadeCabinet
                  game={game}
                  machineNumber={index + 1}
                  variant="full"
                  copy={cabinetCopy}
                  playHref={{
                    pathname: '/admin/arcade/[gameKey]' as const,
                    params: { gameKey: game.game_key },
                  }}
                  previewBadge={{
                    state: pubState,
                    label: pubState === 'published' ? copy('badgePublished') : copy('badgeDraft'),
                    ariaLabel:
                      pubState === 'published'
                        ? copy('badgePublishedAria')
                        : copy('badgeDraftAria'),
                  }}
                />
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('metadata')
  return {
    title: t('pages.adminArcade.title'),
    description: t('pages.adminArcade.description'),
  }
}

export default async function AdminArcadePreviewPage() {
  return <AdminArcadeContent />
}
