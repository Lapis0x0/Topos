import type { App, TFile } from '../../platform/app.ts'
import type { MentionableImage } from '../../types/mentionable.ts'
import { uint8ArrayToBase64 } from '../base64.ts'

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
}

/** The images every agent can look at. */
export const IMAGE_FILE_EXTENSIONS = new Set(Object.keys(MIME))

export const isImageTFile = (file: TFile): boolean => IMAGE_FILE_EXTENSIONS.has(file.extension)

export function fileToMentionableImage(file: File): Promise<MentionableImage> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve({ type: 'image', name: file.name, mimeType: file.type, data: reader.result as string })
    reader.onerror = () => reject(new Error('Failed to read file'))
    reader.readAsDataURL(file)
  })
}

/** An image of the vault as a data URL. */
export async function imageDataUrl(app: App, file: TFile): Promise<string> {
  return `data:${MIME[file.extension]};base64,${uint8ArrayToBase64(await app.vault.readBinary(file))}`
}
