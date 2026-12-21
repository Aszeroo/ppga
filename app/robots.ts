import type { MetadataRoute } from 'next'

const SITE_URL = 'https://ppga.vercel.app'

/**
 * PERF-01: the app is a signed-in course surface. `/login` is the only public
 * page; the authenticated routes and the API stay out of crawlers.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: ['/', '/login'],
      disallow: [
        '/api/',
        '/course',
        '/admin',
        '/teacher',
        '/profile',
        '/change-password',
        '/logout',
        '/pre-test',
        '/post-test',
        '/survey',
        '/content',
        '/health',
        '/leaderboard',
        '/badges',
        '/gallery',
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  }
}
