import 'server-only'

import { type ReactNode } from 'react'

import { headers } from 'next/headers'

import { getTranslations } from 'next-intl/server'

import { Link } from '../../../lib/i18n/routing'
import { adminPathRequirement, canAccessAdminPath } from '../../../lib/adminAccess'
import { readOwnProfile } from '../../../lib/sup/profile'

/**
 * Phase 0 task 9 (ADMIN-01) / decision D4: the server-side role gate for the
 * whole `/admin/*` subtree. The parent `[locale]` layout only reads the role
 * for navigation; without this gate a learner/teacher received an HTTP 200
 * admin shell with every form visible (and the denied RPCs printed their raw
 * `permission_denied: ppg_admin_*` text).
 *
 * The gate runs BEFORE any child page renders: when the caller's profile role
 * cannot access the requested admin path, the layout returns the Thai denial
 * surface instead of `children`, so no admin page or RPC read runs at all.
 * The pathname rides the middleware's `x-ppga-path` request header (the same
 * channel the locale layout uses); a missing path fails closed. Decision D4:
 * `/admin/users`, `/admin/audit`, `/admin/publication` are admin-only;
 * `/admin/export` and `/admin/provisioning` also allow teachers, matching the
 * existing database RPC gates. The database remains the authority; this gate
 * removes privileged UI and raw errors from non-admin roles.
 */
export const dynamic = 'force-dynamic'

export default async function AdminLayout({ children }: Readonly<{ children: ReactNode }>) {
  const jar = await headers()
  const pathname = jar.get('x-ppga-path') ?? ''
  const requirement = adminPathRequirement(pathname)

  const profile = await readOwnProfile()
  const role = profile.status === 'ok' ? profile.row?.role : undefined

  if (!canAccessAdminPath(role, pathname)) {
    const t = await getTranslations('admin')
    const copy =
      profile.status === 'not-configured'
        ? t('gate.notConfigured')
        : profile.status === 'unauthorized'
          ? t('gate.unauthorized')
          : requirement === 'staff'
            ? t('gate.staffDenied')
            : t('gate.adminDenied')
    return (
      <section
        className="ppg-page-wrap"
        data-ppg-admin-state="denied"
        aria-labelledby="ppg-admin-denied-title"
      >
        <div className="ppg-work-head">
          <h1 id="ppg-admin-denied-title" className="ppg-heading ppg-heading-text ppg-work-head-title">
            {t('gate.title')}
          </h1>
        </div>
        <div className="ppg-work-card">
          <p className="ppg-card-text" role="alert">{copy}</p>
          <p>
            <Link className="ppg-link" href="/">{t('gate.backHome')}</Link>
          </p>
          <p>
            <Link className="ppg-link" href={role ? '/profile' : '/login'}>
              {role ? t('gate.backProfile') : t('gate.backLogin')}
            </Link>
          </p>
        </div>
      </section>
    )
  }

  return <>{children}</>
}
