import type { Metadata } from 'next'

import { notFound, redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'

import { Link } from '../../../../../lib/i18n/routing'
import { isGameKey } from '../../../../../lib/games'
import { readOwnProfile } from '../../../../../lib/sup/profile'
import { readAdminArcadeStart } from '../../../../../lib/arcadeAdminData'
import {
  resolveAdminGameStartRoute,
  resolveAdminPreviewAccess,
} from '../../../../../lib/admin/arcadePreview'
import { GamePlayer } from '../../../../../components/games/GamePlayer'

/**
 * Admin-only Learning Arcade preview player (`/admin/arcade/[gameKey]`).
 *
 * Validates the game key, repeats the explicit admin check, starts the game
 * through the admin preview helper (draft or published; zero XP / no attempts)
 * and renders the same `GamePlayer` in preview mode: its checks and submits
 * go to `/api/admin/arcade/*`, every back link returns to `/admin/arcade`,
 * and the learner XP/high-score claims are replaced with the preview notice.
 * Unauthorized calls go to login; unknown/invalid keys 404; every other
 * failure renders a Thai unavailable surface with a link back to the preview
 * list. `force-dynamic` because the reads carry the session JWT.
 */
export const dynamic = 'force-dynamic'

function AdminPreviewUnavailable({
  reason,
  title,
  body,
  backLabel,
  backHome,
  retry,
  retryLabel,
}: {
  reason: string
  title: string
  body: string
  backLabel: string
  backHome: string
  retry?: boolean
  retryLabel: string
}) {
  return (
    <section
      className="ppg-page-wrap ppg-arcade-page ppg-admin-arcade"
      aria-labelledby="ppg-admin-arcade-unavailable-title"
      data-ppg-admin-arcade="unavailable"
      data-ppg-admin-arcade-reason={reason}
    >
      <header className="ppg-chapter-head">
        <h1 id="ppg-admin-arcade-unavailable-title" className="ppg-heading ppg-heading-text">
          {title}
        </h1>
      </header>
      <p className="ppg-card-text" role="alert">
        {body}
      </p>
      <nav className="ppg-arcade-back-links" aria-label={backLabel}>
        {retry ? (
          <Link className="ppg-link" href="/admin/arcade" data-ppg-admin-arcade-retry="true">
            {retryLabel}
          </Link>
        ) : null}
        <Link className="ppg-link" href="/admin/arcade" data-ppg-admin-arcade-back="true">
          {backLabel}
        </Link>
        <Link className="ppg-link" href="/" data-ppg-admin-arcade-back-home="true">
          {backHome}
        </Link>
      </nav>
    </section>
  )
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('metadata')
  return {
    title: t('pages.adminArcade.title'),
    description: t('pages.adminArcade.description'),
  }
}

export default async function AdminArcadeGamePage({
  params,
}: {
  params: Promise<{ gameKey: string }>
}) {
  const { gameKey } = await params
  if (!isGameKey(gameKey)) notFound()

  const t = await getTranslations('admin')
  const tRaw = t as unknown as (key: string) => string
  const copy = (key: string) => tRaw(`arcadePreview.${key}`)
  const profile = await readOwnProfile()
  const role = profile.status === 'ok' ? profile.row?.role : undefined
  const access = resolveAdminPreviewAccess(profile.status, role)

  if (access === 'unauthorized') redirect('/login')
  if (access === 'gate-error') {
    return (
      <AdminPreviewUnavailable
        reason="error"
        title={copy('unavailableTitle')}
        body={copy('unavailableBody')}
        backLabel={copy('backList')}
        backHome={tRaw('gate.backHome')}
        retry
        retryLabel={copy('retry')}
      />
    )
  }
  if (access === 'denied') {
    return (
      <AdminPreviewUnavailable
        reason="denied"
        title={copy('unavailableTitle')}
        body={copy('denied')}
        backLabel={copy('backList')}
        backHome={tRaw('gate.backHome')}
        retryLabel={copy('retry')}
      />
    )
  }

  const start = await readAdminArcadeStart(gameKey)
  const route = resolveAdminGameStartRoute(start.status)
  if (route === 'login') redirect('/login')
  if (route === 'notFound') notFound()
  if (route === 'denied') {
    return (
      <AdminPreviewUnavailable
        reason="denied"
        title={copy('unavailableTitle')}
        body={copy('unavailableDenied')}
        backLabel={copy('backList')}
        backHome={tRaw('gate.backHome')}
        retryLabel={copy('retry')}
      />
    )
  }
  if (route === 'notConfigured') {
    return (
      <AdminPreviewUnavailable
        reason="not-configured"
        title={copy('unavailableTitle')}
        body={copy('unavailableNotConfigured')}
        backLabel={copy('backList')}
        backHome={tRaw('gate.backHome')}
        retryLabel={copy('retry')}
      />
    )
  }
  if (route === 'unavailable' || start.status !== 'ok') {
    return (
      <AdminPreviewUnavailable
        reason="unavailable"
        title={copy('unavailableTitle')}
        body={copy('unavailableBody')}
        backLabel={copy('backList')}
        backHome={tRaw('gate.backHome')}
        retry
        retryLabel={copy('retry')}
      />
    )
  }

  return (
    <section
      className="ppg-page-wrap ppg-admin-arcade-game"
      aria-label={copy('title')}
      data-ppg-admin-arcade="game"
      data-ppg-admin-arcade-game={start.game.game_key}
    >
      <GamePlayer
        key={start.game.game_key}
        start={start}
        preview={{ backHref: '/admin/arcade' }}
      />
    </section>
  )
}
