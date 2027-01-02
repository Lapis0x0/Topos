/**
 * The product icon set: a 24-unit grid, 2-unit strokes, round caps and joins,
 * drawn in the current text color. A shape fills the grid up to 2 units from
 * its edge (18 to 20 units on its long side), so that icons in a row look the
 * same size; arrows, plus and close are smaller on purpose. A plugin that needs another icon passes its own single-color SVG
 * path through `IconSource`.
 */
const PATHS = {
  note: 'M6.5 2H14l6 6v11.5a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2zM8.5 13h7M8.5 17h4.5',
  file: 'M6.5 2H14l6 6v11.5a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2zM14 2v6h6',
  fileSearch:
    'M6.5 2H14l6 6v11.5a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2zM14 2v6h6M14 14a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0zM13.3 15.8L15.5 18',
  folder: 'M2 6a2.5 2.5 0 0 1 2.5-2.5H9l2.5 3h8A2.5 2.5 0 0 1 22 9v9a2.5 2.5 0 0 1-2.5 2.5h-15A2.5 2.5 0 0 1 2 18z',
  folderNew: 'M2 6a2.5 2.5 0 0 1 2.5-2.5H9l2.5 3h8A2.5 2.5 0 0 1 22 9v9a2.5 2.5 0 0 1-2.5 2.5h-15A2.5 2.5 0 0 1 2 18zM12 10.5v6M9 13.5h6',
  board:
    'M5.5 3h13A3.5 3.5 0 0 1 22 6.5v11a3.5 3.5 0 0 1-3.5 3.5h-13A3.5 3.5 0 0 1 2 17.5v-11A3.5 3.5 0 0 1 5.5 3zM7 7h3.5a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zM13.5 13H17a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1h-3.5a1 1 0 0 1-1-1v-2a1 1 0 0 1 1-1z',
  search: 'M19 11a8 8 0 1 1-16 0a8 8 0 1 1 16 0zM21 21l-4.3-4.3',
  new: 'M12 3.5H6a3 3 0 0 0-3 3V18a3 3 0 0 0 3 3h11.5a3 3 0 0 0 3-3v-6M18.4 2.6a2.1 2.1 0 0 1 3 3L12.5 14.5l-4 1 1-4z',
  link: 'M9.6 14.4a4.8 4.8 0 0 0 6.8 0l3.6-3.6a4.8 4.8 0 0 0-6.8-6.8l-1.2 1.2M14.4 9.6a4.8 4.8 0 0 0-6.8 0L4 13.2a4.8 4.8 0 0 0 6.8 6.8l1.2-1.2',
  outline: 'M9 5h12M9 12h12M13 19h8M3.5 5h.01M3.5 12h.01M8 19h.01',
  tag: 'M4 9h16M4 15h16M10 3L8 21M16 3l-2 18',
  calendar: 'M6 4h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM3 10h18M8 2v4M16 2v4',
  bookmark: 'M7.5 3h9A2.5 2.5 0 0 1 19 5.5V21l-7-4-7 4V5.5A2.5 2.5 0 0 1 7.5 3z',
  read: 'M2 4.5c3-1.2 7-1.2 10 1 3-2.2 7-2.2 10-1V19c-3-1-7-1-10 1.2C9 18 5 18 2 19zM12 5.5v14.7',
  settings:
    'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2zM15 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0z',
  sidebarLeft: 'M5.5 3h13A3.5 3.5 0 0 1 22 6.5v11a3.5 3.5 0 0 1-3.5 3.5h-13A3.5 3.5 0 0 1 2 17.5v-11A3.5 3.5 0 0 1 5.5 3zM8.5 3v18',
  sidebarRight: 'M5.5 3h13A3.5 3.5 0 0 1 22 6.5v11a3.5 3.5 0 0 1-3.5 3.5h-13A3.5 3.5 0 0 1 2 17.5v-11A3.5 3.5 0 0 1 5.5 3zM15.5 3v18',
  sidebarBottom: 'M5.5 3h13A3.5 3.5 0 0 1 22 6.5v11a3.5 3.5 0 0 1-3.5 3.5h-13A3.5 3.5 0 0 1 2 17.5v-11A3.5 3.5 0 0 1 5.5 3zM2 15.5h20',
  split: 'M5.5 3h13A3.5 3.5 0 0 1 22 6.5v11a3.5 3.5 0 0 1-3.5 3.5h-13A3.5 3.5 0 0 1 2 17.5v-11A3.5 3.5 0 0 1 5.5 3zM12 3v18',
  splitDown: 'M5.5 3h13A3.5 3.5 0 0 1 22 6.5v11a3.5 3.5 0 0 1-3.5 3.5h-13A3.5 3.5 0 0 1 2 17.5v-11A3.5 3.5 0 0 1 5.5 3zM2 12h20',
  tab: 'M5.5 3h13A3.5 3.5 0 0 1 22 6.5v11a3.5 3.5 0 0 1-3.5 3.5h-13A3.5 3.5 0 0 1 2 17.5v-11A3.5 3.5 0 0 1 5.5 3zM2 8.5h20',
  sync: 'M7 18a4 4 0 0 1-.6-8A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9zM9.5 13.5l2 2 3.5-3.5',
  offline: 'M7 18a4 4 0 0 1-.6-8A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9zM10 11.5l4 4M14 11.5l-4 4',
  pencil: 'M3 21l1.2-5L17 3.2a2.4 2.4 0 0 1 3.4 0l.4.4a2.4 2.4 0 0 1 0 3.4L8 19.8zM14.5 5.7l3.8 3.8',
  command: 'M4 17l6-6-6-6M12 19h8',
  code: 'M8 6l-6 6 6 6M16 6l6 6-6 6',
  history: 'M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0zM12 7v5l3.3 2',
  hint: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z',
  agent: 'M11.5 2.5l2.2 6.3L20 11l-6.3 2.2-2.2 6.3-2.2-6.3L3 11l6.3-2.2zM19 17v5M16.5 19.5h5',
  trash: 'M3 6h18M10 11v6M14 11v6M5 6l1 13.2A2 2 0 0 0 8 21h8a2 2 0 0 0 2-1.8L19 6M8.5 6V3h7v3',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  close: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  check: 'M5 12.5l4 4 10-10',
  warning: 'M12 3l10 18H2zM12 10v4.5M12 17.5h.01',
  chevronDown: 'M6 9l6 6 6-6',
  chevronRight: 'M9 6l6 6-6 6',
  chevronUp: 'M6 15l6-6 6 6',
  back: 'M15 6l-6 6 6 6',
  forward: 'M9 6l6 6-6 6',
  filter: 'M3 5.5h18M6.5 12h11M10 18.5h4',
  sort: 'M7 4v16M3 8l4-4 4 4M14 6h3M14 12h5M14 18h7',
  foldAll: 'M7 4l5 5 5-5M7 20l5-5 5 5',
  unfoldAll: 'M7 9l5-5 5 5M7 15l5 5 5-5',
  pin: 'M8 3h8l-1 6.5 4 4H5l4-4zM12 13.5V21',
  follow: 'M18 12a6 6 0 1 1-12 0a6 6 0 1 1 12 0zM12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4',
  move: 'M2 6a2.5 2.5 0 0 1 2.5-2.5H9l2.5 3h8A2.5 2.5 0 0 1 22 9v9a2.5 2.5 0 0 1-2.5 2.5h-15A2.5 2.5 0 0 1 2 18zM8.5 13.5h7M12.5 10.5l3 3-3 3',
  rename: 'M3 7V4h18v3M12 4v16M8.5 20h7',
  loop: 'M3 12a9 9 0 0 1 15.7-6M21 12a9 9 0 0 1-15.7 6M19 2v4.5h-4.5M5 22v-4.5h4.5',
  undo: 'M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  sliders: 'M21 5h-7M10 5H3M21 12h-9M8 12H3M21 19h-5M12 19H3M14 3v4M8 10v4M16 17v4',
  palette:
    'M12 22a10 10 0 1 1 10-10c0 2.5-2 4-4.5 4H15a2 2 0 0 0-1.5 3.4c.3.4.5.8.5 1.2A1.4 1.4 0 0 1 12 22zM7 13h.01M8.5 8.5h.01M12.5 6.5h.01M16.5 9.5h.01',
  keyboard: 'M15 6v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3',
  plugin:
    'M15.39 4.39a1 1 0 0 0 1.68-.474 2.5 2.5 0 1 1 3.014 3.015 1 1 0 0 0-.474 1.68l1.683 1.682a2.414 2.414 0 0 1 0 3.414L19.61 15.39a1 1 0 0 1-1.68-.474 2.5 2.5 0 1 0-3.014 3.015 1 1 0 0 1 .474 1.68l-1.683 1.682a2.414 2.414 0 0 1-3.414 0L8.61 19.61a1 1 0 0 0-1.68.474 2.5 2.5 0 1 1-3.014-3.015 1 1 0 0 0 .474-1.68l-1.683-1.682a2.414 2.414 0 0 1 0-3.414L4.39 8.61a1 1 0 0 1 1.68.474 2.5 2.5 0 1 0 3.014-3.015 1 1 0 0 1-.474-1.68l1.683-1.682a2.414 2.414 0 0 1 3.414 0z',
  send: 'M12 19V5M6 11l6-6 6 6',
} as const

export type IconName = keyof typeof PATHS

/** A built-in icon by name, or a plugin's own SVG path data on the same 24-unit grid. */
export type IconSource = IconName | { path: string }

export interface IconProps {
  icon: IconSource
  /** Pixel size of the square. Default 16. */
  size?: number
}

/** The path data of an icon, for one drawn outside `Icon` (on a canvas, or with its own stroke). */
export const iconPath = (icon: IconSource): string => (typeof icon === 'string' ? PATHS[icon] : icon.path)

/** Decorative: the control that holds an icon carries its accessible name. */
export function Icon({ icon, size = 16 }: IconProps) {
  // The ellipsis is three dots; a heavier stroke keeps them from reading as specks.
  // Drawn large, as in an empty page, an icon takes a finer one.
  const heavy = icon === 'more'
  return (
    <svg
      className="topos-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={heavy ? 3 : size > 24 ? 1.5 : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={iconPath(icon)} />
    </svg>
  )
}

export const iconNames = Object.keys(PATHS) as IconName[]
