export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(2)} GB`
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`
  return `${Math.max(0, Math.round(bytes / 1e3))} KB`
}

export const percentOf = (done: number, total: number) => (total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0)

export const noteName = (path: string) => (path.split('/').pop() ?? path).replace(/\.[^.]+$/, '')
