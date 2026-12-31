import type { App } from '../../platform/app.ts'
import type { MentionableImage } from '../../types/mentionable.ts'

/** An attached image at full size. Escape or a click outside closes it. */
export function openImagePreview(app: App, image: MentionableImage): void {
  app.modals.show({
    title: image.name,
    className: 'topos-agent-image-preview-modal',
    render: () => <img className="topos-agent-image-preview-modal-image" src={image.data} alt={image.name} />,
  })
}
