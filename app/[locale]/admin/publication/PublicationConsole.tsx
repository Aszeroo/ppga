'use client'

import { useMemo, useRef, useState, type FormEvent } from 'react'

import { useTranslations } from 'next-intl'
import { Link } from '../../../../lib/i18n/routing'

import { Badge } from '../../../../components/Badge'
import { StatusPill } from '../../../../components/StatusPill'
import {
  AdminActionStatus,
  AdminConfirmPanel,
} from '../../../../components/admin/AdminActionFeedback'
import { useAdminAction } from '../../../../components/admin/useAdminAction'
import {
  adminFailureCopyKey,
  type AdminActionFailureReason,
} from '../../../../lib/admin/actionResult'
import {
  groupPublicationModules,
  publicationTone,
  validatePublicationKey,
  type PublicationModuleRow,
  type PublicationState,
} from '../../../../lib/admin/publication'

/**
 * ADMIN-03 / ADMIN-04: the publication console.
 *
 * Every row (chapter, legacy module and lesson) shows its exact database key
 * and Thai publication/lock state; rows are grouped by course scope so the
 * duplicate order numbers of the active chapters and the archived legacy
 * modules never collide. Each row has a "choose this key" action that fills
 * the single toggle form (keeping `#admin_publication_key`,
 * `#admin_publication_state`, `data-ppg-admin-form="publication"`). The form
 * accepts chapter and lesson keys, validates inline in Thai, confirms
 * inline, POSTs via fetch, announces the result and refreshes the server
 * state.
 */
export interface PublicationConsoleProps {
  modules: PublicationModuleRow[]
  action: string
}

export function PublicationConsole({ modules, action }: PublicationConsoleProps) {
  const t = useTranslations('admin')
  const keyInputRef = useRef<HTMLInputElement | null>(null)

  const [targetKey, setTargetKey] = useState('')
  const [newState, setNewState] = useState<PublicationState>('draft')

  const grouped = useMemo(() => groupPublicationModules(modules), [modules])

  const stateLabel = (value: PublicationState | undefined): string => {
    if (value === 'published') return t('publication.published')
    if (value === 'archived') return t('publication.archived')
    return t('publication.draft')
  }

  const failureMessage = (reason: AdminActionFailureReason) =>
    t(adminFailureCopyKey(reason))

  const publicationForm = useAdminAction({
    action,
    successMessage: t('publication.success'),
    failureMessage,
    confirmMessage: (body) =>
      t('publication.confirm', {
        key: String(body.target_key ?? ''),
        state: stateLabel(body.new_state as PublicationState | undefined),
      }),
  })

  const chooseKey = (key: string, current: PublicationState | undefined) => {
    setTargetKey(key)
    if (current) setNewState(current)
    publicationForm.clearFeedback()
    keyInputRef.current?.focus()
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const validation = validatePublicationKey(targetKey)
    if (!validation.ok) {
      publicationForm.fail(
        t(
          validation.reason === 'required'
            ? 'publication.keyRequired'
            : 'publication.invalidKey',
        ),
      )
      return
    }
    publicationForm.arm({ target_key: validation.key, new_state: newState })
  }

  return (
    <>
      <section aria-label={t('publication.list')} className="ppg-work-card">
        <h2 className="ppg-list-title">{t('publication.list')}</h2>
        {grouped.map((group) => (
          <div key={group.scope} data-ppg-publication-group={group.scope}>
            <h3 className="ppg-list-title">
              {t(
                group.scope === 'chapter'
                  ? 'publication.groupActive'
                  : 'publication.groupLegacy',
              )}
            </h3>
            <div className="ppg-board-list">
              {group.modules.map((row) => {
                const moduleState = row.publication_state ?? 'draft'
                const scopeBadge =
                  group.scope === 'chapter'
                    ? t('publication.scopeChapter')
                    : t('publication.scopeLegacy')
                const lessons = row.lessons ?? []
                return (
                  <div
                    className="ppg-board-item"
                    key={row.module_key}
                    data-ppg-publication-row={row.module_key}
                  >
                    <div className="ppg-queue-info">
                      <span>
                        <Badge tone="neutral" text={scopeBadge} />{' '}
                        <code className="ppg-admin-key">{row.module_key}</code>
                      </span>
                      <b>{row.title_th}</b>
                      {row.lock_state ? (
                        <span className="ppg-queue-meta">
                          {t('publication.lockLabel', {
                            lock: t(
                              row.lock_state === 'open'
                                ? 'publication.lockOpen'
                                : 'publication.lockLocked',
                            ),
                          })}
                        </span>
                      ) : null}
                    </div>
                    <div className="ppg-work-chips">
                      <StatusPill
                        tone={publicationTone(moduleState)}
                        label={stateLabel(moduleState)}
                      />
                      <button
                        type="button"
                        className="ppg-btn-secondary"
                        onClick={() => chooseKey(row.module_key, moduleState)}
                        aria-label={`${t('publication.choose')} ${row.module_key}`}
                      >
                        {t('publication.choose')}
                      </button>
                    </div>
                    {lessons.length > 0 ? (
                      <ul
                        className="ppg-board-list"
                        aria-label={t('publication.lessons')}
                      >
                        {lessons.map((lesson) => {
                          const lessonState = lesson.publication_state ?? 'draft'
                          return (
                            <li
                              className="ppg-board-item"
                              key={lesson.lesson_key}
                              data-ppg-publication-row={lesson.lesson_key}
                            >
                              <div className="ppg-queue-info">
                                <span>
                                  <Badge
                                    tone="neutral"
                                    text={t('publication.scopeLesson')}
                                  />{' '}
                                  <code className="ppg-admin-key">
                                    {lesson.lesson_key}
                                  </code>
                                </span>
                                <b>{lesson.title_th}</b>
                              </div>
                              <div className="ppg-work-chips">
                                <StatusPill
                                  tone={publicationTone(lessonState)}
                                  label={stateLabel(lessonState)}
                                />
                                <button
                                  type="button"
                                  className="ppg-btn-secondary"
                                  onClick={() =>
                                    chooseKey(lesson.lesson_key, lessonState)
                                  }
                                  aria-label={`${t('publication.choose')} ${lesson.lesson_key}`}
                                >
                                  {t('publication.choose')}
                                </button>
                              </div>
                            </li>
                          )
                        })}
                      </ul>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </section>

      <section className="ppg-work-card">
        <h2 className="ppg-list-title">{t('publication.toggle')}</h2>
        <form
          data-ppg-admin-form="publication"
          className="ppg-work-form"
          aria-label={t('publication.toggle')}
          method="POST"
          action={action}
          noValidate
          onSubmit={handleSubmit}
        >
          <label className="ppg-field-label" htmlFor="admin_publication_key">
            {t('publication.targetKey')}
          </label>
          <input
            ref={keyInputRef}
            className="ppg-input"
            id="admin_publication_key"
            name="target_key"
            value={targetKey}
            onChange={(event) => {
              setTargetKey(event.target.value)
              publicationForm.clearFeedback()
            }}
            required
            autoComplete="off"
            spellCheck={false}
            placeholder={t('publication.targetKeyPlaceholder')}
          />
          <label className="ppg-field-label" htmlFor="admin_publication_state">
            {t('publication.newState')}
          </label>
          <select
            className="ppg-input"
            id="admin_publication_state"
            name="new_state"
            value={newState}
            onChange={(event) => {
              setNewState(event.target.value as PublicationState)
              publicationForm.clearFeedback()
            }}
            required
          >
            <option value="draft">{t('publication.draft')}</option>
            <option value="published">{t('publication.published')}</option>
            <option value="archived">{t('publication.archived')}</option>
          </select>
          <button
            className="ppg-btn-secondary"
            type="submit"
            disabled={publicationForm.busy || publicationForm.confirming}
          >
            {t('publication.submit')}
          </button>
          {publicationForm.confirming ? (
            <AdminConfirmPanel
              confirmText={publicationForm.confirmText}
              groupLabel={t('states.confirmGroup')}
              confirmLabel={t('states.confirm')}
              cancelLabel={t('states.cancel')}
              busy={publicationForm.busy}
              onConfirm={publicationForm.confirm}
              onCancel={publicationForm.cancel}
            />
          ) : null}
          <AdminActionStatus
            busy={publicationForm.busy}
            busyLabel={t('states.busy')}
            success={publicationForm.success}
            error={publicationForm.error}
          />
        </form>
        <p>
          <Link className="ppg-link" href="/admin/audit">
            {t('publication.linkAudit')}
          </Link>
        </p>
      </section>
    </>
  )
}
