import type { Context } from '@topos/cordis'
import { addressName, basename, parentAddress, stem, type FileEntry, type PathAddress } from '../../shared/index.ts'
import type { Descriptor } from './addresses.ts'

/**
 * Describes every vault path (`ctx.addresses`, scheme `path`). The vault
 * listing gives the base: title, location and an icon by file type. A file
 * type's `details` adds meta and preview, only for rows that ask for them.
 * Nothing at the path describes as missing.
 */
export function fileAddresses(ctx: Context) {
  ctx.addresses.register({
    id: 'core.files',
    scheme: 'path',
    describe(address, emit, { details }) {
      const parsed = address as PathAddress
      let extra: Pick<Descriptor, 'meta' | 'preview'> = {}
      let stopDetails: (() => void) | undefined
      let detailsFor: string | undefined

      const update = () => {
        const base = describePath(ctx, parsed, ctx.vault.entries.getSnapshot())
        if (!base) {
          stopDetails?.()
          stopDetails = detailsFor = undefined
          return emit(null)
        }
        const type = !parsed.folder && details ? ctx.addresses.fileType(parsed.path) : undefined
        if (type?.details && detailsFor !== parsed.path) {
          detailsFor = parsed.path
          stopDetails = type.details(parsed.path, (next) => {
            extra = next
            update()
          })
        }
        emit({ ...base, ...extra })
      }

      const unsubscribe = ctx.vault.entries.subscribe(update)
      // the root folder's title is translated
      const offLocale = parsed.path === '' ? ctx.i18n.version.subscribe(update) : undefined
      update()
      return () => {
        unsubscribe()
        offLocale?.()
        stopDetails?.()
      }
    },
  })
}
fileAddresses.inject = ['addresses', 'vault', 'i18n']

function describePath(ctx: Context, address: PathAddress, entries: readonly FileEntry[]): Descriptor | null {
  const location = parentAddress(address)
  const shownLocation = location === '/' ? undefined : location
  if (address.folder) {
    if (address.path === '') return { icon: 'folder', title: ctx.i18n.t('core.files.title') }
    const entry = entries.find((candidate) => candidate.path === address.path)
    if (entry?.kind !== 'directory') return null
    return { icon: 'folder', title: basename(address.path), location: shownLocation }
  }
  const entry = entries.find((candidate) => candidate.path === address.path)
  if (entry?.kind !== 'file') return null
  const type = ctx.addresses.fileType(address.path)
  if (address.heading !== undefined || address.block !== undefined) {
    return { icon: address.heading !== undefined ? 'outline' : 'link', title: addressName(address), location }
  }
  return {
    icon: type?.icon ?? 'file',
    title: type?.hideExtension ? stem(address.path) : basename(address.path),
    location: shownLocation,
    iconInReferences: type?.iconInReferences ?? true,
  }
}
