/**
 * SEC-06 security headers shared by `next.config.ts` (every response through
 * the global `headers()` catch-all) and `middleware.ts` (early redirects,
 * rewrites, and the revoked-session 401 JSON). Pure so unit tests can import
 * it without Next.
 */
export const SUPABASE_IMG_WILDCARD = 'https://*.supabase.co'

type EnvLike = Record<string, string | undefined>

/** Derive the Supabase project origin from NEXT_PUBLIC_SUP_URL when set. */
export function supabaseOriginFromEnv(env: EnvLike = process.env): string | null {
  const raw = env.NEXT_PUBLIC_SUP_URL
  if (!raw) return null
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    return parsed.origin
  } catch {
    return null
  }
}

export function buildContentSecurityPolicy(env: EnvLike = process.env): string {
  const imgSources = ["'self'", 'data:', 'blob:', SUPABASE_IMG_WILDCARD]
  const origin = supabaseOriginFromEnv(env)
  if (origin && !imgSources.includes(origin)) imgSources.push(origin)
  // Next.js dev mode needs eval for source maps/HMR and a WebSocket for the
  // dev server; production keeps the strict directives below unchanged.
  const isDevelopment = env.NODE_ENV === 'development'
  const scriptSrc = isDevelopment
    ? "'self' 'unsafe-inline' 'unsafe-eval'"
    : "'self' 'unsafe-inline'"
  const connectSrc = isDevelopment ? "'self' ws: wss:" : "'self'"
  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src ${imgSources.join(' ')}`,
    `connect-src ${connectSrc}`,
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
}

export const PERMISSIONS_POLICY =
  'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()'

export function securityHeaders(env: EnvLike = process.env): Record<string, string> {
  return {
    'Content-Security-Policy': buildContentSecurityPolicy(env),
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': PERMISSIONS_POLICY,
  }
}

export function applySecurityHeaders<T extends { headers: Headers }>(
  res: T,
  env: EnvLike = process.env,
): T {
  for (const [key, value] of Object.entries(securityHeaders(env))) {
    res.headers.set(key, value)
  }
  return res
}
