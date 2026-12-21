import 'server-only'

import { createSupaSessionClient } from './sessionClient'
import { jwtSubjectFromAccessToken } from '../sessionIdentity'

import { z } from 'zod'

import { logUpstreamError } from '../apiErrors'

import { isModuleKey } from '../contentKeys'
import {
  type PublicationLessonRow,
  type PublicationModuleRow,
} from '../admin/publication'

/**
 * Ticket #9 curriculum server module: the Course map read (modules + their
 * real LOCK states), the module detail read (lessons), and the publication
 * toggle RPC for the ADMIN (audit-logged) all run here. The browser never
 * reaches the service-role key; every call carries the request's user JWT so
 * the DATABASE's RLS + the function's own gates decide — a Learner who has
 * not passed the #8 gate reaches the map read as NO rows (the function's own
 * filter), never a smuggled module row; a draft/arched row is INVISIBLE to a
 * Learner (the function's own WHERE), never a hidden UI; a learner/teacher
 * smuggle of the toggle reaches PostgREST as `permission_denied`, never a
 * silently-0-row UPDATE of someone else's publication state. Missing
 * environment yields `not-configured` so the app shows the state, never
 * crashes.
 */
export const contentKeySchema = z
  .string()
  .regex(/^(module-\d{2}|chapter-\d{2}|(?:module|chapter)-\d{2}-lesson-\d{2})$/)

export const publicationStateSchema = z.enum(['draft', 'published', 'archived'])

export interface CourseMapState {
  status:
    | 'ok'
    | 'empty'
    | 'error'
    | 'denied'
    | 'not-configured'
    | 'unauthorized'
  detail?: string
  modules?: Array<{
    module_key: string
    order_index: number
    skill_domain: string
    title_th: string
    title_en: string
    summary_th: string
    summary_en: string
    publication_state?: 'draft' | 'published' | 'archived'
    lock_state: 'open' | 'locked'
  }>
}

export interface LessonsState {
  status:
    | 'ok'
    | 'empty'
    | 'error'
    | 'denied'
    | 'not-configured'
    | 'unauthorized'
  detail?: string
  lessons?: Array<{
    lesson_key: string
    module_key: string
    order_index: number
    title_th: string
    title_en: string
    what_learn_th: string
    what_learn_en: string
    why_th: string
    why_en: string
    body_th: string
    body_en: string
    what_next_th: string
    what_next_en: string
    publication_state?: 'draft' | 'published' | 'archived'
  }>
}

export interface ToggleResult {
  ok: boolean
  detail?: string
}

export interface PublicationCatalogState {
  status:
    | 'ok'
    | 'empty'
    | 'error'
    | 'denied'
    | 'not-configured'
    | 'unauthorized'
  detail?: string
  modules?: PublicationModuleRow[]
}

/**
 * The session client factory for a curriculum call. The user's JWT (from the
 * request's cookie jar) is the only authority; we do NOT use the service-role
 * key (it bypasses RLS). Missing env yields `null` so the caller shows
 * "not-configured" instead of crashing. The jar is resolved before the (sync)
 * storage callback is built (`next/headers` is async).
 */

/**
 * The Course map read: the RPC returns every SEE-ABLE module (published +
 * the #8 gate for a learner; all incl draft/arched for teacher/admin) + the
 * real lock state per row (`open|locked`, the linear rule computed
 * server-side under the CALLER's JWT). A Learner who never passed the gate
 * gets NO rows (the function's own WHERE denies them, never a hidden UI);
 * the locked modules show AS locked (never invisible).
 */
export async function readCourseMapViaRpc(): Promise<CourseMapState> {
  const sup = await createSupaSessionClient()
  if (!sup) return { status: 'not-configured', detail: 'not-configured' }

  const { data: session } = await sup.auth.getSession()
  if (!session || !session.session) return { status: 'unauthorized', detail: 'unauthorized' }

  const { data, error } = await sup.rpc('ppg_course_map', {} as never)

  if (error) {
    logUpstreamError('curriculum course map', error.message)
    const m = error.message.toLowerCase()
    if (m.includes('permission_denied') || m.includes('violates row-level security'))
      return { status: 'denied', detail: 'forbidden' }
    return { status: 'error', detail: 'error' }
  }

  if (!data || !Array.isArray(data) || data.length === 0)
    return { status: 'empty', detail: 'empty' }
  return { status: 'ok', modules: data as CourseMapState['modules'] }
}

/**
 * ADMIN-03: the publication catalog — every module/chapter (including the
 * soft-archived legacy rows and draft rows, the RPC returns them all for an
 * admin) plus every lesson inside each row so the console can show the exact
 * key + publication state per row and let an admin pick a chapter or lesson
 * without guessing. The map RPC carries the computed lock state; lessons are
 * read through the session JWT + the existing `ppg_lessons` admin/teacher
 * SELECT policy (no service-role, no new RPC/migration). A learner who somehow
 * reached this path sees adapted RLS-filtered rows only; the page/API gates
 * stay the authority.
 */
export async function readPublicationCatalogViaRpc(): Promise<PublicationCatalogState> {
  const sup = await createSupaSessionClient()
  if (!sup) return { status: 'not-configured', detail: 'not-configured' }

  const { data: session } = await sup.auth.getSession()
  if (!session || !session.session) return { status: 'unauthorized', detail: 'unauthorized' }

  const { data, error } = await sup.rpc('ppg_course_map', {} as never)

  if (error) {
    logUpstreamError('curriculum publication catalog', error.message)
    const m = error.message.toLowerCase()
    if (m.includes('permission_denied') || m.includes('violates row-level security'))
      return { status: 'denied', detail: 'forbidden' }
    return { status: 'error', detail: 'error' }
  }

  if (!data || !Array.isArray(data) || data.length === 0)
    return { status: 'empty', detail: 'empty' }

  const modules = data as PublicationModuleRow[]
  const { data: lessonData, error: lessonError } = await sup
    .from('ppg_lessons')
    .select('lesson_key, module_key, order_index, title_th, title_en, publication_state')

  if (lessonError) {
    logUpstreamError('curriculum publication lessons', lessonError.message)
    const m = lessonError.message.toLowerCase()
    if (m.includes('permission denied') || m.includes('row-level security'))
      return { status: 'denied', detail: 'forbidden' }
    return { status: 'error', detail: 'error' }
  }

  const lessonsByModule = new Map<string, PublicationLessonRow[]>()
  for (const lesson of (lessonData ?? []) as PublicationLessonRow[]) {
    const list = lessonsByModule.get(lesson.module_key) ?? []
    list.push(lesson)
    lessonsByModule.set(lesson.module_key, list)
  }

  return {
    status: 'ok',
    modules: modules.map((module) => ({
      ...module,
      lessons: lessonsByModule.get(module.module_key) ?? [],
    })),
  }
}

/**
 * Ticket #44 (#41 stage 3): the CLEARED data the stage map merges — the raw
 * `ppg_module_missions` rows whose status the DATABASE's own completion
 * writes carry (`complete` — the same authority the linear unlock rule reads:
 * a knowledge pass and a practical approval both UPSERT it) + the CALLER's
 * uid. This is a plain read-only
 * SELECT through the caller's session JWT (the shipped
 * `ppg_module_missions_select` policy decides the rows; no service-role, no
 * rule, no write). The OWN-row filter runs in the caller of this read
 * (`ownCompletedModuleKeys`): a learner's policy already returns only their
 * rows, while a teacher/admin's policy sees EVERY learner's — the Course map
 * has no single-learner context, so only rows whose `learner_id` IS the
 * caller may mark a stage cleared. Missing env yields `not-configured`, a
 * missing session `unauthorized` — the page speaks the state, never a fake.
 */
export interface CompletedMissionRead {
  status: 'ok' | 'error' | 'not-configured' | 'unauthorized'
  detail?: string
  uid?: string
  rows?: Array<{ module_key: string; learner_id: string }>
}

export async function readOwnCompletedModuleKeysViaTable(): Promise<CompletedMissionRead> {
  const sup = await createSupaSessionClient()
  if (!sup) return { status: 'not-configured', detail: 'not-configured' }

  const { data: session } = await sup.auth.getSession()
  const uid = jwtSubjectFromAccessToken(session?.session?.access_token)
  if (!session || !session.session || !uid)
    return { status: 'unauthorized', detail: 'unauthorized' }

  const { data, error } = await sup
    .from('ppg_module_missions')
    .select('module_key, learner_id')
    .eq('status', 'complete')

  if (error) {
    logUpstreamError('curriculum completed modules', error.message)
    return { status: 'error', detail: 'error' }
  }
  return { status: 'ok', uid, rows: (data ?? []) as CompletedMissionRead['rows'] }
}

/**
 * The module detail read: the lessons a SEE-ABLE module shows (published +
 * the gate + the module OPEN for a learner; all incl draft/arched for
 * teacher/admin). A locked module returns `[]` server-side — the learner
 * sees NO lesson rows, never a hidden UI.
 */
export async function readLessonsViaRpc(moduleKey: string): Promise<LessonsState> {
  const sup = await createSupaSessionClient()
  if (!sup) return { status: 'not-configured', detail: 'not-configured' }

  const { data: session } = await sup.auth.getSession()
  if (!session || !session.session) return { status: 'unauthorized', detail: 'unauthorized' }

  if (!isModuleKey(moduleKey))
    return { status: 'denied', detail: 'invalid_target' }

  const { data, error } = await sup.rpc(
    'ppg_module_lessons',
    { p_module_key: moduleKey } as never,
  )

  if (error) {
    logUpstreamError('curriculum lessons', error.message)
    if (error.message.toLowerCase().includes('permission_denied'))
      return { status: 'denied', detail: 'forbidden' }
    return { status: 'error', detail: 'error' }
  }

  if (!data || !Array.isArray(data) || data.length === 0)
    return { status: 'empty', detail: 'empty' }
  return { status: 'ok', lessons: data as LessonsState['lessons'] }
}

/**
 * The publication toggle: the ADMIN's only authoring surface in v1
 * (ADR-0003). One call = one module/lesson UPDATE + exactly one audit
 * INSERT (action `publication`, details old/new state). The function's
 * gate reads the request's JWT so a learner/teacher smuggle the POST as
 * `permission_denied`, never a silently-0-row UPDATE. An invalid state
 * reaches `invalid_publication_state`; a missing target reaches
 * `target_missing`.
 */
export async function togglePublicationViaRpc(
  targetKey: string,
  newState: 'draft' | 'published' | 'archived',
): Promise<ToggleResult> {
  const sup = await createSupaSessionClient()
  if (!sup) return { ok: false, detail: 'not-configured' }

  const { data: session } = await sup.auth.getSession()
  if (!session || !session.session) return { ok: false, detail: 'unauthorized' }

  if (!contentKeySchema.safeParse(targetKey).success)
    return { ok: false, detail: 'invalid_target' }

  const { error } = await sup.rpc(
    'ppg_set_publication',
    {
      p_target_key: targetKey,
      p_new_state: newState,
    } as never,
  )

  if (error) {
    logUpstreamError('curriculum publication toggle', error.message)
    const m = error.message.toLowerCase()
    if (m.includes('permission_denied'))
      return { ok: false, detail: 'forbidden' }
    if (m.includes('invalid_publication_state'))
      return { ok: false, detail: 'invalid_state' }
    if (m.includes('target_missing'))
      return { ok: false, detail: 'not_found' }
    return { ok: false, detail: 'error' }
  }
  return { ok: true, detail: 'ok' }
}
