import type { Metadata } from 'next'
import { Suspense } from 'react'

import { getTranslations } from 'next-intl/server'
import { Link } from '../../../../lib/i18n/routing'

import { readAuditViaTable, type AuditState } from '../../../../lib/sup/admin'
import {
  AUDIT_FETCH_LIMITS,
  AUDIT_KNOWN_ACTIONS,
  auditActionKey,
  auditDetailEntries,
  auditTargetTypeKey,
  auditTargetValueKey,
  filterAuditEvents,
  formatAuditTime,
  paginateAuditEvents,
  parseAuditQuery,
  type AuditQuery,
} from '../../../../lib/auditView'

/**
 * Admin audit stream (ADMIN-06 rebuild): the console's append-only event
 * stream, latest first, still read through `readAuditViaTable` under the
 * admin's own session JWT (the RPC's gate + RLS stay the authority). The
 * view now:
 * - maps action/field/value names to Thai copy via `admin.audit.*` keys
 *   (`lib/auditView.ts` is pure and unit-tested);
 * - formats every timestamp in Asia/Bangkok (Thai Buddhist calendar);
 * - renders details as a readable definition list instead of raw JSON;
 * - puts the table in a labelled, horizontally scrollable region with a
 *   minimum width so 320/390px screens scroll the table instead of wrapping
 *   into 44,000px tall rows;
 * - supports GET filters (`action`, `date` in Bangkok calendar, latest
 *   `limit`) and pagination over the fetched window (the RPC takes only a
 *   limit; filtering/paging happens app-side without a migration);
 * - keeps every existing state copy and the admin-only users link.
 * `force-dynamic` because the page reads the audit stream with the request's
 * session JWT — never a build-time snapshot.
 */
export const dynamic = 'force-dynamic'

type AuditEvent = NonNullable<AuditState['events']>[0]

interface AuditHiddenParams {
  query: AuditQuery
}

function HiddenQueryParams({ query }: AuditHiddenParams) {
  return (
    <>
      {query.action ? <input type="hidden" name="action" value={query.action} /> : null}
      {query.date ? <input type="hidden" name="date" value={query.date} /> : null}
      <input type="hidden" name="limit" value={String(query.limit)} />
    </>
  )
}

function PaginationControl({
  query,
  page,
  label,
}: {
  query: AuditQuery
  page: number
  label: string
}) {
  return (
    <form method="get" action="/admin/audit" className="ppg-audit-page-form">
      <HiddenQueryParams query={query} />
      <input type="hidden" name="page" value={String(page)} />
      <button type="submit" className="ppg-btn-secondary">{label}</button>
    </form>
  )
}

// fallow-ignore-next-line complexity
async function AuditStream({ params }: { params: Record<string, string | string[] | undefined> }) {
  const t = await getTranslations('admin')
  const query = parseAuditQuery(params)
  const state = await readAuditViaTable(query.limit)
  const allEvents: AuditEvent[] = state.status === 'ok' ? state.events ?? [] : []
  const filtered = filterAuditEvents(allEvents, query)
  const pagination = paginateAuditEvents(filtered, query.page)
  const limitOptions = (AUDIT_FETCH_LIMITS as readonly number[]).includes(query.limit)
    ? [...AUDIT_FETCH_LIMITS]
    : [...AUDIT_FETCH_LIMITS, query.limit].sort((a, b) => a - b)

  const actionLabel = (action: string): string => {
    const key = auditActionKey(action)
    return key ? t(key) : t('audit.unknownAction')
  }
  const targetTypeLabel = (targetType: string): string => {
    const key = auditTargetTypeKey(targetType)
    return key ? t(key) : t('audit.unknownTarget')
  }
  const targetIdLabel = (targetType: string, targetId: string): string => {
    const key = auditTargetValueKey(targetId)
    if (key) return t(key)
    if (targetType === 'auth' && targetId.length > 10) return `${targetId.slice(0, 8)}\u2026`
    return targetId
  }

  return (
    <div className="ppg-page-wrap">
      <div className="ppg-work-head">
        <h1 className="ppg-heading ppg-heading-text ppg-work-head-title">{t('audit.title')}</h1>
        <p className="ppg-work-head-sub">{t('audit.sub')}</p>
      </div>

      <section aria-label={t('audit.stream')} className="ppg-work-card">
        <form
          method="get"
          action="/admin/audit"
          className="ppg-work-form ppg-audit-filters"
          aria-label={t('audit.filtersLabel')}
          data-ppg-audit-filters="true"
        >
          <div className="ppg-audit-filter-field">
            <label className="ppg-field-label" htmlFor="audit_action">{t('audit.actionLabel')}</label>
            <select className="ppg-input" id="audit_action" name="action" defaultValue={query.action ?? ''}>
              <option value="">{t('audit.allActions')}</option>
              {AUDIT_KNOWN_ACTIONS.map((action) => (
                <option value={action} key={action}>{actionLabel(action)}</option>
              ))}
            </select>
          </div>
          <div className="ppg-audit-filter-field">
            <label className="ppg-field-label" htmlFor="audit_date">{t('audit.dateLabel')}</label>
            <input
              className="ppg-input"
              id="audit_date"
              name="date"
              type="date"
              defaultValue={query.date ?? ''}
            />
          </div>
          <div className="ppg-audit-filter-field">
            <label className="ppg-field-label" htmlFor="audit_limit">{t('audit.limitLabel')}</label>
            <select className="ppg-input" id="audit_limit" name="limit" defaultValue={String(query.limit)}>
              {limitOptions.map((limit) => (
                <option value={limit} key={limit}>{limit}</option>
              ))}
            </select>
          </div>
          <div className="ppg-audit-filter-actions">
            <button type="submit" className="ppg-btn-secondary">{t('audit.apply')}</button>
            <Link className="ppg-link" href="/admin/audit">{t('audit.reset')}</Link>
          </div>
        </form>

        {state.status === 'ok' && pagination.total > 0 ? (
          <>
            <p className="ppg-state-line" data-ppg-audit-count="true">
              {t('audit.resultCount', { total: pagination.total })}
            </p>
            <div
              className="ppg-table-wrap ppg-audit-table-wrap"
              tabIndex={0}
              role="region"
              aria-label={t('audit.tableLabel')}
            >
              <table className="ppg-table ppg-audit-table">
                <thead>
                  <tr>
                    <th scope="col">{t('audit.colTime')}</th>
                    <th scope="col">{t('audit.colAction')}</th>
                    <th scope="col">{t('audit.colTarget')}</th>
                    <th scope="col">{t('audit.colDetails')}</th>
                  </tr>
                </thead>
                <tbody>
                  {pagination.items.map((event: AuditEvent) => {
                    const entries = auditDetailEntries(event.details)
                    return (
                      <tr key={event.id} data-ppg-audit-action={event.action}>
                        <td className="ppg-audit-time">
                          <time dateTime={event.created_at}>{formatAuditTime(event.created_at)}</time>
                        </td>
                        <td className="ppg-audit-action">{actionLabel(event.action)}</td>
                        <td className="ppg-audit-target">
                          <span className="ppg-audit-target-type">{targetTypeLabel(event.target_type)}</span>{' '}
                          <span className="ppg-audit-target-id">{targetIdLabel(event.target_type, event.target_id)}</span>
                        </td>
                        <td className="ppg-audit-detail-cell">
                          {entries.length > 0 ? (
                            <dl className="ppg-audit-details">
                              {entries.map((entry) => (
                                <div className="ppg-audit-detail-row" key={entry.key}>
                                  <dt>{entry.labelKey ? t(entry.labelKey) : entry.key}</dt>
                                  <dd>{entry.valueKey ? t(entry.valueKey) : entry.rawValue || '—'}</dd>
                                </div>
                              ))}
                            </dl>
                          ) : (
                            <span className="ppg-state-line">{t('audit.detailsEmpty')}</span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <nav aria-label={t('audit.paginationLabel')} className="ppg-audit-pagination">
              <p className="ppg-state-line" role="status" data-ppg-audit-page="true">
                {t('audit.pageStatus', {
                  page: pagination.page,
                  totalPages: pagination.totalPages,
                  total: pagination.total,
                })}
              </p>
              <div className="ppg-audit-page-actions">
                {pagination.page > 1 ? (
                  <PaginationControl query={query} page={pagination.page - 1} label={t('audit.prev')} />
                ) : (
                  <button type="button" className="ppg-btn-secondary" disabled>{t('audit.prev')}</button>
                )}
                {pagination.page < pagination.totalPages ? (
                  <PaginationControl query={query} page={pagination.page + 1} label={t('audit.next')} />
                ) : (
                  <button type="button" className="ppg-btn-secondary" disabled>{t('audit.next')}</button>
                )}
              </div>
            </nav>
          </>
        ) : null}
        {state.status === 'empty' ? (
          <p className="ppg-state-line" role="status">{t('errors.empty')}</p>
        ) : null}
        {state.status === 'ok' && pagination.total === 0 ? (
          <p className="ppg-state-line" role="status">{t('audit.emptyFiltered')}</p>
        ) : null}
        {state.status === 'error' ? <p className="ppg-state-line" role="alert">{t('errors.error')}</p> : null}
        {state.status === 'denied' ? <p className="ppg-state-line" role="alert">{t('errors.denied')}</p> : null}
        {state.status === 'unauthorized' ? <p className="ppg-state-line" role="alert">{t('errors.unauthorized')}</p> : null}
        {state.status === 'not-configured' ? <p className="ppg-state-line" role="alert">{t('errors.notConfigured')}</p> : null}
        <p>
          <Link className="ppg-link" href="/admin/users">{t('audit.linkUsers')}</Link>
        </p>
      </section>
    </div>
  )
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('metadata')
  return {
    title: t('pages.adminAudit.title'),
    description: t('pages.adminAudit.description'),
  }
}

export default async function AdminAuditPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  const t = await getTranslations('admin')
  const params = searchParams ? await searchParams : {}
  return (
    <Suspense fallback={<div>{t('fallbackSuspense')}</div>}>
      <AuditStream params={params} />
    </Suspense>
  )
}
