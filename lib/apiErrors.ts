/**
 * SEC-06 upstream error sanitation helpers. Server modules keep the raw
 * Postgres/Supabase/Auth message in `console.error` and return only a stable
 * token to route JSON / UI state.
 */
export function rpcErrorToken(
  message: string | null | undefined,
  codes: readonly string[],
): string | null {
  const lower = (message ?? '').toLowerCase()
  for (const code of codes) {
    if (lower.includes(code.toLowerCase())) return code
  }
  if (
    lower.includes('permission_denied') ||
    lower.includes('denied_role') ||
    lower.includes('denied_caller') ||
    lower.includes('row-level security') ||
    lower.includes('permission denied')
  ) {
    return 'forbidden'
  }
  return null
}

/** Log the raw upstream detail server-side (never sent in a response body). */
export function logUpstreamError(scope: string, error: unknown): void {
  let message: string
  if (typeof error === 'string') {
    message = error
  } else if (error instanceof Error) {
    message = error.message
  } else {
    try {
      message = JSON.stringify(error)
    } catch {
      message = String(error)
    }
  }
  console.error(`[${scope}]`, message)
}
