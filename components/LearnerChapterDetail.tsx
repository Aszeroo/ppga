'use client'

import { useCallback, useEffect, useState } from 'react'

import { useTranslations } from 'next-intl'

import { StatusPill } from './StatusPill'
import type { LearnerChapterDetailRow } from '../lib/teacherProgress'

/**
 * TEACH-01: the per-learner nine-chapter table, mounted only while its native
 * dialog is open. The data is fetched from `/api/teacher/progress/[learnerId]`
 * on open, so the initial `/teacher/progress` HTML carries no detail tables.
 * The DOM contracts (`data-ppg-chapter-row`, `data-ppg-dialog-phase`,
 * `data-passed`) and dialog table classes match the previous server render.
 */
export interface LearnerChapterDetailProps {
  learnerId: string
  locale: 'th' | 'en'
}

type LoadState = 'loading' | 'ok' | 'error'

export function LearnerChapterDetail({ learnerId, locale }: LearnerChapterDetailProps) {
  const t = useTranslations('teacherProgress')
  const [state, setState] = useState<LoadState>('loading')
  const [chapters, setChapters] = useState<LearnerChapterDetailRow[]>([])
  const [attempt, setAttempt] = useState(0)

  const load = useCallback(() => {
    setState('loading')
    setAttempt((value) => value + 1)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    let cancelled = false
    void fetch(`/api/teacher/progress/${encodeURIComponent(learnerId)}`, {
      signal: controller.signal,
      headers: { accept: 'application/json' },
    })
      .then(async (response) => {
        const data = (await response.json().catch(() => null)) as
          | { ok?: boolean; chapters?: LearnerChapterDetailRow[] }
          | null
        if (!response.ok || !data?.ok || !Array.isArray(data.chapters)) {
          throw new Error('detail_unavailable')
        }
        return data.chapters
      })
      .then((rows) => {
        if (cancelled) return
        setChapters(rows)
        setState('ok')
      })
      .catch((error: unknown) => {
        if (cancelled) return
        if (error instanceof DOMException && error.name === 'AbortError') return
        setState('error')
      })
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [learnerId, attempt])

  if (state === 'loading') {
    return (
      <p
        className="ppg-state-line ppg-progress-detail-state"
        role="status"
        aria-live="polite"
        data-ppg-progress-detail-loading="true"
      >
        {t('loadingDetail')}
      </p>
    )
  }

  if (state === 'error') {
    return (
      <div className="ppg-progress-detail-error">
        <p
          className="ppg-inline-error"
          role="alert"
          data-ppg-progress-detail-error="true"
        >
          {t('loadDetailError')}
        </p>
        <button type="button" className="ppg-cta" onClick={load}>
          {t('retry')}
        </button>
      </div>
    )
  }

  const pick = (th: string, en: string) => (locale === 'th' ? th : en)
  const cell = (phase: LearnerChapterDetailRow['pre']) =>
    phase.submitted
      ? `${phase.best_score ?? 0}/${phase.item_count}`
      : t('chapterStatus.notStarted')

  return (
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
          {chapters.map((chapter) => {
            const cleared = chapter.post.passed && chapter.mission_complete
            const statusLabel = cleared
              ? t('chapterStatus.passed')
              : chapter.pre.submitted
                ? t('chapterStatus.inProgress')
                : t('chapterStatus.notStarted')
            return (
              <tr key={chapter.chapter_key} data-ppg-chapter-row={chapter.chapter_key}>
                <th scope="row">
                  <span className="ppg-dialog-chapter-num" aria-hidden="true">
                    {chapter.order_index}
                  </span>
                  {pick(chapter.title_th, chapter.title_en)}
                </th>
                <td data-ppg-dialog-phase="pre">{cell(chapter.pre)}</td>
                <td data-ppg-dialog-phase="post" data-passed={chapter.post.passed ? 'true' : 'false'}>
                  {cell(chapter.post)}
                </td>
                <td>
                  {chapter.mission_complete
                    ? t('chapterStatus.missionDone')
                    : t('chapterStatus.missionPending')}
                </td>
                <td>
                  <StatusPill tone={cleared ? 'success' : 'warning'} label={statusLabel} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
