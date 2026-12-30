import type { IconSource } from '@topos/ui'
import { iconPath } from '../../ui/icons.ts'

/** The board's names for what the application already has an icon of. */
const SHARED: Readonly<Record<string, IconSource>> = {
  trash: 'trash',
  'trash-2': 'trash',
  pencil: 'pencil',
  link: 'link',
  'file-text': 'note',
  'layout-dashboard': 'board',
}

/** The icon a menu shows for one of the board's icon names. */
export function menuIcon(name: string): IconSource | undefined {
  const path = iconPath(name)
  return SHARED[name] ?? (path === undefined ? undefined : { path })
}
