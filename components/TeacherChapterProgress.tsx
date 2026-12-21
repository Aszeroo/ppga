import { getLocale, getTranslations } from 'next-intl/server'

import { readOwnProfile } from '../lib/sup/profile'
import { readChapterProgressData } from '../lib/sup/chapterProgress'
import { buildRosterProgress } from '../lib/chapterProgress'
import {
  buildTeacherProgressChapters,
  buildTeacherProgressLearners,
} from '../lib/teacherProgress'
import { TeacherProgressBoard } from './TeacherProgressBoard'

/**
 * PPGA #86 + TEACH-01: the Teacher/Admin chapter-progress view. It replaces
 * the retired worksheet review queue: every learner, their nine chapters'
 * pre/post and Mission state, and the Final Test aggregate. Every row is a
 * real read under the caller's session JWT (the RLS policies give staff the
 * cohort); there is no invented score and no practical/rubric progress.
 *
 * TEACH-01: the server computes compact per-learner summaries and hands them
 * to the client board (search / filter / sort). The nine-row dialog tables
 * are NOT rendered here: the dialog fetches its detail lazily on open via
 * `/api/teacher/progress/[learnerId]`, keeping the initial HTML near the size
 * of other pages.
 */
export async function TeacherChapterProgress() {
  const t = await getTranslations('teacherProgress')
  const rewardT = await getTranslations('reward')
  const locale: 'th' | 'en' = (await getLocale()) === 'th' ? 'th' : 'en'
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
  const summary = buildTeacherProgressLearners(roster)
  const chapterMeta = buildTeacherProgressChapters(chapters)

  return (
    <>
      <section aria-label={t('title')} className="ppg-page-wrap" data-ppg-teacher-progress="true">
        <h1 className="ppg-heading ppg-heading-text">{t('title')}</h1>
        <p className="ppg-work-head-sub">{t('sub')}</p>

        {summary.length === 0 ? (
          <p className="ppg-state-line">{t('states.empty')}</p>
        ) : (
          <TeacherProgressBoard
            learners={summary}
            chapters={chapterMeta}
            closeLabel={rewardT('dismiss')}
            locale={locale}
          />
        )}
      </section>
    </>
  )
}
