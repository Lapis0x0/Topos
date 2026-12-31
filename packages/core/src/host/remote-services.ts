import type { Context } from '@topos/cordis'

/** Expose the host's file system to clients and forward its change events. */
export function fsRemote(ctx: Context) {
  ctx.rpc.expose('fs', {
    read: (path) => ctx.fs.read(path),
    write: (path, data) => ctx.fs.write(path, data),
    list: (under) => ctx.fs.list(under),
    stat: (path) => ctx.fs.stat(path),
    rename: (from, to) => ctx.fs.rename(from, to),
    remove: (path) => ctx.fs.remove(path),
    trash: (path) => ctx.fs.trash(path),
    restore: (trashed, path) => ctx.fs.restore(trashed, path),
    mkdir: (path) => ctx.fs.mkdir(path),
  })
  ctx.on('fs/changed', (changes) => ctx.rpc.publish('fs/changed', changes))
}
fsRemote.inject = ['rpc', 'fs']

/** Expose the metadata index to clients and forward its change events. */
export function metadataRemote(ctx: Context) {
  ctx.rpc.expose('metadata', {
    get: (path) => ctx.metadata.get(path),
    resolvedLinks: (path) => ctx.metadata.resolvedLinks(path),
    backlinks: (path) => ctx.metadata.backlinks(path),
    tags: () => ctx.metadata.tags(),
    aliases: () => ctx.metadata.aliases(),
    search: (query, options) => ctx.metadata.search(query, options),
  })
  ctx.on('metadata/changed', (paths) => ctx.rpc.publish('metadata/changed', paths))
}
metadataRemote.inject = ['rpc', 'metadata']

/** Expose what agents changed to clients, and forward its change events. */
export function pendingEditsRemote(ctx: Context) {
  ctx.rpc.expose('pendingEdits', {
    all: () => ctx.agentEdits.all(),
    set: (path, original) => ctx.agentEdits.set(path, original),
  })
  ctx.on('pending-edits/changed', (changed) => ctx.rpc.publish('pending-edits/changed', changed))
}
pendingEditsRemote.inject = ['rpc', 'agentEdits']

/** Expose the vault operations to clients. */
export function vaultRemote(ctx: Context) {
  ctx.rpc.expose('vault', {
    rename: (from, to) => ctx.vaultOps.rename(from, to),
  })
}
vaultRemote.inject = ['rpc', 'vaultOps']

/** Expose the host's link resolution to clients. */
export function linksRemote(ctx: Context) {
  ctx.rpc.expose('links', {
    resolve: (link, sourcePath) => ctx.links.resolve(link, sourcePath),
  })
}
linksRemote.inject = ['rpc', 'links']

/** Tell clients what the vault is called; where it is stays on the host. */
export function vaultInfoRemote(ctx: Context, config: { name: string }) {
  ctx.rpc.expose('vaultInfo', { name: () => config.name })
}
vaultInfoRemote.inject = ['rpc']
