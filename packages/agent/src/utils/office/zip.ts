import JSZip from 'jszip'

export async function loadOfficeZip(data: ArrayBuffer | Uint8Array): Promise<JSZip> {
  try {
    return await JSZip.loadAsync(data)
  } catch (error) {
    throw new Error(`Failed to read Office document zip: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
  }
}

export async function readZipText(zip: JSZip, path: string): Promise<string> {
  const file = zip.file(path)
  if (!file) {
    throw new Error(`Office document is missing required file: ${path}`)
  }
  return file.async('text')
}
