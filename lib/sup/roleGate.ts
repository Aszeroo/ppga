import 'server-only'

import { NextResponse } from 'next/server'

import { roleSatisfiesAdminRequirement, type AdminPathRequirement } from '../adminAccess'
import { createSupaSessionClient } from './sessionClient'
import { jwtSubjectFromAccessToken } from '../sessionIdentity'
import { jsonNoStore } from '../apiResponse'
import { logUpstreamError } from '../apiErrors'

/**
 * Phase 0 task 9 (ADMIN-01): the explicit server-side role gate every
 * `/api/admin/*`, publication, and export handler runs BEFORE touching an RPC
 * (defense in depth — the database RPC gates stay authoritative and
 * unchanged). The caller's role is read from their OWN `ppg_profiles` row with
 * the request's session JWT, never from a body field or the unverified JWT
 * claim.
 */
export interface CallerRoleGate {
  kind: 'ok' | 'denied' | 'unauthorized' | 'not-configured'
  role?: 'learner' | 'teacher' | 'admin'
}

export async function callerRoleGate(requirement: AdminPathRequirement): Promise<CallerRoleGate> {
  const sup = await createSupaSessionClient()
  if (!sup) return { kind: 'not-configured' }

  const { data: session } = await sup.auth.getSession()
  const uid = jwtSubjectFromAccessToken(session.session?.access_token)
  if (!uid) return { kind: 'unauthorized' }

  const { data, error } = await sup
    .from('ppg_profiles')
    .select('role')
    .eq('id', uid)
    .limit(1)

  if (error) logUpstreamError('role gate profile read', error.message)
  if (error || !data || data.length === 0) return { kind: 'denied' }
  const role = data[0]?.role as string | undefined
  if (!roleSatisfiesAdminRequirement(role, requirement)) return { kind: 'denied' }
  return { kind: 'ok', role: role as CallerRoleGate['role'] }
}

/** Safe, stable detail token for a failed gate — never a raw RPC/SQL message. */
export function gateDetail(gate: CallerRoleGate): string {
  return gate.kind === 'denied' ? 'forbidden' : gate.kind
}

export function gateHttpStatus(gate: CallerRoleGate): number {
  return gate.kind === 'unauthorized' ? 401 : gate.kind === 'not-configured' ? 503 : 403
}

/** The consistent JSON denial for a failed gate (`ok:false` for the
 * mutation/form routes; the HTTP status names the state). */
export function gateFailureResponse(gate: CallerRoleGate): NextResponse | null {
  if (gate.kind === 'ok') return null
  return jsonNoStore(
    { ok: false, detail: gateDetail(gate) },
    { status: gateHttpStatus(gate) },
  )
}

/** The state-shaped denial for the GET/state routes (same `status`/`detail`
 * shape the read libs return), with HTTP status. */
export function gateStateResponse(gate: CallerRoleGate): NextResponse | null {
  if (gate.kind === 'ok') return null
  return jsonNoStore(
    { status: gate.kind === 'denied' ? 'denied' : gate.kind, detail: gateDetail(gate) },
    { status: gateHttpStatus(gate) },
  )
}
