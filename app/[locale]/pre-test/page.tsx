import type { Metadata } from 'next'
import { Suspense } from 'react'

import { getLocale, getTranslations } from 'next-intl/server'
import { Link } from '../../../lib/i18n/routing'

import { readGateViaTable, readItemsViaTable } from '../../../lib/sup/prettest'
import { Badge } from '../../../components/Badge'
import { PreTestItems } from '../../../components/PreTestItems'
import { InstrumentProgress } from '../../../components/InstrumentProgress'
import { StatusPill } from '../../../components/StatusPill'
import { Icon } from '../../../components/Icon'

/**
 * Ticket #8 Pre-Test, #54 V3 dressing, #83 per-item answers (the reads, the
 * gate machine, the SHIPPED form fields/patterns/`data-ppg-*` attrs and the
 * submit route are UNCHANGED): the instrument wearing the gallery's card/tag
 * idiom — the heading block (the 📝 title + the explicit no-XP subline), the
 * research/no-XP chips, each item a question card with the real
 * Question {n}/{total} progress chips + the seeded choice rows (each row is a
 * real radio control named `item_<n>`, one required group per item, inside the
 * ONE submitted form: #83), and the submitted
 * receipt (the ✓ receipt heading, the immutable-once-submitted note + the
 * success pill; a second submit still reaches `already_submitted`, never a
 * silently-overwritten row). The instrument's items are the bilingual seeded
 * material the Learner sees; the answer key never reaches the browser (the
 * instrument's key-column policy denies a client SELECT; the score is the
 * submit function's server-side sum — never client-decided).
 *
 * `force-dynamic` because the page reads the gate + the items through
 * the session JWT — `next build` must never pre-render someone else's
 * gate state. The autosave (debounced save calls the upsupert RPC
 * BEFORE a submit only; resumable after an interrupted session) + the
 * single submit (the submit function scores + stamps `submitted_at`
 * atomically; a second submit reaches `already_submitted`, never a
 * silently-overwritten row) all speak the DATABASE's own authority.
 * Every state (`pretest.states.{ok|empty|error|denied|unauthorized|
 * notConfigured}`, `pretest.consent`, `pretest.submittedOnce`,
 * `pretest.autosave`) has its own copy in `messages`; the V3 dressing's NEW
 * copy (`pretest.researchTag/noXpTag/instrumentHeading/noXpSub/questionTag/
 * itemProgress/receiptHeading/immutableNote/immutableTag`) rides the same
 * file in BOTH locales.
 */
export const dynamic = 'force-dynamic'

// fallow-ignore-next-line complexity
async function GateStatus({ state }: { state: Awaited<ReturnType<typeof readGateViaTable>> }) {
  const t = await getTranslations('pretest')
  return (
    <section aria-label={t('gateLabel')}>
      {/** Same header pattern as the course/badges screens: left-aligned
       * ink display title, the secondary line under it, the tags in the
       * same block (no centered pink heading on a pale surface). */}
      <div className="ppg-gallery-head">
        <div>
          <h1 className="ppg-heading ppg-heading-text ppg-gallery-title">
            {t('instrumentHeading')}
          </h1>
          <p className="ppg-card-text">{t('noXpSub')}</p>
        </div>
        <div className="ppg-gallery-counts">
          <Badge text={t('researchTag')} tone="neutral" />
          <Badge text={t('noXpTag')} tone="warning" />
        </div>
      </div>

      {state.status === 'ok' && !state.consent && !state.override ? <p className="ppg-state-line">{t('states.noConsent')}</p> : null}
      {state.status === 'ok' && state.consent && !state.submitted ? <p className="ppg-state-line">{t('states.consentNoSubmit')}</p> : null}
      {state.status === 'ok' && (state.submitted || state.override) ? <p className="ppg-state-line">{t('states.gateOpen')}</p> : null}

      {state.status === 'ok' && state.submitted ? (
        <div
          className="ppg-instr-receipt"
          data-ppg-instrument-version={state.instrumentVersion}
          data-ppg-language={state.language}
        >
          <h2 className="ppg-sc-result-title"><Icon name="check" size={20} className="ppg-inline-icon" />{' '}<span>{t('receiptHeading')}</span></h2>
          <p>{t('states.score')} ({state.score ?? '-'})</p>
          <p>{t('immutableNote')}</p>
          <StatusPill tone="success" label={t('immutableTag')} />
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
async function PreTestForm({ locale, state, hideForm = false, gateOpen = false }: { locale: string; state: Awaited<ReturnType<typeof readItemsViaTable>>; hideForm?: boolean; gateOpen?: boolean }) {
  const t = await getTranslations('pretest')
  const items = state.status === 'ok' ? state.items ?? [] : []
  return (
    <section aria-label={t('itemsLabel')} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ppg-space-3)' }}>
      {/* The single submit rides the form's native elements so the keyboard
        reaches the control (login page's pattern). The submit posts the
        `ppg_prettest_submit` RPC once (the `data-ppg-pretest-submit` attr
        marks the submit-call target; a second submit reaches
        `already_submitted`, never a silent overwrite). PPGA #18: the gated
        row start (`ppg_prettest_start` — the #15-starter pattern; idempotent)
        rides first inside the submit route, so the response row the submit
        function UPDATEs exists. The hidden language field records the taken
        language with the row (ADR-0002) — the DATABASE re-validates th|en.
        #83: the form now WRAPS the item list so every `item_<n>` control is
        submitted; the route's `item_` filter and the server-side answer key
        already speak the same names. #54's `data-ppg-*` attrs and the
        `^[A-D]$` contract are unchanged. */}
      {hideForm ? null : (
      <div className="ppg-sc-panel">
        <form
          data-ppg-pretest-form="prettest"
          data-ppg-pretest-submit="true"
          aria-label={t('submitLabel')}
          method="POST"
          action="/api/prettest/submit"
        >
          <InstrumentProgress total={items.length} template={t('answeredCount')} />
          <PreTestItems
            items={items}
            locale={locale}
            questionTag={(n) => t('questionTag', { n: String(n) })}
            itemProgress={(n, total) => t('itemProgress', { n: String(n), total: String(total) })}
            answerForQuestion={(n) => t('answerForQuestion', { n: String(n) })}
          />
          {state.status === 'empty' ? <p className="ppg-state-line">{t('states.itemsEmpty')}</p> : null}
          {state.status === 'error' ? <p className="ppg-state-line">{t('states.itemsError')}</p> : null}
          {state.status === 'denied' ? <p className="ppg-state-line">{t('states.denied')}</p> : null}
          {state.status === 'unauthorized' ? <p className="ppg-state-line">{t('states.unauthorized')}</p> : null}
          {state.status === 'not-configured' ? <p className="ppg-state-line">{t('states.notConfigured')}</p> : null}
          <input name="language" defaultValue="th" hidden={true} />
          <div className="ppg-sc-cta-row">
            <button className="ppg-button" type="submit">{t('submitLabel')}</button>
          </div>
        </form>
      </div>
      )}
      {gateOpen ? (
        <>
          {/* Phase 0 LEARN-01: these destinations redirect back to /pre-test
            while the gate is closed, so they only render once the gate is
            actually open (submitted or admin override). */}
          <p>
            <Link className="ppg-link" href="/course">{t('linkCourse')}</Link>
          </p>
          <p>
            <Link className="ppg-link" href="/content">{t('linkContent')}</Link>
          </p>
        </>
      ) : null}
      <p>
        <Link className="ppg-link" href="/">{t('linkDashboard')}</Link>
      </p>
    </section>
  )
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('metadata')
  return {
    title: t('pages.preTest.title'),
    description: t('pages.preTest.description'),
  }
}

export default async function PreTestPage() {
  const t = await getTranslations('pretest')
  const locale = await getLocale()
  // Both reads are independent; one round-trip wave instead of two.
  const [gate, items] = await Promise.all([readGateViaTable(), readItemsViaTable()])
  // Show the form only when the gate is open for this learner and the test is
  // not yet submitted (the Survey's pattern: a closed/failed gate never shows
  // a live form).
  const gateReady =
    gate.status === 'ok' &&
    Boolean(gate.consent || gate.override) &&
    !gate.submitted
  return (
    <Suspense fallback={<div>{t('fallbackSuspense')}</div>}>
      <div className="ppg-page-wrap">
        <GateStatus state={gate} />
        <PreTestForm
          locale={locale}
          state={items}
          hideForm={!gateReady}
          gateOpen={gate.status === 'ok' && Boolean(gate.submitted || gate.override)}
        />
      </div>
    </Suspense>
  )
}
