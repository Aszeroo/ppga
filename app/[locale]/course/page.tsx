import type { Metadata } from 'next'
import { Suspense } from 'react'

import { getLocale, getTranslations } from 'next-intl/server'
import { Link } from '../../../lib/i18n/routing'

import { readCourseMapViaRpc, readOwnCompletedModuleKeysViaTable } from '../../../lib/sup/curriculum'
import { readChapterProgressData } from '../../../lib/sup/chapterProgress'
import { readFinalTestState, readPosttestState } from '../../../lib/sup/posttest'
import { readSurveyState } from '../../../lib/sup/survey'
import { deriveCourseCloseLinks } from '../../../lib/finalTestView'
import { buildChapterProgress, chapterStatusText } from '../../../lib/chapterProgress'
import { buildStageMapView, type Stage } from '../../../lib/courseStages'
import { ProgressBar } from '../../../components/ProgressBar'
import { StageMap } from '../../../components/StageMap'
import { type StageNodeProps } from '../../../components/StageNode'
import { PageSkeleton } from '../../../components/Skeleton'

/**
 * Ticket #44 (#41 stage 3) Course Map as a STAGE MAP: the 11 Modules as an
 * ordered pixel road inside the Shell: every stage carries its real
 * `cleared | open | locked` state read SERVER-SIDE (`ppg_course_map` speaks
 * the linear rule's open/locked; the learner's OWN `complete` Mission rows,
 * the same authority the rule reads, speak cleared; the merge is the pure
 * `lib/courseStages.ts`). Locked stages are visible AND semantically locked
 * (stripes + copy + `aria-disabled`, never a colour-only cue, never hidden,
 * never fake-unlocked); the map always names the real next stage (the first
 * OPEN node + the continue band). No rule, no schema: the DATABASE's own
 * unlock state is the whole story. `force-dynamic` because the reads carry
 * the session JWT, so `next build` must never pre-render someone else's map.
 */
export const dynamic = 'force-dynamic'

async function CourseStageMap() {
  const t = await getTranslations('course')
  const locale = await getLocale()
  const [map, completed, chapterData, finalTest, posttest, survey] = await Promise.all([
    readCourseMapViaRpc(),
    readOwnCompletedModuleKeysViaTable(),
    readChapterProgressData(),
    readFinalTestState(),
    readPosttestState(),
    readSurveyState(),
  ])
  const closeLinks = deriveCourseCloseLinks({ finalTest, posttest, survey })
  const chapters = buildChapterProgress(
    completed.uid ?? chapterData.uid ?? '',
    (map.modules ?? []).map((m) => ({
      chapter_key: m.module_key,
      order_index: m.order_index,
      title_th: m.title_th,
      title_en: m.title_en,
      open: m.lock_state === 'open',
    })),
    chapterData.status === 'ok' ? chapterData.attempts ?? [] : [],
    chapterData.status === 'ok' ? chapterData.missions ?? [] : [],
  )
  const view = buildStageMapView(map, completed, chapters)
  const pick = (th: string, en: string) => (locale === 'th' ? th : en)
  const stateCopy = (state: Stage['state']) =>
    state === 'cleared' ? t('states.cleared') : state === 'open' ? t('states.open') : t('states.locked')
  const statusCopy = (progress: NonNullable<Stage['progress']>) =>
    chapterStatusText(progress, {
      pre: t('chapterStatus.pre'),
      post: t('chapterStatus.post'),
      mission: t('chapterStatus.mission'),
      missionDone: t('chapterStatus.missionDone'),
      missionPending: t('chapterStatus.missionPending'),
      notStarted: t('chapterStatus.notStarted'),
      passed: t('chapterStatus.passed'),
      notPassed: t('chapterStatus.notPassed'),
    })
  const finalTestLinkLabel =
    closeLinks.finalTest === 'submitted'
      ? t('finalTest.linkSubmitted')
      : closeLinks.finalTest === 'unlocked'
        ? t('finalTest.linkUnlocked')
        : closeLinks.finalTest === 'locked'
          ? t('finalTest.linkLocked')
          : t('finalTest.linkUnavailable')
  const surveyLinkLabel =
    closeLinks.survey === 'submitted'
      ? t('finalTest.surveyLinkSubmitted')
      : closeLinks.survey === 'unlocked'
        ? t('finalTest.surveyLinkUnlocked')
        : closeLinks.survey === 'locked'
          ? t('finalTest.surveyLinkLocked')
          : t('finalTest.surveyLinkUnavailable')

  const nodes: StageNodeProps[] = view.stages.map((stage) => ({
    moduleKey: stage.module_key,
    orderIndex: stage.order_index,
    title: pick(stage.title_th, stage.title_en),
    summary: pick(stage.summary_th, stage.summary_en),
    // The pre/post/mission status rides its OWN unclamped line so the card
    // never ellipsises the mission status off the end of a clamped
    // description; StageNode's accessible name carries the same line.
    progressText: stage.progress ? statusCopy(stage.progress) : undefined,
    state: stage.state,
    stateCopy: stateCopy(stage.state),
    isNext: view.next?.module_key === stage.module_key,
    nextCopy: t('currentStage'),
    // A locked stage gets NO route: visibly and semantically locked, it is
    // never a link that would fake-unlock it. The open/cleared chapter also
    // exposes its Knowledge Mission directly (the mission opens with the
    // chapter's unlock rule, never on a locked one).
    href:
      stage.state === 'locked'
        ? undefined
        : { pathname: '/course/[moduleKey]' as const, params: { moduleKey: stage.module_key } },
    missionHref:
      stage.state === 'locked'
        ? undefined
        : { pathname: '/course/[moduleKey]/mission' as const, params: { moduleKey: stage.module_key } },
    missionLabel: t('missionLink'),
  }))

  const viewStateCopy =
    view.status === 'empty' ? t('states.empty')
      : view.status === 'error' ? t('states.error')
        : view.status === 'denied' ? t('states.denied')
          : view.status === 'unauthorized' ? t('states.unauthorized')
            : view.status === 'not-configured' ? t('states.notConfigured')
              : null

  return (
    <section aria-label={t('mapLabel')} className="ppg-page-wrap">
      {/** PPGA #52: the gallery's `#s-map` composition, the centered
       * pixel title, the cleared-stages card, the continue band riding
       * the ONE `.ppg-cta` face of this context, and the 760px stage
       * road with the ↓ connectors + glow on the current stage (all in
       * `app/globals.css`, the components carry the semantics only). */}
      <div className="ppg-map-head">
        <h1 className="ppg-heading ppg-heading-text ppg-map-title">{t('title')}</h1>
        {view.status === 'ok' ? (
          <div className="ppg-map-progress">
            <p className="ppg-card-text">
              {t('progressCleared')}{' '}
              <span className="ppg-xp-numeral">
                {view.cleared} / {view.total}
              </span>
            </p>
            <ProgressBar value={view.cleared} max={view.total} label={t('progressCleared')} />
          </div>
        ) : null}
      </div>
      {view.status === 'ok' ? (
        <>
          {view.next ? (
            <p className="ppg-stage-direction" data-ppg-stage-direction="next">
              {t('continueStage')}{' '}
              <Link
                href={{
                  pathname: '/course/[moduleKey]' as const,
                  params: { moduleKey: view.next.module_key },
                }}
                className="ppg-cta"
              >
                {String(view.next.order_index).padStart(2, '0')}. {pick(view.next.title_th, view.next.title_en)}
              </Link>
            </p>
          ) : null}
          <StageMap stages={nodes} mapLabel={t('mapLabel')} />
          {/** LEARN-03/LEARN-05: the Final Test card itself is the link to the
           * gated route (the labels follow the real reads: submitted /
           * unlocked / locked); a locked route speaks its locked state itself,
           * never a fake unlock. Survey + Pre-Test receipt stay one tap away. */}
          <Link
            className="ppg-work-card"
            href="/post-test"
            data-ppg-final-test-state={finalTest ? 'present' : 'absent'}
            data-ppg-final-test-link="true"
            data-ppg-link-state={closeLinks.finalTest}
            aria-label={`${t('finalTest.title')}: ${finalTestLinkLabel}`}
          >
            <h2 className="ppg-list-title">{t('finalTest.title')}</h2>
            {finalTest ? (
              <>
                <p className="ppg-card-text">
                  {finalTest.completed ? t('finalTest.completed') : t('finalTest.notTaken')}
                </p>
                {finalTest.completed ? (
                  <>
                    <p className="ppg-card-text">
                      {t('finalTest.firstScore')}: {finalTest.first_score ?? '-'}, {t('finalTest.bestScore')}: {finalTest.best_score ?? '-'}, {t('finalTest.attempts')}: {finalTest.attempts}
                    </p>
                    <p className="ppg-card-text">
                      {t('finalTest.instrumentVersion')}: {finalTest.instrument_version ?? '-'}
                    </p>
                  </>
                ) : null}
              </>
            ) : (
              <p className="ppg-card-text">{t('finalTest.unavailable')}</p>
            )}
            <span className="ppg-link">{finalTestLinkLabel}</span>
          </Link>
          <p className="ppg-card-text" data-ppg-hub="course-close-links">
            <Link
              className="ppg-link"
              href="/survey"
              data-ppg-survey-link="true"
              data-ppg-link-state={closeLinks.survey}
            >
              {surveyLinkLabel}
            </Link>
            {' · '}
            <Link className="ppg-link" href="/pre-test" data-ppg-pretest-link="true">
              {t('finalTest.pretestLink')}
            </Link>
          </p>
        </>
      ) : null}
      {chapterData.status !== 'ok' && view.status === 'ok' ? (
        <p className="ppg-state-line">{t('chapterStatus.unavailable')}</p>
      ) : null}
      {viewStateCopy ? <p className="ppg-state-line">{viewStateCopy}</p> : null}
    </section>
  )
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('metadata')
  return {
    title: t('pages.course.title'),
    description: t('pages.course.description'),
  }
}

export default async function CoursePage() {
  const t = await getTranslations('course')
  return (
    <Suspense fallback={<PageSkeleton variant="course" label={t('fallbackSuspense')} />}>
      <CourseStageMap />
    </Suspense>
  )
}
