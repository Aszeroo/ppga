import { getLocale, getTranslations } from 'next-intl/server'

import { readOwnProfile } from '../lib/sup/profile'
import { readChapterProgressData } from '../lib/sup/chapterProgress'
import { buildRosterProgress, chapterCleared, chapterStatusText } from '../lib/chapterProgress'
import { StatusPill } from './StatusPill'
import { LearnerCardDialog } from './LearnerCardDialog'

/**
 * PPGA #86: the Teacher/Admin chapter-progress view. It replaces the retired
 * worksheet review queue: every learner, their nine chapters' pre/post and
 * Mission state, and the Final Test aggregate. Every row is a real read under
 * the caller's session JWT (the RLS policies give staff the cohort); there is
 * no invented score and no practical/rubric progress.
 *
 * The roster stays server-rendered as a learner card grid. Each card's whole
 * surface is one accessible trigger that opens a native modal dialog with the
 * chapter detail; the client shell (`LearnerCardDialog`) owns only the dialog
 * mechanics, while the copy and chapter rows are computed here and passed in.
 */
export async function TeacherChapterProgress() {
  const t = await getTranslations('teacherProgress')
  const rewardT = await getTranslations('reward')
  const locale = await getLocale()
  const profile = await readOwnProfile()
  const role = profile.status === 'ok' ? profile.row?.role : undefined
  if (role !== 'teacher' && role !== 'admin') {
    return (
      <>
        <section aria-label={t('title')} className="ppg-page-wrap">
          <h1 className="ppg-heading ppg-heading-text">{t('title')}</h1>
          <p className="ppg-state-line">{t('states.denied')}</p>
        </section>
      </>
    )
  }

  const data = await readChapterProgressData({ roster: true })
  if (data.status !== 'ok') {
    return (
      <>
        <section aria-label={t('title')} className="ppg-page-wrap">
          <h1 className="ppg-heading ppg-heading-text">{t('title')}</h1>
          <p className="ppg-state-line">{t(`states.${data.status === 'not-configured' ? 'notConfigured' : data.status}` as never)} {data.detail}</p>
        </section>
      </>
    )
  }

  const chapters = (data.modules ?? []).map((m) => ({
    chapter_key: m.module_key,
    order_index: m.order_index,
    title_th: m.title_th,
    title_en: m.title_en,
    open: true,
  }))
  const roster = buildRosterProgress(
    data.learners ?? [],
    chapters,
    data.attempts ?? [],
    data.missions ?? [],
    data.responses ?? [],
    data.retries ?? [],
  )
  const pick = (th: string, en: string) => (locale === 'th' ? th : en)
  const statusCopy = {
    pre: t('chapterStatus.pre'),
    post: t('chapterStatus.post'),
    mission: t('chapterStatus.mission'),
    missionDone: t('chapterStatus.missionDone'),
    missionPending: t('chapterStatus.missionPending'),
    notStarted: t('chapterStatus.notStarted'),
    passed: t('chapterStatus.passed'),
    notPassed: t('chapterStatus.notPassed'),
  }
  const tileState = (chapter: (typeof roster)[number]['chapters'][number]) =>
    chapterCleared(chapter) ? 'passed' : chapter.pre.submitted ? 'in-progress' : 'not-started'

  return (
    <>
      <section aria-label={t('title')} className="ppg-page-wrap" data-ppg-teacher-progress="true">
        <h1 className="ppg-heading ppg-heading-text">{t('title')}</h1>
        <p className="ppg-work-head-sub">{t('sub')}</p>

        {roster.length === 0 ? <p className="ppg-state-line">{t('states.empty')}</p> : null}

        {roster.length > 0 ? (
          <div className="ppg-teacher-grid">
            {roster.map((learner) => {
              const clearedLine =
                `${t('cleared')}: ${learner.cleared} / ${learner.total}` +
                (learner.current
                  ? ` · ${t('current')}: ${learner.current.order_index}. ${pick(learner.current.title_th, learner.current.title_en)}`
                  : ` · ${t('allCleared')}`)
              const finalTestLine = `${t('finalTest')}: ${
                learner.final_test
                  ? learner.final_test.completed
                    ? `${learner.final_test.best_score ?? '-'} · ${t('attempts')}: ${learner.final_test.attempts} · ${learner.final_test.instrument_version ?? '-'}`
                    : t('notTaken')
                  : t('notTaken')
              }`
              return (
                <LearnerCardDialog
                  key={learner.learner_id}
                  learnerId={learner.learner_id}
                  triggerLabel={`${learner.full_name}, ${learner.student_id}`}
                  headingName={learner.full_name}
                  studentId={learner.student_id}
                  clearedLine={clearedLine}
                  finalTestLine={finalTestLine}
                  closeLabel={rewardT('dismiss')}
                  detail={
                    <div
                      className="ppg-table-wrap ppg-dialog-table-wrap"
                      role="region"
                      aria-label={t('tableLabel')}
                      tabIndex={0}
                    >
                      <table className="ppg-dialog-table">
                        <thead>
                          <tr>
                            <th scope="col">{t('colChapter')}</th>
                            <th scope="col">{t('chapterStatus.pre')}</th>
                            <th scope="col">{t('chapterStatus.post')}</th>
                            <th scope="col">{t('chapterStatus.mission')}</th>
                            <th scope="col">{t('colStatus')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {learner.chapters.map((chapter) => {
                            const cell = (phase: 'pre' | 'post') => {
                              const p = chapter[phase]
                              return p.submitted
                                ? `${p.best_score ?? 0}/${p.item_count}`
                                : t('chapterStatus.notStarted')
                            }
                            return (
                              <tr key={chapter.chapter_key} data-ppg-chapter-row={chapter.chapter_key}>
                                <th scope="row">
                                  <span className="ppg-dialog-chapter-num" aria-hidden="true">
                                    {chapter.order_index}
                                  </span>
                                  {pick(chapter.title_th, chapter.title_en)}
                                </th>
                                <td data-ppg-dialog-phase="pre">{cell('pre')}</td>
                                <td data-ppg-dialog-phase="post" data-passed={chapter.post.passed ? 'true' : 'false'}>
                                  {cell('post')}
                                </td>
                                <td>
                                  {chapter.mission_complete
                                    ? t('chapterStatus.missionDone')
                                    : t('chapterStatus.missionPending')}
                                </td>
                                <td>
                                  <StatusPill
                                    tone={chapterCleared(chapter) ? 'success' : chapter.open ? 'warning' : 'locked'}
                                    label={
                                      chapterCleared(chapter)
                                        ? t('chapterStatus.passed')
                                        : chapter.pre.submitted
                                          ? t('chapterStatus.inProgress')
                                          : t('chapterStatus.notStarted')
                                    }
                                  />
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  }
                >
                  <h2 className="ppg-teacher-card-name">{learner.full_name}</h2>
                  <p className="ppg-teacher-card-meta">{learner.student_id}</p>

                  {/* The nine-chapter scan strip: the numeral + the state glyph
                   * stay visual, the full pre/post/Mission status stays in the
                   * accessible name and the modal rows. */}
                  <ul className="ppg-teacher-chapter-grid">
                    {learner.chapters.map((chapter) => {
                      const status = chapterStatusText(chapter, statusCopy)
                      const state = tileState(chapter)
                      return (
                        <li
                          key={chapter.chapter_key}
                          className="ppg-teacher-chapter-tile"
                          data-state={state}
                          title={status}
                        >
                          <span className="ppg-teacher-tile-number" aria-hidden="true">
                            {chapter.order_index}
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
                            {chapter.order_index}. {pick(chapter.title_th, chapter.title_en)} · {status}
                          </span>
                        </li>
                      )
                    })}
                  </ul>

                  <p className="ppg-teacher-card-line">{finalTestLine}</p>
                </LearnerCardDialog>
              )
            })}
          </div>
        ) : null}
      </section>
    </>
  )
}
