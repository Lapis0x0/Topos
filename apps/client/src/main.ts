import '@topos/ui/styles.css'
import '@topos/core/client/styles.css'
import '@topos/markdown/client/styles.css'
import '@topos/markdown-obsidian/client/styles.css'
import { yoloIcon } from '@topos/agent/icon'
import { Context } from '@topos/cordis'
import { clientShell, coreClient, coreMessages, detectLocale, SETTINGS_QUERY, translate, type OptionalPlugin } from '@topos/core/client'
import { markdownClient } from '@topos/markdown/client'
import { obsidianMarks, wikilinks } from '@topos/markdown-obsidian/client'

const TOKEN_KEY = 'topos.token'

function readStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

function storeToken(token: string | null): void {
  try {
    if (token === null) localStorage.removeItem(TOKEN_KEY)
    else localStorage.setItem(TOKEN_KEY, token)
  } catch {
    // storage unavailable (private mode); the token then lives only in this page
  }
}

/** The token from `?token=` (removed from the address bar right away), else the one stored earlier. */
function takeToken(): string | null {
  const url = new URL(location.href)
  const fromUrl = url.searchParams.get('token')
  if (fromUrl !== null) {
    url.searchParams.delete('token')
    history.replaceState(null, '', url)
    storeToken(fromUrl)
    return fromUrl
  }
  return readStoredToken()
}

/** Ask for the access token. Plain DOM: nothing else is running yet. */
function signIn(container: HTMLElement): void {
  const locale = detectLocale()
  const t = (key: string) => translate([coreMessages], locale, key)
  container.innerHTML = ''
  const wrapper = document.createElement('div')
  wrapper.className = 'topos-signin'
  const form = document.createElement('form')
  const title = document.createElement('h1')
  title.textContent = t('core.token.title')
  const label = document.createElement('label')
  label.textContent = t('core.token.label')
  const input = document.createElement('input')
  input.type = 'password'
  input.name = 'token'
  input.autocomplete = 'current-password'
  label.append(input)
  const button = document.createElement('button')
  button.type = 'submit'
  button.textContent = t('core.token.submit')
  form.append(title, label, button)
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    storeToken(input.value.trim())
    location.reload()
  })
  wrapper.append(form)
  container.append(wrapper)
  input.focus()
}

/**
 * The optional plugins of this build; the settings switch them on and off per
 * vault. The host's side of them goes by the same ids (`apps/server/src/index.ts`).
 */
function catalog(root: Context): OptionalPlugin[] {
  const t = (key: string) => () => root.i18n.t(`app.plugin.${key}`)
  return [
    {
      id: 'yolo',
      title: t('yolo'),
      description: t('yoloDescription'),
      icon: yoloIcon,
      load: async () => (await import('./plugins/yolo.ts')).default,
      settings: 'ai',
      shows: {
        addresses: [
          { type: 'chat', title: t('yolo.chat'), icon: yoloIcon },
          { type: 'similar', title: t('yolo.similar'), icon: 'link' },
        ],
      },
    },
    {
      id: 'whiteboard',
      title: t('whiteboard'),
      description: t('whiteboardDescription'),
      icon: 'board',
      load: async () => (await import('./plugins/whiteboard.ts')).default,
      settings: 'whiteboard',
      shows: { files: [{ extensions: ['yoloboard'], icon: 'board', hideExtension: true }] },
    },
    {
      id: 'wikilinks',
      title: t('wikilinks'),
      description: t('wikilinksDescription'),
      icon: 'link',
      load: () => wikilinks,
    },
    {
      id: 'obsidian-marks',
      title: t('marks'),
      description: t('marksDescription'),
      icon: 'tag',
      load: () => obsidianMarks,
    },
  ]
}

const messages = {
  en: {
    'app.plugin.yolo': 'YOLO',
    'app.plugin.yoloDescription': 'Chat with agents, write with a model and search your notes as a knowledge base.',
    'app.plugin.yolo.chat': 'Chat',
    'app.plugin.yolo.similar': 'Similar notes',
    'app.plugin.yolo.running': '{count} conversation(s) still at work.',
    'app.plugin.yolo.indexing': 'A knowledge base is being indexed.',
    'app.plugin.yolo.downloading': 'A local model is being downloaded.',
    'app.plugin.whiteboard': 'Whiteboard',
    'app.plugin.whiteboardDescription': 'Lay out notes, images and PDFs on an endless canvas and connect them.',
    'app.plugin.wikilinks': 'Wikilinks and embeds',
    'app.plugin.wikilinksDescription': 'Link notes with [[name]] and embed them with ![[name]], as in Obsidian.',
    'app.plugin.marks': 'Tags, highlights and block ids',
    'app.plugin.marksDescription': '#tags, ==highlights== and ^block-ids, as in Obsidian.',
  },
  zh: {
    'app.plugin.yolo': 'YOLO',
    'app.plugin.yoloDescription': '与 Agent 对话，用模型协助写作，把笔记当作知识库检索。',
    'app.plugin.yolo.chat': '对话',
    'app.plugin.yolo.similar': '相似笔记',
    'app.plugin.yolo.running': '还有 {count} 个对话正在进行。',
    'app.plugin.yolo.indexing': '知识库正在索引。',
    'app.plugin.yolo.downloading': '本地模型正在下载。',
    'app.plugin.whiteboard': '白板',
    'app.plugin.whiteboardDescription': '在无限大的画布上摆放笔记、图片和 PDF，并用连线组织它们。',
    'app.plugin.wikilinks': '双链与嵌入',
    'app.plugin.wikilinksDescription': '用 [[笔记名]] 链接笔记，用 ![[笔记名]] 嵌入笔记，与 Obsidian 一致。',
    'app.plugin.marks': '标签、高亮与块 ID',
    'app.plugin.marksDescription': '#标签、==高亮== 和 ^块ID，与 Obsidian 一致。',
  },
}

declare global {
  interface Window {
    /** Development and test handle: the plugin root and the plugin switches. */
    topos?: {
      root: Context
      enable(id: string): Promise<void>
      disable(id: string): Promise<void>
      enabled(id: string): boolean
    }
  }
}

/** The section to start at when this is the page of the desktop app's settings window; null for the app itself. */
const settingsPage = window.toposDesktop?.settings ? new URL(location.href).searchParams.get(SETTINGS_QUERY) : null

function start(container: HTMLElement, token: string): void {
  const desktop = window.toposDesktop?.settings
  const root = new Context()
  root.on('remote/status', (status) => {
    if (status !== 'unauthorized') return
    // a rejected token: forget it and start over at the sign-in form
    storeToken(null)
    location.reload()
  })
  root.use(coreClient, {
    remote: { url: location.origin, token },
    workspace: {
      clientKind: /Electron/i.test(navigator.userAgent) ? 'desktop' : 'web',
      openIn: settingsPage === null ? undefined : (address) => void desktop!.openInVault(address),
    },
    settings: { window: settingsPage === null && desktop ? (section) => void desktop.open(section) : undefined },
    plugins: catalog(root),
  })
  root.inject(['i18n'], (ctx) => void ctx.i18n.define(messages))
  root.use(markdownClient)
  root.use(clientShell, { container })

  window.topos = {
    root,
    enable: (id) => root.plugins.setEnabled(id, true),
    disable: (id) => root.plugins.setEnabled(id, false),
    enabled: (id) => root.plugins.loaded.getSnapshot().has(id),
  }
}

const container = document.getElementById('app')!
const token = takeToken()
if (token) start(container, token)
else signIn(container)
