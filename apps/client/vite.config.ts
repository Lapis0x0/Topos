import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// In development the host runs separately (see scripts/dev.mjs); Vite forwards RPC and file requests to it.
const host = process.env.TOPOS_HOST ?? 'http://127.0.0.1:3080'

export default defineConfig({
  plugins: [react()],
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
