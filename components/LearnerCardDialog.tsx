'use client'

import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'

import { Icon } from './Icon'

/**
 * PPGA learner-card modal: the grid stays server-rendered (or client-rendered
 * from compact summaries), and this client shell gives each learner card one
 * accessible trigger that opens a native `<dialog>` with the chapter detail.
 *
 * TEACH-01 changes:
 * - the detail is mounted ONLY while the dialog is open, so closed dialogs
 *   contribute zero detail tables to the initial HTML (the lazy detail child
 *   fetches its rows on open);
 * - an explicit Tab trap + focusin guard keeps keyboard focus inside the
 *   modal even where the platform's native trap is incomplete, and focus
 *   returns to the card trigger on every close path;
 * - non-interactive status pills no longer carry their own tab stops.
 *
 * Native `showModal()` gives the dialog the top layer: focus is trapped,
 * Escape cancels it, and the page behind is inert. This component adds the
 * things the platform leaves to us: body scroll lock, backdrop-click close,
 * focus return to the card trigger, and reduced-motion aware CSS (in
 * `app/globals.css`).
 */
export interface LearnerCardDialogProps {
  /** The learner's PK; preserved on the card as `data-ppg-learner`. */
  learnerId: string
  /** The trigger's accessible name (the learner's name + student id). */
  triggerLabel: string
  /** The dialog heading's visible name. */
  headingName: string
  /** The student id, shown under the heading and announced as its description. */
  studentId: string
  /** The client-computed cleared/current line. */
  clearedLine: string
  /** The client-computed Final Test line. */
  finalTestLine: string
  /** The existing close copy (`reward.dismiss`), used as the close aria-label. */
  closeLabel: string
  /** The visible card content (name, id, scan strip, Final Test line). */
  children: ReactNode
  /** The lazy chapter detail, mounted only while the dialog is open. */
  detail: ReactNode
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function LearnerCardDialog({
  learnerId,
  triggerLabel,
  headingName,
  studentId,
  clearedLine,
  finalTestLine,
  closeLabel,
  children,
  detail,
}: LearnerCardDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const metaId = useId()
  const scrollLocked = useRef(false)
  const [isOpen, setIsOpen] = useState(false)

  function lockScroll() {
    if (scrollLocked.current) return
    scrollLocked.current = true
    document.body.style.overflow = 'hidden'
  }

  function unlockScroll() {
    if (!scrollLocked.current) return
    scrollLocked.current = false
    document.body.style.overflow = ''
  }

  function open() {
    const dialog = dialogRef.current
    if (!dialog || dialog.open) return
    setIsOpen(true)
    if (typeof dialog.showModal === 'function') {
      dialog.showModal()
    } else {
      // Old engines: keep the dialog usable, without the modal guarantees.
      dialog.setAttribute('open', '')
    }
    closeRef.current?.focus()
    lockScroll()
  }

  function close() {
    const dialog = dialogRef.current
    if (!dialog) return
    if (dialog.open) {
      if (typeof dialog.close === 'function') dialog.close()
      else dialog.removeAttribute('open')
    }
    setIsOpen(false)
    unlockScroll()
    triggerRef.current?.focus()
  }

  // A dialog unmounted while open must not leave the page scroll-locked.
  useEffect(() => () => unlockScroll(), [])

  // Keep focus inside the open modal even if something programmatic tries to
  // move it outside; native showModal already makes the rest inert.
  useEffect(() => {
    if (!isOpen) return
    const dialog = dialogRef.current
    if (!dialog) return
    const onFocusIn = (event: FocusEvent) => {
      if (!dialog.open) return
      if (event.target instanceof Node && !dialog.contains(event.target)) {
        const first = dialog.querySelector<HTMLElement>(FOCUSABLE)
        ;(first ?? closeRef.current ?? dialog).focus()
      }
    }
    document.addEventListener('focusin', onFocusIn)
    return () => document.removeEventListener('focusin', onFocusIn)
  }, [isOpen])

  // Escape closes natively; this runs for every close path (Escape, backdrop,
  // the close button) and puts focus back on the card that opened it.
  function handleClose() {
    setIsOpen(false)
    unlockScroll()
    triggerRef.current?.focus()
  }

  // Explicit Tab wrap for engines whose native modal trap is incomplete.
  function handleDialogKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== 'Tab') return
    const dialog = dialogRef.current
    if (!dialog) return
    const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (element) =>
        !element.hasAttribute('disabled') &&
        element.getAttribute('aria-hidden') !== 'true' &&
        element.getAttribute('tabindex') !== '-1',
    )
    if (focusable.length === 0) {
      event.preventDefault()
      dialog.focus()
      return
    }
    const first = focusable[0]!
    const last = focusable[focusable.length - 1]!
    const active = document.activeElement
    const inside = active instanceof Node && dialog.contains(active)
    if (event.shiftKey && (!inside || active === first)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && (!inside || active === last)) {
      event.preventDefault()
      first.focus()
    }
  }

  // The `<dialog>` element itself is the click target only for the backdrop:
  // clicks inside the panel hit its children, and clicks in the dialog's own
  // padding are inside its rect. Both must not close.
  function handleDialogClick(event: MouseEvent<HTMLDialogElement>) {
    const dialog = dialogRef.current
    if (!dialog || event.target !== dialog) return
    const rect = dialog.getBoundingClientRect()
    const inside =
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom
    if (!inside) close()
  }

  return (
    <div className="ppg-status-card ppg-teacher-card" data-ppg-learner={learnerId}>
      <div className="ppg-teacher-card-body">{children}</div>

      <button
        ref={triggerRef}
        type="button"
        className="ppg-teacher-card-trigger"
        aria-label={triggerLabel}
        aria-haspopup="dialog"
        onClick={open}
      >
        <span className="ppg-teacher-card-chevron" aria-hidden="true">
          <Icon name="play" size={12} />
        </span>
      </button>

      <dialog
        ref={dialogRef}
        className="ppg-teacher-dialog"
        aria-labelledby={titleId}
        aria-describedby={metaId}
        tabIndex={-1}
        onClick={handleDialogClick}
        onKeyDown={handleDialogKeyDown}
        onClose={handleClose}
      >
        <div className="ppg-teacher-dialog-inner">
          <div className="ppg-teacher-dialog-head">
            <div className="ppg-teacher-dialog-ident">
              <h2 id={titleId} className="ppg-teacher-dialog-title">
                {headingName}
              </h2>
              <p id={metaId} className="ppg-teacher-card-meta ppg-teacher-dialog-meta">
                {studentId}
              </p>
            </div>
            <button
              ref={closeRef}
              type="button"
              className="ppg-teacher-dialog-close"
              aria-label={closeLabel}
              onClick={close}
            >
              <span aria-hidden="true">×</span>
            </button>
          </div>

          <div className="ppg-teacher-dialog-summary">
            <p className="ppg-teacher-card-line">{clearedLine}</p>
            <p className="ppg-teacher-card-line">{finalTestLine}</p>
          </div>

          <div className="ppg-teacher-dialog-body">{isOpen ? detail : null}</div>
        </div>
      </dialog>
    </div>
  )
}
