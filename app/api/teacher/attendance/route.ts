import { NextRequest } from 'next/server'

import { rejectCrossOrigin } from '../../../../lib/authGuard'
import { jsonNoStore } from '../../../../lib/apiResponse'
import {
  attendanceErrorMessageKey,
  attendanceRequestSchema,
  toAttendancePayload,
  type AttendanceErrorCode,
} from '../../../../lib/attendance'
import { staffGate } from '../../../../lib/sup/studentAdmin'
import {
  createAttendanceSession,
  saveAttendance,
  type AttendanceMutationResult,
} from '../../../../lib/sup/attendance'
import thMessages from '../../../../messages/th.json'

/**
 * PPGA #141 teacher attendance route: create a session or save one roster.
 *
 * The caller's role comes from their own PROFILE through the session JWT
 * (`staffGate`), never the body. The database RPCs check the same thing
 * again (JWT role + profile row) and refuse any target that is not a
 * `learner`. A foreign Origin is rejected before anything else.
 *
 * Validation failures (malformed payloads, unreal calendar dates, duplicate
 * learner rows, locked behaviour points) return HTTP 400 with Thai copy from
 * the message bundle; raw database errors never reach the client.
 */
export const dynamic = 'force-dynamic'

type IssueShape = { path: readonly PropertyKey[]; message: string }

function errorCopy(code: AttendanceErrorCode): string {
  const errors = (thMessages as {
    attendance?: { errors?: Record<string, string> }
  }).attendance?.errors
  const key = attendanceErrorMessageKey(code).replace(/^errors\./, '')
  return errors?.[key] ?? errors?.generic ?? ''
}

function validationResponse(code: AttendanceErrorCode) {
  return jsonNoStore(
    { ok: false, code, detail: errorCopy(code) },
    { status: 400 },
  )
}

function validationErrorCode(issues: readonly IssueShape[]): AttendanceErrorCode {
  if (issues.some((issue) => issue.message === 'rows_required')) return 'rows_required'
  if (issues.some((issue) => issue.message === 'duplicate_learner')) return 'duplicate_learner'
  if (issues.some((issue) => issue.path[0] === 'session_date' || issue.message === 'invalid_date')) {
    return 'invalid_date'
  }
  if (issues.some((issue) => issue.path[0] === 'module_key')) return 'module_required'
  return 'invalid_input'
}

function mutationResponse(result: AttendanceMutationResult) {
  if (result.ok) return jsonNoStore(result, { status: 200 })
  const status = result.status ?? 500
  const code: AttendanceErrorCode =
    result.code ??
    (status === 401
      ? 'unauthorized'
      : status === 403
        ? 'forbidden'
        : status === 400
          ? 'invalid_input'
          : 'server_error')
  return jsonNoStore({ ok: false, code, detail: errorCopy(code) }, { status })
}

export async function POST(req: NextRequest) {
  const crossOrigin = rejectCrossOrigin(req)
  if (crossOrigin) return crossOrigin

  const body = await req.json().catch(() => ({}) as never)
  const parsed = attendanceRequestSchema.safeParse(body)
  if (!parsed.success) {
    return validationResponse(validationErrorCode(parsed.error.issues))
  }

  const gate = await staffGate()
  if (gate.kind !== 'ok') {
    const code: AttendanceErrorCode =
      gate.kind === 'unauthorized'
        ? 'unauthorized'
        : gate.kind === 'not-configured'
          ? 'not_configured'
          : 'forbidden'
    return jsonNoStore(
      { ok: false, code, detail: errorCopy(code) },
      { status: gate.kind === 'unauthorized' ? 401 : gate.kind === 'not-configured' ? 503 : 403 },
    )
  }

  if (parsed.data.action === 'create') {
    const result = await createAttendanceSession({
      session_date: parsed.data.session_date,
      module_key: parsed.data.module_key,
      label_th: parsed.data.label_th,
      label_en: parsed.data.label_en,
    })
    return mutationResponse(result)
  }

  const result = await saveAttendance({
    session_id: parsed.data.session_id,
    rows: toAttendancePayload(
      parsed.data.rows.map((row) => ({
        learnerId: row.learner_id,
        present: row.present,
        earlyBird: row.early_bird,
        earlySubmission: row.early_submission,
        behaviorPoints: row.behavior_points,
        awarded: { present: false, early: false, earlySubmission: false, behavior: 0 },
      })),
    ),
  })
  return mutationResponse(result)
}
