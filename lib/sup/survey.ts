import 'server-only'

import { createSupaSessionClient } from './sessionClient'
import { jwtSubjectFromAccessToken } from '../sessionIdentity'

import { z } from 'zod'

import { logUpstreamError, rpcErrorToken } from '../apiErrors'

/**
 * Ticket #15 Satisfaction-Survey server module: the close screen's state (is
 * the Survey unlocked by the learner's OWN submitted Post-Test? is the Survey
 * submitted?), the autosave the debounced save calls speak and the single
 * submit all run here on the request's user JWT. The DATABASE decides: a
 * learner whose Post-Test was never submitted reaches
 * `posttest_not_submitted`, never a silently-early Survey (ADR-0002); a
 * resubmission/tamper reaches the immutable trigger as `already_submitted`.
 * The Survey has NO score — satisfaction is not an assessment — and grants
 * NO XP, NO badge: a research instrument never rewards (ADR-0001). Missing
 * environment yields `not-configured` so the app shows the state, never
 * crashes.
 */
export const surveyFormSchema = z
  .object({
    // PPGA #18 (the live-browser finding): the `jsonb` params stay JSON
    // OBJECTS end to end — a `JSON.stringify` transform made PostgREST bind
    // a jsonb SCALAR string and the server-side reads died (see
    // lib/sup/prettest.ts for the full seam note).
    answers: z.record(z.string(), z.string()).optional(),
    autosave: z.record(z.string(), z.unknown()).default({}),
    language: z.enum(['th', 'en']),
  })
  .strict()

export interface SurveyState {
  status:
    | 'ok'
    | 'error'
    | 'denied'
    | 'not-configured'
    | 'unauthorized'
  detail?: string
  unlocked?: boolean
  submitted?: boolean
  instrumentVersion?: string
  language?: string
}

export interface SurveyUpsertResult {
  ok: boolean
  detail?: string
}

export interface SurveySubmitResult {
  ok: boolean
  detail?: string
}

/** The session client factory (the #8 engine's pattern): the user's JWT is
 * the only authority; never the service-role key. */

/**
 * The Survey state: the unlock rides the DATABASE's `ppg_survey_unlocked`
 * RPC (the learner's OWN Post-Test submitted stamp — never a browser-smuggled
 * flag); the submission state rides the learner's OWN response row.
 */
export async function readSurveyState(): Promise<SurveyState> {
  const sup = await createSupaSessionClient()
  if (!sup) return { status: 'not-configured', detail: 'not-configured' }

  const { data: session } = await sup.auth.getSession()
  const uid = jwtSubjectFromAccessToken(session?.session?.access_token)
  if (!session || !session.session || !uid) return { status: 'unauthorized', detail: 'unauthorized' }

  const { data: unlockedData, error: unlockedError } = await sup.rpc(
    'ppg_survey_unlocked',
    { p_learner: uid } as never,
  )

  const { data: resRows, error: resError } = await sup
    .from('ppg_survey_responses')
    .select('submitted_at, instrument_version, language')
    .eq('learner_id', uid)
    .limit(1)

  if (unlockedError || resError) {
    logUpstreamError(
      'survey state',
      [unlockedError?.message, resError?.message].filter(Boolean).join('; '),
    )
    return { status: 'error', detail: 'error' }
  }

  const resRow = resRows && resRows.length === 1 ? resRows[0] : null
  return {
    status: 'ok',
    unlocked: typeof unlockedData === 'boolean' ? unlockedData : false,
    submitted: resRow ? resRow.submitted_at != null : false,
    instrumentVersion: resRow?.instrument_version,
    language: resRow?.language,
  }
}

/** The gate error vocabulary the #15 Survey RPCs raise
 * (`posttest_not_submitted` = early access, server-side). */
function mapSurveyError(message: string): string | null {
  return rpcErrorToken(message, [
    'posttest_not_submitted',
    'already_submitted',
    'language_denied',
  ])
}

/**
 * The row starter: creates the learner's single Survey response row
 * (idempotent — the RPC's ON CONFLICT), recording the CURRENT instrument
 * version (server's own read) + the taken language, AFTER the learner's own
 * Post-Test is submitted only (the unlock gate speaks inside the RPC). The
 * autosave and submit routes call it before their real call.
 */
async function startSurveyRow(
  sup: NonNullable<Awaited<ReturnType<typeof createSupaSessionClient>>>,
  language: 'th' | 'en',
): Promise<{ ok: true } | { ok: false; detail: string }> {
  const { error } = await sup.rpc('ppg_survey_start', { p_language: language } as never)
  if (error) {
    logUpstreamError('survey start', error.message)
    return { ok: false, detail: mapSurveyError(error.message) ?? 'error' }
  }
  return { ok: true }
}

/** The autosave: the CALLER's own row pre-submission only (RLS +
 * `submitted_at IS NULL`); a post-submit call reaches the immutable trigger.
 * The gated row start rides first (idempotent). */
export async function upsertSurveyAutosaveViaRpc(
  autosave: Record<string, unknown>,
  language: 'th' | 'en',
): Promise<SurveyUpsertResult> {
  const sup = await createSupaSessionClient()
  if (!sup) return { ok: false, detail: 'not-configured' }

  const { data: session } = await sup.auth.getSession()
  if (!session || !session.session) return { ok: false, detail: 'unauthorized' }

  const started = await startSurveyRow(sup, language)
  if (!started.ok) return started

  const { error } = await sup.rpc(
    'ppg_survey_upsert',
    { p_autosave: autosave } as never,
  )

  if (error) {
    logUpstreamError('survey upsert', error.message)
    return { ok: false, detail: mapSurveyError(error.message) ?? 'error' }
  }
  return { ok: true, detail: 'autosave stored pre-submission (your own row only)' }
}

/**
 * The submit: `submitted_at` stamps atomically, the answers + the recorded
 * version + language ride the row. The unlock gate speaks inside the function
 * — a call before the Post-Test reaches `posttest_not_submitted`; a second
 * submit reaches `already_submitted_or_missing`. NO score, NO XP, NO badge
 * (ADR-0001 + satisfaction is not an assessment).
 */
export async function submitSurveyViaRpc(
  answers: Record<string, string> | undefined,
  language: 'th' | 'en',
): Promise<SurveySubmitResult> {
  const sup = await createSupaSessionClient()
  if (!sup) return { ok: false, detail: 'not-configured' }

  const { data: session } = await sup.auth.getSession()
  if (!session || !session.session) return { ok: false, detail: 'unauthorized' }

  const started = await startSurveyRow(sup, language)
  if (!started.ok) return { ok: false, detail: started.detail }

  const { error } = await sup.rpc(
    'ppg_survey_submit',
    { p_answers: answers ?? {} } as never,
  )

  if (error) {
    logUpstreamError('survey submit', error.message)
    return { ok: false, detail: mapSurveyError(error.message) ?? 'error' }
  }
  return {
    ok: true,
    detail: 'submitted once; version + language recorded; the Course close is complete',
  }
}

/**
 * The survey items the screen must show (a Post-Test-submitted learner's read
 * under the instrument's policy; an early learner reaches `denied`, never a
 * smuggled read; the survey carries no key).
 */
export async function readSurveyItemsViaTable(): Promise<{
  status: 'ok' | 'empty' | 'error' | 'denied' | 'not-configured' | 'unauthorized'
  detail?: string
  items?: Array<{ id: string; th: { prompt: string; choices: Record<string, string> }; en: { prompt: string; choices: Record<string, string> } }>
}> {
  const sup = await createSupaSessionClient()
  if (!sup) return { status: 'not-configured', detail: 'not-configured' }

  const { data: session } = await sup.auth.getSession()
  if (!session || !session.session) return { status: 'unauthorized', detail: 'unauthorized' }

  // The table holds the legacy 2-item survey and a future authored version;
  // `ppg_survey_start` records `order by version desc limit 1`, so the screen
  // must show that same row — an unordered `limit(1)` could serve the legacy
  // one (the version string is the instrument's identity; ADR-0002).
  const { data, error } = await sup
    .from('ppg_survey_instruments')
    .select('items')
    .order('version', { ascending: false })
    .limit(1)

  if (error) {
    logUpstreamError('survey items read', error.message)
    if (error.message.toLowerCase().includes('violates row-level security'))
      return { status: 'denied', detail: 'denied' }
    return { status: 'error', detail: 'error' }
  }
  if (!data || data.length === 0)
    return { status: 'empty', detail: 'empty' }
  return {
    status: 'ok',
    items: data[0].items as never,
  }
}
