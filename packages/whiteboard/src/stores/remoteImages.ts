// The images on the web that cards have shown on this device: each one's
// size, and its bytes — what the typesetter lays such an image out by
// (../ui/gpu/imageSizes.ts) and what its picture and the GPU scene draw it
// from (../ui/pictures/imageFiles.ts, ../ui/gpu/nearImages.ts).
//
// A card's DOM loads an image on the web as any page does, and its size can
// be read then (`naturalWidth`). Its pixels cannot: a page may not read
// another site's image, and one drawn into a canvas leaves the canvas
// unreadable and unfit for the GPU. So once the DOM has shown an image — and
// only then: nothing here goes looking for an image nobody has seen — the
// host fetches its bytes (no site's CORS policy applies to it), once, and
// keeps them with everything else kept for boards (../host/cache.ts). An image
// whose bytes are not kept is left to the DOM near to, as it was.

import type { BoardHost } from '../platform/types.ts'
import type { BoardCacheEvents, WebImage } from '../shared/cache.ts'

export type RemoteSize = Readonly<{ w: number; h: number }>

type Change = BoardCacheEvents['whiteboard/web-images']

/** What an image on the web is kept by: its address without a fragment,
 * as the browser resolves it. */
export function remoteImageKey(url: string): string {
  try {
    const parsed = new URL(url)
    parsed.hash = ''
    return parsed.href
  } catch {
    return url
  }
}

export class RemoteImages {
  private readonly entries = new Map<string, WebImage>()
  private readonly listeners = new Set<(key: string) => void>()
  /** Told to the host once each in a session, whatever came of it. */
  private readonly told = new Set<string>()
  private loading = false
  private stop: (() => void) | undefined
  /** Changes whenever what is known of an image does — its size learned,
   * its bytes come or gone: a picture made before may have left it out. */
  revision = 0

  constructor(
    private readonly host: Pick<BoardHost, 'cache' | 'onWebImages'>,
    private readonly reportError: (stage: string, error: unknown) => void,
  ) {}

  /** Reads what is kept, once, and follows it. */
  load(): void {
    if (this.loading) return
    this.loading = true
    /** What changed while it was read. */
    let meanwhile: Change[] | null = []
    this.stop = this.host.onWebImages((change) => {
      if (meanwhile) meanwhile.push(change)
      this.take(change)
    })
    this.host.cache.cachedWebImages().then(
      (images) => {
        const since = meanwhile ?? []
        meanwhile = null
        this.take({ images })
        for (const change of since) this.take(change)
      },
      (error: unknown) => {
        meanwhile = null
        this.reportError('remote images', error)
      },
    )
  }

  /** The image's own size, as the browser last showed it; null when no
   * card has shown it yet. */
  get(url: string): RemoteSize | null {
    const entry = this.entries.get(remoteImageKey(url))
    return entry ? { w: entry.w, h: entry.h } : null
  }

  /** Whether the image's bytes are kept: whether it can be drawn other
   * than by the browser. */
  kept(url: string): boolean {
    return (this.entries.get(remoteImageKey(url))?.bytes ?? 0) > 0
  }

  /** The browser showed the image at `url`, at its own size `size`: it is
   * remembered, and its bytes fetched if they are not kept. */
  shown(url: string, size: RemoteSize): void {
    if (size.w <= 0 || size.h <= 0) return
    const key = remoteImageKey(url)
    const known = this.entries.get(key)
    const learned = known?.w !== size.w || known.h !== size.h
    if (learned) this.take({ images: [[key, { w: size.w, h: size.h, bytes: known?.bytes ?? 0 }]] })
    if (!learned && this.told.has(key)) return
    this.told.add(key)
    this.host.cache.webImageShown(key, size.w, size.h).catch((error: unknown) => this.reportError('remote image', error))
  }

  /** The image's kept bytes; rejects when they are not kept. */
  async bytes(url: string): Promise<ArrayBuffer> {
    const key = remoteImageKey(url)
    const data = this.kept(key) ? await this.host.cache.cachedWebImage(key) : null
    if (!data) throw new Error('Image not kept')
    return data.slice().buffer as ArrayBuffer
  }

  /** Calls `listener` with each image's key whose size is learned or whose
   * bytes come or go. */
  subscribe(listener: (key: string) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  dispose(): void {
    this.stop?.()
  }

  private take({ images, cleared }: Change): void {
    // the browser shows them again now, and then they are kept again
    if (cleared) this.told.clear()
    for (const [key, image] of images) {
      const before = this.entries.get(key)
      this.entries.set(key, image)
      if (before?.w === image.w && before.h === image.h && before.bytes > 0 === image.bytes > 0) continue
      this.revision += 1
      for (const listener of this.listeners) listener(key)
    }
  }
}
