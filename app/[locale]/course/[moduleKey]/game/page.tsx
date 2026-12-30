import type { Metadata } from 'next'

import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'

import { Link } from '../../../../../lib/i18n/routing'
import { isChapterKey } from '../../../../../lib/chapterTest'
import { readPublishedGameForChapter } from '../../../../../lib/sup/gameCatalog'
import { readGameStart } from '../../../../../lib/sup/games'
import { readGateViaTable } from '../../../../../lib/sup/prettest'
import { readOwnProfile } from '../../../../../lib/sup/profile'
import { isArcadeGateClosedForLearner } from '../../../../../lib/arcadeAccess'
import { GamePlayer } from '../../../../../components/games/GamePlayer'

/**
 * Learning Arcade game page (GAME-03/GAME-04).
 *
 * The server resolves the chapter's published game through the RLS catalog
 * read, then asks `ppg_game_start` (session JWT + gate + publication) for
 * the client-safe start payload. Answer keys and explanations never reach
 * this component; scoring and rewards happen in `/api/games/submit`.
 *
 * States: an invalid/unknown chapter or a chapter with no published game is
 * the locale Thai 404 (`notFound`) for an open-gate learner or staff. The
 * catalog RPC hides games from a gated learner, so an empty catalog is
 * checked against the learner's consent/Pre-Test gate read: a closed gate
 * renders the Thai unavailable surface (gate body, sign-in and back links)
 * instead of a misleading 404. A missing session, missing game at start time
 * or upstream error renders the same unavailable surface. Raw backend detail
 * is never shown.
 */
export const dynamic = 'force-dynamic'

async function GameUnavailable({ bodyKey, moduleKey }: { bodyKey: string; moduleKey: string }) {
  const t = await getTranslations('games')
  return (
    <section
      className="ppg-page-wrap"
      aria-label={t('unavailableTitle')}
      data-ppg-game-unavailable={bodyKey}
    >
      <header className="ppg-chapter-head">
        <h1 className="ppg-heading ppg-heading-text">{t('unavailableTitle')}</h1>
      </header>
      <p className="ppg-card-text">{t(bodyKey as never)}</p>
      {bodyKey === 'unavailableUnauthorizedBody' || bodyKey === 'unavailableGateBody' ? (
        <p>
          <Link className="ppg-link" href="/login" data-ppg-game-signin="true">
            {t('unavailableSignIn')}
          </Link>
        </p>
      ) : null}
      <p>
        <Link
          className="ppg-link"
          href={{ pathname: '/course/[moduleKey]' as const, params: { moduleKey } }}
          data-ppg-game-unavailable-back="true"
        >
          {t('unavailableBack')}
        </Link>
      </p>
      <p>
        <Link className="ppg-link" href="/course" data-ppg-game-map-back="true">
          {t('backToMap')}
        </Link>
      </p>
    </section>
  )
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('metadata')
  return {
    title: t('pages.game.title'),
    description: t('pages.game.description'),
  }
}

export default async function GamePage({ params }: { params: Promise<{ moduleKey: string }> }) {
  const { moduleKey } = await params
  if (!isChapterKey(moduleKey)) notFound()

  const catalog = await readPublishedGameForChapter(moduleKey)
  if (catalog.status === 'empty') {
    // The catalog RPC returns no rows for a learner behind the consent or
    // Pre-Test gate (the game may exist and be published). Read the gate for
    // that learner and render the gate surface instead of a misleading 404;
    // an open-gate learner or staff with an empty catalog is genuinely
    // missing/unpublished/unsupported and stays notFound().
    const [profile, gate] = await Promise.all([readOwnProfile(), readGateViaTable()])
    const role = profile.status === 'ok' ? profile.row?.role : undefined
    if (isArcadeGateClosedForLearner(gate, role)) {
      return <GameUnavailable bodyKey="unavailableGateBody" moduleKey={moduleKey} />
    }
    notFound()
  }
  if (catalog.status !== 'ok' || !catalog.game) {
    const bodyKey =
      catalog.status === 'unauthorized' ? 'unavailableUnauthorizedBody'
        : catalog.status === 'not-configured' ? 'unavailableNotConfiguredBody'
          : 'unavailableBody'
    return <GameUnavailable bodyKey={bodyKey} moduleKey={moduleKey} />
  }

  const start = await readGameStart(catalog.game.game_key)
  if (start.status !== 'ok') {
    const bodyKey =
      start.status === 'unauthorized' ? 'unavailableUnauthorizedBody'
        : start.status === 'denied'
          ? (start.detail === 'gate_closed' ? 'unavailableGateBody' : 'unavailableBody')
          : start.status === 'not_found' || start.status === 'invalid_input'
            ? 'unavailableNotFoundBody'
            : start.status === 'not-configured' ? 'unavailableNotConfiguredBody'
              : 'unavailableBody'
    return <GameUnavailable bodyKey={bodyKey} moduleKey={moduleKey} />
  }

  const t = await getTranslations('games')
  return (
    <section
      className="ppg-page-wrap"
      aria-label={t('pageLabel')}
      data-ppg-game-page={start.game.game_key}
    >
      <nav className="ppg-lesson-breadcrumb" aria-label={t('pageLabel')}>
        <Link className="ppg-lesson-breadcrumb-link" href="/course">{t('breadcrumbCourse')}</Link>
        <span className="ppg-lesson-breadcrumb-sep" aria-hidden="true">/</span>
        <Link
          className="ppg-lesson-breadcrumb-link"
          href={{ pathname: '/course/[moduleKey]' as const, params: { moduleKey } }}
        >
          {t('breadcrumbChapter')}
        </Link>
        <span className="ppg-lesson-breadcrumb-sep" aria-hidden="true">/</span>
        <span className="ppg-lesson-breadcrumb-current" aria-current="page">
          {start.game.title_th}
        </span>
      </nav>
      <header className="ppg-chapter-head">
        <h1 className="ppg-heading ppg-heading-text">{t('title')}</h1>
      </header>
      <GamePlayer key={start.game.game_key} start={start} chapterKey={moduleKey} />
    </section>
  )
}
