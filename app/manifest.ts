import type { MetadataRoute } from 'next'

/**
 * PERF-01: a real web-app manifest (Thai name/lang, standalone display) that
 * reuses the app icon and the shipped V3 asset set.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "PPGA \u2014 \u0e2b\u0e25\u0e31\u0e01\u0e2a\u0e39\u0e15\u0e23\u0e01\u0e32\u0e23\u0e19\u0e33\u0e40\u0e2a\u0e19\u0e2d (21910-2006)",
    short_name: 'PPGA',
    description: "\u0e2b\u0e25\u0e31\u0e01\u0e2a\u0e39\u0e15\u0e23 CAI \u0e41\u0e1a\u0e1a\u0e40\u0e01\u0e21\u0e2a\u0e33\u0e2b\u0e23\u0e31\u0e1a\u0e27\u0e34\u0e0a\u0e32\u0e01\u0e32\u0e23\u0e19\u0e33\u0e40\u0e2a\u0e19\u0e2d (Presentation Program) \u0e40\u0e23\u0e35\u0e22\u0e19\u0e1c\u0e48\u0e32\u0e19\u0e40\u0e01\u0e49\u0e32\u0e1a\u0e17 \u0e42\u0e14\u0e22\u0e43\u0e0a\u0e49 PowerPoint \u0e40\u0e1b\u0e47\u0e19\u0e15\u0e31\u0e27\u0e2d\u0e22\u0e48\u0e32\u0e07\u0e2b\u0e25\u0e31\u0e01",
    lang: 'th',
    dir: 'ltr',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#eef1f6',
    theme_color: '#141225',
    icons: [
      {
        src: '/icon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'any',
      },
      {
        src: '/assets/v3-icons/xp-star.png',
        sizes: '96x96',
        type: 'image/png',
        purpose: 'any',
      },
    ],
  }
}
