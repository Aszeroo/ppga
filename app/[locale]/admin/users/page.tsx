import type { Metadata } from 'next'
import { Suspense } from 'react'

import { getTranslations } from 'next-intl/server'

import { listUsersViaRpcAll, type UsersState } from '../../../../lib/sup/admin'
import { UsersConsole } from './UsersConsole'

/**
 * ADMIN-02 / ADMIN-03 / ADMIN-04 admin users page: the server entry point
 * reads EVERY profile page through the admin-only RPC loop (so 29 learners are
 * all reachable, never silently capped at 20) and hands the roster to the
 * client console for search, role filter, pagination, UUID copy/pickers, and
 * the in-console role/consent/override forms. `force-dynamic` because the
 * page reads the roster through the RPC with the request's session JWT;
 * `next build` must never pre-render someone else's roster. The admin subtree
 * layout + the RPC's own gate/RLS stay the security authority.
 */
export const dynamic = 'force-dynamic'

const FORM_ACTIONS = {
  role: '/api/admin/role',
  consent: '/api/admin/consent',
  override: '/api/admin/override',
} as const

async function UsersContent() {
  const t = await getTranslations('admin')
  const state: UsersState = await listUsersViaRpcAll()
  const users = state.rows ?? []

  return (
    <div className="ppg-page-wrap">
      <div className="ppg-work-head">
        <h1 className="ppg-heading ppg-heading-text ppg-work-head-title">
          {t('users.title')}
        </h1>
        <p className="ppg-work-head-sub">{t('users.sub')}</p>
      </div>
      {state.status === 'ok' ? (
        <UsersConsole
          users={users}
          roleAction={FORM_ACTIONS.role}
          consentAction={FORM_ACTIONS.consent}
          overrideAction={FORM_ACTIONS.override}
        />
      ) : null}
      {state.status === 'empty' ? (
        <>
          <p className="ppg-state-line" role="status">
            {t('errors.empty')}
          </p>
          <UsersConsole
            users={[]}
            roleAction={FORM_ACTIONS.role}
            consentAction={FORM_ACTIONS.consent}
            overrideAction={FORM_ACTIONS.override}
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
    title: t('pages.adminUsers.title'),
    description: t('pages.adminUsers.description'),
  }
}

export default async function AdminUsersPage() {
  const t = await getTranslations('admin')
  return (
    <Suspense fallback={<div>{t('fallbackSuspense')}</div>}>
      <UsersContent />
    </Suspense>
  )
}
