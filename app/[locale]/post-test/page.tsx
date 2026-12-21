import type { Metadata } from 'next'
import { Suspense } from 'react'

import { getLocale, getTranslations } from 'next-intl/server'
import { Link } from '../../../lib/i18n/routing'

import {
  readPosttestItemsViaTable,
  readFinalTestState,
  readPosttestState,
} from '../../../lib/sup/posttest'
import {
  derivePosttestView,
  posttestItemsIssueKey,
} from '../../../lib/finalTestView'
import { Badge } from '../../../components/Badge'
import { InstrumentItems } from '../../../components/PreTestItems'
import { InstrumentProgress } from '../../../components/InstrumentProgress'
import { StatusPill } from '../../../components/StatusPill'
import { Icon } from '../../../components/Icon'

/**
 * The Final Test screen (LEARN-03): the close-of-course 50-item instrument
 * with retry-aware attempts. The reads, the unlock machine, the shipped form
 * field names (`item_<n>`), the `^[A-D]$` contract and the `data-ppg-*`
 * attrs are unchanged; the item list renders INSIDE the one submitted form
 * (one required radio group per item, `posttest_answer_item_<n>_<key>`).
 *
 * Retries: the first submitted attempt is the research measure and never
 * changes; later submits append attempts and the best score is displayed.
 * The screen shows a form ONLY when the learner is unlocked and the items
 * were read: locked / unavailable states show their Thai state copy, never a
 * live form. A submitted learner sees the receipt (first score, best score,
 * attempts) and the retry form clearly labelled with the next attempt number,
 * when items are available. The reward (400 XP + final_test_complete) is
 * granted by the submit definer exactly once, idempotent across retries.
 * The answer key never reaches the browser: the submit function scores it
 * server-side and the key column has no client SELECT grant.
 *
 * `force-dynamic` because the page reads the unlock, the items and the state
 * through the session JWT, so `next build` must never pre-render someone else's
 * state.
 */
export const dynamic = 'force-dynamic'

type PosttestState = Awaited<ReturnType<typeof readPosttestState>>
type PosttestItemsState = Awaited<ReturnType<typeof readPosttestItemsViaTable>>
type PosttestView = ReturnType<typeof derivePosttestView>

async function UnlockStatus({ state, view }: { state: PosttestState; view: PosttestView }) {
  const t = await getTranslations('posttest')
  return (
    <section aria-label={t('gateLabel')} data-ppg-posttest-state={state.status}>
      {/** The course/badges header pattern: left-aligned ink title, the
       * secondary line under it, the research/reward tags aligned beside. */}
      <div className="ppg-gallery-head">
        <div>
          <h1 className="ppg-heading ppg-heading-text ppg-gallery-title">
            {t('instrumentHeading')}
          </h1>
          {state.status === 'ok' && state.unlocked ? (
            <p className="ppg-card-text">
              {view.submitted ? t('submittedSub') : t('unlockedSub')}
            </p>
          ) : null}
        </div>
        <div className="ppg-gallery-counts">
          <Badge text={t('researchTag')} tone="neutral" />
          <Badge text={t('rewardTag')} tone="warning" />
        </div>
      </div>

      {state.status === 'ok' && !state.unlocked ? (
        <p className="ppg-state-line" data-ppg-posttest-state="locked">{t('states.locked')}</p>
      ) : null}
      {state.status === 'ok' && state.unlocked && !state.submitted ? (
        <p className="ppg-state-line" data-ppg-posttest-state="unlocked">{t('states.unlocked')}</p>
      ) : null}

      {view.submitted ? (
        <div className="ppg-instr-receipt" data-ppg-posttest-receipt="true">
          <h2 className="ppg-sc-result-title"><Icon name="check" size={20} className="ppg-inline-icon" />{' '}<span>{t('receiptHeading')}</span></h2>
          <p>{t('receiptSubmittedNote')}</p>
          <p>{t('firstScoreLabel')}: {view.firstScoreDisplay}</p>
          <p>{t('bestScoreLabel')}: {view.bestScoreDisplay} · {t('attemptsLabel')}: {view.attempts}</p>
          <p>{t('retryNote')}</p>
          <StatusPill tone="success" label={t('submittedTag')} />
        </div>
      ) : null}

      {state.status === 'error' ? <p className="ppg-state-line">{t('states.error')}</p> : null}
      {state.status === 'denied' ? <p className="ppg-state-line">{t('states.denied')}</p> : null}
      {state.status === 'unauthorized' ? <p className="ppg-state-line">{t('states.unauthorized')}</p> : null}
      {state.status === 'not-configured' ? <p className="ppg-state-line">{t('states.notConfigured')}</p> : null}
    </section>
  )
}

// fallow-ignore-next-line complexity
async function PosttestForm({ locale, itemsState, view }: {
  locale: string
  itemsState: PosttestItemsState
  view: PosttestView
}) {
  const t = await getTranslations('posttest')
  const items = itemsState.status === 'ok' ? itemsState.items ?? [] : []
  const isRetry = view.mode === 'retry'
  const attemptNumber = view.attemptNumber ?? 1
  const heading = isRetry
    ? t('retryFormHeading', { n: String(attemptNumber) })
    : t('firstAttemptHeading')
  const note = isRetry ? t('retryFormNote') : t('firstAttemptNote')
  const formLabel = isRetry
    ? t('formLabelRetry', { n: String(attemptNumber) })
    : t('formLabelFirst')
  const submitLabel = isRetry
    ? t('submitRetryLabel', { n: String(attemptNumber) })
    : t('submitLabel')

  return (
    <section
      aria-label={t('itemsLabel')}
      data-ppg-posttest-attempt={attemptNumber}
      data-ppg-posttest-mode={view.mode}
    >
      {/** The heading and note say which attempt this form is: the first
       * attempt is the research record; a submitted learner sees the retry
       * label with the next attempt number. */}
      <h2 className="ppg-list-title">{heading}</h2>
      <p className="ppg-state-line">{note}</p>
      {/* The single submit rides the native form. The item list rides
        INSIDE it: one required `item_<n>` radio group per item, named exactly
        like the server-side key, so the route's `item_` filter forwards a
        complete payload. The seeded choice rows are the controls; the answer
        key never reaches the browser. The submit function scores
        server-side, stamps the attempt immutably, appends retries and calls
        the one-time reward helper. The shipped `data-ppg-*` attrs and the
        unique `posttest_answer_item_<n>_<key>` ids are preserved. */}
      <div className="ppg-sc-panel">
        <form
          data-ppg-posttest-form="posttest"
          data-ppg-posttest-submit="true"
          aria-label={formLabel}
          method="POST"
          action="/api/posttest/submit"
        >
          <InstrumentProgress total={items.length} template={t('answeredCount')} />
          <InstrumentItems
            items={items}
            locale={locale}
            answerIdPrefix="posttest"
            questionTag={(n) => t('questionTag', { n: String(n) })}
            itemProgress={(n, total) => t('itemProgress', { n: String(n), total: String(total) })}
            answerForQuestion={(n) => `${t('answerLabel')} ${n}`}
          />
          <input name="language" defaultValue="th" hidden={true} />
          <div className="ppg-sc-cta-row">
            <button className="ppg-button" type="submit">{submitLabel}</button>
          </div>
        </form>
      </div>
    </section>
  )
}

async function PosttestLinks({ submitted }: { submitted: boolean }) {
  const t = await getTranslations('posttest')
  return (
    <section aria-label={t('linksLabel')}>
      {submitted ? (
        <p>
          <Link className="ppg-link" href="/survey" data-ppg-link="survey">{t('linkSurvey')}</Link>
        </p>
      ) : (
        <p className="ppg-card-text">{t('surveyLockedNote')}</p>
      )}
      <p>
        <Link className="ppg-link" href="/course" data-ppg-link="course">{t('linkCourse')}</Link>
      </p>
      <p>
        <Link className="ppg-link" href="/" data-ppg-link="dashboard">{t('linkDashboard')}</Link>
      </p>
    </section>
  )
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('metadata')
  return {
    title: t('pages.postTest.title'),
    description: t('pages.postTest.description'),
  }
}

export default async function PostTestPage() {
  const t = await getTranslations('posttest')
  const locale = await getLocale()
  // The unlock state, the aggregate and the 50 items are independent reads.
  const [state, finalState, itemsState] = await Promise.all([
    readPosttestState(),
    readFinalTestState(),
    readPosttestItemsViaTable(),
  ])
  const view = derivePosttestView({ state, finalState, itemsState })
  const itemsIssueKey = posttestItemsIssueKey(itemsState.status, view.itemCount)
  const showItemsIssue =
    state.status === 'ok' && Boolean(state.unlocked) && itemsIssueKey !== null
  return (
    <Suspense fallback={<div>{t('fallbackSuspense')}</div>}>
      <div className="ppg-page-wrap">
        <UnlockStatus state={state} view={view} />
        {view.showForm ? (
          <PosttestForm locale={locale} itemsState={itemsState} view={view} />
        ) : null}
        {showItemsIssue && itemsIssueKey ? (
          <p className="ppg-state-line" data-ppg-posttest-items-state={itemsState.status}>
            {t(`states.${itemsIssueKey}` as never)}
          </p>
        ) : null}
        <PosttestLinks submitted={view.submitted} />
      </div>
    </Suspense>
  )
}
