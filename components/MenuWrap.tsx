'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

import { Icon } from './Icon'

/**
 * The mobile collapse affordance, the SAME Shell concept on small screens
 * (the issue: "primary nav collapses into a compact accessible menu; learner
 * status stays visible; no sidebar"). The toggle is a real `button` (native
 * keyboard + the browser's visible focus; the `.ppg-menu-toggle` class rides
 * the focus-ring + reduced-motion rules in `app/globals.css`) with
 * `aria-controls` pointing at the menu container (the `<section>` this
 * component renders) and `aria-expanded` communicating the collapsed / open
 * state (state never by colour alone, `story #10`: a screen-reader hears the
 * collapsed/expanded state; `story #8`: keyboard-operable, visible focus;
 * reduced-motion safe: the `.ppg-*` classes' `transition/animation-duration:
 * 0s` in the shipped stylesheet keep the menu discrete).
 *
 * A11Y-01 drawer behaviour (mobile overlay):
 * - opening moves focus into the menu (first focusable item, or the menu
 *   container itself when it has none);
 * - Tab / Shift+Tab are trapped inside the toggle + open menu so focus never
 *   reaches the obscured page behind the overlay; if focus is moved outside
 *   the drawer by any other means the drawer closes;
 * - Escape closes the drawer and restores focus to the toggle;
 * - a pointer press outside the toggle/menu closes the drawer;
 * - the background page is scroll-locked while open (the body overflow is
 *   restored when it closes);
 * - the icon switches between the menu and close glyphs so the visual state
 *   matches `aria-expanded`.
 *
 * The `open` state only flips the wrapper's `.ppg-nav-open` class, the CSS
 * media queries decide what is visible: on mobile the collapsed menu hides
 * the `.ppg-nav-item` links (`display: none`, never Tab-trapable), the open
 * menu shows them; on desktop the toggle is hidden and every item stays
 * visible (the `min-width: 1000px` rules, PPGA #51 moved the tablet
 * breakpoint to the V3 design sheet's boundary). The learner's status (the
 * `XPHud`) is never inside the collapsed content, the HUD stays in the
 * Shell's right cluster on every width (`story #9`: status preserved).
 *
 * PPGA #51: the toggle's FACE moved to the `.ppg-menu-toggle` class in
 * `app/globals.css` (the V3 burger, the inline token style used to override
 * the class); the component carries only behavior + ARIA state.
 */
export interface MenuWrapProps {
  labels: { menuLabel: string; openLabel: string; closeLabel: string }
  /** The id the toggle's `aria-controls` targets AND the open menu
   * container's own id (the real Shell uses `ppg-nav-menu`; the gallery demo
   * overrides it so a demo page never duplicates the live nav's id). */
  menuId?: string
  /** The toggle's own id (same reasoning, one id per document). */
  toggleId?: string
  children: ReactNode
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function focusableIn(menu: HTMLElement | null): HTMLElement[] {
  if (!menu) return []
  return Array.from(menu.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (element) =>
      !element.hasAttribute('disabled') &&
      element.getAttribute('aria-hidden') !== 'true' &&
      !element.hidden,
  )
}

export function MenuWrap({ labels, menuId = 'ppg-nav-menu', toggleId = 'ppg-menu-toggle', children }: MenuWrapProps) {
  const [open, setOpen] = useState(false)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLElement>(null)

  const close = useCallback((restoreFocus: boolean) => {
    const active = document.activeElement
    const focusWasInsideMenu = active instanceof Node && menuRef.current?.contains(active) === true
    setOpen(false)
    if (restoreFocus || focusWasInsideMenu) toggleRef.current?.focus()
  }, [])

  const toggleOpen = useCallback(() => {
    if (open) {
      close(true)
      return
    }
    if (typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 1024px)').matches) {
      return
    }
    setOpen(true)
  }, [open, close])

  useEffect(() => {
    if (!open) return
    const menu = menuRef.current
    const toggle = toggleRef.current

    // Move focus into the menu on open so the first Tab lands on the first
    // menu destination and screen readers hear the menu's own content.
    const first = focusableIn(menu)[0]
    ;(first ?? menu)?.focus()

    // Lock background scrolling while the overlay is open; restore the
    // previous value on close/unmount.
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    // Mark the rest of the app inert/aria-hidden while the drawer is open so
    // pointer/AT virtual-cursor users cannot interact with obscured content.
    const navRoot = toggle?.closest('.ppg-nav') ?? null
    const appRoot = navRoot?.parentElement ?? null
    const inertSiblings = appRoot && navRoot
      ? Array.from(appRoot.children).filter(
          (child): child is HTMLElement => child instanceof HTMLElement && child !== navRoot,
        )
      : []
    const inertPrev = inertSiblings.map((element) => ({
      element,
      inert: element.hasAttribute('inert'),
      ariaHidden: element.getAttribute('aria-hidden'),
    }))
    for (const element of inertSiblings) {
      element.setAttribute('inert', '')
      element.setAttribute('aria-hidden', 'true')
    }

    // Rotating/resizing to the desktop rail closes the mobile overlay so the
    // body scroll lock and focus trap never linger on a hidden toggle.
    const media =
      typeof window.matchMedia === 'function' ? window.matchMedia('(min-width: 1024px)') : null
    const onMediaChange = (event: MediaQueryListEvent) => {
      if (event.matches) setOpen(false)
    }
    if (media) {
      if (typeof media.addEventListener === 'function') media.addEventListener('change', onMediaChange)
      else media.addListener?.(onMediaChange)
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        close(true)
        return
      }
      if (event.key !== 'Tab') return

      const list = [...(toggle ? [toggle] : []), ...focusableIn(menu)]
      if (list.length === 0) {
        event.preventDefault()
        menu?.focus()
        return
      }
      const active = document.activeElement
      const firstElement = list[0]
      const lastElement = list[list.length - 1]
      const inside = active === toggle || (menu !== null && active instanceof Node && menu.contains(active))
      if (!inside) {
        event.preventDefault()
        firstElement.focus()
        return
      }
      if (event.shiftKey && active === firstElement) {
        event.preventDefault()
        lastElement.focus()
      } else if (!event.shiftKey && active === lastElement) {
        event.preventDefault()
        firstElement.focus()
      }
    }

    const onPointerDown = (event: Event) => {
      const target = event.target as Node | null
      if (!target) return
      if (toggle?.contains(target) || menu?.contains(target)) return
      // The backdrop handles its own close on click, so pointer-down does
      // not unmount it before the click and let it fall through to content.
      if (target instanceof Element && target.closest('[data-ppg-menu-backdrop]')) return
      close(false)
    }

    // Focus leaving both the toggle and the open menu closes the drawer
    // (a keyboard/AT user is never left focused on obscured page content).
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target as Node | null
      if (!target) return
      if (toggle?.contains(target) || menu?.contains(target)) return
      close(false)
    }

    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('focus', onFocusIn, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('focus', onFocusIn, true)
      document.body.style.overflow = previousOverflow
      for (const { element, inert, ariaHidden } of inertPrev) {
        if (!inert) element.removeAttribute('inert')
        if (ariaHidden === null) element.removeAttribute('aria-hidden')
        else element.setAttribute('aria-hidden', ariaHidden)
      }
      if (media) {
        if (typeof media.removeEventListener === 'function') media.removeEventListener('change', onMediaChange)
        else media.removeListener?.(onMediaChange)
      }
    }
  }, [open, close])

  return (
    <>
      {open ? (
        <div
          className="ppg-nav-backdrop"
          data-ppg-menu-backdrop="true"
          aria-hidden="true"
          onClick={() => close(false)}
        />
      ) : null}
      <button
        // the `.ppg-menu-toggle` class is the focus ring + the reduced-motion
        // target in `app/globals.css`; on desktop the media query hides it.
        ref={toggleRef}
        className="ppg-menu-toggle"
        type="button"
        id={toggleId}
        aria-controls={menuId}
        aria-expanded={open ? 'true' : 'false'}
        aria-label={open ? labels.closeLabel : labels.menuLabel}
        onClick={toggleOpen}
      >
        <Icon name={open ? 'close' : 'menu'} size={20} />
      </button>
      <section
        ref={menuRef}
        id={menuId}
        className={`ppg-menu-wrap${open ? ' ppg-nav-open' : ''}`}
        data-ppg-menu-panel="true"
        tabIndex={-1}
      >
        {children}
      </section>
    </>
  )
}
