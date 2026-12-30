import type { Context } from '@topos/cordis'
import { dirname, joinVaultPath, normalizeVaultPath, pageScheme } from '@topos/core/client'
import { configureEditorEnvironment, type EditorHost, type EditorOwnEnvironment } from '@topos/markdown-editor'
import { handleFormatKey } from './format.ts'
import { imageUrl } from './render.ts'

let environmentConfigured = false

/** The page-wide editor environment: language, color scheme, clipboard and external links. */
export function configureEnvironment(ctx: Context): void {
  if (environmentConfigured) return
  environmentConfigured = true
  configureEditorEnvironment({
    language: ctx.i18n.locale.getSnapshot(),
    colorScheme: pageScheme,
    copyText: (text) => void navigator.clipboard?.writeText(text),
    openExternal: (url) => void window.open(url, '_blank', 'noopener,noreferrer'),
  })
}

/** What every Topos editor adds to the page's environment: the format keys. */
export function ownEnvironment(ctx: Context): EditorOwnEnvironment {
  return { handleKey: (view, event) => handleFormatKey(ctx, view, event) }
}

/**
 * What an editor asks of the vault, for text that belongs to the file `path`
 * names when asked: its images, its links, the files to complete links with,
 * and where a pasted picture is kept (beside that file).
 */
export function vaultHost(
  ctx: Context,
  path: () => string,
): Pick<EditorHost, 'resolveImage' | 'openLink' | 'getFolder' | 'listFiles' | 'saveAttachment'> {
  return {
    resolveImage: (src) => imageUrl(ctx, src, path()),
    openLink: (absPath) => {
      try {
        ctx.workspace.open(normalizeVaultPath(absPath.replace(/^\/+/, '')), { reveal: { focus: true } })
      } catch (error) {
        ctx.logger('markdown').warn(error)
      }
    },
    getFolder: () => '/',
    listFiles: async () => ctx.vault.files(),
    saveAttachment: (_docPath, bytes, hint) => saveAttachment(ctx, path(), bytes, hint),
  }
}

async function saveAttachment(ctx: Context, sourcePath: string, bytes: Uint8Array, hint: string | null): Promise<string | null> {
  const ext = hint?.includes('/') ? (hint.split('/')[1] ?? 'png').replace('jpeg', 'jpg') : (hint?.split('.').pop() ?? 'png')
  const base =
    hint && !hint.includes('/')
      ? hint.replace(/\.[^.]*$/, '')
      : `Pasted image ${new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19)}`
  const dir = dirname(sourcePath)
  for (let n = 0; n < 1000; n++) {
    const name = `${base}${n === 0 ? '' : ` ${n}`}.${ext}`
    const path = joinVaultPath(dir, name)
    if (await ctx.fs.stat(path)) continue
    try {
      await ctx.fs.write(path, bytes)
      return encodeURI(name)
    } catch (error) {
      ctx.logger('markdown').warn(error)
      return null
    }
  }
  return null
}
