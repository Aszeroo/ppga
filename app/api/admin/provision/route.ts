import { NextRequest } from 'next/server'
import { rejectCrossOrigin } from '../../../../lib/authGuard'
import { jsonNoStore } from '../../../../lib/apiResponse'

import {
  existingHandles,
  genTempPassword,
  parseRoster,
  provisionGate,
  provisionFinalizeViaRpc,
  createUserViaAdminApi,
  provisionLineSchema,
  type ProvisionState,
} from '../../../../lib/sup/provision'

/**
 * Ticket #7 provisioning route: a pasted roster (one learner per line:
 * student ID + name) or a single-add form. The lines that survive validation
 * create real accounts through the Supabase Auth ADMIN API (`createUser`) —
 * the ONE legitimate service-role use, server-side only (see lib/sup/provision
 * 's header) — with a synthetic email (the #3 handle scheme) and a one-time
 * temp password. Every line (created/duplicate/malformed) then rides the
 * `ppg_provision_finalize` RPC under the CALLER's JWT — Teacher/Admin provision
 * (#7's story); a learner smuggles the POST as `permission_denied` (the gate
 * above denies BEFORE any create, so no account is ever half-made by a
 * learner's smuggle), never a silently-0-row audit.
 *
 * `force-dive` so `next build` never pre-render this POST. The response carries
 * the printable bilingual handout list (student ID + the one-time temp password
 * per created line) + the per-line results report (`created|duplicate|
 * malformed`) — the passwords ride the response body (the UI's handout) only,
 * never the audit stream.
 */
export const dynamic = 'force-dynamic'

// fallow-ignore-next-line complexity
export async function POST(req: NextRequest) {
  // Ticket #63: reject a foreign Origin on every mutating handler.
  const crossOrigin = rejectCrossOrigin(req)
  if (crossOrigin) return crossOrigin

  const gate = await provisionGate()
  if (gate.kind === 'not-configured' || gate.kind === 'unauthorized' || gate.kind === 'denied') {
    // Gate before body parsing/validation: a denied/unauth caller cannot probe
    // the endpoint shape, and NO create/audit write ever happens.
    return jsonNoStore(
      {
        status: gate.kind,
        detail: gate.kind === 'denied' ? 'forbidden' : gate.kind,
      },
      { status: gate.kind === 'unauthorized' ? 401 : gate.kind === 'not-configured' ? 503 : 403 },
    )
  }

  const ct = req.headers.get('content-type') ?? ''
  let body: { roster?: unknown; student_id?: unknown; full_name?: unknown }
  if (ct.includes('application/json')) {
    const raw = await req.json().catch(() => null)
    body = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as typeof body) : {}
  } else {
    const form = await req.formData().catch(() => new FormData() as never)
    body = {
      roster: form.get('roster') ?? undefined,
      student_id: form.get('student_id') ?? undefined,
      full_name: form.get('full_name') ?? undefined,
    }
  }

  const rosterText = typeof body.roster === 'string' ? body.roster : undefined
  const singleId = typeof body.student_id === 'string' ? body.student_id : undefined
  const singleName = typeof body.full_name === 'string' ? body.full_name : undefined

  // The two entry points ride one route: a roster paste (`{ roster: "..." }`)
  // and a single-add form (`{ student_id, full_name }`). Type/shape guards
  // prevent a non-string body from crashing the route; the client maxLength is
  // mirrored server-side.
  const hasRoster = rosterText !== undefined && rosterText.trim() !== ''
  const hasSingle = singleId !== undefined || singleName !== undefined
  if (
    (rosterText !== undefined && rosterText.length > 8192) ||
    (hasSingle && (singleId === undefined || singleId.length > 50 || singleName === undefined || singleName.length > 80)) ||
    (!hasRoster && !hasSingle)
  ) {
    return jsonNoStore(
      { status: 'error', detail: 'invalid_input' },
      { status: 400 },
    )
  }
  if (rosterText !== undefined && rosterText.trim() === '' && !hasSingle) {
    return jsonNoStore({ status: 'empty', detail: 'empty', lines: [] } as ProvisionState)
  }

  const existing = new Set((await existingHandles()).map((handle) => handle.toLowerCase()))
  const lines = hasRoster && rosterText !== undefined
    ? parseRoster(rosterText)
    : (() => {
      const id = (singleId ?? '').trim().toLowerCase()
      const name = (singleName ?? '').trim()
      const parsed = provisionLineSchema.safeParse({
        student_id: id,
        full_name: name,
      })
      return parsed.success
        ? [{ student_id: parsed.data.student_id, full_name: parsed.data.full_name, result: 'created' as const }]
        : [{ student_id: id, full_name: name || id, result: 'malformed' as const }]
    })()

  // The duplicate check against EXISTING accounts: a handle that already has a
  // profile row (the teacher/admin's RLS-filtered read above) is a `duplicate`
  // line — the line is rejected, no create, no audit-write for the created
  // side, the audit still records the rejected line's result.
  const results: ProvisionState['lines'] = []
  for (const line of lines) {
    const isDuplicateAgainst = line.result !== 'malformed' && existing.has(line.student_id.toLowerCase())
    const verdict = line.result === 'malformed' ? 'malformed' : isDuplicateAgainst ? 'duplicate' : line.result

    if (verdict === 'malformed' || verdict === 'duplicate') {
      // Rejected line: no create. The audit write still happens (the report
      // stream proves every attempt) — the finalize RPC's null-target UPDATE is
      // a harmless 0-row UPDATE (no target given; gotrue never created anyone).
      await provisionFinalizeViaRpc(null, line.student_id, line.full_name, verdict)
      results.push({
        student_id: line.student_id,
        full_name: line.full_name,
        result: verdict as 'malformed' | 'duplicate',
      })
      continue
    }

    const temp = genTempPassword()
    const created = await createUserViaAdminApi(line.student_id, line.full_name, temp)
    if (!created.ok) {
      // A failed create is still an audited line outcome: record the rejected
      // attempt with a null target (no account exists to finalize).
      await provisionFinalizeViaRpc(null, line.student_id, line.full_name, 'malformed')
      results.push({ student_id: line.student_id, full_name: line.full_name, result: 'malformed' })
      continue
    }

    const finalize = await provisionFinalizeViaRpc(
      created.id ?? null,
      line.student_id,
      line.full_name,
      'created',
    )
    results.push({
      student_id: line.student_id,
      full_name: line.full_name,
      result: finalize.ok ? 'created' : 'malformed',
      // The handout: the one-time temp password is printed here — the same
      // string the account carries — so the teacher can hand it out on paper.
      temp_password: finalize.ok ? temp : undefined,
    })
  }

  const hasAny = results.length > 0
  return jsonNoStore({
    status: hasAny ? 'ok' : 'empty',
    detail: hasAny ? 'ok' : 'empty',
    lines: results,
  } as ProvisionState)
}
