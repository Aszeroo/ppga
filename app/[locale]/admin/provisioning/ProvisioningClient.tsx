"use client"

import { Suspense, useCallback, useMemo, useRef, useState } from 'react'

import { useTranslations } from 'next-intl'
import { Link } from '../../../../lib/i18n/routing'

import type { ProvisionLine, ProvisionLineStatus } from '../../../../lib/provision/roster'
import {
  FULL_NAME_MAX_CHARS,
  ROSTER_MAX_CHARS,
  STUDENT_ID_MAX_CHARS,
  previewRoster,
  previewSingle,
  type ProvisionPreviewCounts,
} from '../../../../lib/provision/preview'

/**
 * Admin/Teacher provisioning (ADMIN-05). The paste + single-add forms still
 * POST to `/api/admin/provision` (the route re-validates and gates), but the
 * admin now sees an exact preview BEFORE any create: parsed line statuses
 * (ready / duplicate / malformed) against the handles loaded by the server
 * page, a live character counter against the 8,192-character server cap, a
 * Thai template + help, an explicit confirmation step listing what will be
 * created, distinct submit labels per form, and disabled controls while busy.
 * The printable credential handout renders ONLY after a successful create
 * (`status === 'ok'`), never on an error or a rejected line. Every submitted
 * line — including rejected ones — reaches the server route, which audits the
 * outcome (phase 1 fixed the null-target RPC call shape).
 *
 * Phase 0 ADMIN-01/security guards stay: no raw detail tokens render, the
 * server layout owns access, and the admin-only user-list link stays hidden
 * from teachers (`canViewUsers`).
 */
const NO_EXISTING_HANDLES: string[] = []

interface ProvisionResponse {
  status: 'ok' | 'empty' | 'error' | 'denied' | 'unauthorized' | 'not-configured'
  lines?: ProvisionLine[]
}

interface ProvisionBody {
  roster?: string
  student_id?: string
  full_name?: string
}

interface PendingConfirm {
  kind: 'roster' | 'single'
  body: ProvisionBody
  lines: ProvisionLine[]
  counts: ProvisionPreviewCounts
}

function LineList({ lines }: { lines: ProvisionLine[] }) {
  const t = useTranslations('admin')
  return (
    <ul className="ppg-provision-lines">
      {lines.map((line, index) => (
        <li
          className="ppg-provision-line"
          data-ppg-provision-line-status={line.result}
          key={`${line.student_id}-${line.result}-${index}`}
        >
          <span className="ppg-provision-line-id">{line.student_id || '—'}</span>
          <span className="ppg-provision-line-name">{line.full_name || '—'}</span>
          <span className="ppg-provision-line-status">
            {t(`provisioning.previewLine.${line.result as ProvisionLineStatus}`)}
          </span>
        </li>
      ))}
    </ul>
  )
}

function Report({ lines }: { lines?: ProvisionLine[] }) {
  const t = useTranslations('admin')
  return (
    <section aria-label={t('provisioning.report')} className="ppg-work-card" data-ppg-provision-report="true">
      <h2 className="ppg-list-title">{t('provisioning.report')}</h2>
      {lines && lines.length > 0 ? (
        <div className="ppg-board-list">
          {lines.map((line: ProvisionLine, index: number) => (
            <p className="ppg-board-item" key={`${line.student_id}-${line.result}-${index}`}>
              {line.student_id} — {line.full_name} ({t(`provisioning.line.${line.result}`)})
            </p>
          ))}
        </div>
      ) : (
        <p className="ppg-state-line">{t('provisioning.states.empty')}</p>
      )}
    </section>
  )
}

function Handout({ lines }: { lines: ProvisionLine[] }) {
  const t = useTranslations('admin')
  const created = lines.filter((line) => line.result === 'created' && Boolean(line.temp_password))
  if (created.length === 0) return null
  return (
    <section
      aria-label={t('provisioning.handoutTitle')}
      className="ppg-work-card ppg-provision-handout"
      data-ppg-provision-handout="true"
    >
      <h2 className="ppg-list-title">{t('provisioning.handoutTitle')}</h2>
      <p className="ppg-card-text">{t('provisioning.handoutHint')}</p>
      <ul className="ppg-provision-lines">
        {created.map((line, index) => (
          <li className="ppg-provision-handout-row" key={`${line.student_id}-${index}`}>
            <span>
              {line.student_id} — {line.full_name}
            </span>
            <strong className="ppg-temp-password" data-ppg-temp-password="true">
              {line.temp_password}
            </strong>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function ProvisioningClient({
  canViewUsers,
  existingHandles = NO_EXISTING_HANDLES,
}: {
  canViewUsers: boolean
  existingHandles?: string[]
}) {
  const t = useTranslations('admin')
  const [rosterText, setRosterText] = useState('')
  const [singleId, setSingleId] = useState('')
  const [singleName, setSingleName] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [lines, setLines] = useState<ProvisionLine[] | undefined>()
  const [succeeded, setSucceeded] = useState(false)
  const [pending, setPending] = useState<PendingConfirm | null>(null)
  const [createdHandles, setCreatedHandles] = useState<string[]>([])
  const creatingRef = useRef(false)
  const knownHandles = useMemo(
    () => Array.from(new Set([...existingHandles, ...createdHandles].map((handle) => handle.toLowerCase()))),
    [existingHandles, createdHandles],
  )

  const rosterPreview = useMemo(
    () => previewRoster(rosterText, knownHandles),
    [rosterText, knownHandles],
  )
  const singlePreview = useMemo(
    () => previewSingle(singleId, singleName, knownHandles),
    [singleId, singleName, knownHandles],
  )

  const executeCreate = useCallback(
    async (confirm: PendingConfirm) => {
      if (creatingRef.current) return
      creatingRef.current = true
      setBusy(true)
      setMessage('')
      try {
        const res = await fetch('/api/admin/provision', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(confirm.body),
        })
        const state = (await res.json()) as ProvisionResponse
        setLines(state.lines)
        if (state.status === 'ok') {
          setSucceeded(true)
          setMessage('')
          const created = (state.lines ?? [])
            .filter((line) => line.result === 'created')
            .map((line) => line.student_id.toLowerCase())
          if (created.length > 0) {
            setCreatedHandles((current) => Array.from(new Set([...current, ...created])))
          }
        } else if (state.status === 'empty') {
          setSucceeded(false)
          setMessage(t('provisioning.states.empty'))
        } else if (state.status === 'denied') {
          setSucceeded(false)
          setMessage(t('provisioning.states.denied'))
        } else if (state.status === 'unauthorized') {
          setSucceeded(false)
          setMessage(t('provisioning.states.unauthorized'))
        } else if (state.status === 'not-configured') {
          setSucceeded(false)
          setMessage(t('provisioning.states.notConfigured'))
        } else {
          setSucceeded(false)
          setMessage(t('errors.error'))
        }
      } catch {
        setSucceeded(false)
        setMessage(t('errors.network'))
      } finally {
        creatingRef.current = false
        setBusy(false)
        setPending(null)
      }
    },
    [t],
  )

  // fallow-ignore-next-line complexity
  const handleSubmit = useCallback(
    (event: { preventDefault: () => void; currentTarget: HTMLFormElement }) => {
      event.preventDefault()
      if (busy) return
      const form = new FormData(event.currentTarget)
      const kind = String(form.get('ppg_provision_kind') ?? 'roster')

      if (kind === 'roster') {
        if (rosterText.trim() === '') {
          setMessage(t('provisioning.states.empty'))
          setLines(undefined)
          setSucceeded(false)
          setPending(null)
          return
        }
        if (rosterPreview.tooLong) {
          setMessage(t('provisioning.tooLong'))
          setLines(undefined)
          setSucceeded(false)
          setPending(null)
          return
        }
        if (rosterPreview.lines.length === 0) {
          setMessage(t('provisioning.states.empty'))
          setLines(undefined)
          setSucceeded(false)
          setPending(null)
          return
        }
        setMessage('')
        setLines(undefined)
        setSucceeded(false)
        setPending({
          kind: 'roster',
          body: { roster: rosterText },
          lines: rosterPreview.lines,
          counts: rosterPreview.counts,
        })
        return
      }

      if (singleId.trim() === '' || singleName.trim() === '') {
        setMessage(t('errors.invalidInput'))
        setLines(undefined)
        setSucceeded(false)
        setPending(null)
        return
      }
      if (singlePreview.line.result === 'malformed') {
        setMessage(t('errors.invalidInput'))
        setLines(undefined)
        setSucceeded(false)
        setPending(null)
        return
      }
      setMessage('')
      setLines(undefined)
      setSucceeded(false)
      setPending({
        kind: 'single',
        body: { student_id: singleId.trim(), full_name: singleName.trim() },
        lines: singlePreview.lines,
        counts: singlePreview.counts,
      })
    },
    [busy, rosterPreview, rosterText, singleId, singleName, singlePreview, t],
  )

  const handoutLines = succeeded && lines ? lines : []

  return (
    <Suspense fallback={<div>{t('states.fallbackSuspense')}</div>}>
      <div className="ppg-page-wrap">
        <div className="ppg-work-head">
          <h1 className="ppg-heading ppg-heading-text ppg-work-head-title">{t('provisioning.title')}</h1>
          <p className="ppg-work-head-sub">{t('provisioning.intro')}</p>
        </div>

        <div className="ppg-work-card">
          <p className="ppg-card-text ppg-provision-help">{t('provisioning.help')}</p>
          <p className="ppg-state-line ppg-provision-template">
            <strong>{t('provisioning.templateLabel')}:</strong> {t('provisioning.template')}
          </p>
          <form
            method="post"
            onSubmit={handleSubmit}
            data-ppg-provision-form="roster"
            className="ppg-work-form"
            aria-label={t('provisioning.paste')}
          >
            <label className="ppg-field-label" htmlFor="provision_roster">{t('provisioning.paste')}</label>
            <textarea
              className="ppg-input"
              id="provision_roster"
              name="roster"
              required
              placeholder={t('provisioning.placeholder')}
              value={rosterText}
              onChange={(event) => {
                setRosterText(event.target.value)
                if (pending) setPending(null)
              }}
              aria-describedby="provision_roster_counter"
              aria-invalid={rosterPreview.tooLong ? true : undefined}
            />
            <input type="hidden" name="ppg_provision_kind" value="roster" />
            <p id="provision_roster_counter" className="ppg-state-line ppg-field-hint" aria-live="polite">
              {t('provisioning.charCount', { count: rosterPreview.charCount, max: ROSTER_MAX_CHARS })}
            </p>
            {rosterPreview.tooLong ? (
              <p className="ppg-state-line ppg-inline-error" role="alert">{t('provisioning.tooLong')}</p>
            ) : null}
            <button className="ppg-btn-secondary" type="submit" disabled={busy}>
              {t('provisioning.submitRoster')}
            </button>
          </form>

          {rosterText.trim() !== '' ? (
            <section
              aria-label={t('provisioning.previewTitle')}
              className="ppg-provision-preview"
              data-ppg-provision-preview="roster"
              aria-live="polite"
            >
              <h2 className="ppg-list-title">{t('provisioning.previewTitle')}</h2>
              <p className="ppg-state-line" data-ppg-provision-preview-summary="roster">
                {t('provisioning.previewSummary', {
                  valid: rosterPreview.counts.create,
                  duplicate: rosterPreview.counts.duplicate,
                  invalid: rosterPreview.counts.malformed,
                })}
              </p>
              <LineList lines={rosterPreview.lines} />
            </section>
          ) : null}
        </div>

        <div className="ppg-work-card">
          <form
            method="post"
            onSubmit={handleSubmit}
            data-ppg-provision-form="single"
            className="ppg-work-form"
            aria-label={t('provisioning.single')}
          >
            <label className="ppg-field-label" htmlFor="provision_student_id">{t('users.studentId')}</label>
            <input
              className="ppg-input"
              id="provision_student_id"
              name="student_id"
              required
              minLength={3}
              maxLength={STUDENT_ID_MAX_CHARS}
              autoComplete="off"
              value={singleId}
              onChange={(event) => {
                setSingleId(event.target.value)
                if (pending) setPending(null)
              }}
            />
            <label className="ppg-field-label" htmlFor="provision_full_name">{t('users.fullName')}</label>
            <input
              className="ppg-input"
              id="provision_full_name"
              name="full_name"
              required
              minLength={1}
              maxLength={FULL_NAME_MAX_CHARS}
              autoComplete="off"
              value={singleName}
              onChange={(event) => {
                setSingleName(event.target.value)
                if (pending) setPending(null)
              }}
            />
            <input type="hidden" name="ppg_provision_kind" value="single" />
            <button className="ppg-btn-secondary" type="submit" disabled={busy}>
              {t('provisioning.submitSingle')}
            </button>
          </form>
          {singleId.trim() !== '' || singleName.trim() !== '' ? (
            <section
              aria-label={t('provisioning.previewTitle')}
              className="ppg-provision-preview"
              data-ppg-provision-preview="single"
              aria-live="polite"
            >
              <p className="ppg-state-line" data-ppg-provision-preview-summary="single">
                {t('provisioning.previewSummary', {
                  valid: singlePreview.counts.create,
                  duplicate: singlePreview.counts.duplicate,
                  invalid: singlePreview.counts.malformed,
                })}
              </p>
              <LineList lines={singlePreview.lines} />
            </section>
          ) : null}
        </div>

        {busy ? <p className="ppg-state-line" role="status">{t('provisioning.busy')}</p> : null}
        {message ? <p className="ppg-state-line" role="alert">{message}</p> : null}

        {pending ? (
          <section
            aria-label={t('provisioning.confirmTitle')}
            role="group"
            className="ppg-work-card ppg-provision-confirm"
            data-ppg-provision-confirm={pending.kind}
          >
            <h2 className="ppg-list-title">{t('provisioning.confirmTitle')}</h2>
            <p className="ppg-card-text">
              {t('provisioning.confirmSummary', {
                create: pending.counts.create,
                duplicate: pending.counts.duplicate,
                malformed: pending.counts.malformed,
              })}
            </p>
            <LineList lines={pending.lines} />
            <div className="ppg-dialog-actions">
              <button
                type="button"
                className="ppg-btn-secondary"
                onClick={() => setPending(null)}
                disabled={busy}
              >
                {t('provisioning.cancel')}
              </button>
              <button
                type="button"
                className="ppg-btn-secondary"
                onClick={() => void executeCreate(pending)}
                disabled={busy}
              >
                {busy ? t('provisioning.busy') : t('provisioning.confirmCreate')}
              </button>
            </div>
          </section>
        ) : null}

        {lines ? <Report lines={lines} /> : null}
        <Handout lines={handoutLines} />

        {canViewUsers ? (
          <p>
            <Link className="ppg-link" href="/admin/users">{t('provisioning.linkUsers')}</Link>
          </p>
        ) : null}
      </div>
    </Suspense>
  )
}
