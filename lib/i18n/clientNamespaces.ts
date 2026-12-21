/**
 * PERF-01: the client i18n payload is scoped per route.
 *
 * Only a handful of surfaces render a Client Component that calls
 * `useTranslations`, so the locale layout only ships those namespaces to the
 * browser. The mapping is pure string logic (the same pattern as
 * `lib/shellFrame.ts`): the layout resolves the request suffix from
 * `x-ppga-path`, asks this module for the namespaces, and filters the message
 * bundle BEFORE it crosses the client boundary.
 *
 * Unknown suffixes fall back to the full pre-PERF-01 list so a new route can
 * never leak raw message keys to the browser. Add the route to this mapping
 * (and its `test/unit/clientNamespaces.test.ts` case) when adding a client
 * surface.
 */

/** The full client namespace list kept as the conservative fallback. */
export const FULL_CLIENT_MESSAGE_NAMESPACES = [
  'gallery',
  'review',
  'login',
  'logout',
  'changePassword',
  'admin',
  'studentAdmin',
  'nav',
  'shell',
  'course',
  'challenge',
  'lessonPlayer',
  'slides',
  'attendance',
  'teacherProgress',
] as const

export type ClientMessageNamespace = (typeof FULL_CLIENT_MESSAGE_NAMESPACES)[number]

const EMPTY: readonly ClientMessageNamespace[] = []

const FULL: readonly ClientMessageNamespace[] = FULL_CLIENT_MESSAGE_NAMESPACES

const COURSE_NAMED_SUBROUTES = new Set(['mission', 'practical', 'review'])
const ADMIN_CONSOLE_ROUTES = new Set(['users', 'provisioning', 'publication'])
const ADMIN_EMPTY_ROUTES = new Set(['audit', 'export'])
const EMPTY_CLIENT_ROUTES = new Set([
  'pre-test',
  'post-test',
  'survey',
  'profile',
  'leaderboard',
  'content',
  'health',
])

/**
 * Map a pathname suffix (the path AFTER the locale prefix: `''` for the root,
 * `login`, `course/module-01`, ...) to the client message namespaces that
 * route's Client Components call `useTranslations` with.
 */
export function clientNamespacesForSuffix(rawSuffix: string): readonly ClientMessageNamespace[] {
  const suffix = rawSuffix.replace(/^\/+|\/+$/g, '')
  if (suffix === '') return ['gallery']

  if (suffix === 'login') return ['login', 'shell']
  if (suffix === 'logout') return ['logout', 'shell']
  if (suffix === 'change-password') return ['changePassword', 'nav']
  if (suffix === 'gallery') return ['gallery', 'nav', 'shell', 'course', 'challenge']
  if (suffix === 'badges') return ['gallery']
  if (EMPTY_CLIENT_ROUTES.has(suffix)) return EMPTY

  const parts = suffix.split('/')

  if (parts[0] === 'course') {
    // `/course` — the stage map (ProgressBar).
    if (parts.length === 1) return ['gallery']
    // `/course/<module>` — chapter overview (SlideGallery) or lesson list (Card).
    if (parts.length === 2) return ['gallery', 'slides']
    if (parts.length === 3) {
      if (COURSE_NAMED_SUBROUTES.has(parts[2])) return ['gallery']
      if (parts[2] === 'chapter-test') return EMPTY
      // `/course/<module>/<lesson>` — the guided reader (LessonPlayer + ProgressBar).
      return ['gallery', 'lessonPlayer']
    }
    // `/course/<module>/chapter-test/<phase>` — Badge/StatusPill only (no hooks).
    if (parts.length === 4 && parts[2] === 'chapter-test') return EMPTY
    return FULL
  }

  if (parts[0] === 'admin' && parts.length === 2) {
    if (ADMIN_CONSOLE_ROUTES.has(parts[1])) return ['admin']
    if (ADMIN_EMPTY_ROUTES.has(parts[1])) return EMPTY
  }

  if (parts[0] === 'teacher') {
    if (parts.length === 2 && parts[1] === 'progress') return ['teacherProgress']
    if (parts.length === 2 && parts[1] === 'attendance') return ['attendance']
    if (parts.length === 2 && parts[1] === 'students') return ['studentAdmin', 'admin']
    if (parts.length === 2 && parts[1] === 'review') return ['teacherProgress']
    if (parts.length === 3 && parts[1] === 'review') return ['review']
  }

  return FULL
}
