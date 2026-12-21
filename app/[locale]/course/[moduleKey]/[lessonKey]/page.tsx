import type { Metadata } from 'next'
import { Suspense } from 'react'

import { notFound } from 'next/navigation'
import { getLocale, getTranslations } from 'next-intl/server'
import { Link } from '../../../../../lib/i18n/routing'

import { readCourseMapViaRpc, readLessonsViaRpc, type LessonsState } from '../../../../../lib/sup/curriculum'
import { readLessonStepsViaRpc } from '../../../../../lib/sup/lessonSteps'
import { readSelfCheckQuestionsViaRpc } from '../../../../../lib/sup/xp'
import { readOwnProfile } from '../../../../../lib/sup/profile'
import { readOwnLessonReadAward } from '../../../../../lib/sup/lessonRead'
import { readChallengeReads } from '../../../../../lib/sup/challenge'
import { readChapterTestStateViaRpc } from '../../../../../lib/sup/chapterTest'
import { readLessonSlidesViaTable } from '../../../../../lib/sup/slides'
import { resolveLessonSteps } from '../../../../../lib/lessonSteps'
import { isChapterTestPassed } from '../../../../../lib/chapterTest'
import { deriveLessonReadPolicy, isLessonReadCompleted } from '../../../../../lib/lessonRead'
import { findLessonInModule, isLessonKey, isModuleKey, lessonBelongsToModule } from '../../../../../lib/contentKeys'
import { buildChallengeContext, ledgerEvent, ledgerEventAttr } from '../../../../../lib/challengeStages'
import { LessonPlayer } from '../../../../../components/LessonPlayer'
import { SelfCheckPanel } from '../../../../../components/SelfCheckPanel'
import { PageSkeleton } from '../../../../../components/Skeleton'

/**
 * Ticket #9 + #10 lesson view (#52 V3 dressing; #75 turns the body into a
 * CAI player; the guided-reader redesign adds the compact breadcrumb header
 * and moves the challenge track to the module page): the #16 story's WHAT / WHY / BODY /
 * WHAT-NEXT structure still comes from the DATABASE's own bilingual columns
 * (the `ppg_module_lessons` RPC filtered to the CALLER's lesson; a locked
 * module returns `[]` server-side so the page shows the unavailable state
 * text).
 *
 * #75 adds the ordered step model. The page reads `ppg_lesson_steps`
 * (objective -> explanation -> example -> check -> summary; the RPC projects
 * prompts + options only, the answer key and the pre-answer explanation
 * stay server-side) and renders the `LessonPlayer` with the localized,
 * client-safe steps. The player is a Client Component but its first step and
 * its "read all steps" fallback are server-rendered, so a no-JavaScript
 * reader still gets the lesson text.
 *
 * Legacy lessons (no step rows) go through the adapter in `lib/lessonSteps`:
 * what_learn -> objective, why + body -> explanation, what_next -> summary.
 * Those lessons keep the shipped Self-Check panel; CAI lessons do not read
 * it at all, because a mini-check is formative and must never touch the
 * Self-Check submit path (which gates and awards XP).
 *
 * The #10 Self-Check that ENDS a LEGACY lesson still runs through the
 * database's own answer-key sum (`ppg_check_self_check`) with unlimited
 * retries and the exactly-once +50/First Steps grants. The outcome card is
 * driven by the learner's REAL `self_check_pass` ledger row, never a
 * pre-pass claim. `force-dynamic` because the page reads through the session
 * JWT. Every state (`lesson.view.*`, `lesson.states.*`, `lesson.linkModule`,
 * `lesson.linkMap`, `lesson.fallbackSuspense`, `selfcheck.*`,
 * `lessonPlayer.*`, `challenge.*`) has its own copy in `messages`.
 */
export const dynamic = 'force-dynamic'

// fallow-ignore-next-line complexity
async function LessonView({
  moduleKey,
  lessonKey,
  state,
  moduleLocked,
}: {
  moduleKey: string
  lessonKey: string
  state: LessonsState
  moduleLocked: boolean
}) {
  const t = await getTranslations('lesson')
  const tNav = await getTranslations('nav')
  const tS = await getTranslations('selfcheck')
  const tC = await getTranslations('challenge')
  const tSlides = await getTranslations('slides')
  const locale: 'th' | 'en' = (await getLocale()) === 'th' ? 'th' : 'en'
  const row = state.status === 'ok'
    ? findLessonInModule(state.lessons ?? [], moduleKey, lessonKey)
    : null
  // One parallel wave for the independent reads; only the fallback Self-Check
  // bank depends on whether the lesson has step rows.
  const [chapter, slides, stepState, challengeReads, profile] = await Promise.all([
    readChapterTestStateViaRpc(moduleKey),
    readLessonSlidesViaTable(moduleKey),
    row ? readLessonStepsViaRpc(lessonKey) : Promise.resolve(null),
    readChallengeReads(moduleKey),
    readOwnProfile(),
  ])
  const pick = (th: string, en: string) => (locale === 'th' ? th : en)
  const chapterTitle = chapter.status === 'ok'
    ? (pick(chapter.title_th ?? '', chapter.title_en ?? '') || null)
    : null
  const lessonCount = state.status === 'ok' ? state.lessons?.length ?? 0 : 0

  const steps = resolveLessonSteps(row, stepState?.status === 'ok' ? stepState.steps ?? [] : [], locale)
  const hasStepRows = Boolean(row) && stepState?.status === 'ok' && (stepState.steps?.length ?? 0) > 0

  // CAI lessons never read the Self-Check bank: mini-checks are formative and
  // the Self-Check path gates progression and awards XP.
  const [questions, readAwardedRow] = await Promise.all([
    hasStepRows || !row ? Promise.resolve(null) : readSelfCheckQuestionsViaRpc(lessonKey),
    profile.status === 'ok' && profile.row?.role === 'learner' && row
      ? readOwnLessonReadAward(lessonKey)
      : Promise.resolve(false),
  ])

  const ctx = buildChallengeContext(moduleKey, challengeReads)
  const checkEvent = ledgerEvent(ctx.own, 'self_check_pass', lessonKey)

  // PPGA #141: only a learner may claim the once-per-lesson +20. The server
  // reads the caller's OWN ledger row so a revisit shows "already claimed"
  // without a click; nothing is awarded on render.
  const isLearner = profile.status === 'ok' && profile.row?.role === 'learner'
  const claimable = isLearner
  const readAwarded = isLearner ? readAwardedRow : false

  // LEARN-05 (D2): no retroactive lesson-read XP. A lesson in a chapter whose
  // post-test already passed (or a completed legacy module) closes the +20
  // claim; in-progress learners keep it and existing ledger rows stay
  // "already claimed". The server route applies the same policy.
  const chapterPostPassed =
    chapter.status === 'ok' &&
    isChapterTestPassed(chapter.post?.best_score ?? 0, chapter.post?.total ?? 0)
  const lessonCompleted = isLessonReadCompleted({
    moduleKey,
    chapterPostPassed,
    chapterRewardRecorded: Boolean(ledgerEvent(ctx.own, 'chapter_posttest_pass', moduleKey)),
    moduleMissionComplete: ctx.completed,
    courseCompleted: Boolean(ledgerEvent(ctx.own, 'final_test_pass', 'final-test')),
  })
  const readPolicy = deriveLessonReadPolicy({
    isLearner,
    readAwarded,
    lessonCompleted,
  })
  const readClosed = readPolicy === 'closed'
  const stateCopy =
    state.status === 'empty'
      ? (moduleLocked ? t('states.locked') : t('states.empty'))
      : state.status === 'error' ? t('states.error')
        : state.status === 'denied' ? t('states.denied')
          : state.status === 'unauthorized' ? t('states.unauthorized')
            : state.status === 'not-configured' ? t('states.notConfigured')
              : null
  const questionsCopy =
    questions && questions.status !== 'ok'
      ? questions.status === 'empty' ? tS('states.empty')
        : questions.status === 'error' ? tS('states.error')
          : questions.status === 'denied' ? tS('states.denied')
            : questions.status === 'unauthorized' ? tS('states.unauthorized')
              : questions.status === 'not-configured' ? tS('states.notConfigured')
                : null
      : null
  return (
    <section aria-label={t('viewTitle')} className="ppg-page-wrap">
      <header className="ppg-lesson-head">
        <nav className="ppg-lesson-breadcrumb" aria-label={t('viewTitle')}>
          <Link className="ppg-lesson-breadcrumb-link" href="/course">{tNav('course')}</Link>
          {chapterTitle
            ? (
              <>
                <span className="ppg-lesson-breadcrumb-sep" aria-hidden="true">/</span>
                <Link
                  className="ppg-lesson-breadcrumb-link"
                  href={{ pathname: '/course/[moduleKey]', params: { moduleKey } }}
                >
                  {chapterTitle}
                </Link>
              </>
            )
            : null}
          {row
            ? (
              <>
                <span className="ppg-lesson-breadcrumb-sep" aria-hidden="true">/</span>
                <span className="ppg-lesson-breadcrumb-current" aria-current="page">
                  {pick(row.title_th, row.title_en)}
                </span>
              </>
            )
            : null}
        </nav>
        <h1 className="ppg-heading ppg-heading-text ppg-lesson-title">
          {row ? pick(row.title_th, row.title_en) : t('viewTitle')}
        </h1>
        {row
          ? (
            <p className="ppg-lesson-meta">
              {t('lessonOf', { current: row.order_index, total: lessonCount })}
            </p>
          )
          : null}
      </header>
      {row && steps.length > 0
        ? (
          <LessonPlayer
            key={lessonKey}
            lessonKey={lessonKey}
            steps={steps}
            locale={locale}
            readAwarded={readAwarded}
            claimable={claimable}
            readClosed={readClosed}
          />
        )
        : null}
      {stateCopy ? <p className="ppg-state-line">{stateCopy}</p> : null}

      {questions && questions.status === 'ok' && questions.questions ? (
        <SelfCheckPanel
          lessonKey={lessonKey}
          rows={questions.questions.map((q) => ({
            orderIndex: q.order_index,
            optionKey: q.option_key,
            stem: pick(q.prompt_th, q.prompt_en),
            option: pick(q.option_th, q.option_en),
          }))}
          sectionLabel={tS('section')}
          submitLabel={tS('submitLabel')}
          // The REAL ledger row decides the outcome card: no `self_check_pass`
          // row, no correct card, the retry card frames every other state.
          outcome={checkEvent ? 'correct' : 'retry'}
          outcomeCopy={tS('passState')}
          retryOutcomeCopy={tS('retryState')}
          retryCopy={tS('retryHint')}
          reward={checkEvent
            ? {
              amount: checkEvent.amount,
              eventAttr: ledgerEventAttr(checkEvent),
              label: tC('rewardNote'),
            }
            : null}
          badgeNote={tS('badgeNote')}
          retryBadgeNote={tS('retryBadgeNote')}
        />
      ) : null}
      {questionsCopy ? <p className="ppg-state-line">{questionsCopy}</p> : null}
      <div className="ppg-lesson-footer">
        {slides.status === 'ok' && slides.slides && slides.slides.length > 0
          ? (
            <a className="ppg-link" href={`/course/${moduleKey}#slides`}>
              {tSlides('lessonLink')}
            </a>
          )
          : null}
        <Link className="ppg-link" href={{ pathname: '/course/[moduleKey]', params: { moduleKey } }}>{t('linkModule')}</Link>
        <Link className="ppg-link" href="/course">{t('linkMap')}</Link>
      </div>
    </section>
  )
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('metadata')
  return {
    title: t('pages.lesson.title'),
    description: t('pages.lesson.description'),
  }
}

export default async function LessonPage({ params }: { params: Promise<{ moduleKey: string; lessonKey: string }> }) {
  const { moduleKey, lessonKey } = await params
  if (!isModuleKey(moduleKey) || !isLessonKey(lessonKey) || !lessonBelongsToModule(moduleKey, lessonKey)) {
    notFound()
  }
  // Verify the parent module and the lesson row before the Suspense boundary
  // so a missing chapter or cross-parent URL returns the Thai 404 instead of a
  // 200. A valid legacy module key hidden from the map (archived legacy spine)
  // keeps the RPC's Thai empty/unavailable state.
  const map = await readCourseMapViaRpc()
  if (
    /^chapter-\d{2}$/i.test(moduleKey) &&
    map.status === 'ok' &&
    !(map.modules ?? []).some((module) => module.module_key === moduleKey)
  ) {
    notFound()
  }
  const mapRow = map.status === 'ok'
    ? (map.modules ?? []).find((module) => module.module_key === moduleKey)
    : undefined
  const state = await readLessonsViaRpc(moduleKey)
  if (state.status === 'ok' && !findLessonInModule(state.lessons ?? [], moduleKey, lessonKey)) {
    notFound()
  }
  const t = await getTranslations('lesson')
  return (
    <Suspense fallback={<PageSkeleton variant="lesson" label={t('fallbackSuspense')} />}>
      <LessonView
        moduleKey={moduleKey}
        lessonKey={lessonKey}
        state={state}
        moduleLocked={mapRow?.lock_state === 'locked'}
      />
    </Suspense>
  )
}
