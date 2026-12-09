import '@topos/core/client/styles.css'
import '@topos/markdown/client/styles.css'
import '@topos/markdown-obsidian/client/styles.css'
import { Context } from '@topos/cordis'
import { clientShell, coreClient, coreMessages, detectLocale, translate } from '@topos/core/client'
import { markdownClient } from '@topos/markdown/client'
import { wikilinks } from '@topos/markdown-obsidian/client'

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

/** Every client plugin of this build, by name, so they can be switched off and on at runtime. */
const optionalPlugins = { wikilinks } as const
type OptionalPlugin = keyof typeof optionalPlugins

declare global {
  interface Window {
    /** Development and test handle: the plugin root and runtime switches for optional plugins. */
    topos?: {
      root: Context
      enable(name: OptionalPlugin): Promise<void>
      disable(name: OptionalPlugin): Promise<void>
      enabled(name: OptionalPlugin): boolean
    }
  }
}

function start(container: HTMLElement, token: string): void {
  const root = new Context()
  root.on('remote/status', (status) => {
    if (status !== 'unauthorized') return
    // a rejected token: forget it and start over at the sign-in form
    storeToken(null)
    location.reload()
  })
  root.use(coreClient, {
    remote: { url: location.origin, token },
    workspace: { clientKind: /Electron/i.test(navigator.userAgent) ? 'desktop' : 'web' },
  })
  root.use(markdownClient)
  const fibers = new Map<OptionalPlugin, { dispose(): unknown }>()
  for (const name of Object.keys(optionalPlugins) as OptionalPlugin[]) fibers.set(name, root.use(optionalPlugins[name]))
  root.use(clientShell, { container })

  window.topos = {
    root,
    async enable(name) {
      if (fibers.has(name)) return
      const fiber = root.use(optionalPlugins[name])
      fibers.set(name, fiber)
      await fiber
    },
    async disable(name) {
      const fiber = fibers.get(name)
      fibers.delete(name)
      await fiber?.dispose()
    },
    enabled: (name) => fibers.has(name),
  }
}

const container = document.getElementById('app')!
const token = takeToken()
if (token) start(container, token)
else signIn(container)
