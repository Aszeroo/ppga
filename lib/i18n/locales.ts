/**
 * The platform is Thai-only. The routing and the request config share this
 * single locale; there is no language switch and no English route.
 */
export const locales = ['th'] as const
export type Locale = 'th'
