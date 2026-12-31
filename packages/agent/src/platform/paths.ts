/** Vault paths, for code that both the page and the host run. */

export const basename = (path: string): string => path.slice(path.lastIndexOf('/') + 1)

export const dirname = (path: string): string => {
  const slash = path.lastIndexOf('/')
  return slash < 0 ? '' : path.slice(0, slash)
}

/** Lower-case, without the dot. */
export const extname = (path: string): string => {
  const name = basename(path)
  const dot = name.lastIndexOf('.')
  return dot <= 0 ? '' : name.slice(dot + 1).toLowerCase()
}

export const stem = (path: string): string => {
  const name = basename(path)
  const dot = name.lastIndexOf('.')
  return dot <= 0 ? name : name.slice(0, dot)
}

export const normalizePath = (path: string): string =>
  path
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/^\/|\/$/g, '')

/** A place in a file to go to: a 1-based line. */
export interface LocationTarget {
  line?: number
}
