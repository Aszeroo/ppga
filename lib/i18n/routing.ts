import { createNavigation } from 'next-intl/navigation'
import { defineRouting } from 'next-intl/routing'

import { locales, type Locale } from './locales'

/**
 * Thai-only routing: public URLs carry no locale prefix (`/login`, `/course`).
 * The middleware rewrites them internally to the `/th` route segment; legacy
 * `/th/...` and `/en/...` links redirect to the prefixless route.
 */
export const routing = defineRouting({
  locales,
  defaultLocale: 'th' as Locale,
  localePrefix: { mode: 'never' },
  pathnames: {
    '/': '/',
    '/login': '/login',
    '/logout': '/logout',
    '/change-password': '/change-password',
    '/profile': '/profile',
    '/health': '/health',
    '/admin/users': '/admin/users',
    '/admin/audit': '/admin/audit',
    '/admin/provisioning': '/admin/provisioning',
    '/pre-test': '/pre-test',
    '/post-test': '/post-test',
    '/survey': '/survey',
    '/content': '/content',
    '/course': '/course',
    '/course/[moduleKey]': '/course/[moduleKey]',
    '/course/[moduleKey]/chapter-test/[phase]': '/course/[moduleKey]/chapter-test/[phase]',
    '/course/[moduleKey]/[lessonKey]': '/course/[moduleKey]/[lessonKey]',
    '/course/[moduleKey]/mission': '/course/[moduleKey]/mission',
    '/course/[moduleKey]/practical': '/course/[moduleKey]/practical',
    '/course/[moduleKey]/review': '/course/[moduleKey]/review',
    '/teacher/review': '/teacher/review',
    '/teacher/review/[submissionId]': '/teacher/review/[submissionId]',
    '/teacher/progress': '/teacher/progress',
    '/teacher/students': '/teacher/students',
    '/teacher/attendance': '/teacher/attendance',
    '/badges': '/badges',
    '/leaderboard': '/leaderboard',
    '/admin/publication': '/admin/publication',
    '/admin/export': '/admin/export',
  },
})

export const { Link, usePathname, useRouter } = createNavigation(routing)

/** Consumers of this module need the names too; re-export them. */
export { locales }
export type { Locale }

/** The exact `Link` href type (static pathname literals + the parameterized
 * descriptors) — components that take a route as a prop pin it here (#44:
 * `StageNode` receives the module route from the server page). */
export type AppHref = Parameters<typeof Link>[0]['href']