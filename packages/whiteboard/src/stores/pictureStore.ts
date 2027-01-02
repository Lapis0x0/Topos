// One kind of picture a board makes of what it shows, as kept on this device
// (../host/cache.ts says how, and for how long): a board opened again shows
// them at once instead of making every one anew.

import type { PictureKind, RemoteBoardCache, StoredPicture } from '../shared/cache.ts'

export type { StoredPicture } from '../shared/cache.ts'

const EMPTY: ReadonlyMap<string, StoredPicture> = new Map()

export class PictureStore {
  constructor(
    private readonly cache: RemoteBoardCache,
    private readonly kind: PictureKind,
    private readonly reportError: (stage: string, error: unknown) => void,
  ) {}

  /** The pictures stored of this version of `group`, by key. */
  async entries(group: string, version: number): Promise<ReadonlyMap<string, StoredPicture>> {
    const entries = await this.cache.cachedPictures(this.kind, group, version)
    return entries.length > 0 ? new Map(entries) : EMPTY
  }

  /** A stored picture's image, or null when it is not there. */
  async read(group: string, version: number, key: string): Promise<ArrayBuffer | null> {
    const data = await this.cache.cachedPicture(this.kind, group, version, key)
    return data && (data.slice().buffer as ArrayBuffer)
  }

  /** Keeps a picture, in place of any kept under its key, in the background. */
  write(group: string, version: number, key: string, data: ArrayBuffer, picture: StoredPicture): void {
    this.cache
      .cachePicture(this.kind, group, version, key, new Uint8Array(data), picture)
      .catch((error: unknown) => this.reportError(`${this.kind} picture write`, error))
  }

  /** Lets go of a picture that cannot be read as one. */
  drop(group: string, version: number, key: string): void {
    this.cache
      .dropCachedPicture(this.kind, group, version, key)
      .catch((error: unknown) => this.reportError(`${this.kind} picture drop`, error))
  }

  /** Lets go of every picture of this version of `group` but those under
   * `keys` — the cards a board no longer has. */
  keep(group: string, version: number, keys: ReadonlySet<string>): void {
    this.cache
      .keepCachedPictures(this.kind, group, version, [...keys])
      .catch((error: unknown) => this.reportError(`${this.kind} picture keep`, error))
  }
}

/** The stores a board keeps its pictures in, one per kind of picture. */
export type PictureStores = Readonly<Record<PictureKind, PictureStore>>
