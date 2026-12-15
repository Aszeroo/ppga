import 'server-only'

import { type ReactNode } from 'react'

import { getTranslations } from 'next-intl/server'

import { Link } from '../lib/i18n/routing'

import { MenuWrap } from './MenuWrap'
import { Icon, type IconName } from './Icon'

/**
 * The role-aware navigation. The role -> items mapping stays server-derived
 * from the authenticated profile, and the only destinations are existing
 * routes. This revision turns the single top bar into two surfaces that share
 * one item list: a persistent rail on desktop and the accessible drawer on
 * small screens. Groups give each role a readable structure (overview,
 * teaching, content, system, account) instead of one long row.
 *
 * Unauthorised destinations never render for another role: a caller without a
 * role gets an empty list. Hiding is a UX affordance; RLS and the RPC gates
 * remain the security boundary.
 *
 * The current route keeps `aria-current="page"` and the active face, so the
 * state is never colour alone. Every icon is decorative (the visible label
 * carries the name).
 */
export interface NavProps {
  role?: 'learner' | 'teacher' | 'admin'
  /** The pathname AFTER the locale prefix (`''` = Dashboard, `course`, ...). */
  activeSection?: string
  /** `rail` is the persistent desktop column; `drawer` is the small-screen
   * collapse. Both render the same item list. */
  variant?: 'rail' | 'drawer'
  /** Drawer-only account tools (language, logout) so the mobile top bar
   * keeps one row. Ignored by the rail. */
  tools?: ReactNode
}

type NavGroupKey = 'main' | 'learning' | 'teaching' | 'content' | 'system' | 'account'

interface NavItem {
  href: string
  key: string
  icon: IconName
  group: NavGroupKey
}

const NAV_ITEMS = {
  learner: [
    { href: '/', key: 'home', icon: 'home', group: 'main' },
    { href: '/course', key: 'course', icon: 'book', group: 'learning' },
    { href: '/badges', key: 'badges', icon: 'medal', group: 'learning' },
    { href: '/leaderboard', key: 'leaderboard', icon: 'trophy', group: 'learning' },
    { href: '/profile', key: 'profile', icon: 'user', group: 'account' },
  ] as NavItem[],
  teacher: [
    { href: '/', key: 'home', icon: 'home', group: 'main' },
    { href: '/teacher/progress', key: 'progress', icon: 'chart', group: 'teaching' },
    { href: '/teacher/students', key: 'students', icon: 'users', group: 'teaching' },
    { href: '/teacher/attendance', key: 'attendance', icon: 'clock', group: 'teaching' },
    { href: '/profile', key: 'profile', icon: 'user', group: 'account' },
  ] as NavItem[],
  admin: [
    { href: '/', key: 'home', icon: 'home', group: 'main' },
    { href: '/teacher/progress', key: 'progress', icon: 'chart', group: 'teaching' },
    { href: '/teacher/attendance', key: 'attendance', icon: 'clock', group: 'teaching' },
    { href: '/admin/publication', key: 'coursePublication', icon: 'book', group: 'content' },
    { href: '/admin/export', key: 'adminExport', icon: 'package', group: 'content' },
    { href: '/admin/users', key: 'adminUsers', icon: 'users', group: 'system' },
    { href: '/admin/provisioning', key: 'adminProvisioning', icon: 'inbox', group: 'system' },
    { href: '/admin/audit', key: 'adminAudit', icon: 'audit', group: 'system' },
    { href: '/health', key: 'health', icon: 'health', group: 'system' },
    { href: '/profile', key: 'profile', icon: 'user', group: 'account' },
  ] as NavItem[],
}

const GROUP_ORDER: Record<'learner' | 'teacher' | 'admin', NavGroupKey[]> = {
  learner: ['main', 'learning', 'account'],
  teacher: ['main', 'teaching', 'account'],
  admin: ['main', 'teaching', 'content', 'system', 'account'],
}

const GROUP_LABEL: Record<NavGroupKey, string> = {
  main: 'groupMain',
  learning: 'groupLearning',
  teaching: 'groupTeaching',
  content: 'groupContent',
  system: 'groupSystem',
  account: 'groupAccount',
}

/** The section a nav item owns: `/` owns the locale root (''); every other
 * item owns its own path and everything under it. */
function ownsPath(href: string, activeSection: string | undefined): boolean {
  if (activeSection === undefined) return false
  const section = href === '/' ? '' : href.slice(1)
  return activeSection === section || (section !== '' && activeSection.startsWith(`${section}/`))
}

function NavItemLink({
  item,
  label,
  current,
}: {
  item: NavItem
  label: string
  current: boolean
}) {
  return (
    <Link
      className={`ppg-nav-item ppg-nav-pill${current ? ' ppg-nav-current' : ''}`}
      aria-current={current ? 'page' : undefined}
      href={item.href as never}
    >
      <span className="ppg-nav-icon" aria-hidden="true">
        <Icon name={item.icon} size={18} />
      </span>
      <span className="ppg-nav-label">{label}</span>
    </Link>
  )
}

export async function Nav({ role, activeSection, variant = 'rail', tools }: NavProps) {
  const t = await getTranslations('shell')
  const navT = await getTranslations('nav')

  const items = role ? NAV_ITEMS[role] : []

  if (variant === 'drawer') {
    return (
      <nav className="ppg-nav ppg-nav-drawer" id="ppg-nav-menu" aria-label={t('navLabel')}>
        <MenuWrap
          labels={{
            menuLabel: t('menuLabel'),
            openLabel: t('menuOpenLabel'),
            closeLabel: t('menuCollapseLabel'),
          }}
        >
          <div className="ppg-nav-list">
            {role
              ? GROUP_ORDER[role].map((group) => {
                  const groupItems = items.filter((item) => item.group === group)
                  if (groupItems.length === 0) return null
                  return (
                    <div className="ppg-nav-group-block" key={group}>
                      <p className="ppg-nav-group">{navT(GROUP_LABEL[group] as never)}</p>
                      {groupItems.map((item) => (
                        <NavItemLink
                          key={item.key}
                          item={item}
                          label={navT(item.key as never)}
                          current={ownsPath(item.href, activeSection)}
                        />
                      ))}
                    </div>
                  )
                })
              : null}
          </div>
          {tools ? <div className="ppg-drawer-tools">{tools}</div> : null}
        </MenuWrap>
      </nav>
    )
  }

  return (
    <nav className="ppg-nav ppg-nav-rail" aria-label={t('navLabel')}>
      <div className="ppg-nav-list">
        {role
          ? GROUP_ORDER[role].map((group) => {
              const groupItems = items.filter((item) => item.group === group)
              if (groupItems.length === 0) return null
              return (
                <div className="ppg-nav-group-block" key={group}>
                  <p className="ppg-nav-group">{navT(GROUP_LABEL[group] as never)}</p>
                  {groupItems.map((item) => (
                    <NavItemLink
                      key={item.key}
                      item={item}
                      label={navT(item.key as never)}
                      current={ownsPath(item.href, activeSection)}
                    />
                  ))}
                </div>
              )
            })
          : null}
      </div>
    </nav>
  )
}
