import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// In development the host runs separately (see scripts/dev.mjs); Vite forwards RPC and file requests to it.
const host = process.env.TOPOS_HOST ?? 'http://127.0.0.1:3080'

/**
 * The Markdown parser of the whiteboard's typesetting worker decodes
 * `&nbsp;` and the like with this package, whose browser build asks the page's
 * `document` for them. A worker has none, so its plain build is used everywhere.
 */
function plainEntityDecoder(): string {
  let from = fileURLToPath(new URL('../../packages/whiteboard/package.json', import.meta.url))
  for (const name of ['mdast-util-from-markdown', 'decode-named-character-reference']) from = createRequire(from).resolve(name)
  return from
}

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { 'decode-named-character-reference': plainEntityDecoder() } },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/rpc': { target: host, ws: true },
      '/files': { target: host },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    chunkSizeWarningLimit: 4000,
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('index.html', import.meta.url)),
        // The control gallery: a development page, not linked from the app (see src/gallery.tsx).
        gallery: fileURLToPath(new URL('gallery.html', import.meta.url)),
        // The desktop app's vault manager window (see src/launcher).
        launcher: fileURLToPath(new URL('launcher.html', import.meta.url)),
      },
    },
  },
})
