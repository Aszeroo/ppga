import type { MetadataRoute } from 'next'

const SITE_URL = 'https://ppga.vercel.app'

/**
 * PERF-01: only the public login screen is indexable (every other surface is
 * authenticated or gated).
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: `${SITE_URL}/login`,
      changeFrequency: 'monthly',
      priority: 1,
    },
  ]
}
