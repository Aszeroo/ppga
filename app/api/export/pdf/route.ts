import { NextRequest, NextResponse } from 'next/server'

import { jsonNoStore } from '../../../../lib/apiResponse'
import { logUpstreamError } from '../../../../lib/apiErrors'
import { rejectExportCrossOrigin } from '../../../../lib/authGuard'
import { exportStamp } from '../../../../lib/sup/exportFormat'
import { runPdfSummaryViaRpc } from '../../../../lib/sup/pdfSummary'
import { callerRoleGate, gateStateResponse } from '../../../../lib/sup/roleGate'
import { renderSummaryPdf } from '../../../../lib/pdf/summaryReport'

/**
 * Ticket #17 PDF summary report: the audited DOWNLOAD — `GET` runs
 * `ppg_pdf_summary()` (teacher/admin gate → every statistic → one audit
 * INSERT, all inside the same DB call) and streams a printable bilingual
 * PDF (Thai + English labels on every line, Mitr embedded so Thai glyphs
 * really render, black-on-white contrast, per-page footers + automatic
 * pagination).
 *
 * A learner smuggling the URL gets 403 + `permission_denied` from the
 * function's own gate (bytes never stream, no audit event for a denied
 * smuggle); the empty cohort downloads GRACEFULLY (every count 0, every
 * mean an em dash — never a NaN) and the run is STILL audit-logged. No
 * statistics live in this layer: the numbers are the database's, rendered
 * verbatim. `force-dynamic`: a download never pre-renders.
 */
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const crossOrigin = rejectExportCrossOrigin(req)
  if (crossOrigin) return crossOrigin

  const gate = await callerRoleGate('staff')
  const denied = gateStateResponse(gate)
  if (denied) return denied

  const state = await runPdfSummaryViaRpc()

  if (state.status !== 'ok' || !state.stats) {
    // SEC-06: never return `status: 'ok'` alongside a 500 when the RPC said
    // ok but carried no usable stats — the JSON body must match the HTTP state.
    const bodyStatus = state.status === 'ok' ? 'error' : state.status
    const http =
      bodyStatus === 'denied'
        ? 403
        : bodyStatus === 'unauthorized'
          ? 401
          : bodyStatus === 'not-configured'
            ? 503
            : 500
    return jsonNoStore(
      {
        status: bodyStatus,
        detail: state.detail ?? (bodyStatus === 'error' ? 'error' : bodyStatus),
      },
      { status: http },
    )
  }

  let pdf: Uint8Array
  try {
    pdf = await renderSummaryPdf(state.stats)
  } catch (e) {
    logUpstreamError('export pdf render', e instanceof Error ? e.message : 'render failed')
    return jsonNoStore({ status: 'error', detail: 'error' }, { status: 500 })
  }

  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="ppga-summary-report-${exportStamp()}.pdf"`,
      'X-Participant-Count': String(state.stats.participant_count),
      'Cache-Control': 'no-store',
    },
  })
}
