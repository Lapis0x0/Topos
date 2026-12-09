import { LinkResolver, splitLinktext, type LinkTarget } from '../shared/index.ts'

/**
 * Host-side link resolution (`ctx.links`), answered from the metadata
 * index's list of vault files with Obsidian's rules.
 */
export class HostLinkResolver extends LinkResolver {
  static inject = ['metadata']

  async resolve(link: string, sourcePath: string): Promise<LinkTarget | null> {
    await this.ctx.metadata.settled()
    const { subpath } = splitLinktext(link)
    const path = this.ctx.metadata.resolveLink({ kind: 'wikilink', link, from: 0, to: 0 }, sourcePath)
    return path === null ? null : { path, subpath }
  }
}
