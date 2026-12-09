"use client"

import { Suspense } from 'react'

import { useCallback, useState } from 'react'

import { z } from 'zod'

import { useTranslations } from 'next-intl'

import { LanguageSelectorPill } from '../../../components/LanguageSelectorPill'
import { LOGIN_HANDLE_PATTERN, normalizeLoginIdentifier } from '../../../lib/loginHandle'
import { Icon } from '../../../components/Icon'

/**
 * Ticket #3 login page — client-side submit so the POST body is JSON (the API
 * route parses `req.json()`), with Zod validating before the network call. The
 * observable outcome is one of: signed-in (the response carries `redirect`),
 * a validation error naming the field, or an Auth-service error carried
 * verbatim. Nothing here is a blank screen. `force-dynamic` so `next build`
 * never pre-render a snapshot of an unconfigured service.
 *
 * Ticket #4: every copy string moves to the messages files (`login.intro`,
 * `login.identifier`, `login.password`, `login.submit`, `login.busy`,
 * `login.afterSuccess`, `login.fallbackSuspense`) so the Thai default and the
 * explicit English switch both speak it, and the missing-key fallback chain
 * has a leg to speak before any raw key reaches the browser.
 */
export const dynamic = 'force-dynamic'

const identifierSchema = z
  .string()
  .trim()
  .min(3)
  .max(50)
  .regex(LOGIN_HANDLE_PATTERN)

const formSchema = z
  .object({
    identifier: identifierSchema,
    password: z.string().min(8).max(72),
  })
  .strict()

export default function LoginPage() {
  const t = useTranslations('login')
  const tShell = useTranslations('shell')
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
      // The server accepts the bare handle, its internal email form, any
      // casing and surrounding whitespace. The client gate must not reject
      // what the server accepts, so normalise before the Zod parse.
      const parsed = formSchema.safeParse({
        identifier: normalizeLoginIdentifier(String(form.get('identifier') ?? '')),
        password: form.get('password') ?? '',
      })
      if (!parsed.success) {
        setBusy(false)
        if (parsed.error.issues.some((issue) => issue.path[0] === 'identifier')) {
          setMessage(t('identifierError'))
        } else {
          setMessage(
            parsed.error.issues.map((i) => `${String(i.path[0] ?? 'input')}: ${i.message}`).join(' · '),
          )
        }
        return
      }

      setBusy(true)
      fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed.data),
      })
        .then(async (res) => {
          const result = await res.json()
          if (result.ok && result.redirect) {
            window.location.href = result.redirect
            return
          }
          const detail = typeof result.detail === 'string' ? result.detail : ''
          // A throttled refusal (429, or the guard's own detail string) speaks
          // the localised copy; the guard's `Retry-After` header drives the
          // optional wait time (0 = omit it).
          if (res.status === 429 || /too many attempts|throttl/i.test(detail)) {
            const retryAfter = Number.parseInt(res.headers.get('Retry-After') ?? '', 10)
            const seconds = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 0
            setMessage(t('throttled', { seconds }))
            return
          }
          if (/Invalid login credentials/i.test(detail)) {
            setMessage(t('invalidCredentials'))
            return
          }
          // Every other server detail stays verbatim (the existing contract).
          setMessage(result.detail ?? `HTTP ${res.status}`)
        })
        .catch(() => setMessage('network error'))
    },
    [t],
  )

  /**
   * PPGA #49 (owner preview review): the login page IS the V3 design's
   * `#s-login` title screen — the decorated stage the standalone Shell
   * renders (the floating clouds/sparkles/squares), and HERE the design's
   * centred card verbatim: the 🎓 mascot, the pixel `PPGA` wordmark (pink +
   * the blue/purple pixel shadow), the gradient `ยินดีต้อนรับ!`, the two-line
   * gamified blurb, the labelled inputs (the design's placeholders), the ONE
   * full-width pink CTA inside the card, and the language switch on the card
   * (`LanguageSelectorPill` — the same select + POST the frame's switcher
   * ships). The OLD-corpus strings the review flagged (`ร.บักะนัักเรียน`,
   * `รหัส`, `ลงชื่อ`) are replaced by the design's OWN bytes (extracted
   * byte-exactly from `UI_UX_design/index.html` into the messages files).
   *
   * HARD CONSTRAINT — the FORM CONTRACT is byte-identical to what #3/#41
   * shipped: the same `identifier`/`password` names + ids, the same input
   * types + required/minLength/maxLength, the same client-side submit (the
   * `#api/auth/login` fetch, no form action), the same Zod gate, and the
   * same busy/message copy lines. Only the markup AROUND the form, the
   * classes and the copy changed; the e2e selectors (`#identifier`,
   * `#password`, the submit's accessible name) hold untouched.
   */
  return (
    <Suspense fallback={<div>{t('fallbackSuspense')}</div>}>
      <section className="ppg-login-card ppg-login-card-split ppg-strip-top">
        <div className="ppg-login-brand">
          <div className="ppg-mascot" aria-hidden="true">
            <Icon name="cap" size={56} />
          </div>
          <h1 className="ppg-title-h1">{tShell('logo')}</h1>
          <p className="ppg-title-welcome">{t('welcome')}</p>
          <p className="ppg-title-sub ppg-title-blurb">
            {t('blurbLine1')}
            <br />
            {t('blurbLine2')}
          </p>
        </div>
        <div className="ppg-login-form-panel">
          <form className="ppg-login-form" method="post" onSubmit={handleSubmit}>
            <div className="ppg-login-field">
              <label className="ppg-field-label" htmlFor="identifier">{t('identifier')}</label>
              <input
                id="identifier"
                name="identifier"
                className="ppg-input"
                placeholder={t('identifierPlaceholder')}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                aria-describedby="identifier-hint"
                required
                minLength={3}
                maxLength={50}
              />
              <p id="identifier-hint" className="ppg-field-hint">
                {t('identifierHint')}
              </p>
            </div>
            <div className="ppg-login-field">
              <label className="ppg-field-label" htmlFor="password">{t('password')}</label>
              <input
                id="password"
                name="password"
                type="password"
                className="ppg-input"
                placeholder={t('passwordPlaceholder')}
                autoComplete="current-password"
                required
                minLength={8}
                maxLength={72}
              />
            </div>
            <button type="submit" className="ppg-button ppg-cta ppg-cta-block">
              {t('submit')}
            </button>
          </form>
          {busy ? <p className="ppg-form-note">{t('busy')}</p> : null}
          {message ? <p className="ppg-form-note">{message}</p> : null}
          {/** The switch on the card — the design's `.lang-sw` row (the same
           * select mechanics as the frame's switcher: the `/api/locale` POST +
           * the locale navigation). */}
          <LanguageSelectorPill />
          <p className="ppg-title-sub ppg-title-after">
            {t('intro')} — {t('afterSuccess')}
          </p>
        </div>
      </section>
    </Suspense>
  )
}
