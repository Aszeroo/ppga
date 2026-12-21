'use client'

import { useCallback, useMemo, useState, type FormEvent } from 'react'

import { useTranslations } from 'next-intl'
import { Link } from '../../../../lib/i18n/routing'

import { Badge } from '../../../../components/Badge'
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
  filterUsers,
  findUserById,
  paginateUsers,
  validateUserTargetId,
  type AdminUserRole,
  type AdminUserRoleFilter,
  type AdminUserRow,
} from '../../../../lib/admin/users'

/**
 * ADMIN-02 / ADMIN-04: the complete admin users console.
 *
 * - The roster receives every profile page (the server page loops the page-20
 *   RPC), then this client surface gives real search, role filter and
 *   pagination with no silent 20-row truncation.
 * - Every profile UUID is shown as secondary, copyable data.
 * - The role/consent/override forms keep their original ids, field names,
 *   DOM markers and `method`/`action` fallback, but add a user picker (select
 *   any user without knowing a UUID), inline Thai validation, an inline
 *   confirmation step, busy/disabled state, Thai `role="status"`/`role="alert"`
 *   feedback, and a server-state refresh on success.
 */
export interface UsersConsoleProps {
  users: AdminUserRow[]
  roleAction: string
  consentAction: string
  overrideAction: string
}

function TargetUserField({
  inputId,
  pickerId,
  users,
  value,
  onChange,
}: {
  inputId: string
  pickerId: string
  users: AdminUserRow[]
  value: string
  onChange: (value: string) => void
}) {
  const t = useTranslations('admin')
  const selected = findUserById(users, value)
  const roleLabel = (role: AdminUserRole) => t(`roles.${role}`)
  const pickedId = selected ? selected.id : ''

  return (
    <>
      <label className="ppg-field-label" htmlFor={inputId}>
        {t('users.target')}
      </label>
      <input
        className="ppg-input"
        id={inputId}
        name="target_id"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required
        autoComplete="off"
        spellCheck={false}
        placeholder={t('users.targetPlaceholder')}
        aria-describedby={`${inputId}_hint`}
      />
      <label className="ppg-field-label" htmlFor={pickerId}>
        {t('users.pickUser')}
      </label>
      <select
        className="ppg-input"
        id={pickerId}
        value={pickedId}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">{t('users.pickPlaceholder')}</option>
        {users.map((user) => (
          <option key={user.id} value={user.id}>
            {user.student_id} - {user.full_name} ({roleLabel(user.role)})
          </option>
        ))}
      </select>
      <p id={`${inputId}_hint`} className="ppg-queue-meta">
        {selected
          ? t('users.selectedUser', {
              studentId: selected.student_id,
              name: selected.full_name,
              role: roleLabel(selected.role),
            })
          : value.trim() !== ''
            ? t('users.unrecognizedTarget')
            : t('users.pickerHint')}
      </p>
    </>
  )
}

export function UsersConsole({
  users,
  roleAction,
  consentAction,
  overrideAction,
}: UsersConsoleProps) {
  const t = useTranslations('admin')

  const [query, setQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState<AdminUserRoleFilter>('all')
  const [page, setPage] = useState(0)
  const [copyStatus, setCopyStatus] = useState('')

  const [roleTarget, setRoleTarget] = useState('')
  const [roleNew, setRoleNew] = useState<'learner' | 'teacher' | 'admin'>('learner')
  const [consentTarget, setConsentTarget] = useState('')
  const [consentFlag, setConsentFlag] = useState<'true' | 'false'>('true')
  const [overrideTarget, setOverrideTarget] = useState('')

  const filtered = useMemo(
    () => filterUsers(users, query, roleFilter),
    [users, query, roleFilter],
  )
  const current = useMemo(() => paginateUsers(filtered, page), [filtered, page])

  const roleLabel = (role: AdminUserRole) => t(`roles.${role}`)
  const userLabelFor = (id: string): string => {
    const user = findUserById(users, id)
    return user ? `${user.student_id} ${user.full_name}` : id
  }
  const failureMessage = (reason: AdminActionFailureReason) =>
    t(adminFailureCopyKey(reason))

  const roleForm = useAdminAction({
    action: roleAction,
    successMessage: t('users.roleSuccess'),
    failureMessage,
    confirmMessage: (body) =>
      t('users.confirmRole', {
        user: userLabelFor(String(body.target_id ?? '')),
        role: t(`roles.${String(body.new_role ?? 'learner')}`),
      }),
  })
  const consentForm = useAdminAction({
    action: consentAction,
    successMessage: t('users.consentSuccess'),
    failureMessage,
    confirmMessage: (body) =>
      t('users.confirmConsent', {
        user: userLabelFor(String(body.target_id ?? '')),
        consent: t(
          body.consent === 'true' ? 'states.consentTrue' : 'states.consentFalse',
        ),
      }),
  })
  const overrideForm = useAdminAction({
    action: overrideAction,
    successMessage: t('users.overrideSuccess'),
    failureMessage,
    confirmMessage: (body) =>
      t('users.confirmOverride', {
        user: userLabelFor(String(body.target_id ?? '')),
      }),
  })

  const handleCopy = useCallback(
    async (row: AdminUserRow) => {
      try {
        if (
          typeof navigator === 'undefined' ||
          !navigator.clipboard ||
          typeof navigator.clipboard.writeText !== 'function'
        ) {
          throw new Error('clipboard unavailable')
        }
        await navigator.clipboard.writeText(row.id)
        setCopyStatus(t('users.copied', { studentId: row.student_id }))
      } catch {
        setCopyStatus(t('users.copyFailed'))
      }
    },
    [t],
  )

  const validateTarget = (
    raw: string,
    form: ReturnType<typeof useAdminAction>,
  ): string | null => {
    const validation = validateUserTargetId(raw)
    if (validation === 'ok') return null
    form.fail(
      validation === 'required'
        ? t('users.targetRequired')
        : t('users.targetInvalid'),
    )
    return validation
  }

  const handleRoleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (validateTarget(roleTarget, roleForm) !== null) return
    roleForm.arm({ target_id: roleTarget.trim(), new_role: roleNew })
  }

  const handleConsentSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (validateTarget(consentTarget, consentForm) !== null) return
    consentForm.arm({ target_id: consentTarget.trim(), consent: consentFlag })
  }

  const handleOverrideSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (validateTarget(overrideTarget, overrideForm) !== null) return
    overrideForm.arm({ target_id: overrideTarget.trim() })
  }

  const pageLabels = {
    page: current.page + 1,
    pages: current.pageCount,
  }

  return (
    <>
      <section aria-label={t('users.list')} className="ppg-work-card">
        <h2 className="ppg-list-title">{t('users.list')}</h2>
        <div className="ppg-work-form">
          <label className="ppg-field-label" htmlFor="admin_users_search">
            {t('users.searchLabel')}
          </label>
          <input
            className="ppg-input"
            id="admin_users_search"
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setPage(0)
            }}
            placeholder={t('users.searchPlaceholder')}
          />
          <label className="ppg-field-label" htmlFor="admin_users_role_filter">
            {t('users.filterRole')}
          </label>
          <select
            className="ppg-input"
            id="admin_users_role_filter"
            value={roleFilter}
            onChange={(event) => {
              setRoleFilter(event.target.value as AdminUserRoleFilter)
              setPage(0)
            }}
          >
            <option value="all">{t('users.allRoles')}</option>
            <option value="learner">{t('roles.learner')}</option>
            <option value="teacher">{t('roles.teacher')}</option>
            <option value="admin">{t('roles.admin')}</option>
          </select>
        </div>
        <p className="ppg-queue-meta" data-ppg-admin-users-count="true" role="status">
          {t('users.showing', { shown: filtered.length, total: users.length })}
        </p>
        {current.rows.length === 0 ? (
          <p className="ppg-state-line" role="status">
            {t('users.noResults')}
          </p>
        ) : (
          <div className="ppg-table-wrap">
            <table className="ppg-table">
              <thead>
                <tr>
                  <th scope="col">{t('users.colUser')}</th>
                  <th scope="col">{t('users.colRole')}</th>
                  <th scope="col">{t('users.colProfileId')}</th>
                </tr>
              </thead>
              <tbody>
                {current.rows.map((row) => (
                  <tr key={row.id} data-ppg-user-row={row.student_id}>
                    <td>
                      {row.student_id}, {row.full_name}
                    </td>
                    <td>
                      <Badge tone="neutral" text={roleLabel(row.role)} />
                    </td>
                    <td>
                      <code className="ppg-admin-uuid">{row.id}</code>{' '}
                      <button
                        type="button"
                        className="ppg-btn-secondary"
                        onClick={() => void handleCopy(row)}
                        aria-label={`${t('users.copyId')} ${row.student_id}`}
                      >
                        {t('users.copyId')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {copyStatus ? (
          <p className="ppg-state-line" role="status">
            {copyStatus}
          </p>
        ) : null}
        {filtered.length > 0 ? (
          <nav className="ppg-work-chips" aria-label={t('users.list')}>
            <button
              type="button"
              className="ppg-btn-secondary"
              onClick={() => setPage(current.page - 1)}
              disabled={current.page <= 0}
            >
              {t('users.prevPage')}
            </button>
            <span className="ppg-queue-meta">
              {t('users.pageInfo', pageLabels)}
            </span>
            <button
              type="button"
              className="ppg-btn-secondary"
              onClick={() => setPage(current.page + 1)}
              disabled={current.page >= current.pageCount - 1}
            >
              {t('users.nextPage')}
            </button>
          </nav>
        ) : null}
      </section>

      <section className="ppg-work-card">
        <h2 className="ppg-list-title">{t('users.changeRole')}</h2>
        <form
          data-ppg-admin-form="role-change"
          className="ppg-work-form"
          aria-label={t('users.changeRole')}
          method="POST"
          action={roleAction}
          noValidate
          onSubmit={handleRoleSubmit}
        >
          <TargetUserField
            inputId="admin_target_id"
            pickerId="admin_target_picker"
            users={users}
            value={roleTarget}
            onChange={(value) => {
              setRoleTarget(value)
              roleForm.clearFeedback()
            }}
          />
          <label className="ppg-field-label" htmlFor="admin_new_role">
            {t('users.newRole')}
          </label>
          <select
            className="ppg-input"
            id="admin_new_role"
            name="new_role"
            value={roleNew}
            onChange={(event) => {
              setRoleNew(event.target.value as 'learner' | 'teacher' | 'admin')
              roleForm.clearFeedback()
            }}
            required
          >
            <option value="learner">{t('roles.learner')}</option>
            <option value="teacher">{t('roles.teacher')}</option>
            <option value="admin">{t('roles.admin')}</option>
          </select>
          <button
            className="ppg-btn-secondary"
            type="submit"
            disabled={roleForm.busy || roleForm.confirming}
          >
            {t('users.submit')}
          </button>
          {roleForm.confirming ? (
            <AdminConfirmPanel
              confirmText={roleForm.confirmText}
              groupLabel={t('states.confirmGroup')}
              confirmLabel={t('states.confirm')}
              cancelLabel={t('states.cancel')}
              busy={roleForm.busy}
              onConfirm={roleForm.confirm}
              onCancel={roleForm.cancel}
            />
          ) : null}
          <AdminActionStatus
            busy={roleForm.busy}
            busyLabel={t('states.busy')}
            success={roleForm.success}
            error={roleForm.error}
          />
        </form>
        <p>
          <Link className="ppg-link" href="/admin/audit">
            {t('users.linkAudit')}
          </Link>
        </p>
        <p>
          <Link className="ppg-link" href="/admin/provisioning">
            {t('provisioning.linkProvision')}
          </Link>
        </p>
      </section>

      <section className="ppg-work-card">
        <h2 className="ppg-list-title">{t('users.setConsent')}</h2>
        <form
          data-ppg-admin-form="consent"
          className="ppg-work-form"
          aria-label={t('users.setConsent')}
          method="POST"
          action={consentAction}
          noValidate
          onSubmit={handleConsentSubmit}
        >
          <TargetUserField
            inputId="admin_consent_target_id"
            pickerId="admin_consent_target_picker"
            users={users}
            value={consentTarget}
            onChange={(value) => {
              setConsentTarget(value)
              consentForm.clearFeedback()
            }}
          />
          <label className="ppg-field-label" htmlFor="admin_consent_flag">
            {t('users.consentFlag')}
          </label>
          <select
            className="ppg-input"
            id="admin_consent_flag"
            name="consent"
            value={consentFlag}
            onChange={(event) => {
              setConsentFlag(event.target.value as 'true' | 'false')
              consentForm.clearFeedback()
            }}
            required
          >
            <option value="true">{t('states.consentTrue')}</option>
            <option value="false">{t('states.consentFalse')}</option>
          </select>
          <button
            className="ppg-btn-secondary"
            type="submit"
            disabled={consentForm.busy || consentForm.confirming}
          >
            {t('users.consentSubmit')}
          </button>
          {consentForm.confirming ? (
            <AdminConfirmPanel
              confirmText={consentForm.confirmText}
              groupLabel={t('states.confirmGroup')}
              confirmLabel={t('states.confirm')}
              cancelLabel={t('states.cancel')}
              busy={consentForm.busy}
              onConfirm={consentForm.confirm}
              onCancel={consentForm.cancel}
            />
          ) : null}
          <AdminActionStatus
            busy={consentForm.busy}
            busyLabel={t('states.busy')}
            success={consentForm.success}
            error={consentForm.error}
          />
        </form>
      </section>

      <section className="ppg-work-card">
        <h2 className="ppg-list-title">{t('users.unlockOverride')}</h2>
        <form
          data-ppg-admin-form="override"
          className="ppg-work-form"
          aria-label={t('users.unlockOverride')}
          method="POST"
          action={overrideAction}
          noValidate
          onSubmit={handleOverrideSubmit}
        >
          <TargetUserField
            inputId="admin_override_target_id"
            pickerId="admin_override_target_picker"
            users={users}
            value={overrideTarget}
            onChange={(value) => {
              setOverrideTarget(value)
              overrideForm.clearFeedback()
            }}
          />
          <button
            className="ppg-btn-secondary"
            type="submit"
            disabled={overrideForm.busy || overrideForm.confirming}
          >
            {t('users.unlockSubmit')}
          </button>
          {overrideForm.confirming ? (
            <AdminConfirmPanel
              confirmText={overrideForm.confirmText}
              groupLabel={t('states.confirmGroup')}
              confirmLabel={t('states.confirm')}
              cancelLabel={t('states.cancel')}
              busy={overrideForm.busy}
              onConfirm={overrideForm.confirm}
              onCancel={overrideForm.cancel}
            />
          ) : null}
          <AdminActionStatus
            busy={overrideForm.busy}
            busyLabel={t('states.busy')}
            success={overrideForm.success}
            error={overrideForm.error}
          />
        </form>
        <p>
          <Link className="ppg-link" href="/admin/audit">
            {t('users.linkAuditOverride')}
          </Link>
        </p>
        <p>
          <Link className="ppg-link" href="/admin/export">
            {t('export.linkExport')}
          </Link>
        </p>
      </section>
    </>
  )
}
