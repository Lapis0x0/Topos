import type { Context } from '@topos/cordis'

/** Expose the host's file system to clients and forward its change events. */
export function fsRemote(ctx: Context) {
  ctx.rpc.expose('fs', {
    read: (path) => ctx.fs.read(path),
    write: (path, data) => ctx.fs.write(path, data),
    list: () => ctx.fs.list(),
    stat: (path) => ctx.fs.stat(path),
    rename: (from, to) => ctx.fs.rename(from, to),
    remove: (path) => ctx.fs.remove(path),
    mkdir: (path) => ctx.fs.mkdir(path),
  })
  ctx.on('fs/changed', (changes) => ctx.rpc.publish('fs/changed', changes))
}
fsRemote.inject = ['rpc', 'fs']

/** Expose the host's link resolution to clients. */
export function linksRemote(ctx: Context) {
  ctx.rpc.expose('links', {
    resolve: (link, sourcePath) => ctx.links.resolve(link, sourcePath),
  })
}
linksRemote.inject = ['rpc', 'links']
