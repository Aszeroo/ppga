import type { Metadata } from 'next'
import { Suspense } from 'react'

import { notFound } from 'next/navigation'
import { getLocale, getTranslations } from 'next-intl/server'
import { Link } from '../../../../lib/i18n/routing'

import { readCourseMapViaRpc, readLessonsViaRpc } from '../../../../lib/sup/curriculum'
import { readChapterTestStateViaRpc, type ChapterTestState } from '../../../../lib/sup/chapterTest'
import { isChapterKey } from '../../../../lib/chapterTest'
import { isModuleKey } from '../../../../lib/contentKeys'
import { readChallengeReads } from '../../../../lib/sup/challenge'
import { readLessonSlidesViaTable } from '../../../../lib/sup/slides'
import { readPublishedGameForChapter } from '../../../../lib/sup/gameCatalog'
import { readOwnProfile } from '../../../../lib/sup/profile'
import { canShowChapterGame } from '../../../../lib/arcadeAccess'
import { buildChallengeContext, buildUnlockBand, challengeCopyFrom, challengeTrackSteps, rewardChipProps } from '../../../../lib/challengeStages'
import { Card } from '../../../../components/Card'
import { ChallengeTrack } from '../../../../components/ChallengeTrack'
import { SlideGallery } from '../../../../components/SlideGallery'
import { XpRewardChip } from '../../../../components/XpRewardChip'
import { PageSkeleton } from '../../../../components/Skeleton'

/**
 * Ticket #9 module detail (#45 stage-4 framing on top): the Lessons an OPEN
 * module shows (the `ppg_module_lessons` RPC, published + the gate + the
 * module OPEN for a learner; a locked module returns `[]` server-side so the
 * page shows the locked state text, the lesson rows are INACCESSIBLE
 * server-side, never a hidden UI). The #45 framing adds ONLY presentation on
 * the stage-map vocabulary: the module's Lesson → Self-Check → Mission →
 * Result CHALLENGE TRACK (states from the real reads, checks cleared by the
 * learner's OWN ledger events, the Mission locked/open per the SERVER's own
 * availability read, cleared by the OWN `complete` row), the unlock band
 * ONLY when the learner's own completion actually opened the next module,
 * the REAL reward chip once its ledger row exists, and the Mission link that
 * always points at the Knowledge Mission (PPGA #85 retired the practical
 * worksheet/upload destination).
 * `force-dynamic` because the page reads the detail through the session JWT.
 * Every state (`lesson.list`, `lesson.states.*`, `lesson.linkMap`,
 * `lesson.fallbackSuspense`, `challenge.*`) has its own copy in `messages`.
 *
 * The #52 V3 dressing (presentation only): the page wraps in the gallery's
 * `.ppg-page-wrap` column, the challenge road (the module's at-a-glance
 * progress) rides the CSS-driven `.ppg-stage-map` + the V3 node surfaces the
 * shared `stageNodeStyle` already carries (no second gradient authored,
 * the locked step KEEPS its stripes), the lesson rows sit in the hub's
 * auto-fit grid under a visible section title, the unlock band rides the
 * strip card, and the in-content links wear the `.ppg-link` text face, the
 * page carries no CTA face at all, so nothing competes for primary.
 */
export const dynamic = 'force-dynamic'

async function LessonsList({
  moduleKey,
  heading,
  locked,
}: {
  moduleKey: string
  heading: string | null
  locked: boolean
}) {
  const t = await getTranslations('lesson')
  const tC = await getTranslations('challenge')
  const locale = await getLocale()
  const state = await readLessonsViaRpc(moduleKey)
  const ctx = buildChallengeContext(moduleKey, await readChallengeReads(moduleKey))
  const pick = (th: string, en: string) => (locale === 'th' ? th : en)
  const copy = challengeCopyFrom(tC)
  const trackSteps = challengeTrackSteps(ctx, moduleKey, copy)
  const unlocked = buildUnlockBand(ctx, tC('unlockNext'), locale)
  const reward = rewardChipProps(ctx, tC('rewardNote'))
  const stateCopy =
    state.status === 'empty'
      ? (locked ? t('states.locked') : t('states.empty'))
      : state.status === 'error' ? t('states.error')
        : state.status === 'denied' ? t('states.denied')
          : state.status === 'unauthorized' ? t('states.unauthorized')
            : state.status === 'not-configured' ? t('states.notConfigured')
              : null
  return (
    <section aria-label={t('list')} className="ppg-page-wrap">
      <header className="ppg-chapter-head">
        <h1 className="ppg-heading ppg-heading-text">{heading ?? t('viewTitle')}</h1>
      </header>
      {/* The challenge road IS the module's at-a-glance progress: the stage
          vocabulary (#44, V3-dressed by #52) reads cleared / current / locked
          from the learner's own reads, copy + icon + stripes, never hue. */}
      <ChallengeTrack label={tC('trackLabel')} steps={trackSteps} />
      {reward
        ? (
          <p>
            <XpRewardChip {...reward} />
          </p>
        )
        : null}
      {unlocked
        ? (
          // The unlock band rides the hub's strip card (the gallery's
          // celebration card) with the text link face, the page keeps NO
          // second CTA face to compete with it.
          <p className="ppg-status-card ppg-strip-top" data-ppg-unlock="next-module">
            {unlocked.copy}{' '}
            <Link href={unlocked.href} className="ppg-link">
              {unlocked.title}
            </Link>
          </p>
        )
        : null}
      {heading ? <h2 className="ppg-list-title">{t('list')}</h2> : null}
      {state.status === 'ok' && state.lessons && state.lessons.length > 0
        ? (
          <div className="ppg-hub-grid">
            {state.lessons
              .sort((a, b) => a.order_index - b.order_index)
              .map((row) => (
                <Card
                  key={row.lesson_key}
                  heading={`${row.order_index}. ${pick(row.title_th, row.title_en)}`}
                  body={pick(row.what_learn_th, row.what_learn_en)}
                  status="available"
                  headingLevel="h2"
                />
              ))}
          </div>
        )
        : null}
      {stateCopy ? <p className="ppg-state-line">{stateCopy}</p> : null}
      {ctx.steps.find((s) => s.key === 'mission')?.state !== 'locked'
        ? (
          <p>
            <Link
              className="ppg-link"
              href={{ pathname: '/course/[moduleKey]/mission', params: { moduleKey } }}
            >
              {t('linkMission')}
            </Link>
          </p>
        )
        : null}
      <p>
        <Link className="ppg-link" href="/course">{t('linkMap')}</Link>
      </p>
    </section>
  )
}

async function ChapterOverview({
  chapterKey,
  state,
  role,
}: {
  chapterKey: string
  state: ChapterTestState
  role: string | null | undefined
}) {
  const t = await getTranslations('chapterTest')
  const tL = await getTranslations('lesson')
  const tM = await getTranslations('mission')
  const tG = await getTranslations('games')
  const locale = await getLocale()
  // #75: the Chapter's CAI lessons are reachable from the overview. The same
  // server-side visibility rule decides the rows (a locked chapter returns
  // `[]`, never a hidden link). The published arcade game card only renders
  // for a learner on an accessible chapter (state.status === 'ok'); staff
  // and locked chapters skip the catalog read entirely.
  const showGame = canShowChapterGame({ chapterStatus: state.status, role })
  const [lessons, slides, challengeReads, gameState] = await Promise.all([
    readLessonsViaRpc(chapterKey),
    readLessonSlidesViaTable(chapterKey),
    readChallengeReads(chapterKey),
    showGame
      ? readPublishedGameForChapter(chapterKey)
      : Promise.resolve({ status: 'empty' as const, detail: 'not-visible' }),
  ])
  // The Knowledge Mission entry: the SAME challenge reads the module page
  // uses decide availability (the server's own lock/gate read) and the
  // learner's OWN `complete` Mission row decides the status label.
  const challengeCtx = buildChallengeContext(chapterKey, challengeReads)
  const missionStep = challengeCtx.steps.find((step) => step.key === 'mission')
  const missionState = challengeCtx.completed
    ? 'done'
    : missionStep?.state === 'open'
      ? 'available'
      : 'locked'
  const missionStatusCopy =
    missionState === 'done'
      ? tM('overviewStatusDone')
      : missionState === 'available'
        ? tM('overviewStatusAvailable')
        : tM('overviewStatusLocked')
  const missionLinkOpen = missionStep?.state !== 'locked'
  const pickText = (th: string | undefined, en: string | undefined) =>
    locale === 'th' ? (th ?? en ?? '') : (en ?? th ?? '')
  const preAttempts = state.pre?.attempts ?? 0
  const postAttempts = state.post?.attempts ?? 0
  const stateCopy =
    state.status === 'ok' ? null
      : state.status === 'locked' ? t('states.locked')
        : state.status === 'denied' ? t('states.denied')
          : state.status === 'empty' ? t('states.empty')
            : state.status === 'unauthorized' ? t('states.unauthorized')
              : state.status === 'not-configured' ? t('states.notConfigured')
                : t('states.error')
  return (
    <section aria-label={t('label')} className="ppg-page-wrap">
      <header className="ppg-chapter-head">
        <h1 className="ppg-heading ppg-heading-text">
          {state.status === 'ok'
            ? (pickText(state.title_th, state.title_en) || t('overviewTitle'))
            : t('overviewTitle')}
        </h1>
        {state.status === 'ok'
          ? <p className="ppg-card-text ppg-chapter-intro">{t('overviewIntro')}</p>
          : null}
      </header>
      {stateCopy ? <p className="ppg-state-line">{stateCopy}</p> : null}
      {lessons.status === 'ok' && lessons.lessons && lessons.lessons.length > 0
        ? (
          <section className="ppg-chapter-lessons" aria-labelledby="ppg-chapter-lessons-title">
            <h2 id="ppg-chapter-lessons-title" className="ppg-list-title">{tL('list')}</h2>
            <ul className="ppg-lesson-card-grid">
              {lessons.lessons
                .slice()
                .sort((a, b) => a.order_index - b.order_index)
                .map((lesson) => (
                  <li className="ppg-lesson-card-item" key={lesson.lesson_key}>
                    <article className="ppg-lesson-card" data-ppg-lesson-card={lesson.lesson_key}>
                      <span className="ppg-lesson-card-numeral" aria-hidden="true">
                        {String(lesson.order_index).padStart(2, '0')}
                      </span>
                      <div className="ppg-lesson-card-main">
                        <h3 className="ppg-lesson-card-title">
                          <Link
                            className="ppg-lesson-card-link"
                            href={{
                              pathname: '/course/[moduleKey]/[lessonKey]',
                              params: { moduleKey: chapterKey, lessonKey: lesson.lesson_key },
                            }}
                          >
                            {pickText(lesson.title_th, lesson.title_en)}
                          </Link>
                        </h3>
                        <p className="ppg-lesson-card-summary">
                          {pickText(lesson.what_learn_th, lesson.what_learn_en)}
                        </p>
                      </div>
                      <span className="ppg-lesson-card-arrow" aria-hidden="true">→</span>
                    </article>
                  </li>
                ))}
            </ul>
          </section>
        )
        : null}
      {showGame && gameState.status === 'ok' && gameState.game
        ? (
          <section className="ppg-chapter-games" aria-labelledby="ppg-chapter-game-title">
            <article className="ppg-game-card" data-ppg-game-card={gameState.game.game_key}>
              <div className="ppg-chapter-test-head">
                <div>
                  <p className="ppg-game-card-eyebrow">{tG('entryTitle')}</p>
                  <h2 id="ppg-chapter-game-title" className="ppg-chapter-test-title">
                    {gameState.game.title_th}
                  </h2>
                </div>
              </div>
              <p className="ppg-card-text">{gameState.game.description_th}</p>
              <p className="ppg-game-card-note">{tG('entryPracticeNote')}</p>
              <Link
                className="ppg-chapter-test-action"
                data-ppg-game-link="true"
                href={{ pathname: '/course/[moduleKey]/game' as const, params: { moduleKey: chapterKey } }}
              >
                {tG('entryCta')}
              </Link>
            </article>
          </section>
        )
        : null}
      <section className="ppg-chapter-tests" aria-labelledby="ppg-chapter-mission-title">
        <article
          className="ppg-chapter-test-card"
          data-ppg-chapter-mission={chapterKey}
          data-ppg-mission-status={missionState}
        >
          <div className="ppg-chapter-test-head">
            <h2 id="ppg-chapter-mission-title" className="ppg-chapter-test-title">
              {tM('overviewHeading')}
            </h2>
            <span className="ppg-chapter-test-status">{missionStatusCopy}</span>
          </div>
          <p className="ppg-card-text">{tM('overviewIntro')}</p>
          {missionLinkOpen
            ? (
              <Link
                className="ppg-chapter-test-action"
                href={{ pathname: '/course/[moduleKey]/mission', params: { moduleKey: chapterKey } }}
              >
                {tM('overviewLink')}
              </Link>
            )
            : null}
        </article>
      </section>
      {state.status === 'ok' ? (
        <section className="ppg-chapter-tests" aria-label={t('overviewTitle')}>
          <article className="ppg-chapter-test-card" data-ppg-chapter-test="pre">
            <div className="ppg-chapter-test-head">
              <h2 className="ppg-chapter-test-title">{t('preTitle')}</h2>
              <span className="ppg-chapter-test-status">
                {preAttempts > 0 ? t('preDone') : t('notStarted')}
              </span>
            </div>
            <dl className="ppg-chapter-test-metrics">
              <div>
                <dt>{t('attempts')}</dt>
                <dd>{preAttempts}</dd>
              </div>
              <div>
                <dt>{t('bestScore')}</dt>
                <dd>{state.pre?.best_score ?? 0} / {state.pre?.total ?? 0}</dd>
              </div>
            </dl>
            <Link
              className="ppg-chapter-test-action"
              href={{ pathname: '/course/[moduleKey]/chapter-test/[phase]' as const, params: { moduleKey: chapterKey, phase: 'pre' } }}
            >
              {t('openPre')}
            </Link>
          </article>
          <article className="ppg-chapter-test-card" data-ppg-chapter-test="post">
            <div className="ppg-chapter-test-head">
              <h2 className="ppg-chapter-test-title">{t('postTitle')}</h2>
              <span className="ppg-chapter-test-status">
                {postAttempts > 0 ? t('postDone') : t('notStarted')}
              </span>
            </div>
            <dl className="ppg-chapter-test-metrics">
              <div>
                <dt>{t('attempts')}</dt>
                <dd>{postAttempts}</dd>
              </div>
              <div>
                <dt>{t('firstScore')}</dt>
                <dd>{state.post?.first_score ?? 0} / {state.post?.total ?? 0}</dd>
              </div>
              <div>
                <dt>{t('bestScore')}</dt>
                <dd>{state.post?.best_score ?? 0} / {state.post?.total ?? 0}</dd>
              </div>
            </dl>
            <Link
              className="ppg-chapter-test-action"
              href={{ pathname: '/course/[moduleKey]/chapter-test/[phase]' as const, params: { moduleKey: chapterKey, phase: 'post' } }}
            >
              {t('openPost')}
            </Link>
          </article>
        </section>
      ) : null}
      {slides.status === 'ok' && slides.slides && slides.slides.length > 0
        ? (
          <SlideGallery
            key={chapterKey}
            moduleKey={chapterKey}
            slides={slides.slides}
            locale={locale === 'th' ? 'th' : 'en'}
          />
        )
        : null}
      <footer className="ppg-lesson-footer">
        <Link className="ppg-link" href="/course">{t('linkMap')}</Link>
      </footer>
    </section>
  )
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('metadata')
  return {
    title: t('pages.chapter.title'),
    description: t('pages.chapter.description'),
  }
}

export default async function ModulePage({ params }: { params: Promise<{ moduleKey: string }> }) {
  const { moduleKey } = await params
  if (!isModuleKey(moduleKey)) notFound()
  if (isChapterKey(moduleKey)) {
    const state = await readChapterTestStateViaRpc(moduleKey)
    if (state.status === 'not-found') notFound()
    const profile = await readOwnProfile()
    const role = profile.status === 'ok' ? profile.row?.role : undefined
    const t = await getTranslations('lesson')
    return (
      <Suspense fallback={<PageSkeleton variant="module" label={t('fallbackSuspense')} />}>
        <ChapterOverview chapterKey={moduleKey} state={state} role={role} />
      </Suspense>
    )
  }
  const map = await readCourseMapViaRpc()
  const mapRow = map.status === 'ok'
    ? (map.modules ?? []).find((module) => module.module_key === moduleKey)
    : undefined
  const locale = await getLocale()
  const heading = mapRow
    ? (locale === 'th' ? mapRow.title_th : mapRow.title_en)
    : null
  const t = await getTranslations('lesson')
  return (
    <Suspense fallback={<PageSkeleton variant="module" label={t('fallbackSuspense')} />}>
      <LessonsList moduleKey={moduleKey} heading={heading} locked={mapRow?.lock_state === 'locked'} />
    </Suspense>
  )
}
