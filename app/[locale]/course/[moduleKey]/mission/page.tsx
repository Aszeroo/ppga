import type { Metadata } from 'next'
import { Suspense } from 'react'

import { notFound } from 'next/navigation'

import { getLocale, getTranslations } from 'next-intl/server'
import { Link } from '../../../../../lib/i18n/routing'
import { isModuleKey } from '../../../../../lib/contentKeys'
import { isChapterKey } from '../../../../../lib/chapterTest'
import { readChapterTestStateViaRpc } from '../../../../../lib/sup/chapterTest'

import { readMissionViaRpc, readMissionHistoryViaRpc } from '../../../../../lib/sup/missions'
import { readChallengeReads } from '../../../../../lib/sup/challenge'
import { buildChallengeContext, challengeCopyFrom, challengePanelView, challengeTrackSteps, chapterChallengeTrackSteps } from '../../../../../lib/challengeStages'
import { Card } from '../../../../../components/Card'
import { ChallengeTrack } from '../../../../../components/ChallengeTrack'
import { MissionForm } from '../../../../../components/MissionForm'
import { MissionHistory } from '../../../../../components/MissionHistory'
import { MissionPanel } from '../../../../../components/MissionPanel'
import { RewardCelebration } from '../../../../../components/RewardCelebration'
import { Icon } from '../../../../../components/Icon'

/**
 * Ticket #11 Knowledge Mission attempt page (#45 stage-4 framing; V3 panel
 * dress for #53) for a chapter's Knowledge Mission: the `ppg_read_mission`
 * RPC returns the instructions + questions/options WITHOUT the answer key,
 * gated server-side (an ungated learner or a locked chapter returns `empty`,
 * never a hidden form). The native POST to /api/mission/submit runs the
 * `ppg_submit_mission` RPC (the DATABASE's own answer-key sum at the 70%
 * threshold decides pass/fail; unlimited retries below it). `MissionForm`
 * renders each question prompt ONCE inside fieldset/legend with three clean
 * option rows; `MissionHistory` renders the append-only attempt history with
 * Thai outcome labels. No raw RPC detail reaches the screen. Every state
 * (`mission.*`, `challenge.*`) has its own Thai copy in `messages`.
 */
export const dynamic = 'force-dynamic'

async function MissionAttempt({ moduleKey }: { moduleKey: string }) {
  const t = await getTranslations('mission')
  const tC = await getTranslations('challenge')
  const tR = await getTranslations('reward')
  const locale = await getLocale()
  const state = await readMissionViaRpc(moduleKey)
  const history = await readMissionHistoryViaRpc(moduleKey)
  const ctx = buildChallengeContext(moduleKey, await readChallengeReads(moduleKey))
  const pick = (th: string, en: string) => (locale === 'th' ? th : en)
  // The read states speak Thai only on the page: raw English RPC/DB details
  // stay out of the visible surface.
  const stateCopy = (status: string) => {
    switch (status) {
      case 'empty': return t('states.empty')
      case 'error': return t('states.error')
      case 'denied': return t('states.denied')
      case 'unauthorized': return t('states.unauthorized')
      case 'not-configured': return t('states.notConfigured')
      default: return null
    }
  }
  const historyCopy = (status: string) => {
    switch (status) {
      case 'empty': return t('states.historyEmpty')
      case 'error': return t('states.error')
      case 'denied': return t('states.denied')
      case 'unauthorized': return t('states.unauthorized')
      case 'not-configured': return t('states.notConfigured')
      default: return null
    }
  }
  const copy = challengeCopyFrom(tC)
  const view = challengePanelView(ctx, { status: state.status, hasContent: !!state.instructions }, copy, locale)
  // The 9-chapter CAI mission shows the chapter flow (Lesson -> Mission ->
  // Result); the archived module-NN pages keep the legacy four-step track.
  const trackSteps = isChapterKey(moduleKey)
    ? chapterChallengeTrackSteps(ctx, moduleKey, copy)
    : challengeTrackSteps(ctx, moduleKey, copy)
  return (
    <section aria-label={t('section')} className="ppg-page-wrap">
      <ChallengeTrack label={tC('trackLabel')} steps={trackSteps} />
      {!(view.panel && state.instructions)
        ? <h1 className="ppg-heading ppg-heading-text">{t('section')}</h1>
        : null}

      {view.panel && state.instructions
        ? (
          <>
          <MissionPanel
            state={view.panel}
            stateCopy={view.stateCopy}
            heading={t('section')}
            panelLabel={t('section')}
            reward={view.reward}
            unlocked={view.unlocked}
            headingLevel="h1"
          >
            <Card
              heading={t('instructionsHeading')}
              body={pick(state.instructions.instructions_th, state.instructions.instructions_en)}
              status="available"
              headingLevel="h2"
            />
            <MissionForm
              moduleKey={moduleKey}
              questions={state.questions ?? []}
              locale={locale}
              formLabel={t('formLabel')}
              submitLabel={t('submitLabel')}
            />
            <p className="ppg-mission-note">{t('retryHint')}</p>
            {view.cleared
              ? (
                /* The award the ledger already wrote, on the gallery's gold
                   status card — copy + marker truth, the Badge chip's old
                   success tone retires in favour of the V3 card face. */
                <div className="ppg-status-card ppg-strip-top">
                  <p className="ppg-status-card-title">
                    <span aria-hidden="true">
                      <Icon name="medal" size={18} className="ppg-inline-icon" />
                    </span>{' '}
                    {t('badgeNote')}
                  </p>
                </div>
              )
              : (
                <>
                  {/* Pre-pass rules as honest V3 notes — the shipped copy
                      says what passing IS (+100, once) and what a below-70%
                      attempt IS (retry freely); no success-tone pill that
                      could read like a grant before one exists. */}
                  <p className="ppg-mission-note">
                    <span aria-hidden="true">
                      <Icon name="check" size={16} className="ppg-inline-icon" />
                    </span>{' '}
                    {t('passState')}
                  </p>
                  <p className="ppg-mission-note">
                    <span aria-hidden="true">
                      <Icon name="refresh" size={16} className="ppg-inline-icon" />
                    </span>{' '}
                    {t('failNote')}
                  </p>
                </>
              )}
          </MissionPanel>
          {/* #53: the reward-moment popup over the SAME server reads the
              panel renders (the real grant row + the real unlock band) —
              once per browser per identity, dismissable, and it adds NO
              `.ppg-cta`, NO success-tone pill and NO duplicate `data-ppg-*`
              marker, so the page's journey gates stay exactly as they are. */}
          <RewardCelebration
            reward={view.reward}
            unlocked={view.unlocked}
            copy={{ title: tR('title'), dismiss: tR('dismiss') }}
          />
          </>
        )
        : null}

      {history.status === 'ok' && history.attempts
        ? (
          <MissionHistory
            attempts={history.attempts}
            labels={{
              heading: t('historySection'),
              attempt: t('historyAttempt'),
              score: t('historyScore'),
              outcome: t('historyOutcome'),
              pass: t('outcomes.pass'),
              fail: t('outcomes.fail'),
            }}
          />
        )
        : null}

      {stateCopy(state.status) ? <p className="ppg-state-line">{stateCopy(state.status)}</p> : null}
      {historyCopy(history.status) ? <p className="ppg-state-line">{historyCopy(history.status)}</p> : null}

      <p>
        <Link href={{ pathname: '/course/[moduleKey]', params: { moduleKey } }} className="ppg-link">{t('linkModule')}</Link>
      </p>
      <p>
        <Link href="/course" className="ppg-link">{t('linkMap')}</Link>
      </p>
    </section>
  )
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('metadata')
  return {
    title: t('pages.mission.title'),
    description: t('pages.mission.description'),
  }
}

export default async function MissionPage({ params }: { params: Promise<{ moduleKey: string }> }) {
  const t = await getTranslations('mission')
  const { moduleKey } = await params
  if (!isModuleKey(moduleKey)) notFound()
  if (isChapterKey(moduleKey)) {
    const chapterState = await readChapterTestStateViaRpc(moduleKey)
    if (chapterState.status === 'not-found') notFound()
  }
  return (
    <Suspense fallback={<div>{t('fallbackSuspense')}</div>}>
      <MissionAttempt moduleKey={moduleKey} />
    </Suspense>
  )
}
