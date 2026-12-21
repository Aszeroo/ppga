'use client'

import { useMemo, useState } from 'react'

import { useTranslations } from 'next-intl'

import {
  filterAndSortTeacherProgress,
  formatBangkokDate,
  type TeacherProgressChapterMeta,
  type TeacherProgressFilter,
  type TeacherProgressLearner,
  type TeacherProgressSort,
} from '../lib/teacherProgress'
import { isDemoStudentId } from '../lib/demoAccounts'
import { LearnerCardDialog } from './LearnerCardDialog'
import { LearnerChapterDetail } from './LearnerChapterDetail'

/**
 * TEACH-01: the teacher progress class grid as a client component over the
 * compact per-learner summaries. Search, status filter and sort run client
 * side; each learner dialog's nine-row table is fetched only when the dialog
 * opens. The initial HTML stays small (cards + summary only) while the card
 * triggers, `data-ppg-learner` hooks and dialog table contracts stay intact.
 */
export interface TeacherProgressBoardProps {
  learners: TeacherProgressLearner[]
  chapters: TeacherProgressChapterMeta[]
  closeLabel: string
  locale: 'th' | 'en'
}

export function TeacherProgressBoard({
  learners,
  chapters,
  closeLabel,
  locale,
}: TeacherProgressBoardProps) {
  const t = useTranslations('teacherProgress')
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<TeacherProgressFilter>('all')
  const [sort, setSort] = useState<TeacherProgressSort>('student-id')

  const visible = useMemo(
    () => filterAndSortTeacherProgress(learners, { search, filter, sort }),
    [learners, search, filter, sort],
  )

  const pick = (th: string, en: string) => (locale === 'th' ? th : en)

  const clearedLine = (learner: TeacherProgressLearner) => {
    const cleared = t('clearedLine', { cleared: learner.cleared, total: learner.total })
    if (!learner.current) return `${cleared} · ${t('allCleared')}`
    const title = pick(learner.current.titleTh, learner.current.titleEn)
    return `${cleared} · ${t('currentLine', { order: learner.current.order, title })}`
  }

  const finalTestLine = (learner: TeacherProgressLearner) => {
    const finalTest = learner.finalTest
    if (!finalTest || !finalTest.completed) {
      return `${t('finalTest')}: ${t('notTaken')}`
    }
    const parts = [
      `${t('finalTest')}: ${t('bestScore')} ${finalTest.bestScore ?? '-'}`,
      `${t('attempts')} ${finalTest.attempts}`,
    ]
    const date = formatBangkokDate(finalTest.lastSubmittedAt, locale)
    if (date) parts.push(`${t('takenDate')} ${date}`)
    return parts.join(' · ')
  }

  return (
    <>
      <div className="ppg-progress-toolbar">
        <div className="ppg-work-form ppg-progress-search">
          <label className="ppg-field-label" htmlFor="progress_search">
            {t('searchLabel')}
          </label>
          <input
            className="ppg-input"
            id="progress_search"
            type="search"
            value={search}
            placeholder={t('searchPlaceholder')}
            autoComplete="off"
            onChange={(event) => setSearch(event.target.value)}
            data-ppg-progress-search="true"
          />
        </div>
        <div className="ppg-work-form ppg-progress-select">
          <label className="ppg-field-label" htmlFor="progress_filter">
            {t('filterLabel')}
          </label>
          {/* ds-allow-native-select: deliberate native select, repo admin-form pattern. */}
          <select
            className="ppg-input"
            id="progress_filter"
            value={filter}
            onChange={(event) => setFilter(event.target.value as TeacherProgressFilter)}
            data-ppg-progress-filter="true"
          >
            <option value="all">{t('filterAll')}</option>
            <option value="not-started">{t('filterNotStarted')}</option>
            <option value="in-progress">{t('filterInProgress')}</option>
            <option value="cleared">{t('filterCleared')}</option>
          </select>
        </div>
        <div className="ppg-work-form ppg-progress-select">
          <label className="ppg-field-label" htmlFor="progress_sort">
            {t('sortLabel')}
          </label>
          {/* ds-allow-native-select: deliberate native select, repo admin-form pattern. */}
          <select
            className="ppg-input"
            id="progress_sort"
            value={sort}
            onChange={(event) => setSort(event.target.value as TeacherProgressSort)}
            data-ppg-progress-sort="true"
          >
            <option value="student-id">{t('sortStudentId')}</option>
            <option value="name">{t('sortName')}</option>
            <option value="progress">{t('sortProgress')}</option>
            <option value="final-test">{t('sortFinalTest')}</option>
          </select>
        </div>
      </div>

      <p
        className="ppg-progress-count"
        role="status"
        aria-live="polite"
        data-ppg-progress-count="true"
      >
        {t('shownCount', { shown: visible.length, total: learners.length })}
      </p>

      {visible.length === 0 ? (
        <p className="ppg-state-line" data-ppg-progress-empty="true">
          {t('noResults')}
        </p>
      ) : (
        <div className="ppg-teacher-grid" data-ppg-progress-grid="true">
          {visible.map((learner) => {
            const summaryLine = finalTestLine(learner)
            const studentLabel = isDemoStudentId(learner.studentId)
              ? `${learner.studentId} · ${t('testAccount')}`
              : learner.studentId
            return (
              <LearnerCardDialog
                key={learner.learnerId}
                learnerId={learner.learnerId}
                triggerLabel={`${learner.fullName}, ${learner.studentId}`}
                headingName={learner.fullName}
                studentId={studentLabel}
                clearedLine={clearedLine(learner)}
                finalTestLine={summaryLine}
                closeLabel={closeLabel}
                detail={<LearnerChapterDetail learnerId={learner.learnerId} locale={locale} />}
              >
                <h2 className="ppg-teacher-card-name">{learner.fullName}</h2>
                <p className="ppg-teacher-card-meta">{studentLabel}</p>

                {/* The nine-chapter scan strip: the numeral + the state glyph
                 * stay visual, the concise state label rides the tile's title
                 * and visually hidden text; full scores live in the dialog. */}
                <ul className="ppg-teacher-chapter-grid">
                  {chapters.map((chapter, index) => {
                    const state = learner.states[index] ?? 'not-started'
                    const title = pick(chapter.titleTh, chapter.titleEn)
                    const stateLabel =
                      state === 'passed'
                        ? t('chapterStatus.passed')
                        : state === 'in-progress'
                          ? t('chapterStatus.inProgress')
                          : t('chapterStatus.notStarted')
                    const status = `${title} · ${stateLabel}`
                    return (
                      <li
                        key={chapter.key}
                        className="ppg-teacher-chapter-tile"
                        data-state={state}
                        title={status}
                      >
                        <span className="ppg-teacher-tile-number" aria-hidden="true">
                          {chapter.order}
                        </span>
                        <span className="ppg-teacher-tile-icon" aria-hidden="true">
                          {state === 'passed' ? (
                            <svg viewBox="0 0 12 12" width="11" height="11" focusable="false" aria-hidden="true">
                              <path
                                d="M2 6.5 4.5 9 10 3"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          ) : state === 'in-progress' ? '…' : '-'}
                        </span>
                        <span className="ppg-teacher-sr">
                          {chapter.order}. {title} · {stateLabel}
                        </span>
                      </li>
                    )
                  })}
                </ul>

                <p className="ppg-teacher-card-line">{summaryLine}</p>
              </LearnerCardDialog>
            )
          })}
        </div>
      )}
    </>
  )
}
