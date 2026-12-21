'use client'

import { useCallback, useRef, useState } from 'react'

import { useRouter } from 'next/navigation'

import {
  submitAdminAction,
  type AdminActionFailureReason,
} from '../../lib/admin/actionResult'

/**
 * ADMIN-04: the shared in-console mutation flow for the admin forms.
 *
 * `arm(body)` moves the form into an accessible inline confirmation step
 * (no blocking `window.confirm`, so the console stays keyboard/screen-reader
 * friendly without a browser dialog). `confirm()` POSTs JSON via fetch while
 * the button is disabled/busy, then either announces the Thai success line
 * (`role="status"`) and refreshes the server-rendered state, or announces the
 * mapped Thai failure (`role="alert"`). Nothing navigates to raw JSON.
 */
export type AdminFormPhase = 'idle' | 'confirming' | 'busy' | 'success' | 'error'

export interface UseAdminActionOptions {
  action: string
  successMessage: string
  failureMessage: (reason: AdminActionFailureReason) => string
  confirmMessage: (body: Record<string, unknown>) => string
}

export interface UseAdminAction {
  phase: AdminFormPhase
  busy: boolean
  confirming: boolean
  confirmText: string
  success: string
  error: string
  arm: (body: Record<string, unknown>) => void
  confirm: () => void
  cancel: () => void
  fail: (message: string) => void
  clearFeedback: () => void
}

export function useAdminAction({
  action,
  successMessage,
  failureMessage,
  confirmMessage,
}: UseAdminActionOptions): UseAdminAction {
  const router = useRouter()
  const [phase, setPhase] = useState<AdminFormPhase>('idle')
  const [confirmText, setConfirmText] = useState('')
  const [pendingBody, setPendingBody] = useState<Record<string, unknown> | null>(null)
  const [success, setSuccess] = useState('')
  const [error, setError] = useState('')
  const inFlightRef = useRef(false)

  const clearFeedback = useCallback(() => {
    setError('')
    setSuccess('')
    // Editing a field after arming invalidates the confirmation: the panel
    // must never post a stale target/role/state that differs from the inputs.
    setPendingBody(null)
    setConfirmText('')
    setPhase((current) => (current === 'busy' ? current : 'idle'))
  }, [])

  const fail = useCallback((message: string) => {
    setPendingBody(null)
    setConfirmText('')
    setSuccess('')
    setError(message)
    setPhase('error')
  }, [])

  const arm = useCallback(
    (body: Record<string, unknown>) => {
      setError('')
      setSuccess('')
      setConfirmText(confirmMessage(body))
      setPendingBody(body)
      setPhase('confirming')
    },
    [confirmMessage],
  )

  const cancel = useCallback(() => {
    setPendingBody(null)
    setConfirmText('')
    setPhase('idle')
  }, [])

  const confirm = useCallback(() => {
    if (!pendingBody || phase === 'busy' || inFlightRef.current) return
    const body = pendingBody
    inFlightRef.current = true
    setPhase('busy')
    setError('')
    setSuccess('')
    void submitAdminAction(action, body).then((result) => {
      inFlightRef.current = false
      setPendingBody(null)
      setConfirmText('')
      if (result.ok) {
        setSuccess(successMessage)
        setPhase('success')
        router.refresh()
      } else {
        setError(failureMessage(result.reason))
        setPhase('error')
      }
    })
  }, [action, failureMessage, pendingBody, phase, router, successMessage])

  return {
    phase,
    busy: phase === 'busy',
    confirming: phase === 'confirming',
    confirmText,
    success,
    error,
    arm,
    confirm,
    cancel,
    fail,
    clearFeedback,
  }
}
