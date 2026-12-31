import { describe, it, expect } from 'vitest'

import { fileToMentionablePDF } from './pdf.ts'

const makeFile = (size: number, name = 'doc.pdf'): File => {
  const bytes = new Uint8Array(size).fill(0x41)
  return new File([bytes], name, { type: 'application/pdf' })
}

describe('fileToMentionablePDF', () => {
  it('returns a mentionable carrying the file as base64', async () => {
    const m = await fileToMentionablePDF(makeFile(8))
    expect(m).toEqual({ type: 'pdf', name: 'doc.pdf', rawData: btoa('A'.repeat(8)) })
  })

  it('rejects oversized uploads', async () => {
    await expect(fileToMentionablePDF(makeFile(24 * 1024 * 1024 + 1))).rejects.toThrow(/PDF too large/)
  })
})
