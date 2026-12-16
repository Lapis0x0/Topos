/**
 * The vault manager's words. It runs before any vault is open, so it cannot
 * use a vault's settings or ctx.i18n; it picks its language as core's
 * detectLocale does: Chinese when any preferred language is.
 */

type Platform = 'darwin' | 'win32' | 'linux'

export interface Text {
  welcome: string
  welcomeBody: string
  obsidian: string
  recent: string
  all: string
  filter: string
  newVault: string
  openFolder: string
  dropHint: string
  name: string
  place: string
  change: string
  cancel: string
  create: string
  willCreate(path: string): string
  more: string
  reveal(platform: Platform): string
  copyPath: string
  delete: string
  confirmDelete: string
  relocate: string
  forget: string
  missing: string
  notes(count: number): string
  noMatch: string
  when(iso: string, now: Date): string
}

const day = 24 * 60 * 60 * 1000
const startOf = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()

/** How long ago, in words short enough for a card: minutes, hours, yesterday, a weekday, a date. */
function ago(locale: string, words: { now: string; minutes(n: number): string; hours(n: number): string; yesterday: string }) {
  return (iso: string, now: Date) => {
    const then = new Date(iso)
    const minutes = Math.floor((now.getTime() - then.getTime()) / 60_000)
    if (minutes < 1) return words.now
    if (minutes < 60) return words.minutes(minutes)
    const days = Math.round((startOf(now) - startOf(then)) / day)
    if (days === 0) return words.hours(Math.floor(minutes / 60))
    if (days === 1) return words.yesterday
    if (days < 7) return then.toLocaleDateString(locale, { weekday: 'short' })
    if (then.getFullYear() === now.getFullYear()) return then.toLocaleDateString(locale, { month: 'short', day: 'numeric' })
    return then.toLocaleDateString(locale, { year: 'numeric', month: 'short' })
  }
}

const en: Text = {
  welcome: 'Welcome to Topos',
  welcomeBody: 'Your notes are Markdown files on this computer. Pick a folder to keep them in.',
  obsidian: 'An Obsidian vault opens as it is, nothing to convert.',
  recent: 'Recent',
  all: 'All vaults',
  filter: 'Filter by name or path',
  newVault: 'New vault',
  openFolder: 'Open folder…',
  dropHint: 'or drop a folder here',
  name: 'Name',
  place: 'Location',
  change: 'Change…',
  cancel: 'Cancel',
  create: 'Create and open',
  willCreate: (path) => `Creates the folder ${path}`,
  more: 'More',
  reveal: (platform) => (platform === 'darwin' ? 'Show in Finder' : platform === 'win32' ? 'Show in Explorer' : 'Show in file manager'),
  copyPath: 'Copy path',
  delete: 'Delete vault',
  confirmDelete: 'Confirm delete',
  relocate: 'Locate folder…',
  forget: 'Remove from list',
  missing: 'Folder not found — click to locate it',
  notes: (count) => (count === 1 ? '1 note' : `${count} notes`),
  noMatch: 'No vault matches',
  when: ago('en', {
    now: 'just now',
    minutes: (n) => `${n} min ago`,
    hours: (n) => (n === 1 ? '1 hour ago' : `${n} hours ago`),
    yesterday: 'yesterday',
  }),
}

const zh: Text = {
  welcome: '欢迎使用 Topos',
  welcomeBody: '笔记以 Markdown 文件存在你的电脑上。先选一个文件夹来放它们。',
  obsidian: 'Obsidian 的库可以直接打开，不需要转换。',
  recent: '最近',
  all: '全部库',
  filter: '按名称或路径筛选',
  newVault: '新建库',
  openFolder: '打开文件夹…',
  dropHint: '也可以把文件夹拖进来',
  name: '名称',
  place: '位置',
  change: '更改…',
  cancel: '取消',
  create: '创建并打开',
  willCreate: (path) => `会新建文件夹 ${path}`,
  more: '更多',
  reveal: (platform) => (platform === 'darwin' ? '在访达中显示' : platform === 'win32' ? '在资源管理器中显示' : '在文件管理器中显示'),
  copyPath: '复制路径',
  delete: '删除这个库',
  confirmDelete: '确认删除',
  relocate: '重新指定位置…',
  forget: '从列表中移除',
  missing: '找不到这个文件夹，单击重新指定',
  notes: (count) => `${count} 篇`,
  noMatch: '没有匹配的库',
  when: ago('zh-CN', { now: '刚刚', minutes: (n) => `${n} 分钟前`, hours: (n) => `${n} 小时前`, yesterday: '昨天' }),
}

export function textFor(languages: readonly string[]): Text {
  return languages.some((language) => language.toLowerCase().startsWith('zh')) ? zh : en
}
