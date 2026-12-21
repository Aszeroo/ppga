'use client'

import { useEffect, useRef } from 'react'

/**
 * The two accessible pieces of the in-console admin mutation flow: the
 * inline confirmation panel (focus moves to the confirm button when armed)
 * and the live status/alert lines screen readers announce.
 */
export interface AdminConfirmPanelProps {
  confirmText: string
  groupLabel: string
  confirmLabel: string
  cancelLabel: string
  busy: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function AdminConfirmPanel({
  confirmText,
  groupLabel,
  confirmLabel,
  cancelLabel,
  busy,
  onConfirm,
  onCancel,
}: AdminConfirmPanelProps) {
  const confirmRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    confirmRef.current?.focus()
    return () => {
      if (previous && previous.isConnected) previous.focus()
    }
  }, [])

  return (
    <div
      className="ppg-work-card"
      data-ppg-admin-confirm="true"
      role="group"
      aria-label={groupLabel}
    >
      <p className="ppg-card-text">{confirmText}</p>
      <div className="ppg-work-chips">
        <button
          ref={confirmRef}
          type="button"
          className="ppg-btn-secondary"
          data-ppg-confirm-submit="true"
          onClick={onConfirm}
          disabled={busy}
        >
          {confirmLabel}
        </button>
        <button
          type="button"
          className="ppg-btn-secondary"
          onClick={onCancel}
          disabled={busy}
        >
          {cancelLabel}
        </button>
      </div>
    </div>
  )
}

export interface AdminActionStatusProps {
  busy: boolean
  busyLabel: string
  success: string
  error: string
}

export function AdminActionStatus({
  busy,
  busyLabel,
  success,
  error,
}: AdminActionStatusProps) {
  return (
    <>
      {busy ? (
        <p className="ppg-state-line" role="status">
          {busyLabel}
        </p>
      ) : null}
      {success ? (
        <p className="ppg-state-line" role="status">
          {success}
        </p>
      ) : null}
      {error ? (
        <p className="ppg-state-line" role="alert">
          {error}
        </p>
      ) : null}
    </>
  )
}
