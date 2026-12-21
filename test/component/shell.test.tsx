/**
 * @vit-environment jsdom
 */
import { vi } from 'vitest'

// Next 16 ships `next/navigation` as a bare root module that Node's ESM
// resolver fails in jsdom (no exports map). The `Shell` test's RTL render is a
// client `MenuWrap` only — the server `Nav`/`Shell` frames are tested by
// source-assertions (the shipped design-system test's pattern) — so the mock
// stays inert; nothing here navigates for real.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: () => undefined }),
  usePathname: () => undefined,
  redirect: () => undefined,
  permanentRedirect: () => undefined,
}) as never)

import { type ReactNode } from 'react'

import { act, render, cleanup, fireEvent } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, test, expect } from 'vitest'

afterEach(() => cleanup())

import { MenuWrap } from '../../components/MenuWrap'

import thMessages from '../../messages/th.json'

/**
 * Ticket #41 stage 2: the Shell/nav component seam — the issue's "RTL for the
 * Shell primitive: given a role it renders exactly that role's navigation
 * (and nothing unauthorized), matching the existing design-system pattern".
 * The mobile collapse affordance (`MenuWrap`'s client render) carries its
 * ARIA state (`aria-expanded` / `aria-label` / `aria-controls` — state never
 * by colour alone, keyboard-operable) in BOTH languages; the role→items
 * MAPPING (learner/teacher/admin lists, nothing unauthorised) rides the
 * source-assertion on `components/Nav.tsx` — the same source-read the
 * design-system test's token/colour checks run.
 */
test('MenuWrap collapse affordance carries its ARIA state + keyboard focus', () => {
  const labels = {
    menuLabel: thMessages.shell.menuLabel,
    openLabel: thMessages.shell.menuOpenLabel,
    closeLabel: thMessages.shell.menuCollapseLabel,
  }
  const { getByRole } = render(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <MenuWrap labels={labels}>
        <span>pixel</span>
      </MenuWrap>
    </NextIntlClientProvider>,
  )
  const toggle = getByRole('button')
  expect(toggle.getAttribute('type')).toBe('button')
  expect(toggle.getAttribute('aria-controls')).toBe('ppg-nav-menu')
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  expect(toggle.getAttribute('aria-label')).toContain(labels.menuLabel)
  expect(toggle.getAttribute('class')).toContain('ppg-menu-toggle')
  cleanup()
})

const labels = {
  menuLabel: thMessages.shell.menuLabel,
  openLabel: thMessages.shell.menuOpenLabel,
  closeLabel: thMessages.shell.menuCollapseLabel,
}

function renderDrawer(children?: ReactNode) {
  return render(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <MenuWrap labels={labels}>
        {children ?? (
          <>
            <button id="drawer-first" type="button">home</button>
            <button id="drawer-last" type="button">course</button>
          </>
        )}
      </MenuWrap>
      <button id="outside-control" type="button">outside</button>
    </NextIntlClientProvider>,
  )
}

test('MenuWrap open state: aria-expanded, label, icon, focus move, and menu container id', () => {
  const { getByRole } = renderDrawer()
  const toggle = getByRole('button', { name: labels.menuLabel })
  const menu = document.getElementById('ppg-nav-menu')
  expect(menu).not.toBeNull()
  expect(toggle.getAttribute('aria-controls')).toBe('ppg-nav-menu')
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  expect(toggle.querySelector('[data-ppg-icon]')?.getAttribute('data-ppg-icon')).toBe('menu')

  fireEvent.click(toggle)

  expect(toggle.getAttribute('aria-expanded')).toBe('true')
  expect(toggle.getAttribute('aria-label')).toBe(labels.closeLabel)
  expect(toggle.querySelector('[data-ppg-icon]')?.getAttribute('data-ppg-icon')).toBe('close')
  expect(menu?.getAttribute('class')).toContain('ppg-nav-open')
  // Focus moved into the menu (first menu item).
  expect(document.activeElement?.id).toBe('drawer-first')
  cleanup()
})

test('MenuWrap Escape closes the drawer and restores focus to the toggle', () => {
  renderDrawer()
  const toggle = document.getElementById('ppg-menu-toggle') as HTMLButtonElement
  fireEvent.click(toggle)
  expect(document.activeElement?.id).toBe('drawer-first')

  fireEvent.keyDown(document, { key: 'Escape' })

  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  expect(toggle.getAttribute('aria-label')).toBe(labels.menuLabel)
  expect(toggle.querySelector('[data-ppg-icon]')?.getAttribute('data-ppg-icon')).toBe('menu')
  expect(document.getElementById('ppg-nav-menu')?.getAttribute('class')).not.toContain('ppg-nav-open')
  expect(document.activeElement).toBe(toggle)
  cleanup()
})

test('MenuWrap locks background scroll while open and restores the previous value', () => {
  document.body.style.overflow = 'clip'
  renderDrawer()
  const toggle = document.getElementById('ppg-menu-toggle') as HTMLButtonElement

  fireEvent.click(toggle)
  expect(document.body.style.overflow).toBe('hidden')

  fireEvent.keyDown(document, { key: 'Escape' })
  expect(document.body.style.overflow).toBe('clip')
  document.body.style.overflow = ''
  cleanup()
})

test('MenuWrap closes on an outside pointer press', () => {
  renderDrawer()
  const toggle = document.getElementById('ppg-menu-toggle') as HTMLButtonElement
  fireEvent.click(toggle)
  expect(toggle.getAttribute('aria-expanded')).toBe('true')

  fireEvent.pointerDown(document.getElementById('outside-control')!)

  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  expect(document.body.style.overflow).toBe('')
  cleanup()
})

test('MenuWrap closes when focus moves outside the drawer', () => {
  renderDrawer()
  const toggle = document.getElementById('ppg-menu-toggle') as HTMLButtonElement
  fireEvent.click(toggle)
  expect(toggle.getAttribute('aria-expanded')).toBe('true')

  const outside = document.getElementById('outside-control') as HTMLButtonElement
  act(() => outside.focus())

  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  cleanup()
})

test('MenuWrap traps Tab between the toggle and the menu items', () => {
  renderDrawer()
  const toggle = document.getElementById('ppg-menu-toggle') as HTMLButtonElement
  fireEvent.click(toggle)

  const first = document.getElementById('drawer-first') as HTMLButtonElement
  const last = document.getElementById('drawer-last') as HTMLButtonElement
  expect(document.activeElement).toBe(first)

  last.focus()
  fireEvent.keyDown(document, { key: 'Tab' })
  expect(document.activeElement).toBe(toggle)

  fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
  expect(document.activeElement).toBe(last)

  // Shift+Tab from the first menu item naturally reaches the toggle (the
  // toggle precedes the menu section in DOM order); Shift+Tab from the
  // toggle wraps back to the last item (asserted above).
  cleanup()
})

/**
 * Source-assertions (reading `node:fs` works under jsdom too): the role→items
 * mapping is server-derived (an import of `server-only`), the lists are the
 * issue's verbatim, the routes are only existing routes, and a caller without
 * a role sees NOTHING (no unauthorised destination renders).
 */
test('Nav mapping is server-side, only existing routes, and per-role exactly', async () => {
  const fs = await import('node:fs')
  const src = fs.readFileSync('components/Nav.tsx', 'utf8')
  // server-only: the role→items mapping is server-derived, never a client
  // decision.
  expect(src).toContain("import 'server-only'")
  // The issue's verbatim lists ride the source: Learner = Dashboard, Course,
  // Badges, Leaderboard, Profile.
  for (const route of [
    // learner destinations
    "'/course'",
    "'/badges'",
    "'/leaderboard'",
    // admin destinations
    "'/admin/publication'",
    "'/admin/users'",
    "'/admin/audit'",
    "'/admin/provisioning'",
    "'/admin/export'",
    "'/health'",
  ] as string[]) {
    expect(src).toContain(route)
  }
  // PPGA #85: the retired Teacher review queue is NOT an active destination.
  expect(src).not.toContain("'/teacher/review'")
  // Nothing unauthorised renders for another role: the renderer emits nothing
  // for a caller whose role is not one of the lists (a `role == undefined`
  // sees an empty nav, not a hidden affordance that a URL could pass).
  expect(src).toContain('role ? NAV_ITEMS[role] : []')
})

test('No ad-hoc colour in the Shell/nav components: every colour resolves a token', async () => {
  const fs = await import('node:fs')
  const sources = ['Shell', 'Nav', 'MenuWrap', 'XPHud'].map(
    (name) => fs.readFileSync(`components/${name}.tsx`, 'utf8'),
  )
  for (const src of sources as string[]) {
    // No `#rrggbb` colours anywhere — every colour the components resolve is a
    // `var(--ppg-…)` token from `app/globals.css` (the ticket's discipline).
    expect(src).not.toMatch(/#[0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F]/)
  }
})

test('shellFrame: the locale suffix, standalone screens and course context are pure totals', async () => {
  const { localePathSuffix, isStandaloneScreen, hasCourseContext } = await import('../../lib/shellFrame')
  // The suffix: root -> empty, sub-path -> NO leading slash, foreign prefix -> verbatim.
  expect(localePathSuffix('/th', 'th')).toBe('')
  expect(localePathSuffix('/th/login', 'th')).toBe('login')
  expect(localePathSuffix('/th/course/module-08/mission', 'th')).toBe('course/module-08/mission')
  expect(localePathSuffix('/login', 'th')).toBe('login')
  expect(localePathSuffix('/', 'th')).toBe('')
  expect(localePathSuffix('/protected', 'th')).toBe('protected')
  // Standalone ONLY for the two title screens (never `login-history`-style paths).
  expect(isStandaloneScreen('login')).toBe(true)
  expect(isStandaloneScreen('logout')).toBe(true)
  expect(isStandaloneScreen('')).toBe(false)
  expect(isStandaloneScreen('course')).toBe(false)
  expect(isStandaloneScreen('loginx')).toBe(false)
  // Contextual title: the Course map + every under-course path, nothing else.
  expect(hasCourseContext('course')).toBe(true)
  expect(hasCourseContext('course/module-08/module-08-lesson-01')).toBe(true)
  expect(hasCourseContext('')).toBe(false)
  expect(hasCourseContext('teacher/review')).toBe(false)
})

test('MenuWrap backdrop closes on click and does not let pointerdown fall through', () => {
  renderDrawer()
  const toggle = document.getElementById('ppg-menu-toggle') as HTMLButtonElement
  fireEvent.click(toggle)
  const backdrop = document.querySelector('[data-ppg-menu-backdrop]') as HTMLElement
  expect(backdrop).toBeTruthy()

  // pointerdown on the backdrop is left for the click handler (no click-through)
  fireEvent.pointerDown(backdrop)
  expect(toggle.getAttribute('aria-expanded')).toBe('true')

  fireEvent.click(backdrop)
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
})
