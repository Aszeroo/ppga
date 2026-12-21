import type { Metadata } from 'next'
import { Suspense } from 'react'

import { getTranslations } from 'next-intl/server'

import { readPublicationCatalogViaRpc } from '../../../../lib/sup/curriculum'
import { PublicationConsole } from './PublicationConsole'

/**
 * ADMIN-03 / ADMIN-04 publication console page: reads every module/chapter
 * (including the soft-archived legacy rows) plus its lessons through the
 * session-JWT server lib and hands them to the client console. Every row
 * shows its exact key + Thai state, grouped by active course vs legacy
 * course, and the toggle form keeps its original ids/markers/route while
 * accepting chapter and lesson keys with inline Thai validation/feedback.
 * `force-dynamic` because the page reads the catalog with the request's
 * session JWT; `next build` must never pre-render someone else's console.
 */
export const dynamic = 'force-dynamic'

async function PublicationContent() {
  const t = await getTranslations('admin')
  const state = await readPublicationCatalogViaRpc()
  return (
    <div className="ppg-page-wrap">
      <div className="ppg-work-head">
        <h1 className="ppg-heading ppg-heading-text ppg-work-head-title">
          {t('publication.title')}
        </h1>
        <p className="ppg-work-head-sub">{t('publication.sub')}</p>
      </div>
      {state.status === 'ok' || state.status === 'empty' ? (
        <>
          {state.status === 'empty' ? (
            <p className="ppg-state-line" role="status">
              {t('errors.empty')}
            </p>
          ) : null}
          <PublicationConsole
            modules={state.modules ?? []}
            action="/api/curriculum/publication"
          />
        </>
      ) : null}
      {state.status === 'error' ? (
        <p className="ppg-state-line" role="alert">
          {t('errors.error')}
        </p>
      ) : null}
      {state.status === 'denied' ? (
        <p className="ppg-state-line" role="alert">
          {t('errors.denied')}
        </p>
      ) : null}
      {state.status === 'unauthorized' ? (
        <p className="ppg-state-line" role="alert">
          {t('errors.unauthorized')}
        </p>
      ) : null}
      {state.status === 'not-configured' ? (
        <p className="ppg-state-line" role="alert">
          {t('errors.notConfigured')}
        </p>
      ) : null}
    </div>
  )
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('metadata')
  return {
    title: t('pages.adminPublication.title'),
    description: t('pages.adminPublication.description'),
  }
}

export default async function AdminPublicationPage() {
  const t = await getTranslations('admin')
  return (
    <Suspense fallback={<div>{t('fallbackSuspense')}</div>}>
      <PublicationContent />
    </Suspense>
  )
}
