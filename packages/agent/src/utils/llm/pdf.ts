import type { MentionablePDF } from '../../types/mentionable.ts'
import { uint8ArrayToBase64 } from '../base64.ts'

/** Claude takes 32 MB in one request, and base64 makes a third more of a file. */
const PDF_UPLOAD_MAX_BYTES = 24 * 1024 * 1024

export async function fileToMentionablePDF(file: File): Promise<MentionablePDF> {
  if (file.size > PDF_UPLOAD_MAX_BYTES) throw new Error(`PDF too large (${file.size} bytes). Limit is ${PDF_UPLOAD_MAX_BYTES} bytes.`)
  return { type: 'pdf', name: file.name, rawData: uint8ArrayToBase64(new Uint8Array(await file.arrayBuffer())) }
}
