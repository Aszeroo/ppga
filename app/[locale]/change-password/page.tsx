"use client"

import { Suspense } from 'react'

import { useCallback, useState } from 'react'

import { changePasswordFormRules } from '../../../lib/authFormRules'

import { useTranslations } from 'next-intl'
import { Link } from '../../../lib/i18n/routing'

/**
 * Ticket #3 change-password page: the signed-in user sends their current and
 * new password. The dependency-free client validator mirrors the server Zod
 * schema before the POST; the API route re-validates and
 * calls the Supabase Auth service. Every outcome is an observable state — the
 * service's message (weak password / needs reauthentication / same password)
 * maps to Thai copy, never a blank screen. `force-dynamic`.
 *
 * Ticket #4: the copy moves into messages (`changePassword.intro`,
 * `changePassword.currentPassword`, `changePassword.newPassword`,
 * `changePassword.submit`, `changePassword.busy`, `changePassword.afterSuccess`,
 * `changePassword.fallbackSuspense`) so the Thai default and the English
 * switch both speak it; the missing-key fallback chain speaks first.
 */
export const dynamic = 'force-dynamic'

const formSchema = changePasswordFormRules

export default function ChangePasswordPage() {
  const t = useTranslations('changePassword')
  const tNav = useTranslations('nav')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  const handleSubmit = useCallback(
    (
      event: {
        preventDefault: () => void
        currentTarget: HTMLFormElement
      },
    ) => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      const parsed = formSchema.safeParse({
        currentPassword: form.get('currentPassword') ?? '',
        newPassword: form.get('newPassword') ?? '',
      })
      if (!parsed.success) {
        setBusy(false)
        if (parsed.error.issues.some((issue) => issue.path[0] === 'currentPassword')) {
          setMessage(t('currentPasswordError'))
        } else if (parsed.error.issues.some((issue) => issue.path[0] === 'newPassword')) {
          setMessage(t('newPasswordError'))
        } else {
          setMessage(t('error'))
        }
        return
      }

      setBusy(true)
      fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: parsed.data.currentPassword,
          newPassword: parsed.data.newPassword,
        }),
      })
        .then(async (res) => {
          const result = await res.json()
          if (result.ok && result.redirect) {
            window.location.href = result.redirect
            return
          }
          const detail = typeof result.detail === 'string' ? result.detail : ''
          if (res.status === 429 || /too many attempts|throttl/i.test(detail)) {
            const retryAfter = Number.parseInt(res.headers.get('Retry-After') ?? '', 10)
            const seconds = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 0
            setMessage(t('throttled', { seconds }))
            return
          }
          if (detail === 'weak_password') {
            setMessage(t('weakPassword'))
            return
          }
          if (detail === 'same_password') {
            setMessage(t('samePassword'))
            return
          }
          if (detail === 'current_password_invalid') {
            setMessage(t('currentPasswordInvalid'))
            return
          }
          if (
            res.status === 401 ||
            detail === 'reauthentication_needed' ||
            detail === 'no session' ||
            detail === 'session_revoked' ||
            detail === 'no-session-email'
          ) {
            setMessage(t('sessionExpired'))
            return
          }
          if (detail === 'not-configured') {
            setMessage(t('notConfigured'))
            return
          }
          // Raw service details stay out of the UI; the learner sees Thai copy.
          setMessage(t('error'))
        })
        .catch(() => setMessage(t('networkError')))
    },
    [t],
  )

  return (
    <Suspense fallback={<div>{t('fallbackSuspense')}</div>}>
      <div className="ppg-page-wrap">
        {/** The V3 #55 work-head idiom: the display-font title riding the
         * repo marker classes (`ppg-heading ppg-heading-text`) beside its own
         * face + the honest subline. The title copy REUSES the shipped
         * `nav.changePassword` label (no new string, no new Thai). */}
        <div className="ppg-work-head">
          <h1 className="ppg-heading ppg-heading-text ppg-work-head-title">
            {tNav('changePassword')}
          </h1>
          <p className="ppg-work-head-sub">{t('intro')}</p>
        </div>
        {/** The form rides the shipped `#55` work-card/work-form face — the
         * fields, ids, names, the zod-gated POST and the `/api/auth/change-
         * password` route stay BYTE-IDENTICAL; only `className` is added. */}
        <div className="ppg-work-card">
          <form method="post" onSubmit={handleSubmit} className="ppg-work-form">
            <label className="ppg-field-label" htmlFor="currentPassword">
              {t('currentPassword')}
            </label>
            <input
              id="currentPassword"
              name="currentPassword"
              type="password"
              className="ppg-input"
              required
              minLength={8}
              maxLength={72}
            />
            <label className="ppg-field-label" htmlFor="newPassword">
              {t('newPassword')}
            </label>
            <input
              id="newPassword"
              name="newPassword"
              type="password"
              className="ppg-input"
              required
              minLength={8}
              maxLength={72}
            />
            <button type="submit" className="ppg-button ppg-cta">
              {t('submit')}
            </button>
          </form>
        </div>
        {busy ? (
          <p className="ppg-state-line">{t('busy')}</p>
        ) : null}
        {message ? (
          <p className="ppg-state-line">{message}</p>
        ) : null}
        <p>
          <Link href="/profile" className="ppg-link">
            {t('intro')}
          </Link>{' — '}
          {t('afterSuccess')}
        </p>
      </div>
    </Suspense>
  )
}
