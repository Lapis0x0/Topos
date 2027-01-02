/** A kept picture, as its maker described it when it was made. */
export type StoredPicture = Readonly<{
  /** Its size in pixels, as made. */
  width: number
  height: number
  /** What it was made from, in its maker's words: a picture asked for with
   * another stamp is not this one. */
  stamp: string
  /** Whatever its maker keeps beside it — a PDF page's geometry. */
  meta: unknown
}>

/**
 * The pictures kept in groups: pages of PDFs, image files, pages of HTML cards
 * (a board's to a group, ui/pictures/pagePictures.ts), and typeset cards, which
 * are no pictures but kept like them (ui/typesetting/typesetCache.ts).
 */
export type PictureKind = 'pdf' | 'image' | 'page' | 'typeset'

/** An image on the web as it is remembered: its size, and how many bytes of it are kept — none when they are not. */
export type WebImage = Readonly<{ w: number; h: number; bytes: number }>

/** What is kept, in the kinds a person knows, as they are shown. */
export const CACHE_PARTS = ['cards', 'pdf', 'images', 'web'] as const
export type CachePart = (typeof CACHE_PARTS)[number]

export type CacheUsage = Readonly<{
  /** In bytes; null for no limit. */
  limit: number | null
  bytes: Readonly<Record<CachePart, number>>
}>

const MB = 1024 * 1024
/** What there is to choose from; null is no limit. */
export const CACHE_LIMITS: readonly (number | null)[] = [200 * MB, 500 * MB, 1024 * MB, 2048 * MB, 5120 * MB, null]
export const DEFAULT_CACHE_LIMIT = 1024 * MB

/** What all clients share of a board's cache: the host alone writes it, so that what is counted is what there is. */
export interface BoardCacheApi {
  /** The pictures kept of this version of `group`, by key. An older version of it is let go of. */
  cachedPictures(kind: PictureKind, group: string, version: number): Promise<[key: string, picture: StoredPicture][]>
  /** A kept picture, or null when it is not there; one that is not as it was written is let go of. */
  cachedPicture(kind: PictureKind, group: string, version: number, key: string): Promise<Uint8Array | null>
  /** Keep a picture, in place of any kept under its key. */
  cachePicture(kind: PictureKind, group: string, version: number, key: string, data: Uint8Array, picture: StoredPicture): void
  /** Let go of a picture that turned out not to be one. */
  dropCachedPicture(kind: PictureKind, group: string, version: number, key: string): void
  /** Let go of every picture of this version of `group` but those under `keys`. */
  keepCachedPictures(kind: PictureKind, group: string, version: number, keys: readonly string[]): void
  /** The images on the web that cards have shown, by address. */
  cachedWebImages(): Promise<[key: string, image: WebImage][]>
  cachedWebImage(key: string): Promise<Uint8Array | null>
  /** A card shows the image at `key`, `w` by `h` pixels: remember it, and bring in its bytes if they are not kept. */
  webImageShown(key: string, w: number, h: number): void
  /** What all of it takes, measured on the disk. */
  cacheUsage(): Promise<CacheUsage>
  /** Change how much it may take, null for as much as it needs, and make it so at once. */
  setCacheLimit(limit: number | null): Promise<CacheUsage>
  /** Remove all of it. Boards make what they need anew. */
  clearCache(): Promise<CacheUsage>
}

/** What the host tells every client of it. */
export interface BoardCacheEvents {
  'whiteboard/cache': CacheUsage
  /** Images on the web learned of, or whose bytes came or went; `cleared` when everything did, to be asked for again. */
  'whiteboard/web-images': { images: [key: string, image: WebImage][]; cleared?: boolean }
}

/** The cache as a client reaches it. */
export type RemoteBoardCache = {
  readonly [K in keyof BoardCacheApi]: BoardCacheApi[K] extends (...args: infer A) => infer R ? (...args: A) => Promise<Awaited<R>> : never
}
