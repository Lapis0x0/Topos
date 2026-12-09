import { Service, type Context } from '@topos/cordis'
import {
  ToposError,
  dirname,
  isWithin,
  linktextFor,
  normalizeVaultPath,
  relativePath,
  splitLinktext,
  type LinkRef,
  type TextEdit,
} from '../shared/index.ts'

declare module '@topos/cordis' {
  interface Context {
    vaultOps: VaultOperations
  }
}

/** File operations that keep the vault consistent, the same on the host and the client. */
export interface VaultOperationsApi {
  /**
   * Rename or move a file or folder and update every link to what moved (and
   * every relative link inside what moved), as Obsidian does. Returns the
   * paths of the files whose links were rewritten.
   */
  rename(from: string, to: string): Promise<{ updated: string[] }>
}

interface PendingLink {
  source: string
  link: LinkRef
  /** The target before the move. */
  target: string
}

/**
 * Vault-level operations (`ctx.vaultOps`) built on the file system and the
 * metadata index. Link rewriting is delegated to the extractor of each
 * linking file's format, so formats keep their own bytes intact.
 */
export class VaultOperations extends Service implements VaultOperationsApi {
  static inject = ['fs', 'metadata']

  constructor(ctx: Context) {
    super(ctx, 'vaultOps')
  }

  async rename(fromPath: string, toPath: string): Promise<{ updated: string[] }> {
    const from = normalizeVaultPath(fromPath)
    const to = normalizeVaultPath(toPath)
    if (from === '' || to === '') throw new ToposError('INVALID_PATH', 'cannot rename the vault root')
    if (isWithin(to, from) && to !== from) throw new ToposError('INVALID_PATH', 'cannot move a folder into itself')
    const metadata = this.ctx.metadata
    await metadata.settled()

    const moved = (path: string) => isWithin(path, from)
    const destination = (path: string) => (moved(path) ? to + path.slice(from.length) : path)
    const filesBefore = metadata.allFiles()

    // Every link that must change: links to what moves, and relative links inside what moves.
    const pending: PendingLink[] = []
    for (const source of filesBefore) {
      const resolved = await metadata.resolvedLinks(source)
      for (const { link, target } of resolved) {
        if (target === null) continue
        const relative = link.kind === 'markdown' || link.kind === 'image'
        if (moved(target) || (relative && moved(source))) pending.push({ source, link, target })
      }
    }

    await this.ctx.fs.rename(from, to)

    const filesAfter = filesBefore.map(destination)
    const bySource = new Map<string, TextEdit[]>()
    for (const { source, link, target } of pending) {
      const newSource = destination(source)
      const newTarget = destination(target)
      const insert = this.linkText(link, newSource, newTarget, filesAfter)
      if (insert === null) continue
      const edits = bySource.get(newSource) ?? []
      edits.push({ from: link.from, to: link.to, insert })
      bySource.set(newSource, edits)
    }

    const updated: string[] = []
    for (const [source, edits] of bySource) {
      const extractor = metadata.extractorFor(source)
      if (!extractor?.rewrite) continue
      try {
        const bytes = await this.ctx.fs.read(source)
        await this.ctx.fs.write(source, extractor.rewrite(bytes, edits))
        updated.push(source)
      } catch (error) {
        this.ctx.logger('vault').warn('could not update links in %s: %s', source, error)
      }
    }
    return { updated }
  }

  /** The new target text of a link, or null when it does not need to change. */
  private linkText(link: LinkRef, source: string, target: string, files: readonly string[]): string | null {
    if (link.kind === 'wikilink' || link.kind === 'embed') {
      const { subpath } = splitLinktext(link.link)
      const text = linktextFor(target, files)
      return text + (subpath ? `#${subpath}` : '')
    }
    const hash = link.link.indexOf('#')
    const fragment = hash < 0 ? '' : link.link.slice(hash)
    return encodeURI(relativePath(dirname(source), target)) + fragment
  }
}
