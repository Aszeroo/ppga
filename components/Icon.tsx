/**
 * The UI icon set: one stroke family (24px grid, 2px stroke, currentColor)
 * for chrome, headings and status marks. Presentation only. Every icon is
 * aria-hidden, because the visible text beside it always carries the name.
 *
 * The V3 copy used emoji as icons across the HUD, hub, badges and the
 * lesson/celebration surfaces; emoji render differently per OS, sit on
 * their own baseline and are read aloud by some screen readers. This
 * component replaces them with one vector set that inherits the
 * surrounding colour token.
 */
export type IconName =
  | 'star'
  | 'bolt'
  | 'book'
  | 'trophy'
  | 'target'
  | 'chart'
  | 'health'
  | 'medal'
  | 'user'
  | 'users'
  | 'audit'
  | 'inbox'
  | 'package'
  | 'shield'
  | 'cap'
  | 'globe'
  | 'menu'
  | 'close'
  | 'check'
  | 'play'
  | 'lock'
  | 'crown'
  | 'flag'
  | 'palette'
  | 'percent'
  | 'clock'
  | 'sparkles'
  | 'map'
  | 'alert'
  | 'file'
  | 'refresh'
  | 'home'
  | 'sliders'

interface IconProps {
  name: IconName
  size?: number
  className?: string
}

const PATHS: Record<IconName, string> = {
  star: 'M12 3l2.7 5.7 6.3.7-4.7 4.3 1.4 6.3L12 17l-5.7 3 1.4-6.3L3 9.4l6.3-.7z',
  bolt: 'M13 2L4 14h6l-1 8 9-12h-6z',
  book: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20M4 4.5A2.5 2.5 0 0 1 6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5z',
  trophy: 'M8 4h8v4a4 4 0 0 1-8 0zM8 5H4v2a3 3 0 0 0 4 3M16 5h4v2a3 3 0 0 1-4 3M12 12v5M9 21h6M10 17h4',
  target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  health: 'M3 12h4l2-6 4 12 2-6h6',
  medal: 'M8 3h8l-2 5h-4zM12 21a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM12 12v3l1 1-1 1-1-1v-3',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  users: 'M9 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 4a4 4 0 0 1 0 8M22 21a7 7 0 0 0-5-6.7',
  audit: 'M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5',
  inbox: 'M4 4h16v16H4zM4 14h5l1 2h4l1-2h5',
  package: 'M12 3l9 5v8l-9 5-9-5V8zM3 8l9 5 9-5M12 13v8',
  shield: 'M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z',
  cap: 'M2 9l10-5 10 5-10 5zM6 12v4c0 2 3 3 6 3s6-1 6-3v-4',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  menu: 'M4 7h16M4 12h16M4 17h16',
  close: 'M6 6l12 12M18 6L6 18',
  check: 'M4 12l5 5L20 6',
  play: 'M8 4l12 8-12 8z',
  lock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4',
  crown: 'M3 8l4 4 5-6 5 6 4-4v10H3zM3 21h18',
  flag: 'M5 3v18M5 4h12l-2 3 2 3H5',
  palette: 'M12 21a9 9 0 1 1 0-18c5 0 8 3 8 6 0 2-2 3-4 3h-2a2 2 0 0 0 0 4c0 2-1 3-2 3zM7 12a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM9 8a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM14 7a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
  percent: 'M6 18L18 6M7.5 9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM16.5 20a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  sparkles: 'M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8zM18 15l.9 2.1L21 18l-2.1.9L18 21l-.9-2.1L15 18l2.1-.9z',
  map: 'M9 4l6 2 6-2v14l-6 2-6-2-6 2V6zM9 4v14M15 6v14',
  alert: 'M12 3l9 16H3zM12 9v4M12 16h.01',
  file: 'M7 3h7l4 4v14H7zM14 3v4h4',
  refresh: 'M3 12a9 9 0 0 1 15-6l3 3M21 4v5h-5M21 12a9 9 0 0 1-15 6l-3-3M3 20v-5h5',
  home: 'M3 11l9-8 9 8M5 10v11h5v-7h4v7h5V10',
  sliders: 'M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4',
}

export function Icon({ name, size = 16, className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      data-ppg-icon={name}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d={PATHS[name]} />
    </svg>
  )
}
