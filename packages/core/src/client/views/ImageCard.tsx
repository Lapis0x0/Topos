import { basename } from '../../shared/index.ts'
import type { CardViewProps } from '../framework/views.ts'

/** The image file extensions core shows as pictures. */
export const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'avif', 'bmp'] as const

/** An image at card size: the picture itself, as wide as the card allows. Embeds and previews of images use it. */
export function ImageCard({ ctx, path }: CardViewProps) {
  return <img className="topos-image-card" src={ctx.remote.fileUrl(path)} alt={basename(path)} />
}
