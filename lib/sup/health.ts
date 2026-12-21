import 'server-only'

import { createSupabaseServerClient } from './server'
import { logUpstreamError } from '../apiErrors'

/** Connectivity status shape the health page and /api/health share. */
export interface HealthStatus {
  status: 'ok' | 'error' | 'not-configured'
  detail?: string
}

/**
 * Perform a real Postgres query through the Supabase server client against the
 * scaffold baseline table (`ppg_health`) and report connectivity with proper
 * loading / empty / error handling.
 */
export async function checkDatabaseConnectivity(): Promise<HealthStatus> {
  const supabase = createSupabaseServerClient()

  if (!supabase) {
    // ADMIN-06 (D3): the public /api/health payload stays minimal and never
    // leaks env-var names or raw column values (`ok`/`true`). The page maps
    // this status to Thai copy; operators read the status field.
    return { status: 'not-configured', detail: 'not-configured' }
  }

  const { data, error } = await supabase
    .from('ppg_health')
    .select('ok')
    .limit(1)

  if (error) {
    logUpstreamError('health connectivity', error.message)
    // Do not echo the raw Postgres/Supabase error text on a public endpoint.
    // Keep the stable `fetch failed` token for an unreachable host because
    // scripts/verify-production.sh matches it for its runbook hint.
    const unreachable = /fetch failed|ENOTFOUND|ECONNREFUSED|network/i.test(error.message)
    return { status: 'error', detail: unreachable ? 'fetch failed' : 'database_unreachable' }
  }

  if (!data || data.length === 0) {
    logUpstreamError('health connectivity', 'no health rows')
    return { status: 'error', detail: 'no rows' }
  }

  return { status: 'ok', detail: 'ok' }
}
