import { chapterCleared, type ChapterProgress, type LearnerChapterProgress } from './chapterProgress'

/**
 * TEACH-01 teacher chapter-progress view model: the compact client summary
 * plus class search / filter / sort. The heavy nine-row detail table is NOT
 * embedded here — it is fetched from `/api/teacher/progress/[learnerId]` only
 * when a learner dialog opens.
 */

export type ChapterTileState = 'passed' | 'in-progress' | 'not-started'

export interface TeacherProgressChapterMeta {
  key: string
  order: number
  titleTh: string
  titleEn: string
}

export interface TeacherProgressFinalTest {
  completed: boolean
  bestScore: number | null
  attempts: number
  lastSubmittedAt: string | null
}

export interface TeacherProgressLearner {
  learnerId: string
  studentId: string
  fullName: string
  cleared: number
  total: number
  current: { order: number; titleTh: string; titleEn: string } | null
  finalTest: TeacherProgressFinalTest | null
  /** One tile state per chapter, aligned with the chapter metadata order. */
  states: ChapterTileState[]
}

export type TeacherProgressFilter = 'all' | 'not-started' | 'in-progress' | 'cleared'
export type TeacherProgressSort = 'student-id' | 'name' | 'progress' | 'final-test'

export function chapterTileState(
  chapter: Pick<ChapterProgress, 'pre' | 'post' | 'mission_complete'>,
): ChapterTileState {
  if (chapterCleared(chapter)) return 'passed'
  return chapter.pre.submitted ? 'in-progress' : 'not-started'
}

export function buildTeacherProgressChapters(
  chapters: readonly { chapter_key: string; order_index: number; title_th: string; title_en: string }[],
): TeacherProgressChapterMeta[] {
  return [...chapters]
    .sort((a, b) => a.order_index - b.order_index)
    .map((chapter) => ({
      key: chapter.chapter_key,
      order: chapter.order_index,
      titleTh: chapter.title_th,
      titleEn: chapter.title_en,
    }))
}

/** The compact roster summary the client uses for cards, sorting and
 * filtering. No per-chapter score tables ride the initial HTML. */
export function buildTeacherProgressLearners(
  roster: readonly LearnerChapterProgress[],
): TeacherProgressLearner[] {
  return roster.map((learner) => ({
    learnerId: learner.learner_id,
    studentId: learner.student_id,
    fullName: learner.full_name,
    cleared: learner.cleared,
    total: learner.total,
    current: learner.current
      ? {
          order: learner.current.order_index,
          titleTh: learner.current.title_th,
          titleEn: learner.current.title_en,
        }
      : null,
    finalTest: learner.final_test
      ? {
          completed: learner.final_test.completed,
          bestScore: learner.final_test.best_score,
          attempts: learner.final_test.attempts,
          lastSubmittedAt: learner.final_test.last_submitted_at ?? null,
        }
      : null,
    states: learner.chapters.map(chapterTileState),
  }))
}

function isClearedAll(learner: TeacherProgressLearner): boolean {
  return learner.total > 0 && learner.cleared === learner.total
}

function isNotStarted(learner: TeacherProgressLearner): boolean {
  return (
    learner.cleared === 0 &&
    !learner.states.includes('in-progress') &&
    learner.finalTest?.completed !== true
  )
}

function compareStudentId(a: TeacherProgressLearner, b: TeacherProgressLearner): number {
  return (
    a.studentId.localeCompare(b.studentId, 'th', { numeric: true }) ||
    a.fullName.localeCompare(b.fullName, 'th')
  )
}

export function filterAndSortTeacherProgress(
  learners: readonly TeacherProgressLearner[],
  opts: {
    search?: string
    filter?: TeacherProgressFilter
    sort?: TeacherProgressSort
  } = {},
): TeacherProgressLearner[] {
  const term = (opts.search ?? '').trim().toLowerCase()
  const filter = opts.filter ?? 'all'
  const filtered = learners.filter((learner) => {
    if (
      term &&
      !learner.fullName.toLowerCase().includes(term) &&
      !learner.studentId.toLowerCase().includes(term)
    ) {
      return false
    }
    if (filter === 'cleared') return isClearedAll(learner)
    if (filter === 'not-started') return isNotStarted(learner)
    if (filter === 'in-progress') return !isClearedAll(learner) && !isNotStarted(learner)
    return true
  })

  const sorted = [...filtered]
  switch (opts.sort ?? 'student-id') {
    case 'name':
      return sorted.sort(
        (a, b) => a.fullName.localeCompare(b.fullName, 'th') || compareStudentId(a, b),
      )
    case 'progress':
      return sorted.sort(
        (a, b) => b.cleared - a.cleared || compareStudentId(a, b),
      )
    case 'final-test':
      return sorted.sort((a, b) => {
        const aDone = a.finalTest?.completed === true ? 1 : 0
        const bDone = b.finalTest?.completed === true ? 1 : 0
        if (aDone !== bDone) return bDone - aDone
        const aScore = a.finalTest?.bestScore ?? -1
        const bScore = b.finalTest?.bestScore ?? -1
        if (aScore !== bScore) return bScore - aScore
        return compareStudentId(a, b)
      })
    default:
      return sorted.sort(compareStudentId)
  }
}

/** Format an ISO timestamp as a Bangkok calendar date (Thai Buddhist year). */
export function formatBangkokDate(
  value: string | null | undefined,
  locale: 'th' | 'en' = 'th',
): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(locale === 'th' ? 'th-TH' : 'en-GB', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date)
}

/** One chapter row returned by the lazy detail route. */
export interface LearnerChapterDetailPhase {
  submitted: boolean
  best_score: number | null
  item_count: number
  passed: boolean
}

export interface LearnerChapterDetailRow {
  chapter_key: string
  order_index: number
  title_th: string
  title_en: string
  pre: LearnerChapterDetailPhase
  post: LearnerChapterDetailPhase
  mission_complete: boolean
}
